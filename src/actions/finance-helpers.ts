/**
 * @layer app-actions
 * @responsibility 財務模組權限守衛（財務長專責＋會長代理稽核、彈性交接結算權）、加密 _vault 安全寫入外殼與任期帳本索引輔助器
 * @sideEffects 透過 ScriptLock、熔斷與 90 秒編輯鎖保護讀寫 _vault/club-finance-* 加密檔並同步會員財務彙總投影
 * @invariants 財務長 (treas) 專責記帳；非 treas 之會長／OWNER 代理記帳必於寫入成功後記 WAL 稽核；交接結算允許 treas / pres / OWNER
 */

import {
  BASE_ERRORS,
  CORE_DEFAULTS,
  CORE_ERRORS,
  GasAppError,
  baseAppendAuditLog,
  baseAssertSafeFileName,
  baseCheckAndIncrementWriteCircuit,
  baseCheckWriteLockPermission,
  baseReadJson,
  baseWriteJson,
  coreMarkBackupDirty,
  type CoreRequestContext,
} from 'gas-core';
import { CLUB_ERRORS, CLUB_FILES, CLUB_LIMITS, clubBuildFinanceLedgerFileName } from '../config';
import { clubRebuildFinanceSummaryProjection } from '../hooks/finance-projections';
import type {
  ClubFinanceConfigDoc,
  ClubFinanceLedgerDoc,
  ClubFinanceTermsIndexDoc,
} from '../types';
import { clubBuildDefaultFinanceConfigDoc, clubComputeFinanceSummary } from '../utils/finance-utils';
import { clubResolveCallerAccess } from './helpers';
import { clubWithScriptLock } from './meeting-helpers';

const SAFE_TERM_ID_RE = /^[A-Za-z0-9._-]{1,24}$/;

export interface ClubFinanceProxyCheckResult {
  isProxy: boolean;
  proxyReason?: string;
}

/** 驗證任期代碼格式（防路徑穿越） */
export function clubAssertValidFinanceTermId(rawTermId: unknown): string {
  const clean = String(rawTermId || '').trim();
  if (!clean || !SAFE_TERM_ID_RE.test(clean)) {
    throw new GasAppError(
      CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
      `無效的財務任期代碼 (${clean})，僅允許 1~24 字元英數字與 ._-`
    );
  }
  return clean;
}

/** 驗證財務寫入權限（純驗證不寫稽核）：當屆財務長直接放行；會長／OWNER 緊急代理必帶 proxyReason */
export function clubAssertFinanceWriteOrProxy(
  ctx: CoreRequestContext,
  rawProxyReason: unknown
): ClubFinanceProxyCheckResult {
  const access = clubResolveCallerAccess(ctx);
  if (access.effectiveScopes.indexOf('finance.write') === -1) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_SCOPE_FORBIDDEN, '僅財務長 (Treasurer) 具備財務編輯權限 (finance.write)');
  }

  const isTreas = access.currentOfficerRoles.indexOf('treas') !== -1;
  if (isTreas) {
    return { isProxy: false };
  }

  const reason = String(rawProxyReason || '').trim();
  if (reason.length < CLUB_LIMITS.CHANGE_REASON_MIN_CHARS || reason.length > CLUB_LIMITS.CHANGE_REASON_MAX_CHARS) {
    throw new GasAppError(
      CLUB_ERRORS.ERR_CLUB_PROXY_REASON_REQUIRED,
      `非財務長（會長或管理者）緊急代理編輯財務資料必須填寫 ${CLUB_LIMITS.CHANGE_REASON_MIN_CHARS}~${CLUB_LIMITS.CHANGE_REASON_MAX_CHARS} 字之 proxyReason`
    );
  }
  return { isProxy: true, proxyReason: reason };
}

/** 驗證交接結算權：允許當屆財務長 (treas)、當屆會長 (pres / ADMIN) 或系統 OWNER 直接執行 */
export function clubAssertFinanceClosePermission(ctx: CoreRequestContext): void {
  if (ctx.role === 'OWNER' || ctx.role === 'ADMIN') {
    return;
  }
  const access = clubResolveCallerAccess(ctx);
  const canClose =
    access.currentOfficerRoles.indexOf('treas') !== -1 || access.currentOfficerRoles.indexOf('pres') !== -1;
  if (!canClose) {
    throw new GasAppError(
      CLUB_ERRORS.ERR_CLUB_SCOPE_FORBIDDEN,
      '僅原財務長 (Treasurer)、原會長 (President) 或系統管理者可設定交接結算'
    );
  }
}

/** 寫入成功後補記財務代理編輯 WAL 稽核（消除驗證失敗時之幽靈稽核） */
export function clubAppendFinanceProxyAuditIfNeeded(
  ctx: CoreRequestContext,
  proxyCheck: ClubFinanceProxyCheckResult,
  resourceKey: string
): void {
  if (!proxyCheck.isProxy || !proxyCheck.proxyReason) {
    return;
  }
  const actor = ctx.identity ? ctx.identity.email : 'admin-proxy';
  baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
    action: 'CLUB_FINANCE_PROXY_EDIT',
    actor,
    resourceKey,
    proxyReason: proxyCheck.proxyReason,
  });
}

/** 讀取財務設定（帳戶／分類／標籤） */
export function clubLoadFinanceConfig(ctx: CoreRequestContext): {
  data: ClubFinanceConfigDoc;
  lastUpdated: string | null;
} {
  const res = baseReadJson<ClubFinanceConfigDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    '_vault',
    CLUB_FILES.FINANCE_CONFIG
  );
  if (res.ok && res.data && Array.isArray(res.data.accounts)) {
    return { data: res.data, lastUpdated: res.lastUpdated };
  }
  return { data: clubBuildDefaultFinanceConfigDoc(), lastUpdated: null };
}

/** 讀取已開立之財務任期帳本索引 */
export function clubLoadFinanceTermsIndex(ctx: CoreRequestContext): {
  data: ClubFinanceTermsIndexDoc;
  lastUpdated: string | null;
} {
  const res = baseReadJson<ClubFinanceTermsIndexDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    '_vault',
    CLUB_FILES.FINANCE_TERMS_INDEX
  );
  if (res.ok && res.data && Array.isArray(res.data.terms)) {
    return { data: res.data, lastUpdated: res.lastUpdated };
  }
  return { data: { terms: [], updatedAt: new Date(0).toISOString() }, lastUpdated: null };
}

/** 讀取指定任期之加密帳本（若尚未開立則建立空白 OPEN 骨架，不直接寫檔） */
export function clubLoadFinanceLedger(
  ctx: CoreRequestContext,
  termId: string,
  defaultStartDate?: string
): { data: ClubFinanceLedgerDoc; lastUpdated: string | null; exists: boolean } {
  const safeTerm = clubAssertValidFinanceTermId(termId);
  const res = baseReadJson<ClubFinanceLedgerDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    '_vault',
    clubBuildFinanceLedgerFileName(safeTerm)
  );
  if (res.ok && res.data && Array.isArray(res.data.entries)) {
    return { data: res.data, lastUpdated: res.lastUpdated, exists: true };
  }
  const fallbackStart = defaultStartDate || new Date().toISOString().slice(0, 10);
  return {
    data: {
      termId: safeTerm,
      startDate: fallbackStart,
      status: 'OPEN',
      openingBalances: {},
      entries: [],
      updatedAt: new Date().toISOString(),
    },
    lastUpdated: null,
    exists: false,
  };
}

/** 財務加密 _vault 專用安全寫入外殼（比照 coreMutateSsot：唯讀 -> 熔斷 -> 90s 鎖 -> ScriptLock -> 驗證 -> 樂觀鎖寫入 -> 髒標記） */
export function clubWriteFinanceVaultJson<T>(
  ctx: CoreRequestContext,
  fileName: string,
  payload: T,
  expectedLastUpdated: string | null,
  validateFn: (data: T) => void,
  deviceId = 'default-device'
): { lastUpdated: string; resourceKey: string } {
  if (ctx.readOnlyMode) {
    throw new GasAppError(CORE_ERRORS.ERR_CORE_READ_ONLY_MODE, '系統目前處於唯讀維護模式，已暫停寫入');
  }
  const safeName = baseAssertSafeFileName(fileName);
  const resourceKey = `_vault/${safeName}`;
  const circuit = baseCheckAndIncrementWriteCircuit();
  if (!circuit.allowed) {
    throw new GasAppError(BASE_ERRORS.ERR_BASE_CIRCUIT_OPEN, '系統寫入頻率過高，已觸發寫入熔斷保護');
  }

  const actor = ctx.identity ? ctx.identity.email : 'treasurer';
  const lockPerm = baseCheckWriteLockPermission(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    resourceKey,
    actor,
    deviceId || 'default-device'
  );
  if (!lockPerm.allowed && lockPerm.holder) {
    throw new GasAppError(
      BASE_ERRORS.ERR_BASE_LOCK_CONFLICT,
      `目前由 ${lockPerm.holder.holderEmail} 正在編輯 ${resourceKey}`
    );
  }

  validateFn(payload);

  const lastUpdated = clubWithScriptLock(() => {
    const wRes = baseWriteJson(
      CORE_DEFAULTS.ORG_NAMESPACE,
      ctx.sitePath,
      '_vault',
      safeName,
      payload,
      expectedLastUpdated,
      actor
    );
    if (!wRes.ok) {
      throw new GasAppError(wRes.code, wRes.message);
    }
    return wRes.lastUpdated || new Date().toISOString();
  });

  coreMarkBackupDirty(ctx.sitePath);
  return { lastUpdated, resourceKey };
}

/** 若已結算 (CLOSED) 帳本透過 unlockReason 補修正，同步刷新 closingSnapshot 衍生餘額確保單一真相一致 */
export function clubRefreshClosingSnapshotIfClosed(
  doc: ClubFinanceLedgerDoc,
  config: ClubFinanceConfigDoc
): void {
  if (doc.status !== 'CLOSED' || !doc.closingSnapshot) {
    return;
  }
  const summary = clubComputeFinanceSummary(doc, config);
  const closingBalancesByAccount: Record<string, number> = {};
  for (const a of summary.byAccount) {
    closingBalancesByAccount[a.accountId] = a.closingBalance;
  }
  doc.closingSnapshot = {
    ...doc.closingSnapshot,
    totalOpeningBalance: summary.totalOpeningBalance,
    totalIncome: summary.totalIncome,
    totalExpense: summary.totalExpense,
    netChange: summary.netChange,
    totalClosingBalance: summary.totalClosingBalance,
    closingBalancesByAccount,
  };
}

/** 同步任期財務摘要至加密任期索引並重建會員去識別化財務彙總投影 */
export function clubSyncFinanceIndexAndProjection(
  ctx: CoreRequestContext,
  ledger: ClubFinanceLedgerDoc,
  config: ClubFinanceConfigDoc
): void {
  const actor = ctx.identity ? ctx.identity.email : 'treasurer';
  const summary = clubComputeFinanceSummary(ledger, config);
  const nowIso = new Date().toISOString();

  clubWithScriptLock(() => {
    const loaded = clubLoadFinanceTermsIndex(ctx);
    const doc = loaded.data;
    const entry = {
      termId: ledger.termId,
      ...(ledger.label ? { label: ledger.label } : {}),
      startDate: ledger.startDate,
      status: ledger.status,
      ...(ledger.closingSnapshot?.settlementDate ? { settlementDate: ledger.closingSnapshot.settlementDate } : {}),
      totalClosingBalance: summary.totalClosingBalance,
      entryCount: summary.postedCount,
      updatedAt: nowIso,
    };
    const idx = doc.terms.findIndex((t) => t.termId === ledger.termId);
    if (idx >= 0) {
      doc.terms[idx] = entry;
    } else {
      doc.terms.push(entry);
    }
    doc.terms.sort((a, b) => b.startDate.localeCompare(a.startDate) || b.termId.localeCompare(a.termId));
    doc.updatedAt = nowIso;

    const wRes = baseWriteJson(
      CORE_DEFAULTS.ORG_NAMESPACE,
      ctx.sitePath,
      '_vault',
      CLUB_FILES.FINANCE_TERMS_INDEX,
      doc,
      loaded.lastUpdated,
      actor
    );
    if (!wRes.ok) {
      throw new GasAppError(wRes.code, wRes.message);
    }
  });

  clubRebuildFinanceSummaryProjection(ctx, ledger.termId);
}
