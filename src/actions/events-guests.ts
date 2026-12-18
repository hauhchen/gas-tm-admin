/**
 * @layer app
 * @responsibility 演講會公開總覽、例會議程、成品渲染、加密來賓追蹤與展示種子宣告式 API Actions
 * @sideEffects 透過 gas-core coreMutateSsot / coreReadSsot / baseReadJson 讀寫公開視圖、例會與加密來賓檔
 * @invariants 草稿例會必經 coreAssertMinRole('EDITOR') 保護；來賓檔案落於 _vault 僅 ADMIN 以上可存取
 */

import {
  CORE_DEFAULTS,
  GasAppError,
  baseReadJson,
  coreAssertMinRole,
  coreMutateSsot,
  coreReadSsot,
  type CoreActionDefinition,
  type CoreLifecycleHooks,
  type CoreMutateResult,
  type CoreRequestContext,
} from 'gas-core';
import { CLUB_ERRORS, CLUB_FILES, clubBuildDefaultLayoutCatalog, clubBuildDemoSeedBundle } from '../config';
import type {
  ClubEventRecord,
  ClubGuestRecord,
  ClubGuestsDoc,
  ClubMarkdownPageRecord,
  ClubMemberIndexRecord,
  ClubPublicEventView,
  ClubPublicEventsView,
  ClubPublicInfoView,
  ClubPublicPagesView,
  ClubRenderedArtifactsResult,
} from '../types';
import { clubBuildAgendaMarkdown } from '../utils/agenda-markdown';
import { clubBuildOfficerMemberMap, clubBuildPublicEventView } from '../utils/club-utils';
import { clubBuildAgendaHtml, clubBuildPromoHtml, clubBuildSocialPostText } from '../utils/html-renderers';
import { clubLoadDicts, clubLoadEvents, clubLoadRoster, clubReadSsotWithMeta } from './helpers';

/** 解析指定例會之脫敏議程視圖（優先讀取公開投影，草稿場次強制驗證 EDITOR 以上權限） */
function clubResolveEventAgenda(ctx: CoreRequestContext, payload: Record<string, unknown>): ClubPublicEventView {
  const eventId = String(payload.eventId || '').trim();
  if (!eventId) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'eventId 為必填');
  }

  const publicEvents = coreReadSsot<ClubPublicEventsView>(ctx, 'public', CLUB_FILES.PUBLIC_EVENTS);
  const matchedPub =
    publicEvents && Array.isArray(publicEvents.events)
      ? publicEvents.events.find((e) => e.eventId === eventId)
      : null;
  if (matchedPub) {
    return matchedPub;
  }

  coreAssertMinRole(ctx, 'EDITOR');
  const eventsDoc = clubLoadEvents(ctx).data;
  const targetEvent = eventsDoc.events.find((ev) => ev.eventId === eventId);
  if (!targetEvent) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到指定例會 (${eventId})`);
  }

  const dicts = clubLoadDicts(ctx).data;
  const roster = clubLoadRoster(ctx).data;
  const memberById: Record<string, ClubMemberIndexRecord> = {};
  (roster.membersIndex || []).forEach((m) => {
    memberById[m.memberId] = m;
  });

  return clubBuildPublicEventView(targetEvent, dicts, memberById, {}, clubBuildOfficerMemberMap(roster));
}

/** 建立公開總覽、例會、來賓與展示種子宣告式 Actions（8 個） */
export function clubCreateEventsGuestsActions(hooks: CoreLifecycleHooks): Record<string, CoreActionDefinition> {
  return {
    'club.public.overview': {
      minRole: 'GUEST',
      isWriteAction: false,
      allowGet: true,
      handler: (
        ctx
      ): { info: ClubPublicInfoView | null; events: ClubPublicEventView[]; pages: ClubMarkdownPageRecord[] } => {
        const info = coreReadSsot<ClubPublicInfoView>(ctx, 'public', CLUB_FILES.PUBLIC_INFO);
        const eventsView = coreReadSsot<ClubPublicEventsView>(ctx, 'public', CLUB_FILES.PUBLIC_EVENTS);
        const pagesView = coreReadSsot<ClubPublicPagesView>(ctx, 'public', CLUB_FILES.PUBLIC_PAGES);
        return {
          info,
          events: eventsView && Array.isArray(eventsView.events) ? eventsView.events : [],
          pages: pagesView && Array.isArray(pagesView.pages) ? pagesView.pages : [],
        };
      },
    },

    'club.event.list': {
      minRole: 'EDITOR',
      isWriteAction: false,
      handler: (ctx) => clubLoadEvents(ctx),
    },

    'club.event.upsert': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult => {
        const event = payload.event as ClubEventRecord | undefined;
        if (!event || !event.eventId || !event.title || !event.date || !event.startTime) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'eventId、title、date、startTime 為必填');
        }
        const loaded = clubLoadEvents(ctx);
        const doc = loaded.data;
        const nextEvent: ClubEventRecord = {
          ...event,
          type: event.type || 'meeting',
          status: event.status || 'draft',
          blocks: Array.isArray(event.blocks) ? event.blocks : [],
          updatedAt: new Date().toISOString(),
        };

        const idx = doc.events.findIndex((ev) => ev.eventId === nextEvent.eventId);
        if (idx >= 0) {
          doc.events[idx] = nextEvent;
        } else {
          doc.events.push(nextEvent);
        }
        doc.updatedAt = new Date().toISOString();

        return coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: CLUB_FILES.EVENTS,
            payload: doc,
            expectedLastUpdated:
              payload.expectedLastUpdated !== undefined
                ? (payload.expectedLastUpdated as string | null)
                : loaded.lastUpdated,
          },
          hooks
        );
      },
    },

    'club.event.getAgenda': {
      minRole: 'GUEST',
      isWriteAction: false,
      allowGet: true,
      handler: (ctx, payload): ClubPublicEventView => clubResolveEventAgenda(ctx, payload),
    },

    'club.event.renderArtifacts': {
      minRole: 'GUEST',
      isWriteAction: false,
      allowGet: true,
      handler: (ctx, payload): ClubRenderedArtifactsResult => {
        const view = clubResolveEventAgenda(ctx, payload);
        const rawPubInfo = baseReadJson<ClubPublicInfoView>(
          CORE_DEFAULTS.ORG_NAMESPACE,
          ctx.sitePath,
          'public',
          CLUB_FILES.PUBLIC_INFO
        );
        const profile =
          rawPubInfo.ok && rawPubInfo.data && rawPubInfo.data.profile
            ? rawPubInfo.data.profile
            : clubBuildDemoSeedBundle().dicts.profile;
        const catalog =
          rawPubInfo.ok && rawPubInfo.data && rawPubInfo.data.layouts
            ? rawPubInfo.data.layouts
            : clubBuildDefaultLayoutCatalog();

        const reqAgendaId = String(payload.agendaLayoutId || view.agendaLayoutId || '').trim();
        const reqPosterId = String(payload.posterLayoutId || view.posterLayoutId || '').trim();
        const agendaLayout =
          catalog.agendaLayouts.find((l) => l.layoutId === reqAgendaId) || catalog.agendaLayouts[0];
        const posterLayout =
          catalog.posterLayouts.find((l) => l.layoutId === reqPosterId) || catalog.posterLayouts[0];

        return {
          eventId: view.eventId,
          agendaMarkdown: clubBuildAgendaMarkdown(view, profile, agendaLayout),
          agendaHtml: clubBuildAgendaHtml(view, profile, agendaLayout),
          promoHtml: clubBuildPromoHtml(view, profile, posterLayout),
          socialPostText: clubBuildSocialPostText(view, profile),
        };
      },
    },

    'club.guest.list': {
      minRole: 'ADMIN',
      isWriteAction: false,
      handler: (ctx, payload): { guests: ClubGuestRecord[]; lastUpdated: string | null } => {
        const loaded = clubReadSsotWithMeta<ClubGuestsDoc>(ctx, '_vault', CLUB_FILES.GUESTS, {
          guests: [],
          updatedAt: new Date().toISOString(),
        });
        const filterEventId = String(payload.eventId || '').trim();
        const list = filterEventId
          ? loaded.data.guests.filter((g) => g.eventId === filterEventId)
          : loaded.data.guests;
        return { guests: list, lastUpdated: loaded.lastUpdated };
      },
    },

    'club.guest.upsert': {
      minRole: 'ADMIN',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult => {
        const guest = payload.guest as ClubGuestRecord | undefined;
        if (!guest || !guest.guestId || !guest.eventId || !guest.publicName) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'guestId、eventId 與 publicName 為必填');
        }
        const loaded = clubReadSsotWithMeta<ClubGuestsDoc>(ctx, '_vault', CLUB_FILES.GUESTS, {
          guests: [],
          updatedAt: new Date().toISOString(),
        });
        const doc = loaded.data;
        const nextGuest: ClubGuestRecord = {
          ...guest,
          updatedAt: new Date().toISOString(),
        };

        const idx = doc.guests.findIndex((g) => g.eventId === nextGuest.eventId && g.guestId === nextGuest.guestId);
        if (idx >= 0) {
          doc.guests[idx] = nextGuest;
        } else {
          doc.guests.push(nextGuest);
        }
        doc.updatedAt = new Date().toISOString();

        return coreMutateSsot(
          ctx,
          {
            zone: '_vault',
            fileName: CLUB_FILES.GUESTS,
            payload: doc,
            expectedLastUpdated:
              payload.expectedLastUpdated !== undefined
                ? (payload.expectedLastUpdated as string | null)
                : loaded.lastUpdated,
          },
          hooks
        );
      },
    },

    'club.demo.seed': {
      minRole: 'ADMIN',
      isWriteAction: true,
      handler: (
        ctx
      ): {
        seeded: boolean;
        venueCount: number;
        pageCount: number;
        memberCount: number;
        eventCount: number;
        guestCount: number;
      } => {
        const bundle = clubBuildDemoSeedBundle();
        coreMutateSsot(ctx, { zone: 'data', fileName: CLUB_FILES.DICTS, payload: bundle.dicts, skipLockCheck: true }, hooks);
        coreMutateSsot(ctx, { zone: 'data', fileName: CLUB_FILES.PAGES, payload: bundle.pages, skipLockCheck: true }, hooks);
        coreMutateSsot(ctx, { zone: 'data', fileName: CLUB_FILES.ROSTER, payload: bundle.roster, skipLockCheck: true }, hooks);
        coreMutateSsot(ctx, { zone: 'data', fileName: CLUB_FILES.EVENTS, payload: bundle.events, skipLockCheck: true }, hooks);
        coreMutateSsot(ctx, { zone: '_vault', fileName: CLUB_FILES.GUESTS, payload: bundle.guests, skipLockCheck: true }, hooks);

        return {
          seeded: true,
          venueCount: bundle.dicts.venues.length,
          pageCount: bundle.pages.pages.length,
          memberCount: bundle.roster.membersIndex.length,
          eventCount: bundle.events.events.length,
          guestCount: bundle.guests.guests.length,
        };
      },
    },
  };
}
