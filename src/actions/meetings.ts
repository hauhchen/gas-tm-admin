/**
 * @layer app-actions
 * @responsibility Phase 2 例會生命週期、VPE 專責議程編修與會後獎項備註 Actions（club.meeting.*，共 6 個）
 * @sideEffects 透過 coreMutateSsot 讀寫 data/club-meetings-YYYY.json 與索引檔，觸發 ClubMeetingHooks 與公開投影
 * @invariants 議程編修嚴格限 VPE（或會長／OWNER 帶 proxyReason 代理）；COMPLETED 例會議程鎖定須帶 unlockReason
 */

import {
  CORE_DEFAULTS,
  CORE_ERRORS,
  GasAppError,
  baseAppendAuditLog,
  coreMutateSsot,
  type CoreActionDefinition,
  type CoreLifecycleHooks,
  type CoreMutateResult,
} from 'gas-core';
import { CLUB_ERRORS, CLUB_LIMITS, clubBuildMeetingsYearFileName } from '../config';
import { clubRebuildMeetingProjections } from '../hooks/meeting-projections';
import type {
  ClubAwardWinnerRecord,
  ClubMeetingHooks,
  ClubMeetingRecord,
  ClubMeetingStatus,
  ClubMeetingType,
} from '../types';
import { clubCompileMeetingView } from '../utils/agenda-utils';
import { clubAssertSafeHttpsUrl } from '../utils/social-publishers';
import { clubAssertAnyScope, clubLoadMembers, clubLoadOfficers, clubLoadSettings } from './helpers';
import {
  clubAppendAgendaProxyAuditIfNeeded,
  clubAssertAgendaWriteOrProxy,
  clubAssertAssignableVenueId,
  clubAssertValidYear,
  clubFindMeetingYearById,
  clubLoadMeetingConfig,
  clubLoadMeetingsIndex,
  clubLoadMeetingsYear,
  clubLoadVenues,
  clubRedactMeetingForMember,
  clubUpsertMeetingIndexEntry,
} from './meeting-helpers';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SAFE_MEETING_NO_RE = /^[A-Za-z0-9._-]{1,24}$/;

/** 建立例會、議程編修與會後紀錄 Actions（6 個） */
export function clubCreateMeetingActions(
  hooks: CoreLifecycleHooks,
  meetingHooks?: ClubMeetingHooks
): Record<string, CoreActionDefinition> {
  return {
    'club.meeting.list': {
      minRole: 'MEMBER',
      isWriteAction: false,
      handler: (ctx, payload) => {
        const isStaff = ctx.role === 'EDITOR' || ctx.role === 'ADMIN' || ctx.role === 'OWNER';
        const indexDoc = clubLoadMeetingsIndex(ctx).data;
        const yearFilter = payload.year !== undefined ? Number(payload.year) : null;
        const statusFilter = payload.status ? String(payload.status).toUpperCase() : '';
        const typeFilter = payload.meetingType ? String(payload.meetingType).toUpperCase() : '';

        let entries = indexDoc.entries.slice();
        if (!isStaff) {
          entries = entries.filter((e) => e.status === 'PUBLISHED' || e.status === 'COMPLETED');
        }
        if (yearFilter) {
          entries = entries.filter((e) => e.year === yearFilter);
        }
        if (statusFilter) {
          entries = entries.filter((e) => e.status === statusFilter);
        }
        if (typeFilter) {
          entries = entries.filter((e) => e.meetingType === typeFilter);
        }

        return { entries, total: entries.length };
      },
    },

    'club.meeting.get': {
      minRole: 'MEMBER',
      isWriteAction: false,
      handler: (ctx, payload) => {
        const meetingId = String(payload.meetingId || '').trim();
        if (!meetingId) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'meetingId 為必填');
        }
        const year = clubFindMeetingYearById(ctx, meetingId);
        const loaded = clubLoadMeetingsYear(ctx, year);
        const meeting = loaded.data.meetings.find((m) => m.meetingId === meetingId);
        if (!meeting) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到例會 (${meetingId})`);
        }
        const isStaff = ctx.role === 'EDITOR' || ctx.role === 'ADMIN' || ctx.role === 'OWNER';
        if (meeting.status === 'DRAFT' && !isStaff) {
          throw new GasAppError(CORE_ERRORS.ERR_CORE_AUTHZ_FORBIDDEN, '草稿例會僅限幹部查閱');
        }

        const compiled = clubCompileMeetingView(
          meeting,
          clubLoadMeetingConfig(ctx).data,
          clubLoadVenues(ctx).data,
          clubLoadSettings(ctx).data,
          clubLoadMembers(ctx).data,
          clubLoadOfficers(ctx).data,
          isStaff ? 'staff' : 'member',
          ctx.lang === 'en' ? 'en' : 'zh-TW'
        );

        return {
          meeting: isStaff ? meeting : clubRedactMeetingForMember(meeting),
          compiled,
          lastUpdated: loaded.lastUpdated,
        };
      },
    },

    'club.meeting.createFromTemplate': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult & { meeting: ClubMeetingRecord } => {
        const date = String(payload.date || '').trim();
        const theme = String(payload.theme || '').trim();
        if (!ISO_DATE_RE.test(date) || !theme) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'date (YYYY-MM-DD) 與 theme 為必填');
        }
        const year = clubAssertValidYear(date.slice(0, 4));
        const yearFile = clubBuildMeetingsYearFileName(year);
        const proxyCheck = clubAssertAgendaWriteOrProxy(ctx, payload.proxyReason);

        const config = clubLoadMeetingConfig(ctx).data;
        const tplId = payload.templateId ? String(payload.templateId).trim() : '';
        const reqType = payload.meetingType ? (String(payload.meetingType).toUpperCase() as ClubMeetingType) : undefined;
        const tpl =
          (tplId ? config.agendaTemplates.find((t) => t.templateId === tplId) : undefined) ||
          (reqType ? config.agendaTemplates.find((t) => t.meetingType === reqType) : undefined) ||
          config.agendaTemplates[0];

        if (!tpl) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, '找不到可用的議程範本');
        }

        const loaded = clubLoadMeetingsYear(ctx, year);
        const doc = loaded.data;
        const meetingNo = payload.meetingNo ? String(payload.meetingNo).trim() : undefined;
        if (meetingNo && !SAFE_MEETING_NO_RE.test(meetingNo)) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
            'meetingNo 僅允許 1~24 字元之英數字與 ._-（不可含路徑字元）'
          );
        }
        const suffix = meetingNo || `EVT-${String(doc.meetings.length + 1).padStart(2, '0')}`;
        const meetingId = `${date}_${suffix}`;
        const actor = ctx.identity ? ctx.identity.email : 'vpe';
        const nowIso = new Date().toISOString();

        const requestedVenueId = payload.venueId ? String(payload.venueId).trim() : '';
        if (requestedVenueId) {
          clubAssertAssignableVenueId(ctx, requestedVenueId);
        }
        const resolvedVenueId = requestedVenueId || clubLoadVenues(ctx).data.defaultVenueId || '';

        const newMeeting: ClubMeetingRecord = {
          meetingId,
          ...(meetingNo ? { meetingNo } : {}),
          meetingType: reqType || tpl.meetingType,
          specialTags: Array.isArray(payload.specialTags)
            ? payload.specialTags.map((s) => String(s).trim()).filter(Boolean)
            : [],
          status: 'DRAFT',
          date,
          startTime: String(payload.startTime || config.scheduleRule.defaultStartTime).trim(),
          ...(resolvedVenueId ? { venueId: resolvedVenueId } : {}),
          roles: {},
          theme,
          ...(payload['theme--en'] ? { 'theme--en': String(payload['theme--en']).trim() } : {}),
          templateId: tpl.templateId,
          ...(tpl.defaultAgendaLayoutId ? { agendaLayoutId: tpl.defaultAgendaLayoutId } : {}),
          ...(tpl.defaultPosterLayoutId ? { posterLayoutId: tpl.defaultPosterLayoutId } : {}),
          agendaItems: tpl.items.map((i) => ({ ...i })),
          postMeeting: { guestCount: 0, guestPublicLabels: [], awards: [], notes: '' },
          media: { photos: [], externalLinks: [] },
          promotion: { publishLogs: [] },
          createdAt: nowIso,
          createdBy: actor,
          updatedAt: nowIso,
          updatedBy: actor,
        };

        meetingHooks?.onBeforeAgendaValidate?.(ctx, newMeeting);
        doc.meetings.push(newMeeting);
        doc.updatedAt = nowIso;

        const result = coreMutateSsot(
          ctx,
          { zone: 'data', fileName: yearFile, payload: doc, expectedLastUpdated: loaded.lastUpdated },
          hooks
        );
        clubUpsertMeetingIndexEntry(ctx, newMeeting);
        clubAppendAgendaProxyAuditIfNeeded(ctx, proxyCheck, `data/${yearFile}#${meetingId}`);

        return { ...result, meeting: newMeeting };
      },
    },

    'club.meeting.updateAgenda': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult & { meeting: ClubMeetingRecord } => {
        const meetingId = String(payload.meetingId || '').trim();
        if (!meetingId) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'meetingId 為必填');
        }
        const year = clubFindMeetingYearById(ctx, meetingId);
        const yearFile = clubBuildMeetingsYearFileName(year);
        const proxyCheck = clubAssertAgendaWriteOrProxy(ctx, payload.proxyReason);

        const loaded = clubLoadMeetingsYear(ctx, year);
        const doc = loaded.data;
        const idx = doc.meetings.findIndex((m) => m.meetingId === meetingId);
        if (idx === -1) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到例會 (${meetingId})`);
        }
        const prev = doc.meetings[idx];
        const actor = ctx.identity ? ctx.identity.email : 'vpe';

        let validatedUnlockReason = '';
        if (prev.status === 'COMPLETED') {
          const unlockReason = String(payload.unlockReason || '').trim();
          if (unlockReason.length < CLUB_LIMITS.CHANGE_REASON_MIN_CHARS) {
            throw new GasAppError(
              CLUB_ERRORS.ERR_CLUB_AGENDA_LOCKED,
              '已結案 (COMPLETED) 例會之議程已鎖定，若須補修正請提供 unlockReason'
            );
          }
          validatedUnlockReason = unlockReason;
        }

        const patch = (payload.patch || {}) as Partial<ClubMeetingRecord>;
        if (patch.venueId !== undefined && String(patch.venueId).trim()) {
          clubAssertAssignableVenueId(ctx, String(patch.venueId).trim(), prev.venueId);
        }
        const cleanSignupUrl =
          patch.signupUrl !== undefined
            ? String(patch.signupUrl).trim()
              ? clubAssertSafeHttpsUrl(String(patch.signupUrl).trim(), '報名連結')
              : ''
            : undefined;
        const nowIso = new Date().toISOString();
        const nextMeeting: ClubMeetingRecord = {
          ...prev,
          ...(patch.theme !== undefined ? { theme: String(patch.theme).trim() } : {}),
          ...(patch['theme--en'] !== undefined ? { 'theme--en': String(patch['theme--en']).trim() } : {}),
          ...(patch.startTime !== undefined ? { startTime: String(patch.startTime).trim() } : {}),
          ...(patch.venueId !== undefined ? { venueId: String(patch.venueId).trim() } : {}),
          ...(patch.wordOfTheDay !== undefined ? { wordOfTheDay: String(patch.wordOfTheDay).trim() } : {}),
          ...(cleanSignupUrl !== undefined ? { signupUrl: cleanSignupUrl } : {}),
          ...(patch.agendaLayoutId !== undefined ? { agendaLayoutId: String(patch.agendaLayoutId).trim() } : {}),
          ...(patch.posterLayoutId !== undefined ? { posterLayoutId: String(patch.posterLayoutId).trim() } : {}),
          ...(patch.roles !== undefined ? { roles: patch.roles } : {}),
          ...(Array.isArray(patch.specialTags) ? { specialTags: patch.specialTags } : {}),
          ...(patch.extensions !== undefined ? { extensions: patch.extensions } : {}),
          ...(Array.isArray(patch.agendaItems) ? { agendaItems: patch.agendaItems } : {}),
          updatedAt: nowIso,
          updatedBy: actor,
        };

        meetingHooks?.onBeforeAgendaValidate?.(ctx, nextMeeting);
        doc.meetings[idx] = nextMeeting;
        doc.updatedAt = nowIso;

        const result = coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: yearFile,
            payload: doc,
            expectedLastUpdated:
              payload.expectedLastUpdated !== undefined
                ? (payload.expectedLastUpdated as string | null)
                : loaded.lastUpdated,
          },
          hooks
        );
        clubUpsertMeetingIndexEntry(ctx, nextMeeting);
        clubAppendAgendaProxyAuditIfNeeded(ctx, proxyCheck, `data/${yearFile}#${meetingId}`);
        if (validatedUnlockReason) {
          baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
            action: 'CLUB_AGENDA_UNLOCK_EDIT',
            actor,
            resourceKey: `data/${yearFile}#${meetingId}`,
            unlockReason: validatedUnlockReason,
          });
        }

        return { ...result, meeting: nextMeeting };
      },
    },

    'club.meeting.setStatus': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult & { meetingId: string; status: ClubMeetingStatus } => {
        const meetingId = String(payload.meetingId || '').trim();
        const nextStatus = String(payload.status || '').toUpperCase() as ClubMeetingStatus;
        if (
          !meetingId ||
          (nextStatus !== 'DRAFT' && nextStatus !== 'PUBLISHED' && nextStatus !== 'COMPLETED' && nextStatus !== 'CANCELLED')
        ) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'meetingId 與有效 status 為必填');
        }

        const year = clubFindMeetingYearById(ctx, meetingId);
        const yearFile = clubBuildMeetingsYearFileName(year);
        const proxyCheck = clubAssertAgendaWriteOrProxy(ctx, payload.proxyReason);

        const loaded = clubLoadMeetingsYear(ctx, year);
        const doc = loaded.data;
        const target = doc.meetings.find((m) => m.meetingId === meetingId);
        if (!target) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到例會 (${meetingId})`);
        }

        const prevStatus = target.status;
        const actor = ctx.identity ? ctx.identity.email : 'vpe';
        const nowIso = new Date().toISOString();
        target.status = nextStatus;
        target.updatedAt = nowIso;
        target.updatedBy = actor;
        doc.updatedAt = nowIso;

        const result = coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: yearFile,
            payload: doc,
            expectedLastUpdated:
              payload.expectedLastUpdated !== undefined
                ? (payload.expectedLastUpdated as string | null)
                : loaded.lastUpdated,
          },
          hooks
        );
        clubUpsertMeetingIndexEntry(ctx, target);
        clubRebuildMeetingProjections(ctx);
        clubAppendAgendaProxyAuditIfNeeded(ctx, proxyCheck, `data/${yearFile}#${meetingId}`);

        meetingHooks?.onMeetingStatusChanged?.(ctx, target, prevStatus, nextStatus);
        return { ...result, meetingId, status: nextStatus };
      },
    },

    'club.meeting.updatePostNotes': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult & { meeting: ClubMeetingRecord } => {
        clubAssertAnyScope(ctx, ['meetingNotes.write', 'agenda.write']);
        const meetingId = String(payload.meetingId || '').trim();
        if (!meetingId) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'meetingId 為必填');
        }

        const year = clubFindMeetingYearById(ctx, meetingId);
        const yearFile = clubBuildMeetingsYearFileName(year);
        const loaded = clubLoadMeetingsYear(ctx, year);
        const doc = loaded.data;
        const target = doc.meetings.find((m) => m.meetingId === meetingId);
        if (!target) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到例會 (${meetingId})`);
        }

        const config = clubLoadMeetingConfig(ctx).data;
        const validAwardIds = new Set(config.awardCategories.map((a) => a.awardId));
        if (Array.isArray(payload.awards)) {
          for (const w of payload.awards as ClubAwardWinnerRecord[]) {
            if (!validAwardIds.has(w.awardId)) {
              throw new GasAppError(
                CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
                `獎項代碼 (${w.awardId}) 不存在於分會自訂獎項字典`
              );
            }
          }
          target.postMeeting.awards = payload.awards as ClubAwardWinnerRecord[];
        }
        if (payload.notes !== undefined) {
          target.postMeeting.notes = String(payload.notes || '').slice(0, 4000);
        }
        if (payload.guestCount !== undefined) {
          target.postMeeting.guestCount = Math.max(0, Math.floor(Number(payload.guestCount) || 0));
        }
        if (Array.isArray(payload.guestPublicLabels)) {
          target.postMeeting.guestPublicLabels = payload.guestPublicLabels
            .map((s) => String(s || '').trim())
            .filter(Boolean);
        }

        const actor = ctx.identity ? ctx.identity.email : 'editor';
        const nowIso = new Date().toISOString();
        target.postMeeting.updatedAt = nowIso;
        target.postMeeting.updatedBy = actor;
        target.updatedAt = nowIso;
        target.updatedBy = actor;
        doc.updatedAt = nowIso;

        const result = coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: yearFile,
            payload: doc,
            expectedLastUpdated:
              payload.expectedLastUpdated !== undefined
                ? (payload.expectedLastUpdated as string | null)
                : loaded.lastUpdated,
          },
          hooks
        );

        meetingHooks?.onAfterPostNotesSaved?.(ctx, target);
        return { ...result, meeting: target };
      },
    },
  };
}
