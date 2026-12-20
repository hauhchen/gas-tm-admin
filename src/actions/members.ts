/**
 * @layer app-actions
 * @responsibility 演講會會員名冊管理宣告式 API Actions（club.member.list / upsert / setStatus / relinkEmail，共 4 個）
 * @sideEffects 透過 coreMutateSsot 更新 data/club-members.json，並提供 Google 信箱唯一綁定與換綁撤設備閉環
 * @invariants 永久 memberId 只增不刪；非正式會員保留唯讀 Google 登入能力（不自動停權）；1 會員至多綁定 1 啟用信箱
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
import { clubValidateMembersDoc } from '../hooks/validators';
import type {
  ClubInactiveReason,
  ClubMemberListItemView,
  ClubMemberRecord,
  ClubMembershipStatus,
} from '../types';
import {
  clubAssertAnyScope,
  clubBuildMemberAccountSummaryMap,
  clubLinkMemberGoogleAccount,
  clubLoadMembers,
  clubRelinkMemberGoogleEmail,
} from './helpers';

function generateNextMemberId(members: ClubMemberRecord[]): string {
  let maxNum = 0;
  for (const m of members) {
    const match = m.memberId.match(/^TM-(\d+)$/);
    if (match) {
      maxNum = Math.max(maxNum, Number(match[1]));
    }
  }
  return `TM-${String(maxNum + 1).padStart(3, '0')}`;
}

/** 建立會員名冊管理宣告式 Actions（4 個） */
export function clubCreateMemberActions(hooks: CoreLifecycleHooks): Record<string, CoreActionDefinition> {
  return {
    'club.member.list': {
      minRole: 'EDITOR',
      isWriteAction: false,
      handler: (ctx, payload) => {
        clubAssertAnyScope(ctx, ['roster.write', 'media.write', 'agenda.write', 'meetingNotes.write', 'finance.write']);
        const loaded = clubLoadMembers(ctx);
        const statusFilter = payload.status ? String(payload.status).toUpperCase() : '';
        const kw = payload.keyword ? String(payload.keyword).trim().toLowerCase() : '';

        let list = loaded.data.members.slice();
        if (statusFilter === 'ACTIVE' || statusFilter === 'INACTIVE') {
          list = list.filter((m) => m.membershipStatus === statusFilter);
        }
        if (kw) {
          list = list.filter((m) =>
            `${m.memberId} ${m.nameZh} ${m.nameEn} ${m.nickname}`.toLowerCase().includes(kw)
          );
        }

        const accountMap = clubBuildMemberAccountSummaryMap(ctx.sitePath);
        const enriched: ClubMemberListItemView[] = list.map((m) => {
          const acc = accountMap[m.memberId];
          return {
            ...m,
            accountLinked: Boolean(acc),
            accountStatus: acc ? acc.accountStatus : null,
            deviceBound: acc ? acc.deviceBound : false,
          };
        });

        return {
          periods: loaded.data.periods,
          members: enriched,
          total: enriched.length,
          lastUpdated: loaded.lastUpdated,
        };
      },
    },

    'club.member.upsert': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult & { member: ClubMemberRecord } => {
        clubAssertAnyScope(ctx, ['roster.write']);
        const raw = payload.member as Partial<ClubMemberRecord> | undefined;
        if (!raw || typeof raw !== 'object') {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'member 物件為必填');
        }

        const loaded = clubLoadMembers(ctx);
        const doc = loaded.data;
        const actor = ctx.identity ? ctx.identity.email : 'editor';
        const nowIso = new Date().toISOString();

        const targetId = raw.memberId ? String(raw.memberId).trim().toUpperCase() : generateNextMemberId(doc.members);
        const existingIdx = doc.members.findIndex((m) => m.memberId === targetId);
        const existing = existingIdx >= 0 ? doc.members[existingIdx] : null;

        const nameZh = raw.nameZh !== undefined ? String(raw.nameZh).trim() : existing?.nameZh || '';
        if (!nameZh) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'member.nameZh（正式中文姓名）為必填');
        }

        const nextRecord: ClubMemberRecord = {
          memberId: targetId,
          nameZh,
          nameEn: raw.nameEn !== undefined ? String(raw.nameEn).trim() : existing?.nameEn || '',
          nickname: raw.nickname !== undefined ? String(raw.nickname).trim() : existing?.nickname || nameZh,
          membershipStatus: raw.membershipStatus || existing?.membershipStatus || 'ACTIVE',
          paidPeriodIds: Array.isArray(raw.paidPeriodIds)
            ? raw.paidPeriodIds.map((p) => String(p).trim()).filter(Boolean)
            : existing?.paidPeriodIds || [],
          ...(raw.inactiveReason !== undefined
            ? { inactiveReason: raw.inactiveReason }
            : existing?.inactiveReason
              ? { inactiveReason: existing.inactiveReason }
              : {}),
          ...(raw.educationTitle !== undefined
            ? String(raw.educationTitle || '').trim()
              ? { educationTitle: String(raw.educationTitle).trim() }
              : {}
            : existing?.educationTitle
              ? { educationTitle: existing.educationTitle }
              : {}),
          ...(existing?.avatar ? { avatar: existing.avatar } : {}),
          posterPhotos: existing?.posterPhotos || [],
          allowPublicPhoto:
            raw.allowPublicPhoto !== undefined ? Boolean(raw.allowPublicPhoto) : existing?.allowPublicPhoto ?? false,
          publicDisplayNameMode: raw.publicDisplayNameMode || existing?.publicDisplayNameMode || 'nickname',
          ...(raw.joinedAt !== undefined
            ? { joinedAt: String(raw.joinedAt).trim() }
            : existing?.joinedAt
              ? { joinedAt: existing.joinedAt }
              : {}),
          updatedAt: nowIso,
          updatedBy: actor,
        };

        if (existingIdx >= 0) {
          doc.members[existingIdx] = nextRecord;
        } else {
          doc.members.push(nextRecord);
        }
        doc.updatedAt = nowIso;

        const linkEmail = typeof payload.linkEmail === 'string' ? payload.linkEmail.trim().toLowerCase() : '';
        if (linkEmail) {
          clubValidateMembersDoc(ctx, doc);
          clubLinkMemberGoogleAccount(ctx, targetId, linkEmail, nextRecord.nickname || nextRecord.nameZh);
        }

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

        return { ...result, member: nextRecord };
      },
    },

    'club.member.relinkEmail': {
      minRole: 'ADMIN',
      isWriteAction: true,
      handler: (ctx, payload) => {
        clubAssertAnyScope(ctx, ['roster.write']);
        const memberId = String(payload.memberId || '').trim().toUpperCase();
        const newEmail = String(payload.newEmail || '').trim().toLowerCase();
        if (!memberId || !newEmail) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'memberId 與 newEmail 為必填');
        }
        const loaded = clubLoadMembers(ctx);
        if (!loaded.data.members.some((m) => m.memberId === memberId)) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到會員 (${memberId})`);
        }
        return {
          memberId,
          ...clubRelinkMemberGoogleEmail(ctx, memberId, newEmail),
        };
      },
    },

    'club.member.setStatus': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult & { memberId: string; membershipStatus: ClubMembershipStatus } => {
        clubAssertAnyScope(ctx, ['roster.write']);
        const memberId = String(payload.memberId || '').trim().toUpperCase();
        const nextStatus = String(payload.membershipStatus || '').trim().toUpperCase() as ClubMembershipStatus;
        if (!memberId || (nextStatus !== 'ACTIVE' && nextStatus !== 'INACTIVE')) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'memberId 與有效 membershipStatus 為必填');
        }

        const loaded = clubLoadMembers(ctx);
        const doc = loaded.data;
        const target = doc.members.find((m) => m.memberId === memberId);
        if (!target) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到會員 (${memberId})`);
        }

        const actor = ctx.identity ? ctx.identity.email : 'editor';
        const nowIso = new Date().toISOString();
        target.membershipStatus = nextStatus;
        if (nextStatus === 'INACTIVE') {
          target.inactiveReason = (payload.inactiveReason as ClubInactiveReason) || target.inactiveReason || 'ALUMNI';
        } else {
          delete target.inactiveReason;
        }
        target.updatedAt = nowIso;
        target.updatedBy = actor;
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
          action: 'CLUB_MEMBER_STATUS_CHANGE',
          actor,
          resourceKey: `data/${CLUB_FILES.MEMBERS}#${memberId}`,
          nextStatus,
        });

        return { ...result, memberId, membershipStatus: nextStatus };
      },
    },
  };
}
