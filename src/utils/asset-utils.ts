/**
 * @layer app-utils
 * @responsibility 資產清單篩選、一般會員敏感欄位遮蔽與交接盤點統計純函式（含 INACTIVE 會員未點交提醒，Zero GAS I/O）
 * @sideEffects 無（嚴格純函式）
 * @invariants 一般會員視圖絕不外洩 serialNo、ownerContactNote、createdBy、updatedBy 與移交 recordedBy
 */

import type {
  ClubAssetCategory,
  ClubAssetInactiveMemberAlert,
  ClubAssetOwnershipType,
  ClubAssetRecord,
  ClubAssetStatus,
  ClubAssetSummaryView,
  ClubAssetsDoc,
  ClubMembersDoc,
} from '../types';
import { clubNormalizeFinanceTags } from './finance-utils';
import { clubResolvePublicDisplayName } from './member-utils';

export interface ClubAssetListFilter {
  ownershipType?: string;
  status?: string;
  category?: string;
  custodianMemberId?: string;
  bringToRegularMeeting?: boolean;
  includeClosed?: boolean;
}

/** 篩選資產清單（預設排除已歸還 RETURNED 與已報廢 RETIRED，除非指定 status 或 includeClosed） */
export function clubFilterAssets(assets: ClubAssetRecord[], filter: ClubAssetListFilter = {}): ClubAssetRecord[] {
  const ownF = filter.ownershipType ? String(filter.ownershipType).toUpperCase().trim() : '';
  const statusF = filter.status ? String(filter.status).toUpperCase().trim() : '';
  const catF = filter.category ? String(filter.category).toUpperCase().trim() : '';
  const custF = filter.custodianMemberId ? String(filter.custodianMemberId).toUpperCase().trim() : '';
  const includeClosed = filter.includeClosed === true;

  return (assets || []).filter((a) => {
    if (statusF) {
      if (a.status !== statusF) return false;
    } else if (!includeClosed && (a.status === 'RETURNED' || a.status === 'RETIRED')) {
      return false;
    }
    if (ownF && a.ownershipType !== ownF) return false;
    if (catF && a.category !== catF) return false;
    if (custF && (a.custodianMemberId || '').toUpperCase() !== custF) return false;
    if (filter.bringToRegularMeeting !== undefined && a.bringToRegularMeeting !== filter.bringToRegularMeeting) {
      return false;
    }
    return true;
  });
}

/** 針對一般會員遮蔽敏感序號、外部聯絡備註與幹部 Email 稽核欄位 */
export function clubRedactAssetForMember(asset: ClubAssetRecord): ClubAssetRecord {
  const { serialNo: _s, ownerContactNote: _oc, createdBy: _cb, updatedBy: _ub, ...safe } = asset;
  return {
    ...safe,
    createdBy: '',
    updatedBy: '',
    custodyHistory: (asset.custodyHistory || []).map(({ recordedBy: _rb, ...h }) => ({ ...h, recordedBy: '' })),
  };
}

/** 計算資產盤點統計、例會攜帶清單與非正式會員未點交／未歸還提醒 */
export function clubComputeAssetSummary(doc: ClubAssetsDoc, membersDoc: ClubMembersDoc): ClubAssetSummaryView {
  const memberById: Record<string, (typeof membersDoc.members)[number]> = {};
  for (const m of membersDoc.members || []) {
    memberById[m.memberId] = m;
  }

  let totalActiveCount = 0;
  let clubOwnedActiveCount = 0;
  let loanedActiveCount = 0;
  let needsRepairCount = 0;
  let returnedCount = 0;
  let retiredCount = 0;
  let regularMeetingKitCount = 0;
  let totalClubOwnedPurchaseAmount = 0;
  const catCount: Partial<Record<ClubAssetCategory, number>> = {};
  const inactiveMemberAlerts: ClubAssetInactiveMemberAlert[] = [];

  for (const a of doc.assets || []) {
    if (a.status === 'RETURNED') {
      returnedCount += 1;
      continue;
    }
    if (a.status === 'RETIRED') {
      retiredCount += 1;
      continue;
    }

    totalActiveCount += 1;
    if (a.status === 'NEEDS_REPAIR') needsRepairCount += 1;
    if (a.bringToRegularMeeting) regularMeetingKitCount += 1;
    catCount[a.category] = (catCount[a.category] || 0) + 1;

    if (a.ownershipType === 'CLUB_OWNED') {
      clubOwnedActiveCount += 1;
      if (typeof a.purchaseAmount === 'number' && a.purchaseAmount > 0) {
        totalClubOwnedPurchaseAmount += a.purchaseAmount;
      }
    } else {
      loanedActiveCount += 1;
    }

    if (a.custodianMemberId) {
      const cust = memberById[a.custodianMemberId];
      if (cust && cust.membershipStatus !== 'ACTIVE') {
        inactiveMemberAlerts.push({
          assetId: a.assetId,
          assetName: a.name,
          memberId: cust.memberId,
          memberDisplayName: clubResolvePublicDisplayName(cust, 'zh-TW'),
          relation: 'CUSTODIAN',
        });
      }
    }
    if (a.ownershipType === 'MEMBER_LOANED' && a.ownerMemberId) {
      const owner = memberById[a.ownerMemberId];
      if (owner && owner.membershipStatus !== 'ACTIVE') {
        inactiveMemberAlerts.push({
          assetId: a.assetId,
          assetName: a.name,
          memberId: owner.memberId,
          memberDisplayName: clubResolvePublicDisplayName(owner, 'zh-TW'),
          relation: 'LOAN_OWNER',
        });
      }
    }
  }

  const byCategory = (Object.keys(catCount) as ClubAssetCategory[])
    .map((category) => ({ category, count: catCount[category] || 0 }))
    .sort((a, b) => b.count - a.count);

  return {
    totalActiveCount,
    clubOwnedActiveCount,
    loanedActiveCount,
    needsRepairCount,
    returnedCount,
    retiredCount,
    regularMeetingKitCount,
    totalClubOwnedPurchaseAmount,
    byCategory,
    inactiveMemberAlerts,
  };
}

function optTrim(val: unknown, fallback: string | undefined, maxLen: number): string | undefined {
  if (val !== undefined) {
    const clean = String(val).trim().slice(0, maxLen);
    return clean || undefined;
  }
  return fallback;
}

/** 純函式建構／合併資產紀錄（清除空值、正規化編號與標籤，Zero GAS I/O） */
export function clubBuildAssetRecord(
  assetId: string,
  raw: Partial<ClubAssetRecord>,
  existing: ClubAssetRecord | null,
  actor: string,
  nowIso: string
): ClubAssetRecord {
  const brandModel = optTrim(raw.brandModel, existing?.brandModel, 80);
  const serialNo = optTrim(raw.serialNo, existing?.serialNo, 80);
  const ownerMemberId = optTrim(raw.ownerMemberId, existing?.ownerMemberId, 24)?.toUpperCase();
  const ownerExternalName = optTrim(raw.ownerExternalName, existing?.ownerExternalName, 80);
  const ownerContactNote = optTrim(raw.ownerContactNote, existing?.ownerContactNote, 160);
  const loanTermsNote = optTrim(raw.loanTermsNote, existing?.loanTermsNote, 240);
  const acquiredDate = optTrim(raw.acquiredDate, existing?.acquiredDate, 10);
  const relatedFinanceEntryId = optTrim(raw.relatedFinanceEntryId, existing?.relatedFinanceEntryId, 40);
  const custodianMemberId = optTrim(raw.custodianMemberId, existing?.custodianMemberId, 24)?.toUpperCase();
  const custodianLabel = optTrim(raw.custodianLabel, existing?.custodianLabel, 60);
  const storageLocation = optTrim(raw.storageLocation, existing?.storageLocation, 120);
  const conditionNote = optTrim(raw.conditionNote, existing?.conditionNote, 300);
  const photoUrl = optTrim(raw.photoUrl, existing?.photoUrl, 300);
  const retiredReason = optTrim(raw.retiredReason, existing?.retiredReason, 200);
  const purchaseAmount =
    raw.purchaseAmount !== undefined
      ? raw.purchaseAmount !== null && String(raw.purchaseAmount).trim() !== ''
        ? Number(raw.purchaseAmount)
        : undefined
      : existing?.purchaseAmount;

  return {
    assetId,
    name: raw.name !== undefined ? String(raw.name).trim().slice(0, 80) : existing?.name || '',
    category: (raw.category || existing?.category || 'OTHER') as ClubAssetCategory,
    ...(brandModel ? { brandModel } : {}),
    ...(serialNo ? { serialNo } : {}),
    ownershipType: (raw.ownershipType || existing?.ownershipType || 'CLUB_OWNED') as ClubAssetOwnershipType,
    ...(ownerMemberId ? { ownerMemberId } : {}),
    ...(ownerExternalName ? { ownerExternalName } : {}),
    ...(ownerContactNote ? { ownerContactNote } : {}),
    ...(loanTermsNote ? { loanTermsNote } : {}),
    ...(acquiredDate ? { acquiredDate } : {}),
    ...(purchaseAmount !== undefined ? { purchaseAmount } : {}),
    ...(relatedFinanceEntryId ? { relatedFinanceEntryId } : {}),
    status: (raw.status || existing?.status || 'IN_USE') as ClubAssetStatus,
    ...(custodianMemberId ? { custodianMemberId } : {}),
    ...(custodianLabel ? { custodianLabel } : {}),
    ...(storageLocation ? { storageLocation } : {}),
    bringToRegularMeeting:
      raw.bringToRegularMeeting !== undefined
        ? Boolean(raw.bringToRegularMeeting)
        : existing?.bringToRegularMeeting ?? false,
    ...(conditionNote ? { conditionNote } : {}),
    ...(photoUrl ? { photoUrl } : {}),
    tags: raw.tags !== undefined ? clubNormalizeFinanceTags(raw.tags) : existing?.tags || [],
    ...(existing?.returnedDate ? { returnedDate: existing.returnedDate } : {}),
    ...(existing?.returnNote ? { returnNote: existing.returnNote } : {}),
    ...(existing?.retiredDate ? { retiredDate: existing.retiredDate } : {}),
    ...(retiredReason ? { retiredReason } : {}),
    custodyHistory: existing?.custodyHistory || [],
    createdAt: existing?.createdAt || nowIso,
    createdBy: existing?.createdBy || actor,
    updatedAt: nowIso,
    updatedBy: actor,
  };
}
