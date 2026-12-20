/**
 * @layer app-actions
 * @responsibility 演講會財務報表產出（Markdown / A4 HTML / CSV）與彈性交接結算＋期初餘額結轉 Actions（2 個）
 * @sideEffects 讀取設定與帳本、鎖定本屆加密帳本並結轉期末餘額至下屆期初、寫入 CLUB_FINANCE_TERM_CLOSE 稽核
 * @invariants 彈性交接結算允許原財務長 (treas)、原會長 (pres / ADMIN) 或 OWNER 手動指定 settlementDate 執行
 */

import { CORE_DEFAULTS, GasAppError, baseAppendAuditLog, type CoreActionDefinition } from 'gas-core';
import { CLUB_ERRORS, clubBuildFinanceLedgerFileName } from '../config';
import { clubValidateFinanceLedgerDoc } from '../hooks/finance-validators';
import type { ClubFinanceClosingSnapshot, ClubFinanceLedgerDoc, ClubFinanceReportContext } from '../types';
import { CLUB_FINANCE_REPORT_RENDERERS } from '../utils/finance-report-renderers';
import { clubComputeFinanceSummary, clubFilterFinanceEntries } from '../utils/finance-utils';
import {
  clubAssertFinanceClosePermission,
  clubAssertValidFinanceTermId,
  clubLoadFinanceConfig,
  clubLoadFinanceLedger,
  clubSyncFinanceIndexAndProjection,
  clubWriteFinanceVaultJson,
} from './finance-helpers';
import { clubLoadSettings } from './helpers';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function addDaysIso(dateStr: string, days: number): string {
  const dt = new Date(`${dateStr}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/** 建立財務報表與彈性交接結算 Actions（2 個） */
export function clubCreateFinanceHandoverActions(): Record<string, CoreActionDefinition> {
  return {
    'club.finance.report.generate': {
      minRole: 'EDITOR',
      isWriteAction: false,
      handler: (ctx, payload) => {
        const termId = clubAssertValidFinanceTermId(payload.termId);
        const config = clubLoadFinanceConfig(ctx).data;
        const settings = clubLoadSettings(ctx).data;
        const ledger = clubLoadFinanceLedger(ctx, termId).data;

        const fromDate = payload.fromDate ? String(payload.fromDate).trim() : undefined;
        const toDate = payload.toDate ? String(payload.toDate).trim() : undefined;
        if ((fromDate && !ISO_DATE_RE.test(fromDate)) || (toDate && !ISO_DATE_RE.test(toDate))) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'fromDate 與 toDate 必須為 YYYY-MM-DD 格式');
        }
        const hasFilter = Boolean(fromDate || toDate || payload.tag || payload.categoryId || payload.accountId);
        const entries = clubFilterFinanceEntries(ledger.entries, {
          fromDate,
          toDate,
          tag: payload.tag as string | undefined,
          categoryId: payload.categoryId as string | undefined,
          accountId: payload.accountId as string | undefined,
          includeVoided: payload.includeVoided !== false,
        });
        const summary = clubComputeFinanceSummary(ledger, config, hasFilter ? entries : undefined);

        const accountNameById: Record<string, string> = {};
        for (const a of config.accounts) accountNameById[a.accountId] = a.name;
        const categoryLabelById: Record<string, string> = {};
        for (const c of config.categories) categoryLabelById[c.categoryId] = c.label;

        const reportCtx: ClubFinanceReportContext = {
          clubName: settings.clubName,
          summary,
          entries,
          accountNameById,
          categoryLabelById,
          ...(payload.outgoingTreasurerName
            ? { outgoingTreasurerName: String(payload.outgoingTreasurerName).trim() }
            : {}),
          ...(payload.incomingTreasurerName
            ? { incomingTreasurerName: String(payload.incomingTreasurerName).trim() }
            : ledger.closingSnapshot?.incomingTreasurerName
              ? { incomingTreasurerName: ledger.closingSnapshot.incomingTreasurerName }
              : {}),
          ...(payload.presidentName ? { presidentName: String(payload.presidentName).trim() } : {}),
          ...(payload.handoverNote
            ? { handoverNote: String(payload.handoverNote).trim() }
            : ledger.closingSnapshot?.handoverNote
              ? { handoverNote: ledger.closingSnapshot.handoverNote }
              : {}),
          generatedAt: new Date().toISOString(),
        };

        return {
          summary,
          markdown: CLUB_FINANCE_REPORT_RENDERERS.markdown(reportCtx),
          handoverHtml: CLUB_FINANCE_REPORT_RENDERERS['handover-a4-html'](reportCtx),
          csv: CLUB_FINANCE_REPORT_RENDERERS.csv(reportCtx),
        };
      },
    },

    'club.finance.term.close': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload, auth) => {
        // 彈性交接結算：原財務長 (treas)、原會長 (pres / ADMIN) 或 OWNER 皆可於交接前手動設定結算日
        clubAssertFinanceClosePermission(ctx);
        const termId = clubAssertValidFinanceTermId(payload.termId);
        const settlementDate = String(payload.settlementDate || '').trim();
        if (!ISO_DATE_RE.test(settlementDate)) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'settlementDate (YYYY-MM-DD) 為必填');
        }
        const nextTermId = payload.nextTermId ? clubAssertValidFinanceTermId(payload.nextTermId) : undefined;
        if (nextTermId && nextTermId === termId) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'nextTermId 不可與本屆 termId 相同');
        }

        const config = clubLoadFinanceConfig(ctx).data;
        const loaded = clubLoadFinanceLedger(ctx, termId);
        const doc = loaded.data;
        if (doc.status === 'CLOSED') {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_FINANCE_TERM_CLOSED, `任期 (${termId}) 已完成結算，不可重複結帳`);
        }

        // 若目標下屆帳本已結算鎖定，提前阻擋避免半殘狀態
        const nextStart =
          payload.nextStartDate && ISO_DATE_RE.test(String(payload.nextStartDate).trim())
            ? String(payload.nextStartDate).trim()
            : addDaysIso(settlementDate, 1);
        const nextLoaded = nextTermId ? clubLoadFinanceLedger(ctx, nextTermId, nextStart) : null;
        if (nextLoaded && nextLoaded.data.status === 'CLOSED') {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_FINANCE_TERM_CLOSED,
            `目標下屆任期 (${nextTermId}) 已為結算狀態，無法結轉期初餘額`
          );
        }

        const actor = ctx.identity ? ctx.identity.email : 'treasurer';
        const nowIso = new Date().toISOString();
        const summary = clubComputeFinanceSummary(doc, config);
        const closingBalancesByAccount: Record<string, number> = {};
        for (const a of summary.byAccount) {
          closingBalancesByAccount[a.accountId] = a.closingBalance;
        }

        const snapshot: ClubFinanceClosingSnapshot = {
          settlementDate,
          ...(nextTermId ? { nextTermId } : {}),
          totalOpeningBalance: summary.totalOpeningBalance,
          totalIncome: summary.totalIncome,
          totalExpense: summary.totalExpense,
          netChange: summary.netChange,
          totalClosingBalance: summary.totalClosingBalance,
          closingBalancesByAccount,
          ...(payload.handoverNote ? { handoverNote: String(payload.handoverNote).trim().slice(0, 500) } : {}),
          ...(payload.incomingTreasurerName
            ? { incomingTreasurerName: String(payload.incomingTreasurerName).trim().slice(0, 60) }
            : {}),
          closedAt: nowIso,
          closedBy: actor,
        };

        doc.status = 'CLOSED';
        doc.closingSnapshot = snapshot;
        doc.updatedAt = nowIso;
        doc.updatedBy = actor;

        const wRes = clubWriteFinanceVaultJson(
          ctx,
          clubBuildFinanceLedgerFileName(termId),
          doc,
          payload.expectedLastUpdated !== undefined ? (payload.expectedLastUpdated as string | null) : loaded.lastUpdated,
          (d) => clubValidateFinanceLedgerDoc(d, config),
          auth.deviceId
        );
        clubSyncFinanceIndexAndProjection(ctx, doc, config);

        // 自動將各帳戶期末餘額 1 元不差結轉至下屆期初餘額
        let carriedToNextTermId: string | null = null;
        if (nextTermId && nextLoaded) {
          const nextDoc: ClubFinanceLedgerDoc = {
            ...nextLoaded.data,
            startDate: nextLoaded.exists ? nextLoaded.data.startDate : nextStart,
            openingBalances: { ...closingBalancesByAccount },
            updatedAt: nowIso,
            updatedBy: actor,
          };
          clubWriteFinanceVaultJson(
            ctx,
            clubBuildFinanceLedgerFileName(nextTermId),
            nextDoc,
            nextLoaded.lastUpdated,
            (d) => clubValidateFinanceLedgerDoc(d, config),
            auth.deviceId
          );
          clubSyncFinanceIndexAndProjection(ctx, nextDoc, config);
          carriedToNextTermId = nextDoc.termId;
        }

        baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
          action: 'CLUB_FINANCE_TERM_CLOSE',
          actor,
          resourceKey: wRes.resourceKey,
          settlementDate,
          nextTermId: nextTermId || null,
          totalClosingBalance: summary.totalClosingBalance,
        });

        return {
          lastUpdated: wRes.lastUpdated,
          termId,
          closingSnapshot: snapshot,
          carriedToNextTermId,
        };
      },
    },
  };
}
