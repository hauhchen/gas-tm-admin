/**
 * @layer app-types
 * @responsibility 演講會 Phase 1 領域型別契約（分會敏感設定、會員名冊與 4/10 月會籍期別、7 月幹部任期與區塊權限、頭像與海報大頭照）
 * @sideEffects 無（純型別定義）
 * @invariants 禁用 enum 與 namespace；所有公開視圖型別嚴禁包含 loginEmail 或系統憑證欄位
 */

import type { CoreAccountStatus } from 'gas-core';
import type { ClubCompiledVenueView } from './types-meetings';

export type ClubMembershipStatus = 'ACTIVE' | 'INACTIVE';

export type ClubInactiveReason = 'ALUMNI' | 'ON_LEAVE' | 'HONORARY' | 'PROSPECT';

export type ClubMembershipPeriodHalf = 'APR' | 'OCT';

export type ClubMembershipPeriodStatus = 'OPEN' | 'SETTLED';

export type ClubPublicDisplayNameMode = 'nickname' | 'nameZh' | 'nameEn';

export type ClubAllowedPhotoMime = 'image/webp' | 'image/jpeg' | 'image/png';

export type ClubPhotoKind = 'avatar' | 'poster';

export type ClubOfficerRoleCode = 'pres' | 'vpe' | 'vpm' | 'vppr' | 'sec' | 'treas' | 'saa' | 'ipp';

export type ClubOfficerTermStatus = 'UPCOMING' | 'CURRENT' | 'ARCHIVED';

export * from './types-meetings';
export * from './types-finance';
export * from './types-assets';

export type ClubPermissionScope =
  | 'settings.write'
  | 'officers.write'
  | 'roster.write'
  | 'agenda.write'
  | 'meetingNotes.write'
  | 'media.write'
  | 'guests.write'
  | 'finance.write';

export interface ClubSettingsDoc {
  clubCode: string;
  clubId: string;
  clubName: string;
  'clubName--en': string;
  foundedYear?: number;
  foundedDate?: string;
  district?: string;
  defaultTimezone: string;
  defaultLang: 'zh-TW' | 'en';
  updatedAt: string;
  updatedBy: string;
}

export interface ClubMemberPhotoMeta {
  photoId: string;
  fileId: string;
  label: string;
  mimeType: ClubAllowedPhotoMime;
  sizeBytes: number;
  isDefault: boolean;
  uploadedAt: string;
  uploadedBy: string;
}

export interface ClubMembershipPeriodRecord {
  periodId: string;
  label: string;
  half: ClubMembershipPeriodHalf;
  startDate: string;
  endDate: string;
  status: ClubMembershipPeriodStatus;
  isCurrent: boolean;
  settledAt?: string;
  settledBy?: string;
}

export interface ClubMemberRecord {
  memberId: string;
  nameZh: string;
  nameEn: string;
  nickname: string;
  membershipStatus: ClubMembershipStatus;
  paidPeriodIds: string[];
  inactiveReason?: ClubInactiveReason;
  educationTitle?: string;
  avatar?: ClubMemberPhotoMeta;
  posterPhotos: ClubMemberPhotoMeta[];
  allowPublicPhoto: boolean;
  publicDisplayNameMode: ClubPublicDisplayNameMode;
  joinedAt?: string;
  updatedAt: string;
  updatedBy: string;
}

export interface ClubMembersDoc {
  periods: ClubMembershipPeriodRecord[];
  members: ClubMemberRecord[];
  updatedAt: string;
}

export interface ClubOfficerAssignment {
  officerRole: ClubOfficerRoleCode;
  memberId: string;
  extraScopes?: ClubPermissionScope[];
  revokedScopes?: ClubPermissionScope[];
}

export interface ClubOfficerTermRecord {
  termId: string;
  label: string;
  startDate: string;
  endDate: string;
  status: ClubOfficerTermStatus;
  isCurrent: boolean;
  activatedAt?: string;
  activatedBy?: string;
  assignments: ClubOfficerAssignment[];
  updatedAt: string;
  updatedBy: string;
}

export interface ClubOfficersDoc {
  terms: ClubOfficerTermRecord[];
  updatedAt: string;
}

export interface ClubStoredMediaFileDoc {
  photoId: string;
  memberId: string;
  kind: ClubPhotoKind;
  mimeType: ClubAllowedPhotoMime;
  sizeBytes: number;
  dataBase64: string;
  uploadedAt: string;
  uploadedBy: string;
}

export interface ClubPublicOfficerView {
  officerRole: ClubOfficerRoleCode;
  displayName: string;
  'displayName--en': string;
  educationTitle?: string;
}

export interface ClubPublicInfoView {
  clubCode: string;
  clubId: string;
  clubName: string;
  'clubName--en': string;
  foundedYear?: number;
  foundedDate?: string;
  district?: string;
  currentTermLabel?: string;
  currentOfficers: ClubPublicOfficerView[];
  defaultVenue?: ClubCompiledVenueView | null;
  projectedAt: string;
}

export interface ClubPublicMemberItemView {
  displayName: string;
  'displayName--en': string;
  educationTitle?: string;
  defaultPosterPhotoId?: string;
}

export interface ClubPublicMembersView {
  activeCount: number;
  members: ClubPublicMemberItemView[];
  projectedAt: string;
}

export interface ClubMemberDirectoryItemView {
  memberId: string;
  displayName: string;
  'displayName--en': string;
  nameZh: string;
  nameEn: string;
  nickname: string;
  educationTitle?: string;
  currentOfficerRoles: ClubOfficerRoleCode[];
  avatarPhotoId?: string;
  defaultPosterPhotoId?: string;
  allowPublicPhoto: boolean;
}

export interface ClubMemberDirectoryView {
  currentPeriodId: string | null;
  activeMembers: ClubMemberDirectoryItemView[];
  projectedAt: string;
}

export interface ClubMemberListItemView extends ClubMemberRecord {
  accountLinked: boolean;
  accountStatus: CoreAccountStatus | null;
  deviceBound: boolean;
}

export interface ClubHandoverPrecheckResult {
  ready: boolean;
  termId: string;
  incomingPresMemberIds: string[];
  blockingReasons: string[];
}

export interface ClubSelfProfileResult {
  member: ClubMemberRecord | null;
  canEditSelf: boolean;
  currentOfficerRoles: ClubOfficerRoleCode[];
  effectiveScopes: ClubPermissionScope[];
  lastUpdated: string | null;
}
