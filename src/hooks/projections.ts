/**
 * @layer app-hooks
 * @responsibility 演講會 Phase 1 寫後視圖自動投影與動態角色快取失效（重建 public 與 member 脫敏投影）
 * @sideEffects 透過 gas-core baseReadJson / baseWriteJson 更新投影並清除 CacheService 動態角色查表快取
 * @invariants 公開投影嚴格去識別化，絕不輸出 memberId（TM-XXX）、Email 或未授權公開之照片；任一寫入失敗立即拋錯供核心記錄
 */

import {
  CORE_DEFAULTS,
  GasAppError,
  baseBuildCacheKey,
  baseReadJson,
  baseWriteJson,
  type CoreRequestContext,
} from 'gas-core';
import { CLUB_FILES, clubBuildDefaultSettingsDoc } from '../config';
import type { ClubMembersDoc, ClubOfficersDoc, ClubSettingsDoc } from '../types';
import {
  clubBuildMemberDirectoryView,
  clubBuildPublicInfoView,
  clubBuildPublicMembersView,
} from '../utils/member-utils';

/** 取得動態角色查表之 CacheService 鍵名 */
export function clubBuildRoleSnapshotCacheKey(sitePath: string): string {
  return baseBuildCacheKey('CLUB', sitePath, 'rbac', 'role_snapshot');
}

/** 主動失效指定站台之動態角色查表快取（確保名冊與幹部異動零延遲生效） */
export function clubInvalidateRoleSnapshotCache(sitePath: string): void {
  try {
    CacheService.getScriptCache().remove(clubBuildRoleSnapshotCacheKey(sitePath));
  } catch {
    // 快取移除失敗不中斷主流程
  }
}

/** 重建分會公開與會員視圖投影並清除動態角色快取 */
export function clubRebuildProjections(ctx: CoreRequestContext): void {
  clubInvalidateRoleSnapshotCache(ctx.sitePath);

  const actor = ctx.identity ? ctx.identity.email : 'system-projection';
  const nowIso = new Date().toISOString();

  const settingsRes = baseReadJson<ClubSettingsDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.SETTINGS
  );
  const membersRes = baseReadJson<ClubMembersDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.MEMBERS
  );
  const officersRes = baseReadJson<ClubOfficersDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.OFFICERS
  );

  const settings = settingsRes.ok && settingsRes.data ? settingsRes.data : clubBuildDefaultSettingsDoc();
  const membersDoc: ClubMembersDoc =
    membersRes.ok && membersRes.data ? membersRes.data : { periods: [], members: [], updatedAt: nowIso };
  const officersDoc: ClubOfficersDoc =
    officersRes.ok && officersRes.data ? officersRes.data : { terms: [], updatedAt: nowIso };

  const publicInfo = clubBuildPublicInfoView(settings, membersDoc, officersDoc, nowIso);
  const publicMembers = clubBuildPublicMembersView(membersDoc, nowIso);
  const memberDirectory = clubBuildMemberDirectoryView(membersDoc, officersDoc, nowIso);

  const writes = [
    baseWriteJson(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, 'public', CLUB_FILES.PUBLIC_INFO, publicInfo, null, actor),
    baseWriteJson(
      CORE_DEFAULTS.ORG_NAMESPACE,
      ctx.sitePath,
      'public',
      CLUB_FILES.PUBLIC_MEMBERS,
      publicMembers,
      null,
      actor
    ),
    baseWriteJson(
      CORE_DEFAULTS.ORG_NAMESPACE,
      ctx.sitePath,
      'member',
      CLUB_FILES.MEMBER_DIRECTORY,
      memberDirectory,
      null,
      actor
    ),
  ];

  for (const w of writes) {
    if (!w.ok) {
      throw new GasAppError(w.code, `視圖投影寫入失敗：${w.message}`);
    }
  }
}
