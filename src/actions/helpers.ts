/**
 * @layer app-actions
 * @responsibility 演講會 Actions 共用 SSOT 載入器、幹部區塊權限守衛、自助寫入保護外殼、Google 帳號唯一綁定與換綁撤設備原語
 * @sideEffects 讀寫 Drive SSOT、加密白名單 _vault/whitelist.enc.json 與設備核准清單（僅於通過權限檢核後執行）
 * @invariants 1 會員至多綁定 1 啟用 Google 信箱；換綁信箱必撤銷舊信箱 2FA 設備；自助寫入必經熔斷與備份髒標記
 */

import {
  BASE_ERRORS,
  CORE_DEFAULTS,
  CORE_ERRORS,
  GasAppError,
  baseAppendAuditLog,
  baseCheckAndIncrementWriteCircuit,
  baseGetApprovedDevicesStore,
  baseGetEffectiveUserEmail,
  baseReadJson,
  baseRevokeDevice,
  baseWriteJson,
  coreGetWhitelistUserEntry,
  coreMarkBackupDirty,
  type CoreAccountStatus,
  type CoreRequestContext,
  type CoreWhitelistStore,
} from 'gas-core';
import { CLUB_ERRORS, CLUB_FILES, clubBuildDefaultSettingsDoc } from '../config';
import { clubRebuildProjections } from '../hooks/projections';
import { clubValidateMembersDoc } from '../hooks/validators';
import type {
  ClubMembersDoc,
  ClubOfficerRoleCode,
  ClubOfficersDoc,
  ClubPermissionScope,
  ClubSettingsDoc,
} from '../types';
import { clubComputeEffectiveScopes, clubGetMemberCurrentOfficerRoles } from '../utils/rbac-utils';

export interface ClubLinkedAccountSummary {
  email: string;
  accountStatus: CoreAccountStatus;
  deviceBound: boolean;
}

/** 讀取分會核心設定並保留 lastUpdated */
export function clubLoadSettings(ctx: CoreRequestContext): { data: ClubSettingsDoc; lastUpdated: string | null } {
  const res = baseReadJson<ClubSettingsDoc>(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, 'data', CLUB_FILES.SETTINGS);
  if (res.ok && res.data) {
    return { data: res.data, lastUpdated: res.lastUpdated };
  }
  return { data: clubBuildDefaultSettingsDoc(), lastUpdated: null };
}

/** 讀取會員名冊與期別表並保留 lastUpdated */
export function clubLoadMembers(ctx: CoreRequestContext): { data: ClubMembersDoc; lastUpdated: string | null } {
  const res = baseReadJson<ClubMembersDoc>(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, 'data', CLUB_FILES.MEMBERS);
  if (res.ok && res.data) {
    return {
      data: {
        periods: Array.isArray(res.data.periods) ? res.data.periods : [],
        members: Array.isArray(res.data.members) ? res.data.members : [],
        updatedAt: res.data.updatedAt || new Date().toISOString(),
      },
      lastUpdated: res.lastUpdated,
    };
  }
  return { data: { periods: [], members: [], updatedAt: new Date().toISOString() }, lastUpdated: null };
}

/** 讀取幹部任期表並保留 lastUpdated */
export function clubLoadOfficers(ctx: CoreRequestContext): { data: ClubOfficersDoc; lastUpdated: string | null } {
  const res = baseReadJson<ClubOfficersDoc>(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, 'data', CLUB_FILES.OFFICERS);
  if (res.ok && res.data) {
    return {
      data: {
        terms: Array.isArray(res.data.terms) ? res.data.terms : [],
        updatedAt: res.data.updatedAt || new Date().toISOString(),
      },
      lastUpdated: res.lastUpdated,
    };
  }
  return { data: { terms: [], updatedAt: new Date().toISOString() }, lastUpdated: null };
}

/** 透過已驗證登入信箱與 gas-core 白名單 externalRef 解析本人 memberId */
export function clubResolveCallerMemberId(ctx: CoreRequestContext): string | null {
  const email = (ctx.identity?.email || '').toLowerCase().trim();
  if (!email) {
    return null;
  }
  const entry = coreGetWhitelistUserEntry(ctx.sitePath, email);
  const ref = (entry?.externalRef || '').trim();
  return ref || null;
}

/** 取得目前呼叫者的當屆幹部職稱與有效編輯區塊權限 */
export function clubResolveCallerAccess(ctx: CoreRequestContext): {
  memberId: string | null;
  currentOfficerRoles: ClubOfficerRoleCode[];
  effectiveScopes: ClubPermissionScope[];
} {
  const memberId = clubResolveCallerMemberId(ctx);
  const officersDoc = clubLoadOfficers(ctx).data;
  return {
    memberId,
    currentOfficerRoles: clubGetMemberCurrentOfficerRoles(officersDoc, memberId),
    effectiveScopes: clubComputeEffectiveScopes(ctx.role, officersDoc, memberId),
  };
}

/** 斷言呼叫者至少具備指定區塊權限之一（OWNER / ADMIN 恆通過；其餘 EDITOR 依當屆幹部權限檢核） */
export function clubAssertAnyScope(ctx: CoreRequestContext, requiredScopes: ClubPermissionScope[]): void {
  const { effectiveScopes } = clubResolveCallerAccess(ctx);
  const allowed = requiredScopes.some((sc) => effectiveScopes.indexOf(sc) !== -1);
  if (!allowed) {
    throw new GasAppError(
      CLUB_ERRORS.ERR_CLUB_SCOPE_FORBIDDEN,
      `權限不足：需要幹部區塊權限 [${requiredScopes.join(' 或 ')}]`
    );
  }
}

/** 會員自助寫入安全外殼（統一執行寫入熔斷 -> 業務驗證 -> 樂觀鎖寫入 -> 備份髒標記 -> 視圖重建） */
export function clubWriteMembersSelfService(
  ctx: CoreRequestContext,
  doc: ClubMembersDoc,
  expectedLastUpdated: string | null,
  actor: string
): string {
  const circuit = baseCheckAndIncrementWriteCircuit();
  if (!circuit.allowed) {
    throw new GasAppError(BASE_ERRORS.ERR_BASE_CIRCUIT_OPEN, '系統寫入頻率過高，已觸發寫入熔斷保護');
  }
  clubValidateMembersDoc(ctx, doc);
  const writeRes = baseWriteJson(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.MEMBERS,
    doc,
    expectedLastUpdated,
    actor
  );
  if (!writeRes.ok) {
    throw new GasAppError(writeRes.code, writeRes.message);
  }
  coreMarkBackupDirty(ctx.sitePath);
  clubRebuildProjections(ctx);
  return writeRes.lastUpdated || new Date().toISOString();
}

/** 單次讀取白名單與核准設備，彙整每個 memberId 之帳號與 2FA 設備綁定摘要（零 N+1 RPC） */
export function clubBuildMemberAccountSummaryMap(sitePath: string): Record<string, ClubLinkedAccountSummary> {
  const wlRes = baseReadJson<CoreWhitelistStore>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    sitePath,
    '_vault',
    CORE_DEFAULTS.WHITELIST_FILE
  );
  const map: Record<string, ClubLinkedAccountSummary> = {};
  if (!wlRes.ok || !wlRes.data || !wlRes.data.users) {
    return map;
  }

  const now = Date.now();
  const devices = baseGetApprovedDevicesStore().devices || [];
  const boundEmailSet = new Set<string>();
  for (const d of devices) {
    if (d.expiresAt > now) {
      boundEmailSet.add(d.email.toLowerCase().trim());
    }
  }

  const users: CoreWhitelistStore['users'] = wlRes.data.users;
  for (const emailKey of Object.keys(users)) {
    const entry = users[emailKey];
    const ref = (entry.externalRef || '').trim();
    if (!ref) {
      continue;
    }
    const existing = map[ref];
    if (!existing || (existing.accountStatus !== 'ACTIVE' && entry.status === 'ACTIVE')) {
      map[ref] = {
        email: emailKey,
        accountStatus: entry.status,
        deviceBound: boundEmailSet.has(emailKey.toLowerCase().trim()),
      };
    }
  }
  return map;
}

function loadWhitelistStoreWithBootstrap(sitePath: string): {
  store: CoreWhitelistStore;
  lastUpdated: string | null;
} {
  const wlRes = baseReadJson<CoreWhitelistStore>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    sitePath,
    '_vault',
    CORE_DEFAULTS.WHITELIST_FILE
  );
  if (wlRes.ok && wlRes.data && wlRes.data.users) {
    return { store: wlRes.data, lastUpdated: wlRes.lastUpdated };
  }
  const nowIso = new Date().toISOString();
  const seedStore: CoreWhitelistStore = { users: {}, updatedAt: nowIso };
  const effectiveEmail = baseGetEffectiveUserEmail();
  if (effectiveEmail) {
    seedStore.users[effectiveEmail] = {
      email: effectiveEmail,
      name: 'System Owner',
      role: 'OWNER',
      status: 'ACTIVE',
      expiresAt: null,
      updatedAt: nowIso,
      updatedBy: 'system-bootstrap',
    };
  }
  return { store: seedStore, lastUpdated: null };
}

/** 為會員建立或驗證 Google 帳號綁定（強制 1 會員 ↔ 1 啟用信箱唯一性，絕不降級既有 ADMIN/OWNER） */
export function clubLinkMemberGoogleAccount(
  ctx: CoreRequestContext,
  memberId: string,
  rawEmail: string,
  displayName: string
): void {
  const cleanEmail = rawEmail.toLowerCase().trim();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `無效的 Google 信箱 (${rawEmail})`);
  }

  const { store, lastUpdated } = loadWhitelistStoreWithBootstrap(ctx.sitePath);

  // 檢查 1：此 memberId 是否已綁定另一個啟用中 Email
  for (const emailKey of Object.keys(store.users)) {
    const entry = store.users[emailKey];
    if (emailKey !== cleanEmail && entry.externalRef === memberId && entry.status === 'ACTIVE') {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_EMAIL_LINK_CONFLICT,
        `會員 ${memberId} 已綁定其他啟用信箱，請改用 club.member.relinkEmail 辦理換綁`
      );
    }
  }

  // 檢查 2：此 Email 是否已被其他會員綁定
  const existingEntry = store.users[cleanEmail];
  if (existingEntry && existingEntry.externalRef && existingEntry.externalRef !== memberId) {
    throw new GasAppError(
      CLUB_ERRORS.ERR_CLUB_EMAIL_LINK_CONFLICT,
      `信箱 ${cleanEmail} 已綁定於其他會員 (${existingEntry.externalRef})`
    );
  }

  // 跨階層防護：非 ADMIN/OWNER 不可覆寫已存在的 ADMIN/OWNER 白名單條目
  if (
    existingEntry &&
    (existingEntry.role === 'OWNER' || existingEntry.role === 'ADMIN') &&
    ctx.role !== 'OWNER' &&
    ctx.role !== 'ADMIN'
  ) {
    throw new GasAppError(CORE_ERRORS.ERR_CORE_AUTHZ_FORBIDDEN, '僅 ADMIN 以上可綁定既有管理者信箱');
  }

  const actor = ctx.identity ? ctx.identity.email : 'system';
  const nowIso = new Date().toISOString();
  store.users[cleanEmail] = {
    email: cleanEmail,
    name: existingEntry?.name || displayName,
    role: existingEntry ? existingEntry.role : 'MEMBER',
    status: existingEntry ? existingEntry.status : 'ACTIVE',
    expiresAt: existingEntry ? existingEntry.expiresAt : null,
    externalRef: memberId,
    ...(existingEntry?.note ? { note: existingEntry.note } : {}),
    updatedAt: nowIso,
    updatedBy: actor,
  };
  store.updatedAt = nowIso;

  const writeRes = baseWriteJson(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    '_vault',
    CORE_DEFAULTS.WHITELIST_FILE,
    store,
    lastUpdated,
    actor
  );
  if (!writeRes.ok) {
    throw new GasAppError(writeRes.code, writeRes.message);
  }
}

/** 原子換綁會員之 Google 信箱：撤銷舊信箱所有 2FA 設備、停用並解綁舊條目、綁定新信箱 */
export function clubRelinkMemberGoogleEmail(
  ctx: CoreRequestContext,
  memberId: string,
  rawNewEmail: string
): { oldEmails: string[]; newEmail: string; revokedDeviceCount: number } {
  const newEmail = rawNewEmail.toLowerCase().trim();
  if (!newEmail || !newEmail.includes('@')) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `無效的新 Google 信箱 (${rawNewEmail})`);
  }

  const { store, lastUpdated } = loadWhitelistStoreWithBootstrap(ctx.sitePath);

  const targetExisting = store.users[newEmail];
  if (targetExisting && targetExisting.externalRef && targetExisting.externalRef !== memberId) {
    throw new GasAppError(
      CLUB_ERRORS.ERR_CLUB_EMAIL_LINK_CONFLICT,
      `新信箱 ${newEmail} 已被其他會員 (${targetExisting.externalRef}) 使用`
    );
  }

  const oldEmails: string[] = [];
  let inheritedRole = targetExisting ? targetExisting.role : 'MEMBER';
  let inheritedName = targetExisting ? targetExisting.name : memberId;
  for (const emailKey of Object.keys(store.users)) {
    const entry = store.users[emailKey];
    if (emailKey !== newEmail && entry.externalRef === memberId) {
      if (entry.role === 'OWNER' && ctx.role !== 'OWNER') {
        throw new GasAppError(CORE_ERRORS.ERR_CORE_AUTHZ_FORBIDDEN, '僅 OWNER 可換綁 OWNER 帳號信箱');
      }
      if (entry.role === 'OWNER' || entry.role === 'ADMIN') {
        inheritedRole = entry.role;
      }
      if (entry.name) {
        inheritedName = entry.name;
      }
      oldEmails.push(emailKey);
    }
  }

  const actor = ctx.identity ? ctx.identity.email : 'admin';
  const nowIso = new Date().toISOString();

  for (const oldEmail of oldEmails) {
    const prev = store.users[oldEmail];
    const nextOld = { ...prev, status: 'SUSPENDED' as CoreAccountStatus, updatedAt: nowIso, updatedBy: actor };
    delete nextOld.externalRef;
    store.users[oldEmail] = nextOld;
  }

  store.users[newEmail] = {
    email: newEmail,
    name: inheritedName,
    role: inheritedRole,
    status: 'ACTIVE',
    expiresAt: targetExisting ? targetExisting.expiresAt : null,
    externalRef: memberId,
    updatedAt: nowIso,
    updatedBy: actor,
  };
  store.updatedAt = nowIso;

  const activeOwners = Object.keys(store.users).filter(
    (k) => store.users[k].role === 'OWNER' && store.users[k].status === 'ACTIVE'
  );
  if (activeOwners.length === 0) {
    throw new GasAppError(CORE_ERRORS.ERR_CORE_LAST_OWNER_PROTECTED, '系統必須至少保留一位啟用中的 OWNER');
  }

  const writeRes = baseWriteJson(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    '_vault',
    CORE_DEFAULTS.WHITELIST_FILE,
    store,
    lastUpdated,
    actor
  );
  if (!writeRes.ok) {
    throw new GasAppError(writeRes.code, writeRes.message);
  }

  // 撤銷舊信箱所有已核准 2FA 設備憑證
  let revokedDeviceCount = 0;
  if (oldEmails.length > 0) {
    const allDevices = baseGetApprovedDevicesStore().devices || [];
    for (const dev of allDevices) {
      if (oldEmails.indexOf(dev.email.toLowerCase().trim()) !== -1) {
        baseRevokeDevice(dev.email, dev.deviceId);
        revokedDeviceCount += 1;
      }
    }
  }

  baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
    action: 'CLUB_MEMBER_RELINK_EMAIL',
    actor,
    resourceKey: `data/${CLUB_FILES.MEMBERS}#${memberId}`,
    oldEmailCount: oldEmails.length,
    revokedDeviceCount,
  });

  return { oldEmails, newEmail, revokedDeviceCount };
}
