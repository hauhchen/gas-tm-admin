/**
 * @layer app-actions
 * @responsibility Phase 2 會後來賓雙層加密追蹤 Actions（club.guest.list / upsert，共 2 個）
 * @sideEffects 讀寫加密區 _vault/club-guests-YYYY.enc.json，並僅同步去識別化人數／稱呼回例會主檔
 * @invariants 詳細聯絡與跟進備註嚴格隔離於 _vault/（僅 VPM / VPE / 會長 / OWNER 可存取），絕不外洩至 data/ 或 public/
 */

import {
  BASE_ERRORS,
  CORE_DEFAULTS,
  GasAppError,
  baseAppendAuditLog,
  baseCheckAndIncrementWriteCircuit,
  baseWriteJson,
  coreMarkBackupDirty,
  type CoreActionDefinition,
  type CoreLifecycleHooks,
} from 'gas-core';
import { CLUB_ERRORS, clubBuildGuestsYearFileName, clubBuildMeetingsYearFileName } from '../config';
import { clubRebuildMeetingProjections } from '../hooks/meeting-projections';
import type { ClubGuestVisitRecord } from '../types';
import { clubAssertAnyScope } from './helpers';
import {
  clubAssertValidYear,
  clubFindMeetingYearById,
  clubLoadGuestsYear,
  clubLoadMeetingsYear,
  clubWithScriptLock,
} from './meeting-helpers';

/** 建立加密會後來賓追蹤 Actions（2 個） */
export function clubCreateGuestActions(_hooks: CoreLifecycleHooks): Record<string, CoreActionDefinition> {
  return {
    'club.guest.list': {
      minRole: 'EDITOR',
      isWriteAction: false,
      handler: (ctx, payload) => {
        clubAssertAnyScope(ctx, ['guests.write', 'agenda.write']);
        const year =
          payload.year !== undefined ? clubAssertValidYear(payload.year) : clubAssertValidYear(new Date().getFullYear());
        const loaded = clubLoadGuestsYear(ctx, year);
        const meetingFilter = payload.meetingId ? String(payload.meetingId).trim() : '';
        const statusFilter = payload.followUpStatus ? String(payload.followUpStatus).toUpperCase() : '';

        let guests = loaded.data.guests.slice();
        if (meetingFilter) {
          guests = guests.filter((g) => g.meetingId === meetingFilter);
        }
        if (statusFilter) {
          guests = guests.filter((g) => g.followUpStatus === statusFilter);
        }

        return { year, guests, total: guests.length, lastUpdated: loaded.lastUpdated };
      },
    },

    'club.guest.upsert': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload): { guest: ClubGuestVisitRecord; syncedMeetingGuestCount: number } => {
        clubAssertAnyScope(ctx, ['guests.write', 'agenda.write']);
        const raw = payload.guest as Partial<ClubGuestVisitRecord> | undefined;
        const meetingId = String(raw?.meetingId || '').trim();
        const publicLabel = String(raw?.publicLabel || '').trim();
        if (!raw || !meetingId || !publicLabel) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'guest.meetingId 與 guest.publicLabel 為必填');
        }

        const year =
          payload.year !== undefined ? clubAssertValidYear(payload.year) : clubFindMeetingYearById(ctx, meetingId);
        const circuit = baseCheckAndIncrementWriteCircuit();
        if (!circuit.allowed) {
          throw new GasAppError(BASE_ERRORS.ERR_BASE_CIRCUIT_OPEN, '系統寫入頻率過高，已觸發寫入熔斷保護');
        }

        const actor = ctx.identity ? ctx.identity.email : 'vpm';
        const vaultFile = clubBuildGuestsYearFileName(year);

        const { nextGuest, syncedCount, shouldRebuildProjection } = clubWithScriptLock(() => {
          const loaded = clubLoadGuestsYear(ctx, year);
          const doc = loaded.data;
          const nowIso = new Date().toISOString();

          const guestId = raw.guestId
            ? String(raw.guestId).trim().toUpperCase()
            : `GST-${year}-${String(doc.guests.length + 1).padStart(3, '0')}`;
          const existingIdx = doc.guests.findIndex((g) => g.guestId === guestId);
          const existing = existingIdx >= 0 ? doc.guests[existingIdx] : null;

          const builtGuest: ClubGuestVisitRecord = {
            guestId,
            meetingId,
            publicLabel: publicLabel.slice(0, 40),
            ...(raw.fullName !== undefined
              ? { fullName: String(raw.fullName).trim().slice(0, 60) }
              : existing?.fullName
                ? { fullName: existing.fullName }
                : {}),
            ...(raw.contactInfo !== undefined
              ? { contactInfo: String(raw.contactInfo).trim().slice(0, 120) }
              : existing?.contactInfo
                ? { contactInfo: existing.contactInfo }
                : {}),
            ...(raw.source !== undefined
              ? { source: String(raw.source).trim().slice(0, 60) }
              : existing?.source
                ? { source: existing.source }
                : {}),
            followUpStatus: raw.followUpStatus || existing?.followUpStatus || 'NEW',
            ...(raw.convertedMemberId !== undefined
              ? { convertedMemberId: String(raw.convertedMemberId).trim().toUpperCase() }
              : existing?.convertedMemberId
                ? { convertedMemberId: existing.convertedMemberId }
                : {}),
            ...(raw.followUpNote !== undefined
              ? { followUpNote: String(raw.followUpNote).trim().slice(0, 300) }
              : existing?.followUpNote
                ? { followUpNote: existing.followUpNote }
                : {}),
            updatedAt: nowIso,
            updatedBy: actor,
          };

          if (existingIdx >= 0) {
            doc.guests[existingIdx] = builtGuest;
          } else {
            doc.guests.push(builtGuest);
          }
          doc.updatedAt = nowIso;

          const wRes = baseWriteJson(
            CORE_DEFAULTS.ORG_NAMESPACE,
            ctx.sitePath,
            '_vault',
            vaultFile,
            doc,
            loaded.lastUpdated,
            actor
          );
          if (!wRes.ok) {
            throw new GasAppError(wRes.code, wRes.message);
          }

          // 僅將去識別化人數與公開稱呼同步回例會主檔（嚴禁寫入 fullName / contactInfo / followUpNote）
          const meetingGuests = doc.guests.filter((g) => g.meetingId === meetingId);
          const publicLabels = meetingGuests.map((g) => g.publicLabel);
          const mLoaded = clubLoadMeetingsYear(ctx, year);
          const mTarget = mLoaded.data.meetings.find((m) => m.meetingId === meetingId);
          let synced = false;
          if (mTarget) {
            mTarget.postMeeting.guestCount = meetingGuests.length;
            mTarget.postMeeting.guestPublicLabels = publicLabels;
            mTarget.updatedAt = nowIso;
            mTarget.updatedBy = actor;
            mLoaded.data.updatedAt = nowIso;
            const mRes = baseWriteJson(
              CORE_DEFAULTS.ORG_NAMESPACE,
              ctx.sitePath,
              'data',
              clubBuildMeetingsYearFileName(year),
              mLoaded.data,
              mLoaded.lastUpdated,
              actor
            );
            if (!mRes.ok) {
              throw new GasAppError(mRes.code, mRes.message);
            }
            synced = true;
          }

          return {
            nextGuest: builtGuest,
            syncedCount: meetingGuests.length,
            shouldRebuildProjection: synced,
          };
        });

        coreMarkBackupDirty(ctx.sitePath);
        if (shouldRebuildProjection) {
          clubRebuildMeetingProjections(ctx);
        }

        baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
          action: 'CLUB_GUEST_UPSERT',
          actor,
          resourceKey: `_vault/${vaultFile}#${nextGuest.guestId}`,
          meetingId,
          followUpStatus: nextGuest.followUpStatus,
        });

        return { guest: nextGuest, syncedMeetingGuestCount: syncedCount };
      },
    },
  };
}
