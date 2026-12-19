/**
 * @layer app-actions
 * @responsibility 會員 Avatar 與多張海報大頭照獨立 Drive 檔案存取 Actions（club.media.*，共 4 個）
 * @sideEffects 透過 gas-core Drive 目錄原語讀寫 data/media/members/<memberId>/ 並走自助熔斷外殼更新索引
 * @invariants 圖片與名冊 JSON 徹底解耦；嚴格魔術數字防 SVG；GUEST 可僅憑不透明 photoId 取已授權海報照（含每小時頻率限制）
 */

import {
  CORE_DEFAULTS,
  CORE_ERRORS,
  GasAppError,
  baseAppendAuditLog,
  baseBuildCacheKey,
  baseConsumeRateLimit,
  baseGetOrCreateSubfolder,
  baseGetTenantZoneFolder,
  type CoreActionDefinition,
  type CoreRequestContext,
} from 'gas-core';
import { CLUB_ERRORS, CLUB_LIMITS } from '../config';
import type {
  ClubMemberPhotoMeta,
  ClubMemberRecord,
  ClubPhotoKind,
  ClubStoredMediaFileDoc,
} from '../types';
import {
  clubNormalizePhotoBase64,
  clubNormalizePosterDefaultFlag,
  clubValidatePhotoUploadBytes,
} from '../utils/media-utils';
import { clubLoadMembers, clubResolveCallerAccess, clubWriteMembersSelfService } from './helpers';

function resolveMemberMediaFolder(sitePath: string, memberId: string): GoogleAppsScript.Drive.Folder {
  const dataFolder = baseGetTenantZoneFolder(CORE_DEFAULTS.ORG_NAMESPACE, sitePath, 'data');
  const mediaFolder = baseGetOrCreateSubfolder(
    dataFolder,
    'media',
    baseBuildCacheKey('CLUB', sitePath, 'dir', 'media')
  );
  const membersFolder = baseGetOrCreateSubfolder(
    mediaFolder,
    'members',
    baseBuildCacheKey('CLUB', sitePath, 'dir', 'media_members')
  );
  return baseGetOrCreateSubfolder(
    membersFolder,
    memberId,
    baseBuildCacheKey('CLUB', sitePath, 'dir', `media_m_${memberId}`)
  );
}

function resolveAuthorizedTargetMember(
  ctx: CoreRequestContext,
  requestedMemberId?: unknown
): { targetMemberId: string; isStaff: boolean } {
  const access = clubResolveCallerAccess(ctx);
  const reqId = typeof requestedMemberId === 'string' ? requestedMemberId.trim().toUpperCase() : '';
  const isStaff =
    access.effectiveScopes.indexOf('roster.write') !== -1 || access.effectiveScopes.indexOf('media.write') !== -1;

  if (!reqId) {
    if (!access.memberId) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, '此帳號尚未綁定會員編號，且未指定 targetMemberId');
    }
    return { targetMemberId: access.memberId, isStaff };
  }
  if (reqId === access.memberId || isStaff) {
    return { targetMemberId: reqId, isStaff };
  }
  throw new GasAppError(CLUB_ERRORS.ERR_CLUB_SCOPE_FORBIDDEN, '僅本人或具名冊／媒體編輯權限之幹部可操作他人照片');
}

function assertSelfActiveIfNotStaff(member: ClubMemberRecord, isStaff: boolean): void {
  if (!isStaff && member.membershipStatus !== 'ACTIVE') {
    throw new GasAppError(CORE_ERRORS.ERR_CORE_AUTHZ_FORBIDDEN, '僅當前正式會員 (ACTIVE) 可管理個人照片');
  }
}

function trashDriveFileQuietly(fileId: string): void {
  try {
    DriveApp.getFileById(fileId).setTrashed(true);
  } catch {
    // 檔案已刪除或不存在時略過
  }
}

function findPhotoOwnerById(
  members: ClubMemberRecord[],
  memberIdOpt: string,
  photoId: string
): { member: ClubMemberRecord; meta: ClubMemberPhotoMeta } | null {
  const candidates = memberIdOpt ? members.filter((m) => m.memberId === memberIdOpt) : members;
  for (const m of candidates) {
    if (m.avatar && m.avatar.photoId === photoId) {
      return { member: m, meta: m.avatar };
    }
    const foundPoster = (m.posterPhotos || []).find((p) => p.photoId === photoId);
    if (foundPoster) {
      return { member: m, meta: foundPoster };
    }
  }
  return null;
}

/** 建立會員 Avatar 與海報大頭照宣告式 Actions（4 個） */
export function clubCreateMediaActions(): Record<string, CoreActionDefinition> {
  return {
    'club.media.uploadPhoto': {
      minRole: 'MEMBER',
      isWriteAction: true,
      handler: (ctx, payload): { memberId: string; photo: ClubMemberPhotoMeta; posterCount: number } => {
        if (ctx.readOnlyMode) {
          throw new GasAppError(CORE_ERRORS.ERR_CORE_READ_ONLY_MODE, '系統目前處於唯讀維護模式，已暫停上傳');
        }
        const kind = String(payload.kind || '').trim() as ClubPhotoKind;
        if (kind !== 'avatar' && kind !== 'poster') {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'kind 必須為 avatar 或 poster');
        }

        const { targetMemberId, isStaff } = resolveAuthorizedTargetMember(ctx, payload.targetMemberId);
        const loaded = clubLoadMembers(ctx);
        const doc = loaded.data;
        const member = doc.members.find((m) => m.memberId === targetMemberId);
        if (!member) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到會員 (${targetMemberId})`);
        }
        assertSelfActiveIfNotStaff(member, isStaff);

        const cleanBase64 = clubNormalizePhotoBase64(String(payload.dataBase64 || ''));
        const decodedBytes = Utilities.base64Decode(cleanBase64);
        const validated = clubValidatePhotoUploadBytes(
          kind,
          String(payload.mimeType || ''),
          decodedBytes,
          (member.posterPhotos || []).length
        );

        const actor = ctx.identity ? ctx.identity.email : 'member';
        const nowIso = new Date().toISOString();
        const photoId =
          kind === 'avatar' ? `ph-avatar-${Date.now()}` : `ph-${Date.now()}-${Utilities.getUuid().slice(0, 6)}`;
        const label = String(payload.label || (kind === 'avatar' ? '個人頭像' : '海報大頭照')).trim().slice(0, 30);

        const folder = resolveMemberMediaFolder(ctx.sitePath, targetMemberId);
        const storedDoc: ClubStoredMediaFileDoc = {
          photoId,
          memberId: targetMemberId,
          kind,
          mimeType: validated.mimeType,
          sizeBytes: validated.sizeBytes,
          dataBase64: cleanBase64,
          uploadedAt: nowIso,
          uploadedBy: actor,
        };
        const createdFile = folder.createFile(`${photoId}.media.json`, JSON.stringify(storedDoc), 'application/json');

        const meta: ClubMemberPhotoMeta = {
          photoId,
          fileId: createdFile.getId(),
          label,
          mimeType: validated.mimeType,
          sizeBytes: validated.sizeBytes,
          isDefault: kind === 'avatar' ? true : Boolean(payload.setAsDefault) || member.posterPhotos.length === 0,
          uploadedAt: nowIso,
          uploadedBy: actor,
        };

        const oldAvatarFileId = kind === 'avatar' && member.avatar ? member.avatar.fileId : null;
        if (kind === 'avatar') {
          member.avatar = meta;
        } else {
          member.posterPhotos = clubNormalizePosterDefaultFlag(
            [...(member.posterPhotos || []), meta],
            meta.isDefault ? meta.photoId : undefined
          );
        }

        member.updatedAt = nowIso;
        member.updatedBy = actor;
        doc.updatedAt = nowIso;

        try {
          clubWriteMembersSelfService(
            ctx,
            doc,
            payload.expectedLastUpdated !== undefined ? (payload.expectedLastUpdated as string | null) : loaded.lastUpdated,
            actor
          );
        } catch (err: unknown) {
          trashDriveFileQuietly(createdFile.getId());
          throw err;
        }

        if (oldAvatarFileId) {
          trashDriveFileQuietly(oldAvatarFileId);
        }

        baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
          action: 'CLUB_MEDIA_UPLOAD',
          actor,
          resourceKey: `media/members/${targetMemberId}/${photoId}`,
          kind,
          sizeBytes: validated.sizeBytes,
        });

        const finalMeta =
          kind === 'avatar' ? member.avatar! : member.posterPhotos.find((p) => p.photoId === photoId) || meta;
        return { memberId: targetMemberId, photo: finalMeta, posterCount: member.posterPhotos.length };
      },
    },

    'club.media.updatePhotoMeta': {
      minRole: 'MEMBER',
      isWriteAction: true,
      handler: (ctx, payload): { memberId: string; posterPhotos: ClubMemberPhotoMeta[] } => {
        if (ctx.readOnlyMode) {
          throw new GasAppError(CORE_ERRORS.ERR_CORE_READ_ONLY_MODE, '系統目前處於唯讀維護模式，已暫停寫入');
        }
        const photoId = String(payload.photoId || '').trim();
        if (!photoId) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'photoId 為必填');
        }

        const { targetMemberId, isStaff } = resolveAuthorizedTargetMember(ctx, payload.targetMemberId);
        const loaded = clubLoadMembers(ctx);
        const doc = loaded.data;
        const member = doc.members.find((m) => m.memberId === targetMemberId);
        if (!member) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到會員 (${targetMemberId})`);
        }
        assertSelfActiveIfNotStaff(member, isStaff);

        const photo = (member.posterPhotos || []).find((p) => p.photoId === photoId);
        if (!photo) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到海報照片 (${photoId})`);
        }

        if (payload.label !== undefined) {
          const nextLabel = String(payload.label || '').trim().slice(0, 30);
          if (!nextLabel) {
            throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '照片標籤不可為空');
          }
          photo.label = nextLabel;
        }
        if (Boolean(payload.setAsDefault)) {
          member.posterPhotos = clubNormalizePosterDefaultFlag(member.posterPhotos, photoId);
        }

        const actor = ctx.identity ? ctx.identity.email : 'member';
        const nowIso = new Date().toISOString();
        member.updatedAt = nowIso;
        member.updatedBy = actor;
        doc.updatedAt = nowIso;

        clubWriteMembersSelfService(ctx, doc, loaded.lastUpdated, actor);
        return { memberId: targetMemberId, posterPhotos: member.posterPhotos };
      },
    },

    'club.media.deletePhoto': {
      minRole: 'MEMBER',
      isWriteAction: true,
      handler: (ctx, payload): { memberId: string; deletedPhotoId: string; posterPhotos: ClubMemberPhotoMeta[] } => {
        if (ctx.readOnlyMode) {
          throw new GasAppError(CORE_ERRORS.ERR_CORE_READ_ONLY_MODE, '系統目前處於唯讀維護模式，已暫停寫入');
        }
        const kind = String(payload.kind || '').trim() as ClubPhotoKind;
        if (kind !== 'avatar' && kind !== 'poster') {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'kind 必須為 avatar 或 poster');
        }

        const { targetMemberId, isStaff } = resolveAuthorizedTargetMember(ctx, payload.targetMemberId);
        const loaded = clubLoadMembers(ctx);
        const doc = loaded.data;
        const member = doc.members.find((m) => m.memberId === targetMemberId);
        if (!member) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到會員 (${targetMemberId})`);
        }
        assertSelfActiveIfNotStaff(member, isStaff);

        let targetFileId = '';
        let deletedPhotoId = '';
        if (kind === 'avatar') {
          if (!member.avatar) {
            throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, '此會員目前無設定個人頭像');
          }
          targetFileId = member.avatar.fileId;
          deletedPhotoId = member.avatar.photoId;
          delete member.avatar;
        } else {
          const photoId = String(payload.photoId || '').trim();
          const idx = (member.posterPhotos || []).findIndex((p) => p.photoId === photoId);
          if (idx === -1) {
            throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到海報照片 (${photoId})`);
          }
          targetFileId = member.posterPhotos[idx].fileId;
          deletedPhotoId = photoId;
          member.posterPhotos = clubNormalizePosterDefaultFlag(
            member.posterPhotos.filter((p) => p.photoId !== photoId)
          );
        }

        const actor = ctx.identity ? ctx.identity.email : 'member';
        const nowIso = new Date().toISOString();
        member.updatedAt = nowIso;
        member.updatedBy = actor;
        doc.updatedAt = nowIso;

        clubWriteMembersSelfService(ctx, doc, loaded.lastUpdated, actor);
        trashDriveFileQuietly(targetFileId);

        baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
          action: 'CLUB_MEDIA_DELETE',
          actor,
          resourceKey: `media/members/${targetMemberId}/${deletedPhotoId}`,
          kind,
        });
        return { memberId: targetMemberId, deletedPhotoId, posterPhotos: member.posterPhotos };
      },
    },

    'club.media.getPhoto': {
      minRole: 'GUEST',
      isWriteAction: false,
      requiresActiveAccount: false,
      handler: (ctx, payload): { photoId: string; mimeType: string; label: string; dataBase64: string } => {
        if (ctx.role === 'GUEST') {
          const rl = baseConsumeRateLimit({
            orgType: CORE_DEFAULTS.ORG_NAMESPACE,
            tenantId: ctx.sitePath,
            scope: 'club_media_guest_get',
            actorKey: 'guest',
            window: 'hour',
            maxCount: CLUB_LIMITS.GUEST_PHOTO_RATE_LIMIT_PER_HOUR,
          });
          if (!rl.allowed) {
            throw new GasAppError(CORE_ERRORS.ERR_CORE_RATE_LIMIT, '公開照片讀取次數已達每小時上限，請稍後再試');
          }
        }

        const memberIdOpt = typeof payload.memberId === 'string' ? payload.memberId.trim().toUpperCase() : '';
        const photoId = String(payload.photoId || '').trim();
        if (!photoId) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'photoId 為必填');
        }

        const membersDoc = clubLoadMembers(ctx).data;
        const found = findPhotoOwnerById(membersDoc.members, memberIdOpt, photoId);
        if (!found) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到指定照片 (${photoId})`);
        }

        const { member, meta } = found;
        const access = clubResolveCallerAccess(ctx);
        const isOwnerOrStaff =
          access.memberId === member.memberId ||
          access.effectiveScopes.indexOf('roster.write') !== -1 ||
          access.effectiveScopes.indexOf('media.write') !== -1;

        if (!isOwnerOrStaff) {
          if (member.membershipStatus !== 'ACTIVE' || !member.allowPublicPhoto) {
            throw new GasAppError(CLUB_ERRORS.ERR_CLUB_MEDIA_FORBIDDEN, '此會員未授權公開檢視該照片');
          }
        }

        let stored: ClubStoredMediaFileDoc;
        try {
          const file = DriveApp.getFileById(meta.fileId);
          if (file.isTrashed()) {
            throw new Error('trashed');
          }
          stored = JSON.parse(file.getBlob().getDataAsString('UTF-8')) as ClubStoredMediaFileDoc;
        } catch {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `照片實體檔案遺失或已刪除 (${photoId})`);
        }

        return {
          photoId: meta.photoId,
          mimeType: stored.mimeType,
          label: meta.label,
          dataBase64: stored.dataBase64,
        };
      },
    },
  };
}
