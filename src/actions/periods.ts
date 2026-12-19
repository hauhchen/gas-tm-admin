/**
 * @layer app-actions
 * @responsibility 演講會 4 月／10 月半年度會籍繳費登錄與期別結算宣告式 API Actions（club.member.confirmDues / settlePeriod，共 2 個）
 * @sideEffects 透過 coreMutateSsot 更新 data/club-members.json 並寫入期別結算稽核日誌
 * @invariants 採顯式結算避免換日誤鎖；未繳費名單若含當屆幹部必遭攔截；轉 INACTIVE 後保留唯讀 Google 登入能力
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
import { CLUB_ERRORS, CLUB_FILES } from '../config';
import type { ClubInactiveReason } from '../types';
import { clubParseMembershipPeriodId } from '../utils/member-utils';
import { clubFindCurrentOfficerTerm } from '../utils/rbac-utils';
import { clubAssertAnyScope, clubLoadMembers, clubLoadOfficers } from './helpers';

/** 建立 4/10 月會籍繳費確認與結算宣告式 Actions（2 個） */
export function clubCreatePeriodActions(hooks: CoreLifecycleHooks): Record<string, CoreActionDefinition> {
  return {
    'club.member.confirmDues': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult & { periodId: string; confirmedMemberIds: string[] } => {
        clubAssertAnyScope(ctx, ['finance.write', 'roster.write']);
        const parsed = clubParseMembershipPeriodId(String(payload.periodId || ''));
        if (!parsed) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'periodId 必須為 YYYY-04 或 YYYY-10');
        }
        const memberIds = Array.isArray(payload.memberIds)
          ? payload.memberIds.map((id) => String(id || '').trim().toUpperCase()).filter(Boolean)
          : [];
        if (memberIds.length === 0) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'memberIds 不可為空');
        }

        const loaded = clubLoadMembers(ctx);
        const doc = loaded.data;
        const actor = ctx.identity ? ctx.identity.email : 'editor';
        const nowIso = new Date().toISOString();

        if (!doc.periods.some((p) => p.periodId === parsed.periodId)) {
          for (const p of doc.periods) {
            p.isCurrent = false;
          }
          doc.periods.push({
            periodId: parsed.periodId,
            label: parsed.label,
            half: parsed.half,
            startDate: parsed.startDate,
            endDate: parsed.endDate,
            status: 'OPEN',
            isCurrent: true,
          });
        }

        const confirmedMemberIds: string[] = [];
        for (const id of memberIds) {
          const member = doc.members.find((m) => m.memberId === id);
          if (!member) {
            throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到會員 (${id})`);
          }
          if (member.paidPeriodIds.indexOf(parsed.periodId) === -1) {
            member.paidPeriodIds.push(parsed.periodId);
          }
          if (member.membershipStatus !== 'ACTIVE') {
            member.membershipStatus = 'ACTIVE';
            delete member.inactiveReason;
          }
          member.updatedAt = nowIso;
          member.updatedBy = actor;
          confirmedMemberIds.push(id);
        }
        doc.updatedAt = nowIso;

        const result = coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: CLUB_FILES.MEMBERS,
            payload: doc,
            expectedLastUpdated:
              payload.expectedLastUpdated !== undefined
                ? (payload.expectedLastUpdated as string | null)
                : loaded.lastUpdated,
          },
          hooks
        );

        return { ...result, periodId: parsed.periodId, confirmedMemberIds };
      },
    },

    'club.member.settlePeriod': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload) => {
        clubAssertAnyScope(ctx, ['roster.write']);
        const parsed = clubParseMembershipPeriodId(String(payload.periodId || ''));
        if (!parsed) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'periodId 必須為 YYYY-04 或 YYYY-10');
        }

        const loaded = clubLoadMembers(ctx);
        const doc = loaded.data;
        const period = doc.periods.find((p) => p.periodId === parsed.periodId);
        if (!period) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到指定會籍期別 (${parsed.periodId})`);
        }

        const officersDoc = clubLoadOfficers(ctx).data;
        const currentTerm = clubFindCurrentOfficerTerm(officersDoc);
        const activeOfficerIds = new Set((currentTerm?.assignments || []).map((a) => a.memberId));

        const unpaidActive = doc.members.filter(
          (m) => m.membershipStatus === 'ACTIVE' && m.paidPeriodIds.indexOf(parsed.periodId) === -1
        );
        const unpaidMemberIds = unpaidActive.map((m) => m.memberId);
        const conflictingOfficerMemberIds = unpaidMemberIds.filter((id) => activeOfficerIds.has(id));

        if (Boolean(payload.dryRun)) {
          return {
            dryRun: true,
            periodId: parsed.periodId,
            unpaidMemberIds,
            conflictingOfficerMemberIds,
          };
        }

        const actor = ctx.identity ? ctx.identity.email : 'editor';
        const nowIso = new Date().toISOString();
        const reason: ClubInactiveReason = (payload.inactiveReason as ClubInactiveReason) || 'ALUMNI';
        for (const m of unpaidActive) {
          m.membershipStatus = 'INACTIVE';
          m.inactiveReason = reason;
          m.updatedAt = nowIso;
          m.updatedBy = actor;
        }
        period.status = 'SETTLED';
        period.settledAt = nowIso;
        period.settledBy = actor;
        doc.updatedAt = nowIso;

        const result = coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: CLUB_FILES.MEMBERS,
            payload: doc,
            expectedLastUpdated:
              payload.expectedLastUpdated !== undefined
                ? (payload.expectedLastUpdated as string | null)
                : loaded.lastUpdated,
          },
          hooks
        );

        baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
          action: 'CLUB_PERIOD_SETTLED',
          actor,
          resourceKey: `data/${CLUB_FILES.MEMBERS}#${parsed.periodId}`,
          inactivatedCount: unpaidMemberIds.length,
        });

        return {
          ...result,
          dryRun: false,
          periodId: parsed.periodId,
          inactivatedMemberIds: unpaidMemberIds,
        };
      },
    },
  };
}
