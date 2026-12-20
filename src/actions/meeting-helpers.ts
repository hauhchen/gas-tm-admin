/**
 * @layer app-actions
 * @responsibility Phase 2 例會按年讀寫輔助器、索引同步與 VPE 專責／會長緊急代理權限守衛（clubAssertAgendaWriteOrProxy）
 * @sideEffects 讀寫 Drive 例會設定、年度檔、輕量索引、加密來賓檔與社群通道憑證檔
 * @invariants 議程寫入嚴格以當屆 VPE 為專責；會長／OWNER 緊急代理必帶 proxyReason 並強制寫入 WAL 稽核
 */

import {
  BASE_DEFAULTS,
  BASE_ERRORS,
  CORE_DEFAULTS,
  GasAppError,
  baseAppendAuditLog,
  baseReadJson,
  baseWriteJson,
  type CoreRequestContext,
} from 'gas-core';
import {
  CLUB_ERRORS,
  CLUB_FILES,
  CLUB_LIMITS,
  clubBuildGuestsYearFileName,
  clubBuildMeetingsYearFileName,
} from '../config';
import type {
  ClubGuestsYearDoc,
  ClubMeetingConfigDoc,
  ClubMeetingRecord,
  ClubMeetingsIndexDoc,
  ClubMeetingsYearDoc,
  ClubSocialChannelsDoc,
  ClubVenuesDoc,
} from '../types';
import { clubBuildDefaultMeetingConfigDoc, clubBuildDefaultVenuesDoc } from '../utils/meeting-defaults';
import { clubResolveCallerAccess } from './helpers';

export interface ClubAgendaProxyCheckResult {
  isProxy: boolean;
  proxyReason?: string;
}

/** 驗證年度為合理整數（防 NaN / 路徑污染檔名） */
export function clubAssertValidYear(rawYear: unknown): number {
  const year = Number(rawYear);
  if (!Number.isInteger(year) || year < CLUB_LIMITS.MEETING_YEAR_MIN || year > CLUB_LIMITS.MEETING_YEAR_MAX) {
    throw new GasAppError(
      CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
      `無效的年度 (${String(rawYear)})，須為 ${CLUB_LIMITS.MEETING_YEAR_MIN}~${CLUB_LIMITS.MEETING_YEAR_MAX} 整數`
    );
  }
  return year;
}

/** 以 GAS ScriptLock 包裹臨界區讀寫並確保於 finally 釋放 */
export function clubWithScriptLock<T>(fn: () => T): T {
  const scriptLock = LockService.getScriptLock();
  if (!scriptLock.tryLock(BASE_DEFAULTS.LOCK_WAIT_SHORT_MS)) {
    throw new GasAppError(BASE_ERRORS.ERR_BASE_LOCK_CONFLICT, '系統寫入鎖忙碌中，請稍候再試');
  }
  try {
    return fn();
  } finally {
    scriptLock.releaseLock();
  }
}

/** 驗證議程編修權限（純驗證不寫稽核；待 coreMutateSsot 成功後再呼叫 clubAppendAgendaProxyAuditIfNeeded） */
export function clubAssertAgendaWriteOrProxy(
  ctx: CoreRequestContext,
  rawProxyReason: unknown
): ClubAgendaProxyCheckResult {
  const access = clubResolveCallerAccess(ctx);
  if (access.effectiveScopes.indexOf('agenda.write') === -1) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_SCOPE_FORBIDDEN, '僅教育副社長 (VPE) 具備議程編修權限 (agenda.write)');
  }

  const isVpe = access.currentOfficerRoles.indexOf('vpe') !== -1;
  if (isVpe) {
    return { isProxy: false };
  }

  // 非 VPE（僅會長 pres 或系統 OWNER 可緊急代理）必帶 proxyReason
  const reason = String(rawProxyReason || '').trim();
  if (reason.length < CLUB_LIMITS.CHANGE_REASON_MIN_CHARS || reason.length > CLUB_LIMITS.CHANGE_REASON_MAX_CHARS) {
    throw new GasAppError(
      CLUB_ERRORS.ERR_CLUB_PROXY_REASON_REQUIRED,
      `非 VPE（會長或管理者）緊急代理編輯議程必須填寫 ${CLUB_LIMITS.CHANGE_REASON_MIN_CHARS}~${CLUB_LIMITS.CHANGE_REASON_MAX_CHARS} 字之 proxyReason`
    );
  }

  return { isProxy: true, proxyReason: reason };
}

/** 寫入成功後補記會長／OWNER 緊急代理議程編輯 WAL 稽核（避免驗證失敗留下幽靈稽核） */
export function clubAppendAgendaProxyAuditIfNeeded(
  ctx: CoreRequestContext,
  proxyCheck: ClubAgendaProxyCheckResult,
  resourceKey: string
): void {
  if (!proxyCheck.isProxy || !proxyCheck.proxyReason) {
    return;
  }
  const actor = ctx.identity ? ctx.identity.email : 'admin-proxy';
  baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
    action: 'CLUB_AGENDA_PROXY_EDIT',
    actor,
    resourceKey,
    proxyReason: proxyCheck.proxyReason,
  });
}

export function clubLoadVenues(ctx: CoreRequestContext): {
  data: ClubVenuesDoc;
  lastUpdated: string | null;
} {
  const res = baseReadJson<ClubVenuesDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.VENUES
  );
  if (res.ok && res.data && Array.isArray(res.data.venues)) {
    return { data: res.data, lastUpdated: res.lastUpdated };
  }
  return { data: clubBuildDefaultVenuesDoc(), lastUpdated: null };
}

/** 驗證例會可指派之場地存在且非 ARCHIVED（允許歷史例會保留原本已綁定的 currentVenueId） */
export function clubAssertAssignableVenueId(
  ctx: CoreRequestContext,
  venueId: string,
  currentVenueId?: string
): void {
  const venues = clubLoadVenues(ctx).data.venues;
  const hit = venues.find((v) => v.venueId === venueId);
  if (!hit) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到指定場地 (${venueId})`);
  }
  if (hit.status === 'ARCHIVED' && venueId !== currentVenueId) {
    throw new GasAppError(
      CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
      `已停用 (ARCHIVED) 場地 (${venueId}) 不可指派給新例會或切換使用`
    );
  }
}

export function clubLoadMeetingConfig(ctx: CoreRequestContext): {
  data: ClubMeetingConfigDoc;
  lastUpdated: string | null;
} {
  const res = baseReadJson<ClubMeetingConfigDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.MEETING_CONFIG
  );
  if (res.ok && res.data) {
    return { data: res.data, lastUpdated: res.lastUpdated };
  }
  return { data: clubBuildDefaultMeetingConfigDoc(), lastUpdated: null };
}

export function clubLoadMeetingsIndex(ctx: CoreRequestContext): {
  data: ClubMeetingsIndexDoc;
  lastUpdated: string | null;
} {
  const res = baseReadJson<ClubMeetingsIndexDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.MEETINGS_INDEX
  );
  if (res.ok && res.data && Array.isArray(res.data.entries)) {
    return { data: res.data, lastUpdated: res.lastUpdated };
  }
  return { data: { entries: [], updatedAt: new Date().toISOString() }, lastUpdated: null };
}

export function clubLoadMeetingsYear(
  ctx: CoreRequestContext,
  year: number
): { data: ClubMeetingsYearDoc; lastUpdated: string | null } {
  const res = baseReadJson<ClubMeetingsYearDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    clubBuildMeetingsYearFileName(year)
  );
  if (res.ok && res.data && Array.isArray(res.data.meetings)) {
    return { data: res.data, lastUpdated: res.lastUpdated };
  }
  return { data: { year, meetings: [], updatedAt: new Date().toISOString() }, lastUpdated: null };
}

/** 依 meetingId 查詢所屬年度並載入對應年度例會檔 */
export function clubFindMeetingYearById(ctx: CoreRequestContext, meetingId: string): number {
  const idx = clubLoadMeetingsIndex(ctx).data;
  const hit = idx.entries.find((e) => e.meetingId === meetingId);
  if (hit) {
    return hit.year;
  }
  const m = meetingId.match(/^(\d{4})-/);
  if (m) {
    return Number(m[1]);
  }
  throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到指定例會 (${meetingId})`);
}

/** 同步單筆例會紀錄至輕量索引 club-meetings-index.json（全程於 ScriptLock 內讀改寫） */
export function clubUpsertMeetingIndexEntry(ctx: CoreRequestContext, meeting: ClubMeetingRecord): void {
  clubWithScriptLock(() => {
    const loaded = clubLoadMeetingsIndex(ctx);
    const doc = loaded.data;
    const year = clubAssertValidYear(meeting.date.slice(0, 4));
    const actor = ctx.identity ? ctx.identity.email : 'system';
    const nowIso = new Date().toISOString();

    const nextEntry = {
      meetingId: meeting.meetingId,
      year,
      ...(meeting.meetingNo ? { meetingNo: meeting.meetingNo } : {}),
      meetingType: meeting.meetingType,
      specialTags: meeting.specialTags || [],
      status: meeting.status,
      date: meeting.date,
      startTime: meeting.startTime,
      theme: meeting.theme,
      ...(meeting['theme--en'] ? { 'theme--en': meeting['theme--en'] } : {}),
      updatedAt: nowIso,
    };

    const pos = doc.entries.findIndex((e) => e.meetingId === meeting.meetingId);
    if (pos >= 0) {
      doc.entries[pos] = nextEntry;
    } else {
      doc.entries.push(nextEntry);
    }
    doc.entries.sort((a, b) => b.date.localeCompare(a.date));
    doc.updatedAt = nowIso;

    const wRes = baseWriteJson(
      CORE_DEFAULTS.ORG_NAMESPACE,
      ctx.sitePath,
      'data',
      CLUB_FILES.MEETINGS_INDEX,
      doc,
      loaded.lastUpdated,
      actor
    );
    if (!wRes.ok) {
      throw new GasAppError(wRes.code, wRes.message);
    }
  });
}

export function clubLoadGuestsYear(
  ctx: CoreRequestContext,
  year: number
): { data: ClubGuestsYearDoc; lastUpdated: string | null } {
  const res = baseReadJson<ClubGuestsYearDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    '_vault',
    clubBuildGuestsYearFileName(year)
  );
  if (res.ok && res.data && Array.isArray(res.data.guests)) {
    return { data: res.data, lastUpdated: res.lastUpdated };
  }
  return { data: { year, guests: [], updatedAt: new Date().toISOString() }, lastUpdated: null };
}

export function clubLoadSocialChannels(ctx: CoreRequestContext): ClubSocialChannelsDoc {
  const res = baseReadJson<ClubSocialChannelsDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    '_vault',
    CLUB_FILES.SOCIAL_CHANNELS
  );
  if (res.ok && res.data && Array.isArray(res.data.channels)) {
    return res.data;
  }
  return { channels: [], updatedAt: new Date(0).toISOString() };
}

/** 針對一般會員遮蔽幹部內部稽核與外部 API 發佈錯誤紀錄，防範 Email 與追蹤訊息外洩 */
export function clubRedactMeetingForMember(meeting: ClubMeetingRecord): ClubMeetingRecord {
  const { updatedBy: _postBy, ...safePost } = meeting.postMeeting;
  return {
    ...meeting,
    createdBy: '',
    updatedBy: '',
    postMeeting: safePost,
    media: {
      photos: (meeting.media.photos || []).map(({ uploadedBy: _u, ...rest }) => ({ ...rest, uploadedBy: '' })),
      externalLinks: (meeting.media.externalLinks || [])
        .filter((lk) => lk.publicVisible)
        .map(({ addedBy: _a, ...rest }) => ({ ...rest, addedBy: '' })),
    },
    promotion: { publishLogs: [] },
  };
}
