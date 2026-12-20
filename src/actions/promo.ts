/**
 * @layer app-actions
 * @responsibility Phase 2 活動精選照、外部相簿／影片連結、一鍵海報渲染與可插拔社群 API 發佈 Actions（club.promo.*，共 4 個）
 * @sideEffects 讀寫 Drive data/media/meetings/<meetingId>/、更新年度例會檔並經 UrlFetchApp 呼叫外部社群 API
 * @invariants 影片一律存 https:// 外部連結；正式社群發佈必帶 idempotencyKey 並經 onBeforeSocialPublish 脫敏守衛
 */

import {
  CORE_DEFAULTS,
  CORE_ERRORS,
  GasAppError,
  baseAppendAuditLog,
  baseBuildCacheKey,
  baseGetOrCreateSubfolder,
  baseGetTenantZoneFolder,
  baseLogWarn,
  coreMutateSsot,
  type CoreActionDefinition,
  type CoreLifecycleHooks,
} from 'gas-core';
import { CLUB_ERRORS, CLUB_LIMITS, clubBuildMeetingsYearFileName } from '../config';
import type {
  ClubMeetingExternalLink,
  ClubMeetingHooks,
  ClubMemberPhotoMeta,
  ClubSocialChannelType,
  ClubSocialPublishLogRecord,
  ClubStoredMediaFileDoc,
} from '../types';
import { clubCompileMeetingView } from '../utils/agenda-utils';
import { CLUB_ARTIFACT_RENDERERS } from '../utils/artifact-renderers';
import {
  clubDetectImageMimeFromSignedBytes,
  clubNormalizePhotoBase64,
  clubNormalizePosterDefaultFlag,
} from '../utils/media-utils';
import { CLUB_SOCIAL_PUBLISHERS, clubAssertSafeHttpsUrl } from '../utils/social-publishers';
import { clubAssertAnyScope, clubLoadMembers, clubLoadOfficers, clubLoadSettings } from './helpers';
import {
  clubFindMeetingYearById,
  clubLoadMeetingConfig,
  clubLoadMeetingsYear,
  clubLoadSocialChannels,
  clubLoadVenues,
} from './meeting-helpers';

function resolveMeetingMediaFolder(sitePath: string, meetingId: string): GoogleAppsScript.Drive.Folder {
  const dataFolder = baseGetTenantZoneFolder(CORE_DEFAULTS.ORG_NAMESPACE, sitePath, 'data');
  const mediaFolder = baseGetOrCreateSubfolder(
    dataFolder,
    'media',
    baseBuildCacheKey('CLUB', sitePath, 'dir', 'media')
  );
  const meetingsFolder = baseGetOrCreateSubfolder(
    mediaFolder,
    'meetings',
    baseBuildCacheKey('CLUB', sitePath, 'dir', 'media_meetings')
  );
  return baseGetOrCreateSubfolder(
    meetingsFolder,
    meetingId,
    baseBuildCacheKey('CLUB', sitePath, 'dir', `media_mtg_${meetingId}`)
  );
}

/** 建立活動媒體、海報渲染與社群發佈 Actions（4 個） */
export function clubCreatePromoActions(
  hooks: CoreLifecycleHooks,
  meetingHooks?: ClubMeetingHooks
): Record<string, CoreActionDefinition> {
  return {
    'club.promo.uploadMeetingPhoto': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload): { meetingId: string; photo: ClubMemberPhotoMeta; photoCount: number } => {
        clubAssertAnyScope(ctx, ['media.write', 'agenda.write']);
        const meetingId = String(payload.meetingId || '').trim();
        if (!meetingId) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'meetingId 為必填');
        }

        const year = clubFindMeetingYearById(ctx, meetingId);
        const yearFile = clubBuildMeetingsYearFileName(year);
        const loaded = clubLoadMeetingsYear(ctx, year);
        const meeting = loaded.data.meetings.find((m) => m.meetingId === meetingId);
        if (!meeting) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到例會 (${meetingId})`);
        }
        if ((meeting.media.photos || []).length >= CLUB_LIMITS.MEETING_PHOTO_MAX_COUNT) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_MEDIA_LIMIT_EXCEEDED,
            `單場活動照已達上限（最多 ${CLUB_LIMITS.MEETING_PHOTO_MAX_COUNT} 張）`
          );
        }

        const cleanBase64 = clubNormalizePhotoBase64(String(payload.dataBase64 || ''));
        const decodedBytes = Utilities.base64Decode(cleanBase64);
        const declaredMime = String(payload.mimeType || '').toLowerCase().trim();
        const detected = clubDetectImageMimeFromSignedBytes(decodedBytes);
        if (!detected || detected !== declaredMime) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_UNSAFE_MEDIA_TYPE,
            `不支援或魔術數字不符之活動照片格式 (${declaredMime})`
          );
        }
        if (decodedBytes.length > CLUB_LIMITS.MEETING_PHOTO_MAX_BYTES) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_MEDIA_TOO_LARGE,
            `活動照片超過單張容量上限 (${decodedBytes.length} > ${CLUB_LIMITS.MEETING_PHOTO_MAX_BYTES} bytes)`
          );
        }

        const actor = ctx.identity ? ctx.identity.email : 'vppr';
        const nowIso = new Date().toISOString();
        const photoId = `mph-${Date.now()}-${Utilities.getUuid().slice(0, 6)}`;
        const label = String(payload.label || '活動精選照').trim().slice(0, 30);

        const folder = resolveMeetingMediaFolder(ctx.sitePath, meetingId);
        const storedDoc: ClubStoredMediaFileDoc = {
          photoId,
          memberId: meetingId,
          kind: 'poster',
          mimeType: detected,
          sizeBytes: decodedBytes.length,
          dataBase64: cleanBase64,
          uploadedAt: nowIso,
          uploadedBy: actor,
        };
        const createdFile = folder.createFile(`${photoId}.media.json`, JSON.stringify(storedDoc), 'application/json');

        const meta: ClubMemberPhotoMeta = {
          photoId,
          fileId: createdFile.getId(),
          label,
          mimeType: detected,
          sizeBytes: decodedBytes.length,
          isDefault: Boolean(payload.setAsDefault) || meeting.media.photos.length === 0,
          uploadedAt: nowIso,
          uploadedBy: actor,
        };
        meeting.media.photos = clubNormalizePosterDefaultFlag(
          [...meeting.media.photos, meta],
          meta.isDefault ? meta.photoId : undefined
        );
        meeting.updatedAt = nowIso;
        meeting.updatedBy = actor;
        loaded.data.updatedAt = nowIso;

        try {
          coreMutateSsot(
            ctx,
            { zone: 'data', fileName: yearFile, payload: loaded.data, expectedLastUpdated: loaded.lastUpdated },
            hooks
          );
        } catch (err: unknown) {
          try {
            DriveApp.getFileById(createdFile.getId()).setTrashed(true);
          } catch {
            // 忽略清理例外
          }
          throw err;
        }

        return { meetingId, photo: meta, photoCount: meeting.media.photos.length };
      },
    },

    'club.promo.updateMediaLinks': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload): { meetingId: string; externalLinks: ClubMeetingExternalLink[] } => {
        clubAssertAnyScope(ctx, ['media.write', 'agenda.write']);
        const meetingId = String(payload.meetingId || '').trim();
        if (!meetingId || !Array.isArray(payload.externalLinks)) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'meetingId 與 externalLinks 陣列為必填');
        }

        const year = clubFindMeetingYearById(ctx, meetingId);
        const yearFile = clubBuildMeetingsYearFileName(year);
        const loaded = clubLoadMeetingsYear(ctx, year);
        const meeting = loaded.data.meetings.find((m) => m.meetingId === meetingId);
        if (!meeting) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到例會 (${meetingId})`);
        }

        const actor = ctx.identity ? ctx.identity.email : 'vppr';
        const nowIso = new Date().toISOString();
        const sanitized: ClubMeetingExternalLink[] = (payload.externalLinks as Array<Partial<ClubMeetingExternalLink>>).map(
          (lk, i) => {
            const kind = lk.kind === 'video' ? 'video' : 'album';
            const title = String(lk.title || (kind === 'video' ? '活動影片' : '活動相簿')).trim().slice(0, 80);
            const url = clubAssertSafeHttpsUrl(String(lk.url || ''), kind === 'video' ? '影片連結' : '相簿連結');
            return {
              linkId: String(lk.linkId || `lnk-${Date.now()}-${i}`),
              kind,
              title,
              url,
              ...(lk.speakerMemberId ? { speakerMemberId: String(lk.speakerMemberId).trim().toUpperCase() } : {}),
              publicVisible: lk.publicVisible !== false,
              addedAt: lk.addedAt || nowIso,
              addedBy: lk.addedBy || actor,
            };
          }
        );

        meeting.media.externalLinks = sanitized;
        meeting.updatedAt = nowIso;
        meeting.updatedBy = actor;
        loaded.data.updatedAt = nowIso;

        coreMutateSsot(
          ctx,
          { zone: 'data', fileName: yearFile, payload: loaded.data, expectedLastUpdated: loaded.lastUpdated },
          hooks
        );
        return { meetingId, externalLinks: sanitized };
      },
    },

    'club.promo.renderArtifacts': {
      minRole: 'MEMBER',
      isWriteAction: false,
      handler: (ctx, payload) => {
        const meetingId = String(payload.meetingId || '').trim();
        if (!meetingId) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'meetingId 為必填');
        }

        const year = clubFindMeetingYearById(ctx, meetingId);
        const meeting = clubLoadMeetingsYear(ctx, year).data.meetings.find((m) => m.meetingId === meetingId);
        if (!meeting) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到例會 (${meetingId})`);
        }

        const isStaff = ctx.role === 'EDITOR' || ctx.role === 'ADMIN' || ctx.role === 'OWNER';
        if (meeting.status === 'DRAFT' && !isStaff) {
          throw new GasAppError(CORE_ERRORS.ERR_CORE_AUTHZ_FORBIDDEN, '草稿例會僅限幹部預覽成品');
        }

        const lang = payload.lang === 'en' ? 'en' : 'zh-TW';
        const compiled = clubCompileMeetingView(
          meeting,
          clubLoadMeetingConfig(ctx).data,
          clubLoadVenues(ctx).data,
          clubLoadSettings(ctx).data,
          clubLoadMembers(ctx).data,
          clubLoadOfficers(ctx).data,
          'public',
          lang
        );

        return {
          meetingId,
          agendaMarkdown: CLUB_ARTIFACT_RENDERERS.markdown(compiled),
          agendaHtml: CLUB_ARTIFACT_RENDERERS['agenda-a4-html'](compiled),
          posterHtml: CLUB_ARTIFACT_RENDERERS['poster-4x5-html'](compiled),
          socialCopyText: CLUB_ARTIFACT_RENDERERS['social-copy'](compiled),
          speakerPhotoIds: compiled.speakerPhotoIds,
        };
      },
    },

    'club.promo.publishSocial': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload) => {
        clubAssertAnyScope(ctx, ['media.write']);
        const meetingId = String(payload.meetingId || '').trim();
        const channelType = String(payload.channelType || '').trim() as ClubSocialChannelType;
        const channelId = String(payload.channelId || '').trim();
        const rawText = String(payload.text || '').trim();
        const dryRun = Boolean(payload.dryRun);

        if (!meetingId || !channelId || !rawText || !CLUB_SOCIAL_PUBLISHERS[channelType]) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
            'meetingId、合法 channelType (line/facebook/webhook)、channelId 與 text 為必填'
          );
        }

        const channelsDoc = clubLoadSocialChannels(ctx);
        const channel = channelsDoc.channels.find(
          (c) => c.channelId === channelId && c.channelType === channelType && c.enabled
        );
        if (!channel) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_SOCIAL_CHANNEL_NOT_CONFIGURED,
            `找不到已啟用的社群通道 (${channelType}/${channelId})，請先於 _vault/club-social-channels.enc.json 設定`
          );
        }

        const initialPayload = {
          meetingId,
          channelType,
          channelId,
          text: rawText,
          ...(payload.imagePhotoId ? { imagePhotoId: String(payload.imagePhotoId).trim() } : {}),
        };
        const safePayload = meetingHooks?.onBeforeSocialPublish
          ? meetingHooks.onBeforeSocialPublish(ctx, initialPayload)
          : initialPayload;

        const strategy = CLUB_SOCIAL_PUBLISHERS[channelType];
        const reqSpec = strategy.buildRequest(channel, safePayload);

        if (dryRun) {
          return {
            dryRun: true,
            channelType,
            channelId,
            targetUrl: reqSpec.url,
            bodyPreview: reqSpec.bodyJson,
          };
        }

        // 發文前僅確認例會存在，實際寫入 publishLogs 時重讀最新 lastUpdated 以降低併發衝突窗
        const year = clubFindMeetingYearById(ctx, meetingId);
        const yearFile = clubBuildMeetingsYearFileName(year);
        const preCheck = clubLoadMeetingsYear(ctx, year);
        if (!preCheck.data.meetings.some((m) => m.meetingId === meetingId)) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到例會 (${meetingId})`);
        }

        const resp = UrlFetchApp.fetch(reqSpec.url, {
          method: 'post',
          contentType: 'application/json',
          headers: reqSpec.headers,
          payload: JSON.stringify(reqSpec.bodyJson),
          muteHttpExceptions: true,
        });
        const httpCode = resp.getResponseCode();
        const respText = resp.getContentText();
        const actor = ctx.identity ? ctx.identity.email : 'vppr';
        const nowIso = new Date().toISOString();

        const succeeded = httpCode >= 200 && httpCode < 300;
        const externalPostId = succeeded ? strategy.extractExternalPostId(respText) : undefined;
        const logRec: ClubSocialPublishLogRecord = {
          publishId: `pub-${Date.now()}-${Utilities.getUuid().slice(0, 6)}`,
          channelType,
          channelId,
          status: succeeded ? 'SUCCESS' : 'FAILED',
          ...(externalPostId ? { externalPostId } : {}),
          summary: safePayload.text.slice(0, 80),
          ...(succeeded ? {} : { errorMessage: `HTTP ${httpCode}: ${respText.slice(0, 200)}` }),
          publishedAt: nowIso,
          publishedBy: actor,
        };

        // 外部發文完成後重讀最新年檔寫入 publishLogs；若已發文成功但寫檔遇鎖衝突，絕不拋錯使冪等鍵失效重發
        let logPersisted = false;
        try {
          const fresh = clubLoadMeetingsYear(ctx, year);
          const freshMeeting = fresh.data.meetings.find((m) => m.meetingId === meetingId);
          if (freshMeeting) {
            freshMeeting.promotion.publishLogs.push(logRec);
            freshMeeting.updatedAt = nowIso;
            freshMeeting.updatedBy = actor;
            fresh.data.updatedAt = nowIso;
            coreMutateSsot(
              ctx,
              { zone: 'data', fileName: yearFile, payload: fresh.data, expectedLastUpdated: fresh.lastUpdated },
              hooks
            );
            logPersisted = true;
          }
        } catch (persistErr: unknown) {
          const errMsg = persistErr instanceof Error ? persistErr.message : String(persistErr);
          baseLogWarn('club.social.publish_log_persist_failed', {
            meetingId,
            channelType,
            channelId,
            externalPostId: externalPostId || null,
            succeeded,
            error: errMsg,
          });
        }

        baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
          action: 'CLUB_SOCIAL_PUBLISH',
          actor,
          resourceKey: `data/${yearFile}#${meetingId}`,
          channelType,
          channelId,
          status: logRec.status,
          logPersisted,
        });

        if (!succeeded) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_SOCIAL_PUBLISH_FAILED,
            `社群發佈失敗 (${channelType}/${channelId} HTTP ${httpCode})`
          );
        }

        return { dryRun: false, publishLog: logRec, logPersisted };
      },
    },
  };
}
