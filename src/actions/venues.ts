/**
 * @layer app-actions
 * @responsibility 獨立租用場地清單管理 Actions（club.venue.list / upsert / setDefault，共 3 個）
 * @sideEffects 透過 coreMutateSsot 讀寫 data/club-venues.json 並觸發公開資訊與例會視圖投影重建
 * @invariants 任一當屆幹部 (EDITOR+) 皆可維護場地；切換常駐預設場地限 VPE / 會長 / OWNER；rentalInfo 僅幹部可見
 */

import {
  GasAppError,
  coreMutateSsot,
  type CoreActionDefinition,
  type CoreLifecycleHooks,
  type CoreMutateResult,
} from 'gas-core';
import { CLUB_ERRORS, CLUB_FILES } from '../config';
import type { ClubVenueRecord, ClubVenueRentalInfo, ClubVenueStatus, ClubVenueType, ClubVenuesDoc } from '../types';
import { clubAssertAnyScope } from './helpers';
import { clubLoadVenues } from './meeting-helpers';

function generateNextVenueId(venues: ClubVenueRecord[]): string {
  let maxNum = 0;
  for (const v of venues) {
    const m = v.venueId.match(/^LOC-(\d+)$/i);
    if (m) {
      const n = Number(m[1]);
      if (n > maxNum) maxNum = n;
    }
  }
  return `LOC-${String(maxNum + 1).padStart(2, '0')}`;
}

function redactVenueForMember(v: ClubVenueRecord): ClubVenueRecord {
  const { rentalInfo: _r, createdBy: _cb, updatedBy: _ub, ...safe } = v;
  return safe;
}

function sanitizeRentalInfo(
  raw: Partial<ClubVenueRentalInfo> | null | undefined,
  existing?: ClubVenueRentalInfo
): ClubVenueRentalInfo | undefined {
  if (raw === null) {
    return undefined;
  }
  if (raw === undefined) {
    return existing;
  }
  const merged: ClubVenueRentalInfo = {
    ...(raw.feeSummary !== undefined
      ? String(raw.feeSummary).trim()
        ? { feeSummary: String(raw.feeSummary).trim().slice(0, 120) }
        : {}
      : existing?.feeSummary
        ? { feeSummary: existing.feeSummary }
        : {}),
    ...(raw.contactName !== undefined
      ? String(raw.contactName).trim()
        ? { contactName: String(raw.contactName).trim().slice(0, 60) }
        : {}
      : existing?.contactName
        ? { contactName: existing.contactName }
        : {}),
    ...(raw.contactInfo !== undefined
      ? String(raw.contactInfo).trim()
        ? { contactInfo: String(raw.contactInfo).trim().slice(0, 160) }
        : {}
      : existing?.contactInfo
        ? { contactInfo: existing.contactInfo }
        : {}),
    ...(raw.bookingUrl !== undefined
      ? String(raw.bookingUrl).trim()
        ? { bookingUrl: String(raw.bookingUrl).trim().slice(0, 300) }
        : {}
      : existing?.bookingUrl
        ? { bookingUrl: existing.bookingUrl }
        : {}),
    ...(raw.accessNotes !== undefined
      ? String(raw.accessNotes).trim()
        ? { accessNotes: String(raw.accessNotes).trim().slice(0, 500) }
        : {}
      : existing?.accessNotes
        ? { accessNotes: existing.accessNotes }
        : {}),
  };
  return Object.keys(merged).length > 0 ? merged : undefined;
}

/** 建立租用場地清單管理 Actions（3 個） */
export function clubCreateVenueActions(hooks: CoreLifecycleHooks): Record<string, CoreActionDefinition> {
  return {
    'club.venue.list': {
      minRole: 'MEMBER',
      isWriteAction: false,
      handler: (ctx, payload) => {
        const isStaff = ctx.role === 'EDITOR' || ctx.role === 'ADMIN' || ctx.role === 'OWNER';
        const loaded = clubLoadVenues(ctx);
        const statusFilter = payload.status ? String(payload.status).toUpperCase() : '';
        const includeArchived = Boolean(payload.includeArchived);

        let list = loaded.data.venues.slice();
        if (statusFilter) {
          list = list.filter((v) => v.status === statusFilter);
        } else if (!includeArchived) {
          list = list.filter((v) => v.status !== 'ARCHIVED');
        }

        const venues = isStaff ? list : list.map(redactVenueForMember);
        return {
          venues,
          defaultVenueId: loaded.data.defaultVenueId || null,
          total: venues.length,
          lastUpdated: loaded.lastUpdated,
        };
      },
    },

    'club.venue.upsert': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult & { venue: ClubVenueRecord; defaultVenueId: string | null } => {
        const raw = payload.venue as Partial<ClubVenueRecord> | undefined;
        if (!raw || typeof raw !== 'object') {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'venue 物件為必填');
        }

        const loaded = clubLoadVenues(ctx);
        const doc: ClubVenuesDoc = {
          ...(loaded.data.defaultVenueId ? { defaultVenueId: loaded.data.defaultVenueId } : {}),
          venues: loaded.data.venues.map((v) => ({ ...v })),
          updatedAt: loaded.data.updatedAt,
          ...(loaded.data.updatedBy ? { updatedBy: loaded.data.updatedBy } : {}),
        };

        const actor = ctx.identity ? ctx.identity.email : 'officer';
        const nowIso = new Date().toISOString();
        const venueId = raw.venueId ? String(raw.venueId).trim() : generateNextVenueId(doc.venues);
        const existingIdx = doc.venues.findIndex((v) => v.venueId === venueId);
        const existing = existingIdx >= 0 ? doc.venues[existingIdx] : null;

        const name = raw.name !== undefined ? String(raw.name).trim() : existing?.name || '';
        if (!name) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'venue.name（場地名稱）為必填');
        }

        const venueType = (raw.venueType || existing?.venueType || 'PHYSICAL') as ClubVenueType;
        const status = (raw.status || existing?.status || 'ACTIVE') as ClubVenueStatus;
        const rentalInfo = sanitizeRentalInfo(
          raw.rentalInfo as Partial<ClubVenueRentalInfo> | null | undefined,
          existing?.rentalInfo
        );

        const nextVenue: ClubVenueRecord = {
          venueId,
          name: name.slice(0, 80),
          ...(raw['name--en'] !== undefined
            ? String(raw['name--en']).trim()
              ? { 'name--en': String(raw['name--en']).trim().slice(0, 120) }
              : {}
            : existing?.['name--en']
              ? { 'name--en': existing['name--en'] }
              : {}),
          venueType,
          status,
          ...(raw.address !== undefined
            ? String(raw.address).trim()
              ? { address: String(raw.address).trim().slice(0, 160) }
              : {}
            : existing?.address
              ? { address: existing.address }
              : {}),
          ...(raw['address--en'] !== undefined
            ? String(raw['address--en']).trim()
              ? { 'address--en': String(raw['address--en']).trim().slice(0, 200) }
              : {}
            : existing?.['address--en']
              ? { 'address--en': existing['address--en'] }
              : {}),
          ...(raw.roomInfo !== undefined
            ? String(raw.roomInfo).trim()
              ? { roomInfo: String(raw.roomInfo).trim().slice(0, 60) }
              : {}
            : existing?.roomInfo
              ? { roomInfo: existing.roomInfo }
              : {}),
          ...(raw.mapUrl !== undefined
            ? String(raw.mapUrl).trim()
              ? { mapUrl: String(raw.mapUrl).trim().slice(0, 300) }
              : {}
            : existing?.mapUrl
              ? { mapUrl: existing.mapUrl }
              : {}),
          ...(raw.transportHint !== undefined
            ? String(raw.transportHint).trim()
              ? { transportHint: String(raw.transportHint).trim().slice(0, 200) }
              : {}
            : existing?.transportHint
              ? { transportHint: existing.transportHint }
              : {}),
          ...(raw.capacity !== undefined
            ? raw.capacity !== null && String(raw.capacity).trim() !== ''
              ? { capacity: Number(raw.capacity) }
              : {}
            : existing?.capacity !== undefined
              ? { capacity: existing.capacity }
              : {}),
          ...(raw.equipment !== undefined
            ? String(raw.equipment).trim()
              ? { equipment: String(raw.equipment).trim().slice(0, 200) }
              : {}
            : existing?.equipment
              ? { equipment: existing.equipment }
              : {}),
          ...(raw.onlineMeetingUrl !== undefined
            ? String(raw.onlineMeetingUrl).trim()
              ? { onlineMeetingUrl: String(raw.onlineMeetingUrl).trim().slice(0, 300) }
              : {}
            : existing?.onlineMeetingUrl
              ? { onlineMeetingUrl: existing.onlineMeetingUrl }
              : {}),
          onlineUrlMemberOnly:
            raw.onlineUrlMemberOnly !== undefined
              ? Boolean(raw.onlineUrlMemberOnly)
              : existing?.onlineUrlMemberOnly ?? true,
          ...(rentalInfo ? { rentalInfo } : {}),
          createdAt: existing?.createdAt || nowIso,
          createdBy: existing?.createdBy || actor,
          updatedAt: nowIso,
          updatedBy: actor,
        };

        if (existingIdx >= 0) {
          doc.venues[existingIdx] = nextVenue;
        } else {
          doc.venues.push(nextVenue);
        }
        if (!doc.defaultVenueId && nextVenue.status !== 'ARCHIVED') {
          doc.defaultVenueId = nextVenue.venueId;
        }
        doc.updatedAt = nowIso;
        doc.updatedBy = actor;

        const result = coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: CLUB_FILES.VENUES,
            payload: doc,
            expectedLastUpdated:
              payload.expectedLastUpdated !== undefined
                ? (payload.expectedLastUpdated as string | null)
                : loaded.lastUpdated,
          },
          hooks
        );

        return { ...result, venue: nextVenue, defaultVenueId: doc.defaultVenueId || null };
      },
    },

    'club.venue.setDefault': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult & { defaultVenueId: string } => {
        // 僅 VPE (agenda.write) / 會長 (ADMIN) / OWNER 可切換分會常駐預設場地
        clubAssertAnyScope(ctx, ['agenda.write']);
        const venueId = String(payload.venueId || '').trim();
        if (!venueId) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'venueId 為必填');
        }

        const loaded = clubLoadVenues(ctx);
        const doc: ClubVenuesDoc = {
          defaultVenueId: venueId,
          venues: loaded.data.venues.map((v) => ({ ...v })),
          updatedAt: new Date().toISOString(),
          updatedBy: ctx.identity ? ctx.identity.email : 'vpe',
        };

        const result = coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: CLUB_FILES.VENUES,
            payload: doc,
            expectedLastUpdated:
              payload.expectedLastUpdated !== undefined
                ? (payload.expectedLastUpdated as string | null)
                : loaded.lastUpdated,
          },
          hooks
        );

        return { ...result, defaultVenueId: venueId };
      },
    },
  };
}
