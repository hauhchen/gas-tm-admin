/**
 * @layer app-actions
 * @responsibility 分會不可輕易變更設定（club.settings.*）與 7 月幹部任期交接（club.officer.*）宣告式 API Actions（5 個）
 * @sideEffects 透過 coreMutateSsot 寫入 data/club-settings.json 與 data/club-officers.json，觸發驗證、稽核與視圖投影
 * @invariants club.settings.update 限 ADMIN 以上且必填 changeReason；club.officer.activateTerm 原子切換 7 月交接並寫入稽核
 */

import {
  CORE_DEFAULTS,
  GasAppError,
  baseAppendAuditLog,
  coreMutateSsot,
  type CoreActionDefinition,
  type CoreLifecycleHooks,
  type CoreMutateResult,
} from 'gas-core';
import { CLUB_ERRORS, CLUB_FILES, CLUB_LIMITS, CLUB_OFFICER_DEFAULT_SCOPES } from '../config';
import type { ClubHandoverPrecheckResult, ClubOfficerTermRecord, ClubSettingsDoc } from '../types';
import { clubParseOfficerTermId } from '../utils/member-utils';
import { clubFindCurrentOfficerTerm } from '../utils/rbac-utils';
import {
  clubAssertAnyScope,
  clubBuildMemberAccountSummaryMap,
  clubLoadMembers,
  clubLoadOfficers,
  clubLoadSettings,
} from './helpers';

function runHandoverPrecheck(
  sitePath: string,
  targetTerm: ClubOfficerTermRecord,
  members: Array<{ memberId: string; membershipStatus: string }>
): ClubHandoverPrecheckResult {
  const blockingReasons: string[] = [];
  const memberById: Record<string, { membershipStatus: string }> = {};
  for (const m of members) {
    memberById[m.memberId] = { membershipStatus: m.membershipStatus };
  }
  const accountMap = clubBuildMemberAccountSummaryMap(sitePath);

  const presAssignments = (targetTerm.assignments || []).filter((a) => a.officerRole === 'pres');
  const incomingPresMemberIds = presAssignments.map((a) => a.memberId);
  if (incomingPresMemberIds.length === 0) {
    blockingReasons.push('新屆幹部表尚未指定下任會長 (pres)');
  }

  for (const assign of targetTerm.assignments || []) {
    const m = memberById[assign.memberId];
    if (!m || m.membershipStatus !== 'ACTIVE') {
      blockingReasons.push(`幹部 ${assign.officerRole} (${assign.memberId}) 非當前正式會員 (ACTIVE)`);
      continue;
    }
    const acc = accountMap[assign.memberId];
    if (!acc || acc.accountStatus !== 'ACTIVE') {
      blockingReasons.push(`幹部 ${assign.officerRole} (${assign.memberId}) 尚未綁定啟用中之 Google 帳號`);
      continue;
    }
    if (assign.officerRole === 'pres' && !acc.deviceBound) {
      blockingReasons.push(
        `下任會長 (${assign.memberId}) 尚未完成 2FA 設備綁定，請先由現任會長呼叫 auth.approveDevice 預先核准設備`
      );
    }
  }

  return {
    ready: blockingReasons.length === 0,
    termId: targetTerm.termId,
    incomingPresMemberIds,
    blockingReasons,
  };
}

/** 建立分會敏感設定與幹部任期管理宣告式 Actions（5 個） */
export function clubCreateSettingsAndOfficerActions(
  hooks: CoreLifecycleHooks
): Record<string, CoreActionDefinition> {
  return {
    'club.settings.get': {
      minRole: 'MEMBER',
      isWriteAction: false,
      handler: (ctx) => {
        const loaded = clubLoadSettings(ctx);
        return { settings: loaded.data, lastUpdated: loaded.lastUpdated };
      },
    },

    'club.settings.update': {
      minRole: 'ADMIN',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult & { settings: ClubSettingsDoc } => {
        clubAssertAnyScope(ctx, ['settings.write']);

        const reason = String(payload.changeReason || '').trim();
        if (reason.length < CLUB_LIMITS.CHANGE_REASON_MIN_CHARS || reason.length > CLUB_LIMITS.CHANGE_REASON_MAX_CHARS) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_CHANGE_REASON_REQUIRED,
            `變更分會敏感設定必須填寫 ${CLUB_LIMITS.CHANGE_REASON_MIN_CHARS}~${CLUB_LIMITS.CHANGE_REASON_MAX_CHARS} 字之變更原因 (changeReason)`
          );
        }

        const patch = payload.patch as Partial<ClubSettingsDoc> | undefined;
        if (!patch || typeof patch !== 'object') {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'patch 物件為必填');
        }

        const loaded = clubLoadSettings(ctx);
        const prev = loaded.data;
        const actor = ctx.identity ? ctx.identity.email : 'admin';
        const nowIso = new Date().toISOString();

        const nextDoc: ClubSettingsDoc = {
          clubCode: patch.clubCode !== undefined ? String(patch.clubCode).trim().toUpperCase() : prev.clubCode,
          clubId: patch.clubId !== undefined ? String(patch.clubId).trim() : prev.clubId,
          clubName: patch.clubName !== undefined ? String(patch.clubName).trim() : prev.clubName,
          'clubName--en':
            patch['clubName--en'] !== undefined ? String(patch['clubName--en']).trim() : prev['clubName--en'],
          ...(patch.foundedYear !== undefined
            ? patch.foundedYear === null
              ? {}
              : { foundedYear: Number(patch.foundedYear) }
            : prev.foundedYear !== undefined
              ? { foundedYear: prev.foundedYear }
              : {}),
          ...(patch.foundedDate !== undefined
            ? String(patch.foundedDate || '').trim()
              ? { foundedDate: String(patch.foundedDate).trim() }
              : {}
            : prev.foundedDate
              ? { foundedDate: prev.foundedDate }
              : {}),
          ...(patch.district !== undefined
            ? String(patch.district || '').trim()
              ? { district: String(patch.district).trim() }
              : {}
            : prev.district
              ? { district: prev.district }
              : {}),
          defaultTimezone:
            patch.defaultTimezone !== undefined ? String(patch.defaultTimezone).trim() : prev.defaultTimezone,
          defaultLang: patch.defaultLang === 'en' || patch.defaultLang === 'zh-TW' ? patch.defaultLang : prev.defaultLang,
          updatedAt: nowIso,
          updatedBy: actor,
        };

        const result = coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: CLUB_FILES.SETTINGS,
            payload: nextDoc,
            expectedLastUpdated:
              payload.expectedLastUpdated !== undefined
                ? (payload.expectedLastUpdated as string | null)
                : loaded.lastUpdated,
          },
          hooks
        );

        baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
          action: 'CLUB_SETTINGS_UPDATE',
          actor,
          resourceKey: `data/${CLUB_FILES.SETTINGS}`,
          changeReason: reason,
          before: { clubCode: prev.clubCode, clubId: prev.clubId, clubName: prev.clubName },
          after: { clubCode: nextDoc.clubCode, clubId: nextDoc.clubId, clubName: nextDoc.clubName },
        });

        return { ...result, settings: nextDoc };
      },
    },

    'club.officer.listTerms': {
      minRole: 'MEMBER',
      isWriteAction: false,
      handler: (ctx) => {
        const loaded = clubLoadOfficers(ctx);
        const current = clubFindCurrentOfficerTerm(loaded.data);
        return {
          terms: loaded.data.terms,
          currentTermId: current ? current.termId : null,
          defaultScopeMap: CLUB_OFFICER_DEFAULT_SCOPES,
          lastUpdated: loaded.lastUpdated,
        };
      },
    },

    'club.officer.upsertTerm': {
      minRole: 'ADMIN',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult & { term: ClubOfficerTermRecord } => {
        clubAssertAnyScope(ctx, ['officers.write']);

        const rawTerm = payload.term as Partial<ClubOfficerTermRecord> | undefined;
        if (!rawTerm || typeof rawTerm !== 'object') {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'term 物件為必填');
        }
        const parsed = clubParseOfficerTermId(String(rawTerm.termId || ''));
        if (!parsed) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_OFFICER_TERM_INVALID,
            'termId 必須為 7 月年度格式 YYYY-(YYYY+1)（如 2026-2027）'
          );
        }

        const loaded = clubLoadOfficers(ctx);
        const doc = loaded.data;
        const actor = ctx.identity ? ctx.identity.email : 'admin';
        const nowIso = new Date().toISOString();
        const existingIdx = doc.terms.findIndex((t) => t.termId === parsed.termId);
        const existing = existingIdx >= 0 ? doc.terms[existingIdx] : null;
        const nextStatus = rawTerm.status || existing?.status || 'UPCOMING';

        const nextTerm: ClubOfficerTermRecord = {
          termId: parsed.termId,
          label: String(rawTerm.label || existing?.label || `${parsed.termId} 年度`).trim(),
          startDate: rawTerm.startDate || parsed.startDate,
          endDate: rawTerm.endDate || parsed.endDate,
          status: nextStatus,
          isCurrent: nextStatus === 'CURRENT',
          ...(existing?.activatedAt ? { activatedAt: existing.activatedAt, activatedBy: existing.activatedBy } : {}),
          assignments: Array.isArray(rawTerm.assignments) ? rawTerm.assignments : existing?.assignments || [],
          updatedAt: nowIso,
          updatedBy: actor,
        };

        if (existingIdx >= 0) {
          doc.terms[existingIdx] = nextTerm;
        } else {
          doc.terms.push(nextTerm);
        }
        doc.updatedAt = nowIso;

        const result = coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: CLUB_FILES.OFFICERS,
            payload: doc,
            expectedLastUpdated:
              payload.expectedLastUpdated !== undefined
                ? (payload.expectedLastUpdated as string | null)
                : loaded.lastUpdated,
          },
          hooks
        );

        return { ...result, term: nextTerm };
      },
    },

    'club.officer.activateTerm': {
      minRole: 'ADMIN',
      isWriteAction: true,
      handler: (ctx, payload) => {
        clubAssertAnyScope(ctx, ['officers.write']);

        const targetTermId = String(payload.termId || '').trim();
        if (!targetTermId) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'termId 為必填');
        }

        const loaded = clubLoadOfficers(ctx);
        const doc = loaded.data;
        const target = doc.terms.find((t) => t.termId === targetTermId);
        if (!target) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到指定幹部屆別 (${targetTermId})`);
        }

        const membersDoc = clubLoadMembers(ctx).data;
        const precheck = runHandoverPrecheck(ctx.sitePath, target, membersDoc.members);
        if (Boolean(payload.dryRun)) {
          return { dryRun: true, ...precheck };
        }
        if (!precheck.ready) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_HANDOVER_PRECHECK_FAILED,
            `幹部交接前檢查未通過，禁止轉移權限：${precheck.blockingReasons.join('；')}`
          );
        }

        const actor = ctx.identity ? ctx.identity.email : 'admin';
        const nowIso = new Date().toISOString();
        const archivedTermIds: string[] = [];

        doc.terms = doc.terms.map((t) => {
          if (t.termId === targetTermId) {
            return {
              ...t,
              status: 'CURRENT',
              isCurrent: true,
              activatedAt: nowIso,
              activatedBy: actor,
              updatedAt: nowIso,
              updatedBy: actor,
            };
          }
          if (t.status === 'CURRENT' || t.isCurrent) {
            archivedTermIds.push(t.termId);
            return {
              ...t,
              status: 'ARCHIVED',
              isCurrent: false,
              updatedAt: nowIso,
              updatedBy: actor,
            };
          }
          return t;
        });
        doc.updatedAt = nowIso;

        const result = coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: CLUB_FILES.OFFICERS,
            payload: doc,
            expectedLastUpdated:
              payload.expectedLastUpdated !== undefined
                ? (payload.expectedLastUpdated as string | null)
                : loaded.lastUpdated,
          },
          hooks
        );

        baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
          action: 'CLUB_OFFICER_HANDOVER',
          actor,
          resourceKey: `data/${CLUB_FILES.OFFICERS}#${targetTermId}`,
          activeTermId: targetTermId,
          archivedTermIds,
          incomingPresMemberIds: precheck.incomingPresMemberIds,
        });

        return { ...result, dryRun: false, activeTermId: targetTermId, archivedTermIds, precheck };
      },
    },
  };
}
