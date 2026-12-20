/**
 * @layer app-utils
 * @responsibility 財務預設設定、標籤正規化、多維度明細篩選與純函式衍生餘額統計引擎（Zero GAS I/O）
 * @sideEffects 無（嚴格純函式）
 * @invariants 金額嚴格以正整數運算防浮點誤差；TRANSFER 互轉不虛增總收支；VOIDED 分錄絕不計入餘額
 */

import type {
  ClubFinanceAccountSummary,
  ClubFinanceBucketSummary,
  ClubFinanceConfigDoc,
  ClubFinanceEntryRecord,
  ClubFinanceLedgerDoc,
  ClubFinanceSummaryView,
  ClubMemberFinanceSummaryView,
} from '../types';

export interface ClubFinanceEntryFilter {
  type?: string;
  accountId?: string;
  categoryId?: string;
  tag?: string;
  fromDate?: string;
  toDate?: string;
  includeVoided?: boolean;
}

/** 建立預設之分會財務設定（現金盒＋銀行專戶＋8 項演講會常用收支分類＋常用 Tag） */
export function clubBuildDefaultFinanceConfigDoc(): ClubFinanceConfigDoc {
  return {
    currency: 'TWD',
    memberSummaryVisible: true,
    accounts: [
      { accountId: 'ACC-CASH', name: '現金零用金', accountType: 'CASH', active: true },
      { accountId: 'ACC-BANK', name: '銀行／郵局專戶', accountType: 'BANK', active: true },
    ],
    categories: [
      { categoryId: 'cat-dues', label: '會員會費收入', flow: 'INCOME', active: true },
      { categoryId: 'cat-guest-fee', label: '來賓場地費', flow: 'INCOME', active: true },
      { categoryId: 'cat-sponsor', label: '贊助與活動收入', flow: 'INCOME', active: true },
      { categoryId: 'cat-ti-remit', label: '總會會費匯款', flow: 'EXPENSE', active: true },
      { categoryId: 'cat-venue', label: '例會場地租金', flow: 'EXPENSE', active: true },
      { categoryId: 'cat-supplies', label: '茶點與例會耗材', flow: 'EXPENSE', active: true },
      { categoryId: 'cat-event', label: '競賽與慶典支出', flow: 'EXPENSE', active: true },
      { categoryId: 'cat-misc', label: '其他雜項', flow: 'BOTH', active: true },
    ],
    suggestedTags: ['#會費', '#場地費', '#茶點', '#會內賽', '#週年慶', '#總會匯款', '#待報銷'],
    updatedAt: new Date(0).toISOString(),
    updatedBy: 'system',
  };
}

/** 正規化統計標籤陣列（統一補 # 前綴、去重、最多 12 個） */
export function clubNormalizeFinanceTags(rawTags: unknown): string[] {
  if (!Array.isArray(rawTags)) {
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of rawTags) {
    const clean = String(item || '')
      .trim()
      .replace(/^#+/, '')
      .replace(/\s+/g, '-')
      .slice(0, 30);
    if (!clean) continue;
    const formatted = `#${clean}`;
    const key = formatted.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(formatted);
    }
    if (out.length >= 12) break;
  }
  return out;
}

/** 依條件篩選財務分錄（供查詢與區間報表共用） */
export function clubFilterFinanceEntries(
  entries: ClubFinanceEntryRecord[],
  filter: ClubFinanceEntryFilter = {}
): ClubFinanceEntryRecord[] {
  const typeF = filter.type ? String(filter.type).toUpperCase().trim() : '';
  const accF = filter.accountId ? String(filter.accountId).trim() : '';
  const catF = filter.categoryId ? String(filter.categoryId).trim() : '';
  const tagNorm = filter.tag ? `#${String(filter.tag).trim().replace(/^#+/, '')}`.toLowerCase() : '';
  const fromD = filter.fromDate ? String(filter.fromDate).trim() : '';
  const toD = filter.toDate ? String(filter.toDate).trim() : '';
  const includeVoided = filter.includeVoided === true;

  return (entries || [])
    .filter((e) => {
      if (!includeVoided && e.status === 'VOIDED') return false;
      if (typeF && e.type !== typeF) return false;
      if (accF && e.accountId !== accF && e.toAccountId !== accF) return false;
      if (catF && e.categoryId !== catF) return false;
      if (tagNorm && !(e.tags || []).some((t) => t.toLowerCase() === tagNorm)) return false;
      if (fromD && e.date < fromD) return false;
      if (toD && e.date > toD) return false;
      return true;
    })
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || a.entryId.localeCompare(b.entryId));
}

function addToBucket(
  map: Record<string, ClubFinanceBucketSummary>,
  key: string,
  label: string,
  type: 'INCOME' | 'EXPENSE',
  amount: number
): void {
  if (!map[key]) {
    map[key] = { key, label, income: 0, expense: 0, net: 0, count: 0 };
  }
  if (type === 'INCOME') {
    map[key].income += amount;
  } else {
    map[key].expense += amount;
  }
  map[key].net = map[key].income - map[key].expense;
  map[key].count += 1;
}

/** 衍生餘額與多維度統計純函式（opening + INCOME - EXPENSE ± TRANSFER；VOIDED 嚴格排除） */
export function clubComputeFinanceSummary(
  ledger: ClubFinanceLedgerDoc,
  config: ClubFinanceConfigDoc,
  subsetEntries?: ClubFinanceEntryRecord[]
): ClubFinanceSummaryView {
  const sourceEntries = subsetEntries || ledger.entries || [];
  const accountMap: Record<string, ClubFinanceAccountSummary> = {};
  const categoryLabelById: Record<string, string> = {};

  for (const cat of config.categories || []) {
    categoryLabelById[cat.categoryId] = cat.label;
  }
  for (const acc of config.accounts || []) {
    const opening = Number.isSafeInteger(ledger.openingBalances?.[acc.accountId])
      ? ledger.openingBalances[acc.accountId]
      : 0;
    accountMap[acc.accountId] = {
      accountId: acc.accountId,
      accountName: acc.name,
      accountType: acc.accountType,
      openingBalance: opening,
      income: 0,
      expense: 0,
      transferIn: 0,
      transferOut: 0,
      closingBalance: opening,
    };
  }
  // 確保期初餘額中出現的歷史帳戶也納入統計
  for (const accId of Object.keys(ledger.openingBalances || {})) {
    if (!accountMap[accId]) {
      const opening = ledger.openingBalances[accId] || 0;
      accountMap[accId] = {
        accountId: accId,
        accountName: accId,
        accountType: 'OTHER',
        openingBalance: opening,
        income: 0,
        expense: 0,
        transferIn: 0,
        transferOut: 0,
        closingBalance: opening,
      };
    }
  }

  const ensureAccount = (accId: string): ClubFinanceAccountSummary => {
    if (!accountMap[accId]) {
      accountMap[accId] = {
        accountId: accId,
        accountName: accId,
        accountType: 'OTHER',
        openingBalance: 0,
        income: 0,
        expense: 0,
        transferIn: 0,
        transferOut: 0,
        closingBalance: 0,
      };
    }
    return accountMap[accId];
  };

  let postedCount = 0;
  let voidedCount = 0;
  let totalIncome = 0;
  let totalExpense = 0;
  const catBuckets: Record<string, ClubFinanceBucketSummary> = {};
  const tagBuckets: Record<string, ClubFinanceBucketSummary> = {};
  const monthBuckets: Record<string, ClubFinanceBucketSummary> = {};

  for (const entry of sourceEntries) {
    if (entry.status === 'VOIDED') {
      voidedCount += 1;
      continue;
    }
    postedCount += 1;
    const amt = entry.amount;

    if (entry.type === 'TRANSFER') {
      const fromAcc = ensureAccount(entry.accountId);
      fromAcc.transferOut += amt;
      if (entry.toAccountId) {
        const toAcc = ensureAccount(entry.toAccountId);
        toAcc.transferIn += amt;
      }
      continue;
    }

    const acc = ensureAccount(entry.accountId);
    if (entry.type === 'INCOME') {
      acc.income += amt;
      totalIncome += amt;
    } else {
      acc.expense += amt;
      totalExpense += amt;
    }

    const catId = entry.categoryId || 'uncategorized';
    const catLabel = categoryLabelById[catId] || catId;
    addToBucket(catBuckets, catId, catLabel, entry.type, amt);

    const monthKey = entry.date.slice(0, 7);
    addToBucket(monthBuckets, monthKey, monthKey, entry.type, amt);

    for (const tag of entry.tags || []) {
      addToBucket(tagBuckets, tag.toLowerCase(), tag, entry.type, amt);
    }
  }

  const byAccount: ClubFinanceAccountSummary[] = Object.keys(accountMap).map((id) => {
    const a = accountMap[id];
    const closing = a.openingBalance + a.income - a.expense + a.transferIn - a.transferOut;
    return { ...a, closingBalance: closing };
  });

  const totalOpeningBalance = byAccount.reduce((sum, a) => sum + a.openingBalance, 0);
  const netChange = totalIncome - totalExpense;
  const totalClosingBalance = totalOpeningBalance + netChange;

  return {
    termId: ledger.termId,
    ...(ledger.label ? { label: ledger.label } : {}),
    status: ledger.status,
    startDate: ledger.startDate,
    ...(ledger.closingSnapshot?.settlementDate ? { settlementDate: ledger.closingSnapshot.settlementDate } : {}),
    currency: config.currency || 'TWD',
    postedCount,
    voidedCount,
    totalOpeningBalance,
    totalIncome,
    totalExpense,
    netChange,
    totalClosingBalance,
    byAccount,
    byCategory: Object.values(catBuckets).sort((a, b) => b.income + b.expense - (a.income + a.expense)),
    byTag: Object.values(tagBuckets).sort((a, b) => b.income + b.expense - (a.income + a.expense)),
    byMonth: Object.values(monthBuckets).sort((a, b) => a.key.localeCompare(b.key)),
  };
}

/** 建立去識別化會員財務彙總視圖（僅保留彙總與統計，零明細、零備註、零帳號提示） */
export function clubBuildMemberFinanceSummaryView(
  ledger: ClubFinanceLedgerDoc | null,
  config: ClubFinanceConfigDoc,
  projectedAt: string
): ClubMemberFinanceSummaryView {
  if (!config.memberSummaryVisible || !ledger) {
    return { visible: Boolean(config.memberSummaryVisible), summary: null, projectedAt };
  }
  return {
    visible: true,
    summary: clubComputeFinanceSummary(ledger, config),
    projectedAt,
  };
}
