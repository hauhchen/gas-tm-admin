/**
 * @layer app-actions
 * @responsibility 分會自有設備與借用資產管理 Actions（club.asset.list / upsert / transferCustody / returnOrRetire / report.generate，共 5 個）
 * @sideEffects 透過 coreMutateSsot 讀寫 data/club-assets.json 並於非 SAA 異動時自動寫入 CLUB_ASSET_NON_SAA_CHANGE WAL 稽核
 * @invariants 平常由 SAA 主責；其他幹部變更必於寫入成功後強制留痕；全體會員可唯讀清冊（自動剝離敏感內部欄位）；public/ 零外洩
 */

import {
  CORE_DEFAULTS,
  GasAppError,
  baseAppendAuditLog,
  baseReadJson,
  coreMutateSsot,
  type CoreActionDefinition,
  type CoreLifecycleHooks,
  type CoreRequestContext,
} from 'gas-core';
import { CLUB_ERRORS, CLUB_FILES, CLUB_LIMITS } from '../config';
import type {
  ClubAssetCustodyRecord,
  ClubAssetRecord,
  ClubAssetReportContext,
  ClubAssetStatus,
  ClubAssetsDoc,
} from '../types';
import { CLUB_ASSET_REPORT_RENDERERS } from '../utils/asset-report-renderers';
import {
  clubBuildAssetRecord,
  clubComputeAssetSummary,
  clubFilterAssets,
  clubRedactAssetForMember,
} from '../utils/asset-utils';
import { clubResolvePublicDisplayName } from '../utils/member-utils';
import { clubLoadMembers, clubLoadSettings, clubResolveCallerAccess } from './helpers';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function loadAssetsDoc(ctx: CoreRequestContext): { data: ClubAssetsDoc; lastUpdated: string | null } {
  const res = baseReadJson<ClubAssetsDoc>(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, 'data', CLUB_FILES.ASSETS);
  if (res.ok && res.data && Array.isArray(res.data.assets)) {
    return { data: res.data, lastUpdated: res.lastUpdated };
  }
  return { data: { assets: [], updatedAt: new Date(0).toISOString() }, lastUpdated: null };
}

function generateNextAssetId(assets: ClubAssetRecord[]): string {
  let maxSeq = 0;
  for (const a of assets) {
    const m = a.assetId.match(/^AST-(\d+)$/i);
    if (m) {
      const n = Number(m[1]);
      if (n > maxSeq) maxSeq = n;
    }
  }
  return `AST-${String(maxSeq + 1).padStart(3, '0')}`;
}

/** 寫入成功後檢查操作者是否非當屆 SAA，若是則強制寫入 CLUB_ASSET_NON_SAA_CHANGE WAL 稽核 */
function recordNonSaaChangeAuditIfNeeded(
  ctx: CoreRequestContext,
  changeType: string,
  assetIds: string[],
  changeNote?: string
): void {
  const access = clubResolveCallerAccess(ctx);
  if (access.currentOfficerRoles.indexOf('saa') !== -1) {
    return;
  }
  const actor = ctx.identity ? ctx.identity.email : 'officer';
  baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
    action: 'CLUB_ASSET_NON_SAA_CHANGE',
    actor,
    actorRole: ctx.role,
    actorOfficerRoles: access.currentOfficerRoles,
    changeType,
    assetIds,
    resourceKey: `data/${CLUB_FILES.ASSETS}`,
    ...(changeNote ? { changeNote: changeNote.slice(0, 200) } : {}),
  });
}

function assertRetirePermission(ctx: CoreRequestContext): void {
  if (ctx.role === 'OWNER' || ctx.role === 'ADMIN') {
    return;
  }
  const roles = clubResolveCallerAccess(ctx).currentOfficerRoles;
  const allowed = roles.indexOf('saa') !== -1 || roles.indexOf('treas') !== -1 || roles.indexOf('pres') !== -1;
  if (!allowed) {
    throw new GasAppError(
      CLUB_ERRORS.ERR_CLUB_SCOPE_FORBIDDEN,
      '公產報廢除帳 (RETIRED) 僅限糾察員 (SAA)、財務長 (Treasurer)、會長或系統管理者執行'
    );
  }
}

/** 建立資產與借用設備管理 Actions（5 個） */
export function clubCreateAssetActions(hooks: CoreLifecycleHooks): Record<string, CoreActionDefinition> {
  return {
    'club.asset.list': {
      minRole: 'MEMBER',
      isWriteAction: false,
      handler: (ctx, payload) => {
        const isStaff = ctx.role === 'EDITOR' || ctx.role === 'ADMIN' || ctx.role === 'OWNER';
        const loaded = loadAssetsDoc(ctx);
        const filtered = clubFilterAssets(loaded.data.assets, {
          ownershipType: payload.ownershipType as string | undefined,
          status: payload.status as string | undefined,
          category: payload.category as string | undefined,
          custodianMemberId: payload.custodianMemberId as string | undefined,
          bringToRegularMeeting:
            payload.bringToRegularMeeting !== undefined ? Boolean(payload.bringToRegularMeeting) : undefined,
          includeClosed: Boolean(payload.includeClosed),
        });
        const assets = isStaff ? filtered : filtered.map(clubRedactAssetForMember);
        return { assets, total: assets.length, lastUpdated: loaded.lastUpdated };
      },
    },

    'club.asset.upsert': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload) => {
        const raw = payload.asset as Partial<ClubAssetRecord> | undefined;
        if (!raw || typeof raw !== 'object') {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'asset 物件為必填');
        }
        const loaded = loadAssetsDoc(ctx);
        const doc: ClubAssetsDoc = {
          assets: loaded.data.assets.map((a) => ({ ...a, custodyHistory: (a.custodyHistory || []).slice() })),
          updatedAt: loaded.data.updatedAt,
        };

        const actor = ctx.identity ? ctx.identity.email : 'saa';
        const nowIso = new Date().toISOString();
        const assetId = raw.assetId ? String(raw.assetId).trim() : generateNextAssetId(doc.assets);
        const existingIdx = doc.assets.findIndex((a) => a.assetId === assetId);
        const existing = existingIdx >= 0 ? doc.assets[existingIdx] : null;

        if (existing && (existing.status === 'RETURNED' || existing.status === 'RETIRED')) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
            `已歸還或已報廢之封存資產 (${assetId}) 不可透過 upsert 修改`
          );
        }
        const nextStatus = (raw.status || existing?.status || 'IN_USE') as ClubAssetStatus;
        if (nextStatus === 'RETURNED' || nextStatus === 'RETIRED') {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
            '歸還或報廢資產必須透過 club.asset.returnOrRetire 執行以確保完整稽核紀錄'
          );
        }

        const nextAsset = clubBuildAssetRecord(assetId, raw, existing, actor, nowIso);

        if (existingIdx >= 0) {
          doc.assets[existingIdx] = nextAsset;
        } else {
          doc.assets.push(nextAsset);
        }
        doc.updatedAt = nowIso;
        doc.updatedBy = actor;

        const result = coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: CLUB_FILES.ASSETS,
            payload: doc,
            expectedLastUpdated:
              payload.expectedLastUpdated !== undefined ? (payload.expectedLastUpdated as string | null) : loaded.lastUpdated,
          },
          hooks
        );
        recordNonSaaChangeAuditIfNeeded(
          ctx,
          existing ? 'UPSERT_UPDATE' : 'UPSERT_CREATE',
          [assetId],
          payload.changeNote ? String(payload.changeNote) : undefined
        );
        return { ...result, asset: nextAsset };
      },
    },

    'club.asset.transferCustody': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload) => {
        const rawIds = Array.isArray(payload.assetIds) ? payload.assetIds : [];
        const assetIds = Array.from(new Set(rawIds.map((id) => String(id || '').trim()).filter(Boolean)));
        const toMemberId = payload.toCustodianMemberId ? String(payload.toCustodianMemberId).trim().toUpperCase() : '';
        const toLabelInput = payload.toCustodianLabel ? String(payload.toCustodianLabel).trim().slice(0, 60) : '';
        if (assetIds.length === 0 || (!toMemberId && !toLabelInput)) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
            'assetIds 陣列與新保管人 (toCustodianMemberId 或 toCustodianLabel) 為必填'
          );
        }

        const transferDate = payload.transferDate
          ? String(payload.transferDate).trim()
          : new Date().toISOString().slice(0, 10);
        if (!ISO_DATE_RE.test(transferDate)) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'transferDate 必須為 YYYY-MM-DD 格式');
        }

        const loaded = loadAssetsDoc(ctx);
        const doc: ClubAssetsDoc = {
          assets: loaded.data.assets.map((a) => ({ ...a, custodyHistory: (a.custodyHistory || []).slice() })),
          updatedAt: loaded.data.updatedAt,
        };
        const members = clubLoadMembers(ctx).data.members;
        const memberName = (mId?: string): string => {
          if (!mId) return '';
          const found = members.find((m) => m.memberId === mId);
          return found ? clubResolvePublicDisplayName(found, 'zh-TW') : mId;
        };

        const toLabel = toLabelInput || memberName(toMemberId) || toMemberId;
        const actor = ctx.identity ? ctx.identity.email : 'saa';
        const nowIso = new Date().toISOString();
        const note = payload.note ? String(payload.note).trim().slice(0, 200) : undefined;
        const nextStorage =
          payload.storageLocation !== undefined ? String(payload.storageLocation).trim().slice(0, 120) : undefined;

        const updatedAssets: ClubAssetRecord[] = [];
        for (const id of assetIds) {
          const target = doc.assets.find((a) => a.assetId === id);
          if (!target) {
            throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到資產 (${id})`);
          }
          if (target.status === 'RETURNED' || target.status === 'RETIRED') {
            throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `已歸還或報廢資產 (${id}) 不可再移交保管`);
          }
          const fromLabel = target.custodianLabel || memberName(target.custodianMemberId) || '未指派';
          const rec: ClubAssetCustodyRecord = {
            transferId: `tr-${Date.now()}-${Utilities.getUuid().slice(0, 6)}`,
            date: transferDate,
            fromCustodianLabel: fromLabel,
            ...(toMemberId ? { toCustodianMemberId: toMemberId } : {}),
            toCustodianLabel: toLabel,
            ...(note ? { note } : {}),
            recordedAt: nowIso,
            recordedBy: actor,
          };
          if (toMemberId) {
            target.custodianMemberId = toMemberId;
          } else {
            delete target.custodianMemberId;
          }
          target.custodianLabel = toLabel;
          if (nextStorage !== undefined) {
            target.storageLocation = nextStorage;
          }
          target.custodyHistory = [...target.custodyHistory, rec].slice(-CLUB_LIMITS.ASSET_HISTORY_MAX_ITEMS);
          target.updatedAt = nowIso;
          target.updatedBy = actor;
          updatedAssets.push(target);
        }

        doc.updatedAt = nowIso;
        doc.updatedBy = actor;

        const result = coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: CLUB_FILES.ASSETS,
            payload: doc,
            expectedLastUpdated:
              payload.expectedLastUpdated !== undefined ? (payload.expectedLastUpdated as string | null) : loaded.lastUpdated,
          },
          hooks
        );
        baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
          action: 'CLUB_ASSET_CUSTODY_TRANSFER',
          actor,
          resourceKey: `data/${CLUB_FILES.ASSETS}`,
          assetIds,
          toCustodianLabel: toLabel,
        });
        recordNonSaaChangeAuditIfNeeded(ctx, 'TRANSFER_CUSTODY', assetIds, note);
        return { ...result, transferredCount: updatedAssets.length, assets: updatedAssets };
      },
    },

    'club.asset.returnOrRetire': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload) => {
        const assetId = String(payload.assetId || '').trim();
        const act = String(payload.action || '').toUpperCase().trim();
        const reason = String(payload.reason || '').trim();
        if (
          !assetId ||
          (act !== 'RETURN' && act !== 'RETIRE') ||
          reason.length < CLUB_LIMITS.CHANGE_REASON_MIN_CHARS ||
          reason.length > CLUB_LIMITS.CHANGE_REASON_MAX_CHARS
        ) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
            `assetId、action (RETURN/RETIRE) 與 ${CLUB_LIMITS.CHANGE_REASON_MIN_CHARS}~${CLUB_LIMITS.CHANGE_REASON_MAX_CHARS} 字之 reason 為必填`
          );
        }
        if (act === 'RETIRE') {
          assertRetirePermission(ctx);
        }
        const actionDate = payload.date ? String(payload.date).trim() : new Date().toISOString().slice(0, 10);
        if (!ISO_DATE_RE.test(actionDate)) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'date 必須為 YYYY-MM-DD 格式');
        }

        const loaded = loadAssetsDoc(ctx);
        const doc: ClubAssetsDoc = {
          assets: loaded.data.assets.map((a) => ({ ...a, custodyHistory: (a.custodyHistory || []).slice() })),
          updatedAt: loaded.data.updatedAt,
        };
        const target = doc.assets.find((a) => a.assetId === assetId);
        if (!target) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `找不到資產 (${assetId})`);
        }
        if (target.status === 'RETURNED' || target.status === 'RETIRED') {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
            `資產 (${assetId}) 已為 ${target.status} 封存狀態，不可重複歸還或報廢`
          );
        }

        const actor = ctx.identity ? ctx.identity.email : 'saa';
        const nowIso = new Date().toISOString();
        if (act === 'RETURN') {
          target.status = 'RETURNED';
          target.returnedDate = actionDate;
          target.returnNote = reason;
        } else {
          target.status = 'RETIRED';
          target.retiredDate = actionDate;
          target.retiredReason = reason;
        }
        target.updatedAt = nowIso;
        target.updatedBy = actor;
        doc.updatedAt = nowIso;
        doc.updatedBy = actor;

        const result = coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: CLUB_FILES.ASSETS,
            payload: doc,
            expectedLastUpdated:
              payload.expectedLastUpdated !== undefined ? (payload.expectedLastUpdated as string | null) : loaded.lastUpdated,
          },
          hooks
        );
        baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
          action: act === 'RETURN' ? 'CLUB_ASSET_RETURN' : 'CLUB_ASSET_RETIRE',
          actor,
          resourceKey: `data/${CLUB_FILES.ASSETS}#${assetId}`,
          reason,
        });
        recordNonSaaChangeAuditIfNeeded(ctx, act === 'RETURN' ? 'RETURN' : 'RETIRE', [assetId], reason);
        return { ...result, asset: target };
      },
    },

    'club.asset.report.generate': {
      minRole: 'EDITOR',
      isWriteAction: false,
      handler: (ctx, payload) => {
        const doc = loadAssetsDoc(ctx).data;
        const membersDoc = clubLoadMembers(ctx).data;
        const settings = clubLoadSettings(ctx).data;
        const summary = clubComputeAssetSummary(doc, membersDoc);

        const memberNameById: Record<string, string> = {};
        for (const m of membersDoc.members || []) {
          memberNameById[m.memberId] = clubResolvePublicDisplayName(m, 'zh-TW');
        }
        const active = doc.assets.filter((a) => a.status === 'IN_USE' || a.status === 'NEEDS_REPAIR');
        const packingList = active.filter((a) => a.bringToRegularMeeting);

        const reportCtx: ClubAssetReportContext = {
          clubName: settings.clubName,
          summary,
          activeClubOwned: active.filter((a) => a.ownershipType === 'CLUB_OWNED'),
          activeLoaned: active.filter((a) => a.ownershipType !== 'CLUB_OWNED'),
          packingList,
          allAssets: doc.assets,
          memberNameById,
          ...(payload.outgoingCustodianName ? { outgoingCustodianName: String(payload.outgoingCustodianName).trim() } : {}),
          ...(payload.incomingSaaName ? { incomingSaaName: String(payload.incomingSaaName).trim() } : {}),
          ...(payload.presidentName ? { presidentName: String(payload.presidentName).trim() } : {}),
          generatedAt: new Date().toISOString(),
        };

        return {
          summary,
          packingList,
          markdown: CLUB_ASSET_REPORT_RENDERERS.markdown(reportCtx),
          handoverHtml: CLUB_ASSET_REPORT_RENDERERS['handover-a4-html'](reportCtx),
          csv: CLUB_ASSET_REPORT_RENDERERS.csv(reportCtx),
        };
      },
    },
  };
}
