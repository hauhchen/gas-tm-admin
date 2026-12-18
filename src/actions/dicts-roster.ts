/**
 * @layer app
 * @responsibility 演講會字典（場地／Pathways）與名冊（永久會員／在籍期別／年度幹部）宣告式 API Actions
 * @sideEffects 透過 gas-core coreMutateSsot 寫入 data/club-dicts.json 與 data/club-roster.json
 * @invariants 寫入必宣告 minRole 與 isWriteAction=true 並傳入 clubHooks 觸發防呆與投影
 */

import {
  GasAppError,
  coreMutateSsot,
  type CoreActionDefinition,
  type CoreLifecycleHooks,
  type CoreMutateResult,
} from 'gas-core';
import { CLUB_ERRORS, CLUB_FILES, clubBuildDefaultLayoutCatalog } from '../config';
import type {
  ClubAgendaLayoutTemplate,
  ClubMarkdownPageRecord,
  ClubMemberIndexRecord,
  ClubMembershipPeriodRecord,
  ClubOfficerTermRecord,
  ClubPathwayRecord,
  ClubPosterLayoutTemplate,
  ClubSpeechProjectRecord,
  ClubVenueRecord,
} from '../types';
import { clubLoadDicts, clubLoadPages, clubLoadRoster } from './helpers';

/** 建立字典、Markdown 網頁與名冊管理宣告式 Actions（9 個） */
export function clubCreateDictsRosterActions(hooks: CoreLifecycleHooks): Record<string, CoreActionDefinition> {
  return {
    'club.page.list': {
      minRole: 'EDITOR',
      isWriteAction: false,
      handler: (ctx) => clubLoadPages(ctx),
    },

    'club.page.upsert': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult => {
        const page = payload.page as Partial<ClubMarkdownPageRecord> | undefined;
        const slug = String(page?.slug || '').trim();
        const title = String(page?.title || '').trim();
        if (!page || !slug || !title) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'page.slug 與 page.title 為必填');
        }
        const loaded = clubLoadPages(ctx);
        const doc = loaded.data;
        const nowIso = new Date().toISOString();
        const existingIdx = doc.pages.findIndex((p) => p.slug === slug);
        const existing = existingIdx >= 0 ? doc.pages[existingIdx] : null;
        const nextPage: ClubMarkdownPageRecord = {
          slug,
          title,
          'title--en': String(page['title--en'] ?? existing?.['title--en'] ?? title).trim(),
          contentMd: String(page.contentMd ?? existing?.contentMd ?? ''),
          'contentMd--en': String(page['contentMd--en'] ?? existing?.['contentMd--en'] ?? page.contentMd ?? ''),
          updatedAt: nowIso,
          updatedBy: ctx.identity ? ctx.identity.email : 'editor',
        };
        if (existingIdx >= 0) {
          doc.pages[existingIdx] = nextPage;
        } else {
          doc.pages.push(nextPage);
        }
        doc.updatedAt = nowIso;

        return coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: CLUB_FILES.PAGES,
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

    'club.dict.get': {
      minRole: 'EDITOR',
      isWriteAction: false,
      handler: (ctx) => clubLoadDicts(ctx),
    },

    'club.layout.upsert': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult => {
        const kind = String(payload.kind || '').trim();
        const layout = payload.layout as Record<string, unknown> | undefined;
        const layoutId = String(layout?.layoutId || '').trim();
        const name = String(layout?.name || '').trim();
        if ((kind !== 'agenda' && kind !== 'poster') || !layout || !layoutId || !name) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
            'kind (agenda/poster)、layout.layoutId 與 layout.name 為必填'
          );
        }
        const loaded = clubLoadDicts(ctx);
        const doc = loaded.data;
        if (!doc.layouts) {
          doc.layouts = clubBuildDefaultLayoutCatalog();
        }
        if (kind === 'agenda') {
          const item = layout as unknown as ClubAgendaLayoutTemplate;
          const idx = doc.layouts.agendaLayouts.findIndex((x) => x.layoutId === layoutId);
          if (idx >= 0) doc.layouts.agendaLayouts[idx] = item;
          else doc.layouts.agendaLayouts.push(item);
        } else {
          const item = layout as unknown as ClubPosterLayoutTemplate;
          const idx = doc.layouts.posterLayouts.findIndex((x) => x.layoutId === layoutId);
          if (idx >= 0) doc.layouts.posterLayouts[idx] = item;
          else doc.layouts.posterLayouts.push(item);
        }
        doc.updatedAt = new Date().toISOString();

        return coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: CLUB_FILES.DICTS,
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

    'club.venue.upsert': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult => {
        const venue = payload.venue as ClubVenueRecord | undefined;
        if (!venue || !venue.venueId || !venue.name) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'venue.venueId 與 venue.name 為必填');
        }
        const loaded = clubLoadDicts(ctx);
        const doc = loaded.data;
        const idx = doc.venues.findIndex((v) => v.venueId === venue.venueId);
        if (idx >= 0) {
          doc.venues[idx] = venue;
        } else {
          doc.venues.push(venue);
        }
        doc.updatedAt = new Date().toISOString();

        return coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: CLUB_FILES.DICTS,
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

    'club.curriculum.upsert': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult => {
        const pathway = payload.pathway as ClubPathwayRecord | undefined;
        const project = payload.project as ClubSpeechProjectRecord | undefined;
        if (!pathway && !project) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '必須提供 pathway 或 project 欄位');
        }
        const loaded = clubLoadDicts(ctx);
        const doc = loaded.data;

        if (pathway && pathway.code) {
          const pIdx = doc.pathways.findIndex((p) => p.code === pathway.code);
          if (pIdx >= 0) {
            doc.pathways[pIdx] = pathway;
          } else {
            doc.pathways.push(pathway);
          }
        }
        if (project && project.level) {
          const prIdx = doc.projects.findIndex((pr) => pr.level === project.level);
          if (prIdx >= 0) {
            doc.projects[prIdx] = project;
          } else {
            doc.projects.push(project);
          }
        }
        doc.updatedAt = new Date().toISOString();

        return coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: CLUB_FILES.DICTS,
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

    'club.roster.get': {
      minRole: 'EDITOR',
      isWriteAction: false,
      handler: (ctx) => clubLoadRoster(ctx),
    },

    'club.member.upsert': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult => {
        const member = payload.member as ClubMemberIndexRecord | undefined;
        if (!member || !member.memberId || !member.displayName) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'member.memberId 與 member.displayName 為必填');
        }
        const loaded = clubLoadRoster(ctx);
        const doc = loaded.data;
        const idx = doc.membersIndex.findIndex((m) => m.memberId === member.memberId);
        if (idx >= 0) {
          doc.membersIndex[idx] = member;
        } else {
          doc.membersIndex.push(member);
        }
        doc.updatedAt = new Date().toISOString();

        return coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: CLUB_FILES.ROSTER,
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

    'club.membership.upsert': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult => {
        const period = payload.period as ClubMembershipPeriodRecord | undefined;
        if (!period || !period.period || !Array.isArray(period.entries)) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'period.period 與 entries 為必填');
        }
        const loaded = clubLoadRoster(ctx);
        const doc = loaded.data;
        const idx = doc.membershipPeriods.findIndex((p) => p.period === period.period);
        if (idx >= 0) {
          doc.membershipPeriods[idx] = period;
        } else {
          doc.membershipPeriods.push(period);
        }
        doc.updatedAt = new Date().toISOString();

        return coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: CLUB_FILES.ROSTER,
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

    'club.officer.upsert': {
      minRole: 'ADMIN',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult => {
        const term = payload.term as ClubOfficerTermRecord | undefined;
        if (!term || !term.termId || !Array.isArray(term.officers)) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'term.termId 與 officers 為必填');
        }
        const loaded = clubLoadRoster(ctx);
        const doc = loaded.data;
        const idx = doc.officerTerms.findIndex((t) => t.termId === term.termId);
        if (idx >= 0) {
          doc.officerTerms[idx] = term;
        } else {
          doc.officerTerms.push(term);
        }
        doc.updatedAt = new Date().toISOString();

        return coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: CLUB_FILES.ROSTER,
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
  };
}
