/**
 * @layer app-actions
 * @responsibility 演講會財務設定、帳本明細、會員去識別化彙總、收支入帳與作廢 Actions（7 個，另匯入交接報表／結算 2 個共 9 個）
 * @sideEffects 讀寫加密區 _vault/club-finance-*、寫入 WAL 稽核並投影去識別化會員彙總 member/club-member-finance-summary.json
 * @invariants 財務長 (treas) 專責編輯；非 treas 代理必帶 proxyReason；交接結算允許 treas/pres/OWNER；嚴禁輸出至 public/
 */

import {
  CORE_DEFAULTS,
  CORE_ERRORS,
  GasAppError,
  baseAppendAuditLog,
  type CoreActionDefinition,
} from 'gas-core';
import { CLUB_ERRORS, CLUB_FILES, CLUB_LIMITS, clubBuildFinanceLedgerFileName } from '../config';
import { clubRebuildFinanceSummaryProjection } from '../hooks/finance-projections';
import { clubValidateFinanceConfigDoc, clubValidateFinanceLedgerDoc } from '../hooks/finance-validators';
import type {
  ClubFinanceConfigDoc,
  ClubFinanceEntryRecord,
  ClubFinanceEntryType,
  ClubFinanceLedgerDoc,
} from '../types';
import {
  clubBuildMemberFinanceSummaryView,
  clubComputeFinanceSummary,
  clubFilterFinanceEntries,
  clubNormalizeFinanceTags,
} from '../utils/finance-utils';
import { clubCreateFinanceHandoverActions } from './finance-handover';
import {
  clubAppendFinanceProxyAuditIfNeeded,
  clubAssertFinanceWriteOrProxy,
  clubAssertValidFinanceTermId,
  clubLoadFinanceConfig,
  clubLoadFinanceLedger,
  clubLoadFinanceTermsIndex,
  clubRefreshClosingSnapshotIfClosed,
  clubSyncFinanceIndexAndProjection,
  clubWriteFinanceVaultJson,
} from './finance-helpers';

function generateNextEntryId(termId: string, entries: ClubFinanceEntryRecord[]): string {
  const prefix = `FIN-${termId}-`;
  let maxSeq = 0;
  for (const e of entries) {
    if (e.entryId.startsWith(prefix)) {
      const n = Number(e.entryId.slice(prefix.length));
      if (Number.isInteger(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

/** 建立財務收支、餘額統計與彈性交接結算 Actions（9 個） */
export function clubCreateFinanceActions(): Record<string, CoreActionDefinition> {
  return {
    'club.finance.config.get': {
      minRole: 'EDITOR',
      isWriteAction: false,
      handler: (ctx) => {
        const loaded = clubLoadFinanceConfig(ctx);
        return { config: loaded.data, lastUpdated: loaded.lastUpdated };
      },
    },

    'club.finance.config.update': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload, auth) => {
        const proxyCheck = clubAssertFinanceWriteOrProxy(ctx, payload.proxyReason);
        const patch = payload.patch as Partial<ClubFinanceConfigDoc> | undefined;
        if (!patch || typeof patch !== 'object') {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'patch 物件為必填');
        }

        const loaded = clubLoadFinanceConfig(ctx);
        const prev = loaded.data;
        const actor = ctx.identity ? ctx.identity.email : 'treasurer';
        const nowIso = new Date().toISOString();

        const nextDoc: ClubFinanceConfigDoc = {
          currency: patch.currency !== undefined ? String(patch.currency).trim().toUpperCase() : prev.currency,
          memberSummaryVisible:
            patch.memberSummaryVisible !== undefined ? Boolean(patch.memberSummaryVisible) : prev.memberSummaryVisible,
          accounts: Array.isArray(patch.accounts) ? patch.accounts : prev.accounts,
          categories: Array.isArray(patch.categories) ? patch.categories : prev.categories,
          suggestedTags: Array.isArray(patch.suggestedTags)
            ? clubNormalizeFinanceTags(patch.suggestedTags)
            : prev.suggestedTags,
          updatedAt: nowIso,
          updatedBy: actor,
        };

        const wRes = clubWriteFinanceVaultJson(
          ctx,
          CLUB_FILES.FINANCE_CONFIG,
          nextDoc,
          payload.expectedLastUpdated !== undefined ? (payload.expectedLastUpdated as string | null) : loaded.lastUpdated,
          clubValidateFinanceConfigDoc,
          auth.deviceId
        );
        clubAppendFinanceProxyAuditIfNeeded(ctx, proxyCheck, wRes.resourceKey);
        clubRebuildFinanceSummaryProjection(ctx);
        return { lastUpdated: wRes.lastUpdated, config: nextDoc };
      },
    },

    'club.finance.term.list': {
      minRole: 'EDITOR',
      isWriteAction: false,
      handler: (ctx) => {
        const idx = clubLoadFinanceTermsIndex(ctx).data;
        return { terms: idx.terms, total: idx.terms.length };
      },
    },

    'club.finance.ledger.get': {
      minRole: 'EDITOR',
      isWriteAction: false,
      handler: (ctx, payload) => {
        const termId = clubAssertValidFinanceTermId(payload.termId);
        const config = clubLoadFinanceConfig(ctx).data;
        const loaded = clubLoadFinanceLedger(ctx, termId);
        const filtered = clubFilterFinanceEntries(loaded.data.entries, {
          type: payload.type as string | undefined,
          accountId: payload.accountId as string | undefined,
          categoryId: payload.categoryId as string | undefined,
          tag: payload.tag as string | undefined,
          fromDate: payload.fromDate as string | undefined,
          toDate: payload.toDate as string | undefined,
          includeVoided: Boolean(payload.includeVoided),
        });
        const summary = clubComputeFinanceSummary(loaded.data, config);
        return { ledger: loaded.data, entries: filtered, summary, lastUpdated: loaded.lastUpdated };
      },
    },

    'club.finance.summary.get': {
      minRole: 'MEMBER',
      isWriteAction: false,
      handler: (ctx, payload) => {
        const isStaff = ctx.role === 'EDITOR' || ctx.role === 'ADMIN' || ctx.role === 'OWNER';
        const config = clubLoadFinanceConfig(ctx).data;
        if (!isStaff && !config.memberSummaryVisible) {
          throw new GasAppError(CORE_ERRORS.ERR_CORE_AUTHZ_FORBIDDEN, '分會目前未開放一般會員查閱財務彙總');
        }

        let targetTermId = payload.termId ? clubAssertValidFinanceTermId(payload.termId) : '';
        if (!targetTermId) {
          const terms = clubLoadFinanceTermsIndex(ctx).data.terms;
          const latestOpen = terms.find((t) => t.status === 'OPEN');
          targetTermId = latestOpen ? latestOpen.termId : terms[0]?.termId || '';
        }
        const loadedLedger = targetTermId ? clubLoadFinanceLedger(ctx, targetTermId) : null;
        const ledger = loadedLedger && loadedLedger.exists ? loadedLedger.data : null;
        return clubBuildMemberFinanceSummaryView(ledger, config, new Date().toISOString());
      },
    },

    'club.finance.entry.upsert': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload, auth) => {
        const proxyCheck = clubAssertFinanceWriteOrProxy(ctx, payload.proxyReason);
        const termId = clubAssertValidFinanceTermId(payload.termId);
        const raw = payload.entry as Partial<ClubFinanceEntryRecord> | undefined;
        if (!raw || typeof raw !== 'object') {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_FINANCE_INVALID_ENTRY, 'entry 物件為必填');
        }

        const config = clubLoadFinanceConfig(ctx).data;
        const startDateOpt = payload.startDate ? String(payload.startDate).trim() : undefined;
        const loaded = clubLoadFinanceLedger(ctx, termId, startDateOpt || String(raw.date || '').trim() || undefined);
        const doc: ClubFinanceLedgerDoc = {
          ...loaded.data,
          ...(payload.label !== undefined ? { label: String(payload.label).trim().slice(0, 60) } : {}),
          ...(startDateOpt && !loaded.exists ? { startDate: startDateOpt } : {}),
          openingBalances: {
            ...(loaded.data.openingBalances || {}),
            ...(payload.openingBalances && typeof payload.openingBalances === 'object'
              ? (payload.openingBalances as Record<string, number>)
              : {}),
          },
          entries: loaded.data.entries.map((e) => ({ ...e })),
        };

        let validatedUnlockReason = '';
        if (doc.status === 'CLOSED') {
          const reason = String(payload.unlockReason || '').trim();
          if (reason.length < CLUB_LIMITS.CHANGE_REASON_MIN_CHARS) {
            throw new GasAppError(
              CLUB_ERRORS.ERR_CLUB_FINANCE_TERM_CLOSED,
              `任期 (${termId}) 已完成交接結算鎖定，若須補修正請提供 unlockReason`
            );
          }
          validatedUnlockReason = reason;
        }

        const actor = ctx.identity ? ctx.identity.email : 'treasurer';
        const nowIso = new Date().toISOString();
        const entryId = raw.entryId ? String(raw.entryId).trim() : generateNextEntryId(termId, doc.entries);
        const existingIdx = doc.entries.findIndex((e) => e.entryId === entryId);
        const existing = existingIdx >= 0 ? doc.entries[existingIdx] : null;
        if (existing?.status === 'VOIDED') {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_FINANCE_INVALID_ENTRY, `已作廢之分錄 (${entryId}) 不可再編輯`);
        }

        const entryType = (raw.type || existing?.type) as ClubFinanceEntryType;
        const nextEntry: ClubFinanceEntryRecord = {
          entryId,
          date: raw.date !== undefined ? String(raw.date).trim() : existing?.date || '',
          type: entryType,
          amount: raw.amount !== undefined ? Number(raw.amount) : existing?.amount ?? 0,
          accountId: raw.accountId !== undefined ? String(raw.accountId).trim() : existing?.accountId || '',
          ...(entryType === 'TRANSFER'
            ? {
                toAccountId:
                  raw.toAccountId !== undefined ? String(raw.toAccountId).trim() : existing?.toAccountId || '',
              }
            : {}),
          ...(entryType !== 'TRANSFER'
            ? {
                categoryId: raw.categoryId !== undefined ? String(raw.categoryId).trim() : existing?.categoryId || '',
              }
            : {}),
          title: raw.title !== undefined ? String(raw.title).trim().slice(0, 100) : existing?.title || '',
          ...(raw.note !== undefined
            ? String(raw.note).trim()
              ? { note: String(raw.note).trim().slice(0, 500) }
              : {}
            : existing?.note
              ? { note: existing.note }
              : {}),
          tags: raw.tags !== undefined ? clubNormalizeFinanceTags(raw.tags) : existing?.tags || [],
          ...(raw.receiptNo !== undefined
            ? String(raw.receiptNo).trim()
              ? { receiptNo: String(raw.receiptNo).trim().slice(0, 60) }
              : {}
            : existing?.receiptNo
              ? { receiptNo: existing.receiptNo }
              : {}),
          ...(raw.receiptUrl !== undefined
            ? String(raw.receiptUrl).trim()
              ? { receiptUrl: String(raw.receiptUrl).trim().slice(0, 300) }
              : {}
            : existing?.receiptUrl
              ? { receiptUrl: existing.receiptUrl }
              : {}),
          ...(raw.relatedMeetingId !== undefined
            ? String(raw.relatedMeetingId).trim()
              ? { relatedMeetingId: String(raw.relatedMeetingId).trim() }
              : {}
            : existing?.relatedMeetingId
              ? { relatedMeetingId: existing.relatedMeetingId }
              : {}),
          ...(raw.relatedVenueId !== undefined
            ? String(raw.relatedVenueId).trim()
              ? { relatedVenueId: String(raw.relatedVenueId).trim() }
              : {}
            : existing?.relatedVenueId
              ? { relatedVenueId: existing.relatedVenueId }
              : {}),
          ...(raw.relatedPeriodId !== undefined
            ? String(raw.relatedPeriodId).trim()
              ? { relatedPeriodId: String(raw.relatedPeriodId).trim() }
              : {}
            : existing?.relatedPeriodId
              ? { relatedPeriodId: existing.relatedPeriodId }
              : {}),
          ...(raw.relatedMemberId !== undefined
            ? String(raw.relatedMemberId).trim()
              ? { relatedMemberId: String(raw.relatedMemberId).trim().toUpperCase() }
              : {}
            : existing?.relatedMemberId
              ? { relatedMemberId: existing.relatedMemberId }
              : {}),
          status: 'POSTED',
          createdAt: existing?.createdAt || nowIso,
          createdBy: existing?.createdBy || actor,
          updatedAt: nowIso,
          updatedBy: actor,
        };

        if (existingIdx >= 0) {
          doc.entries[existingIdx] = nextEntry;
        } else {
          doc.entries.push(nextEntry);
        }
        doc.updatedAt = nowIso;
        doc.updatedBy = actor;
        clubRefreshClosingSnapshotIfClosed(doc, config);

        const wRes = clubWriteFinanceVaultJson(
          ctx,
          clubBuildFinanceLedgerFileName(termId),
          doc,
          payload.expectedLastUpdated !== undefined ? (payload.expectedLastUpdated as string | null) : loaded.lastUpdated,
          (d) => clubValidateFinanceLedgerDoc(d, config),
          auth.deviceId
        );
        clubSyncFinanceIndexAndProjection(ctx, doc, config);
        clubAppendFinanceProxyAuditIfNeeded(ctx, proxyCheck, `${wRes.resourceKey}#${entryId}`);
        if (validatedUnlockReason) {
          baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
            action: 'CLUB_FINANCE_UNLOCK_EDIT',
            actor,
            resourceKey: `${wRes.resourceKey}#${entryId}`,
            unlockReason: validatedUnlockReason,
          });
        }
        baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
          action: 'CLUB_FINANCE_ENTRY_UPSERT',
          actor,
          resourceKey: `${wRes.resourceKey}#${entryId}`,
          entryType: nextEntry.type,
          amount: nextEntry.amount,
        });

        const summary = clubComputeFinanceSummary(doc, config);
        return { lastUpdated: wRes.lastUpdated, entry: nextEntry, summary };
      },
    },

    'club.finance.entry.void': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload, auth) => {
        const proxyCheck = clubAssertFinanceWriteOrProxy(ctx, payload.proxyReason);
        const termId = clubAssertValidFinanceTermId(payload.termId);
        const entryId = String(payload.entryId || '').trim();
        const voidReason = String(payload.voidReason || '').trim();
        if (!entryId || voidReason.length < CLUB_LIMITS.CHANGE_REASON_MIN_CHARS) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_FINANCE_INVALID_ENTRY,
            `entryId 與至少 ${CLUB_LIMITS.CHANGE_REASON_MIN_CHARS} 字之 voidReason 為必填`
          );
        }

        const config = clubLoadFinanceConfig(ctx).data;
        const loaded = clubLoadFinanceLedger(ctx, termId);
        const doc = loaded.data;
        if (!loaded.exists) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到任期財務帳本 (${termId})`);
        }
        let validatedUnlockReason = '';
        if (doc.status === 'CLOSED') {
          const reason = String(payload.unlockReason || '').trim();
          if (reason.length < CLUB_LIMITS.CHANGE_REASON_MIN_CHARS) {
            throw new GasAppError(
              CLUB_ERRORS.ERR_CLUB_FINANCE_TERM_CLOSED,
              `任期 (${termId}) 已完成交接結算鎖定，若須作廢補修正請提供 unlockReason`
            );
          }
          validatedUnlockReason = reason;
        }

        const target = doc.entries.find((e) => e.entryId === entryId);
        if (!target) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到財務分錄 (${entryId})`);
        }
        if (target.status === 'VOIDED') {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_FINANCE_INVALID_ENTRY, `分錄 (${entryId}) 已為作廢狀態`);
        }

        const actor = ctx.identity ? ctx.identity.email : 'treasurer';
        const nowIso = new Date().toISOString();
        target.status = 'VOIDED';
        target.voidReason = voidReason.slice(0, CLUB_LIMITS.CHANGE_REASON_MAX_CHARS);
        target.voidedAt = nowIso;
        target.voidedBy = actor;
        target.updatedAt = nowIso;
        target.updatedBy = actor;
        doc.updatedAt = nowIso;
        doc.updatedBy = actor;
        clubRefreshClosingSnapshotIfClosed(doc, config);

        const wRes = clubWriteFinanceVaultJson(
          ctx,
          clubBuildFinanceLedgerFileName(termId),
          doc,
          payload.expectedLastUpdated !== undefined ? (payload.expectedLastUpdated as string | null) : loaded.lastUpdated,
          (d) => clubValidateFinanceLedgerDoc(d, config),
          auth.deviceId
        );
        clubSyncFinanceIndexAndProjection(ctx, doc, config);
        clubAppendFinanceProxyAuditIfNeeded(ctx, proxyCheck, `${wRes.resourceKey}#${entryId}`);
        if (validatedUnlockReason) {
          baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
            action: 'CLUB_FINANCE_UNLOCK_EDIT',
            actor,
            resourceKey: `${wRes.resourceKey}#${entryId}`,
            unlockReason: validatedUnlockReason,
          });
        }
        baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
          action: 'CLUB_FINANCE_ENTRY_VOID',
          actor,
          resourceKey: `${wRes.resourceKey}#${entryId}`,
          voidReason: target.voidReason,
        });

        return { lastUpdated: wRes.lastUpdated, entry: target, summary: clubComputeFinanceSummary(doc, config) };
      },
    },

    ...clubCreateFinanceHandoverActions(),
  };
}
