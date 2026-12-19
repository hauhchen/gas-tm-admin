/**
 * @layer app
 * @responsibility 會員個人設定宣告式 API Actions（club.profile.getSelf / club.profile.updateSelf：個人頭像、顯示名稱與請假）
 * @sideEffects 透過 gas-core baseWriteJson / baseAppendAuditLog 更新個人名冊欄位並呼叫 clubRebuildProjections 同步海報與視圖
 * @invariants 嚴格鎖定僅能讀寫登入者本人紀錄（依 ctx.identity.email 辨識）；頭像僅允許 png/jpeg/webp base64 且 ≤ 80KB 防 XSS 與膨脹
 */

import {
  CORE_DEFAULTS,
  CORE_ERRORS,
  GasAppError,
  baseAppendAuditLog,
  baseWriteJson,
  coreGetWhitelistUserEntry,
  type CoreActionDefinition,
  type CoreRequestContext,
} from 'gas-core';
import { CLUB_ERRORS, CLUB_FILES } from '../config';
import { clubRebuildProjections } from '../hooks/projections';
import { clubValidateRosterDoc } from '../hooks/validators';
import type { ClubGender, ClubMemberIndexRecord, ClubRosterDoc, ClubSelfProfileView } from '../types';
import { clubLoadRoster } from './helpers';

const SAFE_AVATAR_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_AVATAR_DATA_URL_CHARS = 80_000;

const LOCAL_DEMO_ROLE_MEMBER_FALLBACK: Readonly<Record<string, string>> = Object.freeze({
  owner: 'TM-002',
  admin: 'TM-001',
  editor: 'TM-003',
  member: 'TM-004',
});

/** 依已驗證之登入信箱解析會員索引（優先讀取 gas-core 白名單 externalRef，再回退 loginEmail，禁止由請求傳入他人 memberId） */
function resolveCallerMemberRecord(
  ctx: CoreRequestContext,
  roster: ClubRosterDoc
): ClubMemberIndexRecord | null {
  const email = (ctx.identity?.email || '').toLowerCase().trim();
  if (!email) {
    return null;
  }
  const whitelistEntry = coreGetWhitelistUserEntry(ctx.sitePath, email);
  const externalMemberId = (whitelistEntry?.externalRef || '').trim();
  if (externalMemberId) {
    const byExternalRef = (roster.membersIndex || []).find((m) => m.memberId === externalMemberId);
    if (byExternalRef) {
      return byExternalRef;
    }
  }
  const exact = (roster.membersIndex || []).find(
    (m) => (m.loginEmail || '').toLowerCase().trim() === email
  );
  if (exact) {
    return exact;
  }
  if (email.endsWith('.local')) {
    const localPrefix = email.split('@')[0];
    const fallbackId = LOCAL_DEMO_ROLE_MEMBER_FALLBACK[localPrefix];
    if (fallbackId) {
      return (roster.membersIndex || []).find((m) => m.memberId === fallbackId) || null;
    }
  }
  return null;
}

function toSelfProfileView(member: ClubMemberIndexRecord): ClubSelfProfileView {
  return {
    memberId: member.memberId,
    displayName: member.displayName,
    nameZh: member.nameZh,
    gender: member.gender,
    avatarDataUrl: member.avatarDataUrl,
    onLeave: Boolean(member.onLeave),
    leaveEventIds: Array.isArray(member.leaveEventIds) ? member.leaveEventIds.slice() : [],
    leaveNote: member.leaveNote,
  };
}

/** 建立會員個人設定宣告式 Actions（2 個，限登入授權會員本人操作） */
export function clubCreateProfileActions(): Record<string, CoreActionDefinition> {
  return {
    'club.profile.getSelf': {
      minRole: 'MEMBER',
      isWriteAction: false,
      handler: (ctx): ClubSelfProfileView => {
        const roster = clubLoadRoster(ctx).data;
        const self = resolveCallerMemberRecord(ctx, roster);
        if (!self) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, '找不到與此登入帳號綁定之會員資料');
        }
        return toSelfProfileView(self);
      },
    },

    'club.profile.updateSelf': {
      minRole: 'MEMBER',
      isWriteAction: true,
      handler: (ctx, payload): ClubSelfProfileView => {
        if (ctx.readOnlyMode) {
          throw new GasAppError(CORE_ERRORS.ERR_CORE_READ_ONLY_MODE, '系統目前處於唯讀維護模式，已暫停寫入');
        }
        const loaded = clubLoadRoster(ctx);
        const doc = loaded.data;
        const self = resolveCallerMemberRecord(ctx, doc);
        if (!self) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, '找不到與此登入帳號綁定之會員資料');
        }

        if (payload.displayName !== undefined) {
          const nextName = String(payload.displayName || '').trim();
          if (!nextName || nextName.length > 40) {
            throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '顯示名稱不可為空且須在 40 字以內');
          }
          self.displayName = nextName;
        }
        if (payload.nameZh !== undefined) {
          const nextZh = String(payload.nameZh || '').trim();
          if (nextZh.length > 40) {
            throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '中文稱呼須在 40 字以內');
          }
          if (nextZh) {
            self.nameZh = nextZh;
          }
        }
        if (payload.gender !== undefined) {
          const g = String(payload.gender || '').trim();
          if (g === 'm' || g === 'f') {
            self.gender = g as ClubGender;
          }
        }
        if (payload.avatarDataUrl !== undefined) {
          const rawUrl = payload.avatarDataUrl === null ? '' : String(payload.avatarDataUrl).trim();
          if (!rawUrl) {
            delete self.avatarDataUrl;
          } else {
            if (rawUrl.length > MAX_AVATAR_DATA_URL_CHARS || !SAFE_AVATAR_DATA_URL_RE.test(rawUrl)) {
              throw new GasAppError(
                CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
                '頭像僅支援 80KB 以下之 PNG / JPEG / WebP Base64 Data URL'
              );
            }
            self.avatarDataUrl = rawUrl;
          }
        }
        if (payload.onLeave !== undefined) {
          self.onLeave = Boolean(payload.onLeave);
        }
        if (payload.leaveEventIds !== undefined) {
          if (!Array.isArray(payload.leaveEventIds)) {
            throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'leaveEventIds 必須為字串陣列');
          }
          self.leaveEventIds = payload.leaveEventIds
            .map((id) => String(id || '').trim())
            .filter(Boolean)
            .slice(0, 20);
        }
        if (payload.leaveNote !== undefined) {
          self.leaveNote = String(payload.leaveNote || '').trim().slice(0, 120) || undefined;
        }

        doc.updatedAt = new Date().toISOString();
        clubValidateRosterDoc(ctx, doc);

        const actorEmail = ctx.identity ? ctx.identity.email : 'member-self';
        const writeRes = baseWriteJson(
          CORE_DEFAULTS.ORG_NAMESPACE,
          ctx.sitePath,
          'data',
          CLUB_FILES.ROSTER,
          doc,
          loaded.lastUpdated,
          actorEmail
        );
        if (!writeRes.ok) {
          throw new GasAppError(writeRes.code, writeRes.message);
        }

        baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
          action: 'CLUB_PROFILE_UPDATE_SELF',
          actor: actorEmail,
          resourceKey: `data/${CLUB_FILES.ROSTER}#${self.memberId}`,
          onLeave: Boolean(self.onLeave),
          hasAvatar: Boolean(self.avatarDataUrl),
        });

        clubRebuildProjections(ctx);
        return toSelfProfileView(self);
      },
    },
  };
}
