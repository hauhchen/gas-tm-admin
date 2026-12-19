/**
 * @layer app-config
 * @responsibility 演講會 Phase 1 檔名常數、8 主職幹部與預設區塊權限表、媒體容量常數與 ERR_CLUB_* 錯誤碼
 * @sideEffects 無
 * @invariants 所有常數以 Object.freeze 唯讀鎖定；數值常數一律帶單位後綴
 */

import type {
  ClubOfficerRoleCode,
  ClubPermissionScope,
  ClubSettingsDoc,
} from './types';

export const CLUB_FILES = Object.freeze({
  SETTINGS: 'club-settings.json',
  MEMBERS: 'club-members.json',
  OFFICERS: 'club-officers.json',
  PUBLIC_INFO: 'club-public-info.json',
  PUBLIC_MEMBERS: 'club-public-members.json',
  MEMBER_DIRECTORY: 'club-member-directory.json',
});

export const CLUB_ERRORS = Object.freeze({
  ERR_CLUB_INVALID_PAYLOAD: 'ERR_CLUB_INVALID_PAYLOAD',
  ERR_CLUB_NOT_FOUND: 'ERR_CLUB_NOT_FOUND',
  ERR_CLUB_SCOPE_FORBIDDEN: 'ERR_CLUB_SCOPE_FORBIDDEN',
  ERR_CLUB_FIELD_FORBIDDEN: 'ERR_CLUB_FIELD_FORBIDDEN',
  ERR_CLUB_CHANGE_REASON_REQUIRED: 'ERR_CLUB_CHANGE_REASON_REQUIRED',
  ERR_CLUB_MEMBER_DELETE_FORBIDDEN: 'ERR_CLUB_MEMBER_DELETE_FORBIDDEN',
  ERR_CLUB_ACTIVE_OFFICER_CONFLICT: 'ERR_CLUB_ACTIVE_OFFICER_CONFLICT',
  ERR_CLUB_OFFICER_TERM_INVALID: 'ERR_CLUB_OFFICER_TERM_INVALID',
  ERR_CLUB_HANDOVER_PRECHECK_FAILED: 'ERR_CLUB_HANDOVER_PRECHECK_FAILED',
  ERR_CLUB_EMAIL_LINK_CONFLICT: 'ERR_CLUB_EMAIL_LINK_CONFLICT',
  ERR_CLUB_UNSAFE_MEDIA_TYPE: 'ERR_CLUB_UNSAFE_MEDIA_TYPE',
  ERR_CLUB_MEDIA_TOO_LARGE: 'ERR_CLUB_MEDIA_TOO_LARGE',
  ERR_CLUB_MEDIA_LIMIT_EXCEEDED: 'ERR_CLUB_MEDIA_LIMIT_EXCEEDED',
  ERR_CLUB_MEDIA_FORBIDDEN: 'ERR_CLUB_MEDIA_FORBIDDEN',
});

export const CLUB_OFFICER_ROLES: ReadonlyArray<ClubOfficerRoleCode> = Object.freeze([
  'pres',
  'vpe',
  'vpm',
  'vppr',
  'sec',
  'treas',
  'saa',
  'ipp',
]);

export const CLUB_ALL_SCOPES: ReadonlyArray<ClubPermissionScope> = Object.freeze([
  'settings.write',
  'officers.write',
  'roster.write',
  'events.write',
  'media.write',
  'guests.write',
  'finance.write',
]);

export const CLUB_OFFICER_DEFAULT_SCOPES: Readonly<Record<ClubOfficerRoleCode, ReadonlyArray<ClubPermissionScope>>> =
  Object.freeze({
    pres: CLUB_ALL_SCOPES,
    vpe: Object.freeze<ClubPermissionScope[]>(['events.write', 'roster.write']),
    vpm: Object.freeze<ClubPermissionScope[]>(['roster.write', 'guests.write']),
    vppr: Object.freeze<ClubPermissionScope[]>(['media.write']),
    sec: Object.freeze<ClubPermissionScope[]>(['roster.write', 'events.write']),
    treas: Object.freeze<ClubPermissionScope[]>(['finance.write']),
    saa: Object.freeze<ClubPermissionScope[]>(['events.write']),
    ipp: Object.freeze<ClubPermissionScope[]>(['officers.write']),
  });

export const CLUB_LIMITS = Object.freeze({
  AVATAR_MAX_BYTES: 100 * 1024,
  POSTER_PHOTO_MAX_BYTES: 500 * 1024,
  POSTER_PHOTO_MAX_COUNT: 5,
  CHANGE_REASON_MIN_CHARS: 3,
  CHANGE_REASON_MAX_CHARS: 200,
  FOUNDED_YEAR_MIN: 1924,
  ROLE_CACHE_TTL_SEC: 300,
  GUEST_PHOTO_RATE_LIMIT_PER_HOUR: 120,
});

export const CLUB_SELF_EDITABLE_FIELDS: ReadonlyArray<string> = Object.freeze([
  'nickname',
  'nameEn',
  'allowPublicPhoto',
  'publicDisplayNameMode',
  'expectedLastUpdated',
]);

export function clubBuildDefaultSettingsDoc(): ClubSettingsDoc {
  return {
    clubCode: 'CLUB',
    clubId: '00000000',
    clubName: '演講會分會',
    'clubName--en': 'Toastmasters Club',
    defaultTimezone: 'Asia/Taipei',
    defaultLang: 'zh-TW',
    updatedAt: new Date(0).toISOString(),
    updatedBy: 'system',
  };
}
