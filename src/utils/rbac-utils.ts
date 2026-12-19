/**
 * @layer app-utils
 * @responsibility 演講會幹部動態角色映射與特定區塊編輯權限（Scope）純函式運算
 * @sideEffects 無（嚴格純函式，零 GAS I/O）
 * @invariants OWNER/ADMIN 永遠保有全部區塊權限；非 ADMIN/OWNER 絕對不可透過 extraScopes 取得 settings.write
 */

import type { CoreUserRole } from 'gas-core';
import { CLUB_ALL_SCOPES, CLUB_OFFICER_DEFAULT_SCOPES } from '../config';
import type {
  ClubMembersDoc,
  ClubOfficerRoleCode,
  ClubOfficerTermRecord,
  ClubOfficersDoc,
  ClubPermissionScope,
} from '../types';

/** 取得目前唯一生效之當屆幹部任期（status === 'CURRENT' 且 isCurrent === true） */
export function clubFindCurrentOfficerTerm(officersDoc: ClubOfficersDoc): ClubOfficerTermRecord | null {
  const terms = Array.isArray(officersDoc.terms) ? officersDoc.terms : [];
  return terms.find((t) => t.isCurrent && t.status === 'CURRENT') || null;
}

/** 查詢指定 memberId 於當屆任期所擔任之幹部職稱清單 */
export function clubGetMemberCurrentOfficerRoles(
  officersDoc: ClubOfficersDoc,
  memberId: string | null
): ClubOfficerRoleCode[] {
  if (!memberId) {
    return [];
  }
  const current = clubFindCurrentOfficerTerm(officersDoc);
  if (!current) {
    return [];
  }
  const roles: ClubOfficerRoleCode[] = [];
  for (const item of current.assignments || []) {
    if (item.memberId === memberId && roles.indexOf(item.officerRole) === -1) {
      roles.push(item.officerRole);
    }
  }
  return roles;
}

/** 計算指定使用者在當前系統角色與當屆幹部任期下的有效編輯區塊權限 */
export function clubComputeEffectiveScopes(
  role: CoreUserRole,
  officersDoc: ClubOfficersDoc,
  memberId: string | null
): ClubPermissionScope[] {
  if (role === 'OWNER' || role === 'ADMIN') {
    return CLUB_ALL_SCOPES.slice();
  }
  if (!memberId || role !== 'EDITOR') {
    return [];
  }

  const current = clubFindCurrentOfficerTerm(officersDoc);
  if (!current) {
    return [];
  }

  const scopeSet = new Set<ClubPermissionScope>();
  for (const assign of current.assignments || []) {
    if (assign.memberId !== memberId) {
      continue;
    }
    const defaults = CLUB_OFFICER_DEFAULT_SCOPES[assign.officerRole] || [];
    for (const sc of defaults) {
      scopeSet.add(sc);
    }
    for (const extra of assign.extraScopes || []) {
      scopeSet.add(extra);
    }
    for (const revoked of assign.revokedScopes || []) {
      scopeSet.delete(revoked);
    }
  }

  // 安全不變量：非 ADMIN/OWNER 絕不允許取得敏感設定修改權 settings.write
  scopeSet.delete('settings.write');
  return Array.from(scopeSet);
}

/** 依白名單基礎角色、在籍狀態與當屆幹部表動態計算 gas-core 角色（供 hooks.onResolveUserRole 使用） */
export function clubResolveDynamicUserRole(
  storedRole: CoreUserRole,
  membersDoc: ClubMembersDoc,
  officersDoc: ClubOfficersDoc,
  memberId: string | null
): CoreUserRole | null {
  if (storedRole === 'OWNER' || storedRole === 'ADMIN') {
    return null;
  }
  if (!memberId) {
    return null;
  }
  const member = (membersDoc.members || []).find((m) => m.memberId === memberId);
  if (!member || member.membershipStatus !== 'ACTIVE') {
    return null;
  }

  const currentRoles = clubGetMemberCurrentOfficerRoles(officersDoc, memberId);
  if (currentRoles.indexOf('pres') !== -1) {
    return 'ADMIN';
  }
  if (currentRoles.length > 0) {
    return 'EDITOR';
  }
  return 'MEMBER';
}
