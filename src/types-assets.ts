/**
 * @layer app-types
 * @responsibility 分會自有設備與個人／外部借用資產清冊、保管移交軌跡與交接盤點報表型別契約
 * @sideEffects 無（純型別定義）
 * @invariants 禁用 enum 與 namespace；所有權（Owner）與保管人（Custodian）分離建模
 */

export type ClubAssetCategory =
  | 'LAPTOP'
  | 'PROJECTOR'
  | 'TIMER'
  | 'AUDIO'
  | 'MEETING_KIT'
  | 'ACCESSORY'
  | 'OTHER';

export type ClubAssetOwnershipType = 'CLUB_OWNED' | 'MEMBER_LOANED' | 'EXTERNAL_LOANED';

export type ClubAssetStatus = 'IN_USE' | 'NEEDS_REPAIR' | 'RETURNED' | 'RETIRED';

export interface ClubAssetCustodyRecord {
  transferId: string;
  date: string;
  fromCustodianLabel: string;
  toCustodianMemberId?: string;
  toCustodianLabel: string;
  note?: string;
  recordedAt: string;
  recordedBy: string;
}

export interface ClubAssetRecord {
  assetId: string;
  name: string;
  category: ClubAssetCategory;
  brandModel?: string;
  serialNo?: string;
  ownershipType: ClubAssetOwnershipType;
  ownerMemberId?: string;
  ownerExternalName?: string;
  ownerContactNote?: string;
  loanTermsNote?: string;
  acquiredDate?: string;
  purchaseAmount?: number;
  relatedFinanceEntryId?: string;
  status: ClubAssetStatus;
  custodianMemberId?: string;
  custodianLabel?: string;
  storageLocation?: string;
  bringToRegularMeeting: boolean;
  conditionNote?: string;
  photoUrl?: string;
  tags: string[];
  returnedDate?: string;
  returnNote?: string;
  retiredDate?: string;
  retiredReason?: string;
  custodyHistory: ClubAssetCustodyRecord[];
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface ClubAssetsDoc {
  assets: ClubAssetRecord[];
  updatedAt: string;
  updatedBy?: string;
}

export interface ClubAssetInactiveMemberAlert {
  assetId: string;
  assetName: string;
  memberId: string;
  memberDisplayName: string;
  relation: 'CUSTODIAN' | 'LOAN_OWNER';
}

export interface ClubAssetSummaryView {
  totalActiveCount: number;
  clubOwnedActiveCount: number;
  loanedActiveCount: number;
  needsRepairCount: number;
  returnedCount: number;
  retiredCount: number;
  regularMeetingKitCount: number;
  totalClubOwnedPurchaseAmount: number;
  byCategory: Array<{ category: ClubAssetCategory; count: number }>;
  inactiveMemberAlerts: ClubAssetInactiveMemberAlert[];
}

export interface ClubAssetReportContext {
  clubName: string;
  summary: ClubAssetSummaryView;
  activeClubOwned: ClubAssetRecord[];
  activeLoaned: ClubAssetRecord[];
  packingList: ClubAssetRecord[];
  allAssets: ClubAssetRecord[];
  memberNameById: Record<string, string>;
  outgoingCustodianName?: string;
  incomingSaaName?: string;
  presidentName?: string;
  generatedAt: string;
}
