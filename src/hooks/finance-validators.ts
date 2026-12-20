/**
 * @layer app-hooks
 * @responsibility 演講會財務設定檔與按任期加密帳本之寫前驗證器（防浮點誤差、非法轉帳、空作廢原因與不安全連結）
 * @sideEffects 無（除驗證階段若須補讀預設設定外無寫入副作用）
 * @invariants 金額必為安全正整數；TRANSFER 轉出入帳戶必相異；VOIDED 必帶 voidReason；receiptUrl 限 https://
 */

import { GasAppError } from 'gas-core';
import { CLUB_ERRORS, CLUB_LIMITS } from '../config';
import type { ClubFinanceConfigDoc, ClubFinanceLedgerDoc } from '../types';
import { clubAssertSafeHttpsUrl } from '../utils/social-publishers';

const SAFE_CODE_RE = /^[A-Za-z0-9._-]{1,24}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_ACCOUNT_TYPES = Object.freeze(['CASH', 'BANK', 'EWALLET', 'OTHER']);
const VALID_CATEGORY_FLOWS = Object.freeze(['INCOME', 'EXPENSE', 'BOTH']);

/** 驗證財務設定檔（帳戶、分類代碼唯一且安全、幣別合法） */
export function clubValidateFinanceConfigDoc(doc: ClubFinanceConfigDoc): void {
  if (!doc || !Array.isArray(doc.accounts) || !Array.isArray(doc.categories)) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '財務設定檔結構無效');
  }
  if (!String(doc.currency || '').trim()) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '幣別 currency 為必填');
  }
  if (doc.accounts.length === 0) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '至少須保留 1 個資金帳戶');
  }

  const accSeen = new Set<string>();
  for (const acc of doc.accounts) {
    const id = String(acc.accountId || '').trim();
    const upper = id.toUpperCase();
    if (!id || !SAFE_CODE_RE.test(id) || accSeen.has(upper)) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `重複或無效之資金帳戶代碼 (${id})`);
    }
    if (!String(acc.name || '').trim()) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `資金帳戶 (${id}) 名稱為必填`);
    }
    if (VALID_ACCOUNT_TYPES.indexOf(acc.accountType) === -1) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `無效之資金帳戶類型 (${String(acc.accountType)})`);
    }
    accSeen.add(upper);
  }

  const catSeen = new Set<string>();
  for (const cat of doc.categories) {
    const id = String(cat.categoryId || '').trim();
    const upper = id.toUpperCase();
    if (!id || !SAFE_CODE_RE.test(id) || catSeen.has(upper)) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `重複或無效之收支分類代碼 (${id})`);
    }
    if (!String(cat.label || '').trim()) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `收支分類 (${id}) 名稱為必填`);
    }
    if (VALID_CATEGORY_FLOWS.indexOf(cat.flow) === -1) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `無效之收支分類方向 (${String(cat.flow)})`);
    }
    catSeen.add(upper);
  }
}

/** 驗證任期財務帳本主檔（期初餘額、整數金額、帳戶與分類參照、互轉規則、作廢原因與 https 收據連結） */
export function clubValidateFinanceLedgerDoc(doc: ClubFinanceLedgerDoc, config: ClubFinanceConfigDoc): void {
  if (!doc || !SAFE_CODE_RE.test(String(doc.termId || '').trim()) || !Array.isArray(doc.entries)) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '財務帳本主檔結構或 termId 無效');
  }
  if (!ISO_DATE_RE.test(String(doc.startDate || '').trim())) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `帳本起始日 startDate 格式無效 (${doc.startDate})`);
  }
  if (doc.status !== 'OPEN' && doc.status !== 'CLOSED') {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `無效的帳本狀態 (${String(doc.status)})`);
  }

  const accountIds = new Set((config.accounts || []).map((a) => a.accountId));
  const categoryFlowById: Record<string, string> = {};
  for (const c of config.categories || []) {
    categoryFlowById[c.categoryId] = c.flow;
  }

  for (const accId of Object.keys(doc.openingBalances || {})) {
    const bal = doc.openingBalances[accId];
    if (!Number.isSafeInteger(bal)) {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_FINANCE_INVALID_ENTRY,
        `帳戶 (${accId}) 期初餘額必須為安全整數`
      );
    }
  }

  const seenEntryIds = new Set<string>();
  for (const e of doc.entries) {
    const eid = String(e.entryId || '').trim();
    if (!eid || seenEntryIds.has(eid)) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_FINANCE_INVALID_ENTRY, `重複或無效之分錄編號 (${eid})`);
    }
    seenEntryIds.add(eid);

    if (!ISO_DATE_RE.test(String(e.date || '').trim())) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_FINANCE_INVALID_ENTRY, `分錄 (${eid}) 日期格式無效 (${e.date})`);
    }
    if (!Number.isSafeInteger(e.amount) || e.amount <= 0) {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_FINANCE_INVALID_ENTRY,
        `分錄 (${eid}) 金額必須為正整數 (${String(e.amount)})`
      );
    }
    if (!String(e.title || '').trim()) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_FINANCE_INVALID_ENTRY, `分錄 (${eid}) 項目摘要 title 為必填`);
    }
    if (!accountIds.has(e.accountId)) {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_FINANCE_INVALID_ENTRY,
        `分錄 (${eid}) 指向不存在的資金帳戶 (${e.accountId})`
      );
    }

    if (e.type === 'TRANSFER') {
      if (!e.toAccountId || !accountIds.has(e.toAccountId) || e.toAccountId === e.accountId) {
        throw new GasAppError(
          CLUB_ERRORS.ERR_CLUB_FINANCE_INVALID_ENTRY,
          `帳戶互轉分錄 (${eid}) 須指定不同且存在之轉入帳戶 toAccountId`
        );
      }
    } else if (e.type === 'INCOME' || e.type === 'EXPENSE') {
      const catFlow = e.categoryId ? categoryFlowById[e.categoryId] : undefined;
      if (!e.categoryId || !catFlow) {
        throw new GasAppError(
          CLUB_ERRORS.ERR_CLUB_FINANCE_INVALID_ENTRY,
          `收支分錄 (${eid}) 須指定有效主分類 categoryId (${String(e.categoryId)})`
        );
      }
      if (catFlow !== 'BOTH' && catFlow !== e.type) {
        throw new GasAppError(
          CLUB_ERRORS.ERR_CLUB_FINANCE_INVALID_ENTRY,
          `收支分錄 (${eid}) 類型 (${e.type}) 與分類 (${e.categoryId}) 允許方向 (${catFlow}) 不符`
        );
      }
    } else {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_FINANCE_INVALID_ENTRY, `無效的分錄類型 (${String(e.type)})`);
    }

    if (e.receiptUrl) {
      clubAssertSafeHttpsUrl(e.receiptUrl, '收據掃描檔連結');
    }

    if (e.status === 'VOIDED') {
      const reason = String(e.voidReason || '').trim();
      if (reason.length < CLUB_LIMITS.CHANGE_REASON_MIN_CHARS) {
        throw new GasAppError(
          CLUB_ERRORS.ERR_CLUB_FINANCE_INVALID_ENTRY,
          `作廢分錄 (${eid}) 必須填寫至少 ${CLUB_LIMITS.CHANGE_REASON_MIN_CHARS} 字之 voidReason`
        );
      }
    }
  }
}
