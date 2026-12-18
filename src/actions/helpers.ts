/**
 * @layer app
 * @responsibility 演講會 Actions 共用 SSOT 讀取輔助函式（保留 lastUpdated 供樂觀鎖使用）
 * @sideEffects 透過 gas-core baseReadJson 讀取 Drive SSOT 主檔
 * @invariants 僅提供唯讀載入原語，不含任何寫入副作用
 */

import { CORE_DEFAULTS, baseReadJson, type CoreRequestContext, type CoreStorageZone } from 'gas-core';
import { CLUB_FILES, clubBuildDefaultPagesDoc, clubBuildDemoSeedBundle } from '../config';
import type { ClubDictsDoc, ClubEventsDoc, ClubPagesDoc, ClubRosterDoc } from '../types';

/** 讀取 SSOT 主檔並保留 lastUpdated 供樂觀鎖更新使用 */
export function clubReadSsotWithMeta<T>(
  ctx: CoreRequestContext,
  zone: CoreStorageZone,
  fileName: string,
  fallback: T
): { data: T; lastUpdated: string | null } {
  const res = baseReadJson<T>(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, zone, fileName);
  if (res.ok && res.data !== null) {
    return { data: res.data, lastUpdated: res.lastUpdated };
  }
  return { data: fallback, lastUpdated: null };
}

export function clubLoadDicts(ctx: CoreRequestContext): { data: ClubDictsDoc; lastUpdated: string | null } {
  return clubReadSsotWithMeta<ClubDictsDoc>(ctx, 'data', CLUB_FILES.DICTS, clubBuildDemoSeedBundle().dicts);
}

export function clubLoadPages(ctx: CoreRequestContext): { data: ClubPagesDoc; lastUpdated: string | null } {
  return clubReadSsotWithMeta<ClubPagesDoc>(ctx, 'data', CLUB_FILES.PAGES, clubBuildDefaultPagesDoc());
}

export function clubLoadRoster(ctx: CoreRequestContext): { data: ClubRosterDoc; lastUpdated: string | null } {
  return clubReadSsotWithMeta<ClubRosterDoc>(ctx, 'data', CLUB_FILES.ROSTER, {
    membersIndex: [],
    membershipPeriods: [],
    officerTerms: [],
    updatedAt: new Date().toISOString(),
  });
}

export function clubLoadEvents(ctx: CoreRequestContext): { data: ClubEventsDoc; lastUpdated: string | null } {
  return clubReadSsotWithMeta<ClubEventsDoc>(ctx, 'data', CLUB_FILES.EVENTS, {
    events: [],
    updatedAt: new Date().toISOString(),
  });
}
