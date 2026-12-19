/**
 * @layer app-actions
 * @responsibility 一般正式會員個人自助設定宣告式 API Actions（club.profile.getSelf / updateSelf，共 2 個）
 * @sideEffects 透過 baseWriteJson 輕量更新登入者本人自助欄位並重建視圖投影（不與幹部 90 秒整檔鎖競爭）
 * @invariants 僅允許登入者透過 externalRef 讀寫本人紀錄；嚴格白名單攔截 nameZh / membershipStatus 等受保護欄位
 */

import {
  CORE_DEFAULTS,
  CORE_ERRORS,
  GasAppError,
  baseAppendAuditLog,
  type CoreActionDefinition,
} from 'gas-core';
import { CLUB_ERRORS, CLUB_FILES, CLUB_SELF_EDITABLE_FIELDS } from '../config';
import type { ClubMemberRecord, ClubPublicDisplayNameMode, ClubSelfProfileResult } from '../types';
import { clubLoadMembers, clubResolveCallerAccess, clubWriteMembersSelfService } from './helpers';

/** 建立一般會員個人自助設定宣告式 Actions（2 個） */
export function clubCreateProfileActions(): Record<string, CoreActionDefinition> {
  return {
    'club.profile.getSelf': {
      minRole: 'MEMBER',
      isWriteAction: false,
      handler: (ctx): ClubSelfProfileResult => {
        const access = clubResolveCallerAccess(ctx);
        const loaded = clubLoadMembers(ctx);
        if (!access.memberId) {
          if (ctx.role === 'OWNER' || ctx.role === 'ADMIN') {
            return {
              member: null,
              canEditSelf: false,
              currentOfficerRoles: [],
              effectiveScopes: access.effectiveScopes,
              lastUpdated: loaded.lastUpdated,
            };
          }
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, '此登入帳號尚未透過 externalRef 綁定會員編號');
        }
        const member = loaded.data.members.find((m) => m.memberId === access.memberId);
        if (!member) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到綁定之會員資料 (${access.memberId})`);
        }
        return {
          member,
          canEditSelf: member.membershipStatus === 'ACTIVE',
          currentOfficerRoles: access.currentOfficerRoles,
          effectiveScopes: access.effectiveScopes,
          lastUpdated: loaded.lastUpdated,
        };
      },
    },

    'club.profile.updateSelf': {
      minRole: 'MEMBER',
      isWriteAction: true,
      handler: (ctx, payload): ClubMemberRecord => {
        if (ctx.readOnlyMode) {
          throw new GasAppError(CORE_ERRORS.ERR_CORE_READ_ONLY_MODE, '系統目前處於唯讀維護模式，已暫停寫入');
        }
        for (const key of Object.keys(payload || {})) {
          if (CLUB_SELF_EDITABLE_FIELDS.indexOf(key) === -1) {
            throw new GasAppError(
              CLUB_ERRORS.ERR_CLUB_FIELD_FORBIDDEN,
              `一般會員不可自助修改受保護欄位 (${key})`
            );
          }
        }

        const access = clubResolveCallerAccess(ctx);
        if (!access.memberId) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, '此登入帳號尚未綁定會員資料');
        }
        const loaded = clubLoadMembers(ctx);
        const doc = loaded.data;
        const self = doc.members.find((m) => m.memberId === access.memberId);
        if (!self) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到綁定之會員資料 (${access.memberId})`);
        }
        if (self.membershipStatus !== 'ACTIVE') {
          throw new GasAppError(CORE_ERRORS.ERR_CORE_AUTHZ_FORBIDDEN, '僅當前正式會員 (ACTIVE) 可修改個人設定');
        }

        if (payload.nickname !== undefined) {
          const nick = String(payload.nickname || '').trim();
          if (!nick || nick.length > 40) {
            throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '暱稱不可為空且須在 40 字以內');
          }
          self.nickname = nick;
        }
        if (payload.nameEn !== undefined) {
          const en = String(payload.nameEn || '').trim();
          if (en.length > 60) {
            throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '英文名稱須在 60 字以內');
          }
          self.nameEn = en;
        }
        if (payload.allowPublicPhoto !== undefined) {
          self.allowPublicPhoto = Boolean(payload.allowPublicPhoto);
        }
        if (payload.publicDisplayNameMode !== undefined) {
          const mode = String(payload.publicDisplayNameMode) as ClubPublicDisplayNameMode;
          if (mode !== 'nickname' && mode !== 'nameZh' && mode !== 'nameEn') {
            throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '無效的公開顯示名稱模式');
          }
          self.publicDisplayNameMode = mode;
        }

        const actor = ctx.identity ? ctx.identity.email : 'member-self';
        const nowIso = new Date().toISOString();
        self.updatedAt = nowIso;
        self.updatedBy = actor;
        doc.updatedAt = nowIso;

        clubWriteMembersSelfService(
          ctx,
          doc,
          payload.expectedLastUpdated !== undefined ? (payload.expectedLastUpdated as string | null) : loaded.lastUpdated,
          actor
        );

        baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
          action: 'CLUB_PROFILE_UPDATE_SELF',
          actor,
          resourceKey: `data/${CLUB_FILES.MEMBERS}#${self.memberId}`,
          allowPublicPhoto: self.allowPublicPhoto,
        });
        return self;
      },
    },
  };
}
