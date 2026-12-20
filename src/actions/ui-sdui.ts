/**
 * @layer app-actions
 * @responsibility admin-web SDUI 3-Endpoint 橋接 Actions（app.bootstrap / page.load / batch.commit），統一串接 48 個 club.* 真實領域 Actions
 * @sideEffects 委派既有 club.* Actions 讀寫 Drive SSOT；零直接 DriveApp 存取
 * @invariants 嚴格遵守角色與幹部區塊權限；batch.commit 單批上限 20 筆並逐筆回報結果；一般會員絕不越權存取 _vault 明細
 */

import {
  CORE_DEFAULTS,
  CORE_ERRORS,
  CORE_ROLE_LEVELS,
  GasAppError,
  baseReadJson,
  type CoreActionDefinition,
  type CoreRequestContext,
  type CoreUserRole,
} from 'gas-core';
import { CLUB_ERRORS, CLUB_FILES } from '../config';
import type { ClubAssetsDoc } from '../types';
import { clubComputeAssetSummary } from '../utils/asset-utils';
import { clubLoadFinanceConfig, clubLoadFinanceTermsIndex } from './finance-helpers';
import { clubLoadMembers, clubLoadOfficers, clubLoadSettings, clubResolveCallerAccess } from './helpers';
import { clubLoadMeetingConfig, clubLoadMeetingsIndex, clubLoadVenues } from './meeting-helpers';
import { CLUB_UI_MENU, CLUB_UI_PAGE_SCHEMAS } from './ui-schemas';

const MAX_BATCH_COMMIT_ITEMS = 20;

function hasMinRole(actual: CoreUserRole, required: CoreUserRole): boolean {
  return CORE_ROLE_LEVELS[actual] >= CORE_ROLE_LEVELS[required];
}

function buildDictionaries(ctx: CoreRequestContext): Record<string, Array<{ value: string; label: string }>> {
  const venues = clubLoadVenues(ctx).data.venues.filter((v) => v.status !== 'ARCHIVED');
  const meetings = clubLoadMeetingsIndex(ctx).data.entries.slice(0, 30);
  const meetingCfg = clubLoadMeetingConfig(ctx).data;
  const dicts: Record<string, Array<{ value: string; label: string }>> = {
    venues: venues.map((v) => ({ value: v.venueId, label: `${v.name} (${v.venueId})` })),
    meetings: meetings.map((m) => ({ value: m.meetingId, label: `${m.date} ${m.meetingNo || ''} ${m.theme}`.trim() })),
    templates: meetingCfg.agendaTemplates.map((t) => ({ value: t.templateId, label: `${t.name} (${t.meetingType})` })),
  };

  if (hasMinRole(ctx.role, 'EDITOR')) {
    const finCfg = clubLoadFinanceConfig(ctx).data;
    dicts.financeAccounts = finCfg.accounts.map((a) => ({ value: a.accountId, label: a.name }));
    dicts.financeCategories = finCfg.categories.map((c) => ({ value: c.categoryId, label: `${c.label} (${c.flow})` }));
  }
  return dicts;
}

/** 建立 admin-web SDUI 3-Endpoint 橋接 Actions（app.bootstrap / page.load / batch.commit） */
export function clubCreateUiSduiActions(
  domainActions: Record<string, CoreActionDefinition>
): Record<string, CoreActionDefinition> {
  return {
    'app.bootstrap': {
      minRole: 'GUEST',
      isWriteAction: false,
      requiresActiveAccount: false,
      handler: (ctx) => {
        const settings = clubLoadSettings(ctx).data;
        const membersDoc = clubLoadMembers(ctx).data;
        const meetingsIdx = clubLoadMeetingsIndex(ctx).data;
        const venuesDoc = clubLoadVenues(ctx).data;
        const assetsRes = baseReadJson<ClubAssetsDoc>(
          CORE_DEFAULTS.ORG_NAMESPACE,
          ctx.sitePath,
          'data',
          CLUB_FILES.ASSETS
        );
        const assetsSummary = clubComputeAssetSummary(
          assetsRes.ok && assetsRes.data ? assetsRes.data : { assets: [], updatedAt: '' },
          membersDoc
        );
        const callerAccess = hasMinRole(ctx.role, 'MEMBER')
          ? clubResolveCallerAccess(ctx)
          : { memberId: null, currentOfficerRoles: [], effectiveScopes: [] };

        const activeMemberCount = membersDoc.members.filter((m) => m.membershipStatus === 'ACTIVE').length;
        const publishedMeetingCount = meetingsIdx.entries.filter(
          (e) => e.status === 'PUBLISHED' || e.status === 'COMPLETED'
        ).length;
        const activeVenueCount = venuesDoc.venues.filter((v) => v.status !== 'ARCHIVED').length;

        const finTerms = hasMinRole(ctx.role, 'EDITOR') ? clubLoadFinanceTermsIndex(ctx).data.terms : [];
        const latestTerm = finTerms.find((t) => t.status === 'OPEN') || finTerms[0];

        return {
          auth: {
            authenticated: Boolean(ctx.identity?.email),
            email: ctx.identity?.email || null,
            name:
              (callerAccess.memberId
                ? membersDoc.members.find((m) => m.memberId === callerAccess.memberId)?.nickname
                : undefined) ||
              ctx.identity?.email ||
              '訪客',
            externalRef: callerAccess.memberId,
            role: ctx.role,
            accountStatus: ctx.accountStatus,
            deviceBound: Boolean(ctx.identity),
            sitePath: ctx.sitePath,
            lang: ctx.lang,
          },
          manifest: {
            brandTitle: `${settings.clubName} (${settings.clubCode})`,
            brandSubtitle:
              callerAccess.currentOfficerRoles.length > 0
                ? `當屆幹部：${callerAccess.currentOfficerRoles.join(' / ').toUpperCase()}`
                : 'Toastmasters 管理後台',
            defaultLayout: 'sidebar',
            defaultTheme: 'light',
            themes: ['light', 'dark'],
            menu: CLUB_UI_MENU.filter((m) => hasMinRole(ctx.role, m.minRole)),
            widgets: [
              {
                id: 'w-meetings',
                title: '已發佈／歷史例會',
                minRole: 'MEMBER',
                value: `${publishedMeetingCount} 場`,
                description: '三層議程編譯、海報渲染與社群推廣',
                targetPageId: 'club.meetings',
              },
              {
                id: 'w-members',
                title: '在籍正式會員',
                minRole: 'EDITOR',
                value: `${activeMemberCount} 位`,
                description: '4/10 月會籍結算與 Google 帳號綁定',
                targetPageId: 'club.members',
              },
              {
                id: 'w-venues',
                title: '可用租用場地',
                minRole: 'MEMBER',
                value: `${activeVenueCount} 處`,
                description: `常駐預設：${venuesDoc.defaultVenueId || '未指定'}`,
                targetPageId: 'club.venues',
              },
              {
                id: 'w-assets',
                title: '現役分會設備',
                minRole: 'MEMBER',
                value: `${assetsSummary.totalActiveCount} 件`,
                description: `自有 ${assetsSummary.clubOwnedActiveCount}｜借用 ${assetsSummary.loanedActiveCount}｜例會必帶 ${assetsSummary.regularMeetingKitCount}`,
                targetPageId: 'club.assets',
              },
              {
                id: 'w-finance',
                title: latestTerm ? `當期結餘 (${latestTerm.termId})` : '財務帳本',
                minRole: 'EDITOR',
                value: latestTerm ? `TWD ${latestTerm.totalClosingBalance.toLocaleString('en-US')}` : '尚未入帳',
                description: '加密帳本、多維度 Tag 統計與彈性交接結算',
                targetPageId: 'club.finance',
              },
            ],
          },
          dictionaries: buildDictionaries(ctx),
          readOnlyMode: ctx.readOnlyMode,
        };
      },
    },

    'page.load': {
      minRole: 'MEMBER',
      isWriteAction: false,
      handler: (ctx, payload, auth) => {
        const pageId = String(payload.pageId || '').trim();
        const schema = CLUB_UI_PAGE_SCHEMAS[pageId];
        if (!schema) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到頁面規格 (${pageId})`);
        }
        if (!hasMinRole(ctx.role, schema.minRole)) {
          throw new GasAppError(CORE_ERRORS.ERR_CORE_AUTHZ_FORBIDDEN, `權限不足，無法載入頁面 (${pageId})`);
        }

        const version = new Date().toISOString();
        const dictionaries = buildDictionaries(ctx);
        let rows: Record<string, unknown>[] = [];

        if (pageId === 'club.members') {
          const data = domainActions['club.member.list'].handler(ctx, {}, auth) as {
            members: Record<string, unknown>[];
          };
          rows = data.members;
        } else if (pageId === 'club.venues') {
          const data = domainActions['club.venue.list'].handler(ctx, { includeArchived: true }, auth) as {
            venues: Record<string, unknown>[];
          };
          rows = data.venues;
        } else if (pageId === 'club.guests') {
          const year = Number((payload.params as Record<string, string> | undefined)?.year || new Date().getFullYear());
          const data = domainActions['club.guest.list'].handler(ctx, { year }, auth) as {
            guests: Record<string, unknown>[];
          };
          rows = data.guests;
        } else if (pageId === 'club.meetings') {
          const data = domainActions['club.meeting.list'].handler(ctx, {}, auth) as {
            entries: Record<string, unknown>[];
          };
          rows = data.entries;
        } else if (pageId === 'club.assets') {
          const data = domainActions['club.asset.list'].handler(ctx, { includeClosed: true }, auth) as {
            assets: Record<string, unknown>[];
          };
          rows = data.assets;
        } else if (pageId === 'club.finance') {
          if (hasMinRole(ctx.role, 'EDITOR')) {
            const termsData = domainActions['club.finance.term.list'].handler(ctx, {}, auth) as {
              terms: Record<string, unknown>[];
            };
            rows = termsData.terms;
          } else {
            const sum = domainActions['club.finance.summary.get'].handler(ctx, {}, auth) as Record<string, unknown>;
            rows = [sum];
          }
        } else if (pageId === 'club.myProfile') {
          const self = domainActions['club.profile.getSelf'].handler(ctx, {}, auth) as Record<string, unknown>;
          rows = [self];
        } else if (pageId === 'club.settings') {
          rows = [
            {
              settings: clubLoadSettings(ctx).data,
              officers: clubLoadOfficers(ctx).data,
            },
          ];
        }

        const allowedActions = (schema.actions || [])
          .concat(schema.rowActions || [])
          .filter((a) => !a.minRole || hasMinRole(ctx.role, a.minRole))
          .map((a) => a.id);

        return {
          pageId,
          version,
          schema,
          rows,
          total: rows.length,
          dictionaries,
          allowedActions,
        };
      },
    },

    'batch.commit': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload, auth) => {
        const changes = Array.isArray(payload.changes)
          ? (payload.changes as Array<{
              clientChangeId: string;
              pageId: string;
              op: 'create' | 'update' | 'delete';
              recordKey: string;
              data?: Record<string, unknown>;
            }>)
          : [];
        if (changes.length === 0 || changes.length > MAX_BATCH_COMMIT_ITEMS) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
            `batch.commit 單批筆數須介於 1~${MAX_BATCH_COMMIT_ITEMS} 筆`
          );
        }

        const results: Array<{
          clientChangeId: string;
          ok: boolean;
          newVersion?: string;
          error?: { code: string; rawCode?: string; message: string };
        }> = [];
        const invalidated = new Set<string>();

        for (const ch of changes) {
          try {
            const rowData = { ...(ch.data || {}) };
            if (ch.pageId === 'club.members') {
              const linkEmail = rowData.linkEmail ? String(rowData.linkEmail).trim() : undefined;
              delete rowData.linkEmail;
              domainActions['club.member.upsert'].handler(
                ctx,
                { member: rowData, ...(linkEmail ? { linkEmail } : {}) },
                auth
              );
            } else if (ch.pageId === 'club.venues') {
              domainActions['club.venue.upsert'].handler(ctx, { venue: rowData }, auth);
            } else if (ch.pageId === 'club.guests') {
              domainActions['club.guest.upsert'].handler(ctx, { guest: rowData }, auth);
            } else {
              throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `頁面 (${ch.pageId}) 不支援 batch.commit`);
            }
            invalidated.add(ch.pageId);
            results.push({ clientChangeId: ch.clientChangeId, ok: true, newVersion: new Date().toISOString() });
          } catch (err: unknown) {
            const code = err instanceof GasAppError ? err.code : CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD;
            const message = err instanceof Error ? err.message : String(err);
            results.push({
              clientChangeId: ch.clientChangeId,
              ok: false,
              error: { code: 'INVALID_REQUEST', rawCode: code, message },
            });
          }
        }

        return { results, invalidatedPages: Array.from(invalidated) };
      },
    },
  };
}
