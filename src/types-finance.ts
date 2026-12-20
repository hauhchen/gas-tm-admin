/**
 * @layer app-types
 * @responsibility 演講會財務收支、多帳戶衍生餘額、分類與 Tag 統計及彈性交接結算型別契約
 * @sideEffects 無（純型別定義）
 * @invariants 禁用 enum 與 namespace；會員彙總視圖型別嚴格不含逐筆明細、備註、收據與帳戶帳號提示
 */

export type ClubFinanceAccountType = 'CASH' | 'BANK' | 'EWALLET' | 'OTHER';

export type ClubFinanceEntryType = 'INCOME' | 'EXPENSE' | 'TRANSFER';

export type ClubFinanceEntryStatus = 'POSTED' | 'VOIDED';

export type ClubFinanceTermStatus = 'OPEN' | 'CLOSED';

export interface ClubFinanceAccountRecord {
  accountId: string;
  name: string;
  accountType: ClubFinanceAccountType;
  accountHint?: string;
  active: boolean;
}

export interface ClubFinanceCategoryRecord {
  categoryId: string;
  label: string;
  flow: 'INCOME' | 'EXPENSE' | 'BOTH';
  active: boolean;
}

export interface ClubFinanceConfigDoc {
  currency: string;
  memberSummaryVisible: boolean;
  accounts: ClubFinanceAccountRecord[];
  categories: ClubFinanceCategoryRecord[];
  suggestedTags: string[];
  updatedAt: string;
  updatedBy?: string;
}

export interface ClubFinanceEntryRecord {
  entryId: string;
  date: string;
  type: ClubFinanceEntryType;
  amount: number;
  accountId: string;
  toAccountId?: string;
  categoryId?: string;
  title: string;
  note?: string;
  tags: string[];
  receiptNo?: string;
  receiptUrl?: string;
  relatedMeetingId?: string;
  relatedVenueId?: string;
  relatedPeriodId?: string;
  relatedMemberId?: string;
  status: ClubFinanceEntryStatus;
  voidReason?: string;
  voidedAt?: string;
  voidedBy?: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface ClubFinanceClosingSnapshot {
  settlementDate: string;
  nextTermId?: string;
  totalOpeningBalance: number;
  totalIncome: number;
  totalExpense: number;
  netChange: number;
  totalClosingBalance: number;
  closingBalancesByAccount: Record<string, number>;
  handoverNote?: string;
  incomingTreasurerName?: string;
  closedAt: string;
  closedBy: string;
}

export interface ClubFinanceLedgerDoc {
  termId: string;
  label?: string;
  startDate: string;
  status: ClubFinanceTermStatus;
  openingBalances: Record<string, number>;
  entries: ClubFinanceEntryRecord[];
  closingSnapshot?: ClubFinanceClosingSnapshot;
  updatedAt: string;
  updatedBy?: string;
}

export interface ClubFinanceTermIndexEntry {
  termId: string;
  label?: string;
  startDate: string;
  status: ClubFinanceTermStatus;
  settlementDate?: string;
  totalClosingBalance: number;
  entryCount: number;
  updatedAt: string;
}

export interface ClubFinanceTermsIndexDoc {
  terms: ClubFinanceTermIndexEntry[];
  updatedAt: string;
}

export interface ClubFinanceAccountSummary {
  accountId: string;
  accountName: string;
  accountType: ClubFinanceAccountType;
  openingBalance: number;
  income: number;
  expense: number;
  transferIn: number;
  transferOut: number;
  closingBalance: number;
}

export interface ClubFinanceBucketSummary {
  key: string;
  label: string;
  income: number;
  expense: number;
  net: number;
  count: number;
}

export interface ClubFinanceSummaryView {
  termId: string;
  label?: string;
  status: ClubFinanceTermStatus;
  startDate: string;
  settlementDate?: string;
  currency: string;
  postedCount: number;
  voidedCount: number;
  totalOpeningBalance: number;
  totalIncome: number;
  totalExpense: number;
  netChange: number;
  totalClosingBalance: number;
  byAccount: ClubFinanceAccountSummary[];
  byCategory: ClubFinanceBucketSummary[];
  byTag: ClubFinanceBucketSummary[];
  byMonth: ClubFinanceBucketSummary[];
}

/** 一般會員去識別化財務彙總投影（member/club-member-finance-summary.json，零逐筆明細、備註、TM-XXX 與帳號提示） */
export interface ClubMemberFinanceSummaryView {
  visible: boolean;
  summary: ClubFinanceSummaryView | null;
  projectedAt: string;
}

export interface ClubFinanceReportContext {
  clubName: string;
  summary: ClubFinanceSummaryView;
  entries: ClubFinanceEntryRecord[];
  accountNameById: Record<string, string>;
  categoryLabelById: Record<string, string>;
  outgoingTreasurerName?: string;
  incomingTreasurerName?: string;
  presidentName?: string;
  handoverNote?: string;
  generatedAt: string;
}
