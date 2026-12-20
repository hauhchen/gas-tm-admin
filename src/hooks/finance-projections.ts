/**
 * @layer app-hooks
 * @responsibility 一般會員去識別化財務彙總投影（member/club-member-finance-summary.json，嚴禁寫入 public/）
 * @sideEffects 讀取加密區 _vault/ 財務設定、任期索引與目標任期帳本，寫入 member/ 區去識別化彙總 JSON
 * @invariants 絕不投影至 public/；輸出僅含彙總數字、帳戶餘額與分類／Tag 統計，零逐筆明細、備註、TM-XXX 或帳號提示
 */

import { CORE_DEFAULTS, GasAppError, baseReadJson, baseWriteJson, type CoreRequestContext } from 'gas-core';
import { CLUB_FILES, clubBuildFinanceLedgerFileName } from '../config';
import type { ClubFinanceConfigDoc, ClubFinanceLedgerDoc, ClubFinanceTermsIndexDoc } from '../types';
import { clubBuildDefaultFinanceConfigDoc, clubBuildMemberFinanceSummaryView } from '../utils/finance-utils';

/** 重建一般會員去識別化財務彙總投影（member/club-member-finance-summary.json） */
export function clubRebuildFinanceSummaryProjection(ctx: CoreRequestContext, preferredTermId?: string): void {
  const actor = ctx.identity ? ctx.identity.email : 'system-projection';
  const nowIso = new Date().toISOString();

  const cfgRes = baseReadJson<ClubFinanceConfigDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    '_vault',
    CLUB_FILES.FINANCE_CONFIG
  );
  const config = cfgRes.ok && cfgRes.data ? cfgRes.data : clubBuildDefaultFinanceConfigDoc();

  let targetTermId = preferredTermId || '';
  if (!targetTermId) {
    const idxRes = baseReadJson<ClubFinanceTermsIndexDoc>(
      CORE_DEFAULTS.ORG_NAMESPACE,
      ctx.sitePath,
      '_vault',
      CLUB_FILES.FINANCE_TERMS_INDEX
    );
    const terms = idxRes.ok && idxRes.data && Array.isArray(idxRes.data.terms) ? idxRes.data.terms : [];
    const latestOpen = terms.find((t) => t.status === 'OPEN');
    targetTermId = latestOpen ? latestOpen.termId : terms[0]?.termId || '';
  }

  let ledger: ClubFinanceLedgerDoc | null = null;
  if (targetTermId) {
    const lRes = baseReadJson<ClubFinanceLedgerDoc>(
      CORE_DEFAULTS.ORG_NAMESPACE,
      ctx.sitePath,
      '_vault',
      clubBuildFinanceLedgerFileName(targetTermId)
    );
    if (lRes.ok && lRes.data) {
      ledger = lRes.data;
    }
  }

  const summaryView = clubBuildMemberFinanceSummaryView(ledger, config, nowIso);
  const wRes = baseWriteJson(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'member',
    CLUB_FILES.MEMBER_FINANCE_SUMMARY,
    summaryView,
    null,
    actor
  );
  if (!wRes.ok) {
    throw new GasAppError(wRes.code, `會員財務彙總投影寫入失敗：${wRes.message}`);
  }
}
