/**
 * @layer app-hooks
 * @responsibility 演講會強型別 CoreLifecycleHooks 組裝（onBeforeValidate / onAfterWrite / onResolveUserRole / onAlert）
 * @sideEffects 委派驗證、公開投影、短 TTL 角色快取查詢與告警日誌
 * @invariants 監聽 settings / members / officers 三大主檔；onResolveUserRole 以 300s CacheService 避免每次請求重讀 Drive，異動即清除快取
 */

import {
  CORE_DEFAULTS,
  baseLogWarn,
  baseReadJson,
  coreGetWhitelistUserEntry,
  type CoreAlertEvent,
  type CoreLifecycleHooks,
  type CoreRequestContext,
  type CoreUserRole,
} from 'gas-core';
import { CLUB_FILES, CLUB_LIMITS } from '../config';
import type {
  ClubAssetsDoc,
  ClubFinanceConfigDoc,
  ClubFinanceLedgerDoc,
  ClubMeetingConfigDoc,
  ClubMeetingsYearDoc,
  ClubMembersDoc,
  ClubOfficerRoleCode,
  ClubOfficersDoc,
  ClubSettingsDoc,
  ClubVenuesDoc,
} from '../types';
import { clubBuildDefaultFinanceConfigDoc } from '../utils/finance-utils';
import { clubFindCurrentOfficerTerm } from '../utils/rbac-utils';
import { clubValidateAssetsDoc } from './asset-validators';
import { clubRebuildFinanceSummaryProjection } from './finance-projections';
import { clubValidateFinanceConfigDoc, clubValidateFinanceLedgerDoc } from './finance-validators';
import { clubRebuildMeetingProjections } from './meeting-projections';
import { clubBuildRoleSnapshotCacheKey, clubRebuildProjections } from './projections';
import {
  clubValidateMeetingConfigDoc,
  clubValidateMeetingsYearDoc,
  clubValidateMembersDoc,
  clubValidateOfficersDoc,
  clubValidateSettingsDoc,
  clubValidateVenuesDoc,
} from './validators';

const WATCHED_PROJECTION_PATHS: ReadonlyArray<string> = Object.freeze([
  `data/${CLUB_FILES.SETTINGS}`,
  `data/${CLUB_FILES.MEMBERS}`,
  `data/${CLUB_FILES.OFFICERS}`,
  `data/${CLUB_FILES.VENUES}`,
]);

interface CachedRoleSnapshot {
  activeIds: string[];
  officerRolesByMember: Record<string, ClubOfficerRoleCode[]>;
}

function loadRoleSnapshot(sitePath: string): CachedRoleSnapshot | null {
  const cacheKey = clubBuildRoleSnapshotCacheKey(sitePath);
  const cache = CacheService.getScriptCache();
  try {
    const raw = cache.get(cacheKey);
    if (raw) {
      return JSON.parse(raw) as CachedRoleSnapshot;
    }
  } catch {
    // 快取損毀時安全回退讀取 Drive
  }

  const membersRes = baseReadJson<ClubMembersDoc>(CORE_DEFAULTS.ORG_NAMESPACE, sitePath, 'data', CLUB_FILES.MEMBERS);
  const officersRes = baseReadJson<ClubOfficersDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    sitePath,
    'data',
    CLUB_FILES.OFFICERS
  );
  if (!membersRes.ok || !membersRes.data || !officersRes.ok || !officersRes.data) {
    return null;
  }

  const activeIds = (membersRes.data.members || [])
    .filter((m) => m.membershipStatus === 'ACTIVE')
    .map((m) => m.memberId);

  const officerRolesByMember: Record<string, ClubOfficerRoleCode[]> = {};
  const currentTerm = clubFindCurrentOfficerTerm(officersRes.data);
  for (const assign of currentTerm?.assignments || []) {
    if (!officerRolesByMember[assign.memberId]) {
      officerRolesByMember[assign.memberId] = [];
    }
    if (officerRolesByMember[assign.memberId].indexOf(assign.officerRole) === -1) {
      officerRolesByMember[assign.memberId].push(assign.officerRole);
    }
  }

  const snapshot: CachedRoleSnapshot = { activeIds, officerRolesByMember };
  try {
    cache.put(cacheKey, JSON.stringify(snapshot), CLUB_LIMITS.ROLE_CACHE_TTL_SEC);
  } catch {
    // 快取配額滿時忽略，不阻斷驗證
  }
  return snapshot;
}

export const clubHooks: CoreLifecycleHooks = {
  onBeforeValidate(ctx: CoreRequestContext, targetPath: string, payload: unknown): void {
    if (targetPath === `data/${CLUB_FILES.SETTINGS}`) {
      clubValidateSettingsDoc(payload as ClubSettingsDoc);
    } else if (targetPath === `data/${CLUB_FILES.MEMBERS}`) {
      clubValidateMembersDoc(ctx, payload as ClubMembersDoc);
    } else if (targetPath === `data/${CLUB_FILES.OFFICERS}`) {
      clubValidateOfficersDoc(ctx, payload as ClubOfficersDoc);
    } else if (targetPath === `data/${CLUB_FILES.VENUES}`) {
      clubValidateVenuesDoc(payload as ClubVenuesDoc);
    } else if (targetPath === `data/${CLUB_FILES.ASSETS}`) {
      clubValidateAssetsDoc(ctx, payload as ClubAssetsDoc);
    } else if (targetPath === `data/${CLUB_FILES.MEETING_CONFIG}`) {
      clubValidateMeetingConfigDoc(payload as ClubMeetingConfigDoc);
    } else if (/^data\/club-meetings-\d{4}\.json$/.test(targetPath)) {
      clubValidateMeetingsYearDoc(ctx, payload as ClubMeetingsYearDoc);
    } else if (targetPath === `_vault/${CLUB_FILES.FINANCE_CONFIG}`) {
      clubValidateFinanceConfigDoc(payload as ClubFinanceConfigDoc);
    } else if (/^_vault\/club-finance-ledger-[A-Za-z0-9._-]+\.enc\.json$/.test(targetPath)) {
      const cfgRes = baseReadJson<ClubFinanceConfigDoc>(
        CORE_DEFAULTS.ORG_NAMESPACE,
        ctx.sitePath,
        '_vault',
        CLUB_FILES.FINANCE_CONFIG
      );
      const financeCfg = cfgRes.ok && cfgRes.data ? cfgRes.data : clubBuildDefaultFinanceConfigDoc();
      clubValidateFinanceLedgerDoc(payload as ClubFinanceLedgerDoc, financeCfg);
    }
  },

  onAfterWrite(ctx: CoreRequestContext, targetPath: string): void {
    if (WATCHED_PROJECTION_PATHS.indexOf(targetPath) !== -1) {
      clubRebuildProjections(ctx);
      clubRebuildMeetingProjections(ctx);
    } else if (
      targetPath === `data/${CLUB_FILES.MEETING_CONFIG}` ||
      targetPath === `data/${CLUB_FILES.MEETINGS_INDEX}` ||
      /^data\/club-meetings-\d{4}\.json$/.test(targetPath)
    ) {
      clubRebuildMeetingProjections(ctx);
    } else if (targetPath === `_vault/${CLUB_FILES.FINANCE_CONFIG}`) {
      clubRebuildFinanceSummaryProjection(ctx);
    } else if (/^_vault\/club-finance-ledger-([A-Za-z0-9._-]+)\.enc\.json$/.test(targetPath)) {
      const m = targetPath.match(/^_vault\/club-finance-ledger-([A-Za-z0-9._-]+)\.enc\.json$/);
      clubRebuildFinanceSummaryProjection(ctx, m ? m[1] : undefined);
    }
  },

  onResolveUserRole(email: string, sitePath: string): CoreUserRole | null {
    const entry = coreGetWhitelistUserEntry(sitePath, email);
    if (!entry || entry.role === 'OWNER' || entry.role === 'ADMIN') {
      return null;
    }
    const memberId = (entry.externalRef || '').trim();
    if (!memberId) {
      return null;
    }

    const snapshot = loadRoleSnapshot(sitePath);
    if (!snapshot || snapshot.activeIds.indexOf(memberId) === -1) {
      return null;
    }

    const roles = snapshot.officerRolesByMember[memberId] || [];
    if (roles.indexOf('pres') !== -1) {
      return 'ADMIN';
    }
    if (roles.length > 0) {
      return 'EDITOR';
    }
    return 'MEMBER';
  },

  onAlert(event: CoreAlertEvent): void {
    baseLogWarn('club.core.alert', {
      code: event.code,
      source: event.source,
      severity: event.severity,
      sitePath: event.sitePath || 'default',
      alertMessage: event.message,
      detail: event.detail,
    });
  },
};
