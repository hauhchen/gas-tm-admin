/**
 * @layer app
 * @responsibility 演講會管理後台常數（檔名、幹部 8 主職白名單、ERR_CLUB_* 錯誤碼）與種子匯出
 * @sideEffects 無
 * @invariants 零執行期外部副作用與零循環依賴
 */

import type { ClubOfficerRoleKey } from './types';

export const CLUB_FILES = Object.freeze({
  DICTS: 'club-dicts.json',
  PAGES: 'club-pages.json',
  ROSTER: 'club-roster.json',
  EVENTS: 'club-events.json',
  GUESTS: 'club-guests.enc.json',
  PUBLIC_INFO: 'club-public-info.json',
  PUBLIC_PAGES: 'club-public-pages.json',
  PUBLIC_EVENTS: 'club-public-events.json',
  MEMBER_VIEW: 'club-member-view.json',
} as const);

export const CLUB_OFFICER_ROLE_KEYS: ReadonlyArray<ClubOfficerRoleKey> = Object.freeze([
  'pres',
  'vpe',
  'vpm',
  'vppr',
  'sec',
  'treas',
  'saa',
  'ipp',
]);

export const CLUB_ERRORS = Object.freeze({
  ERR_CLUB_INVALID_PAYLOAD: 'ERR_CLUB_INVALID_PAYLOAD',
  ERR_CLUB_NOT_FOUND: 'ERR_CLUB_NOT_FOUND',
  ERR_CLUB_MEMBER_DELETE_FORBIDDEN: 'ERR_CLUB_MEMBER_DELETE_FORBIDDEN',
  ERR_CLUB_INVALID_OFFICER_ROLE: 'ERR_CLUB_INVALID_OFFICER_ROLE',
  ERR_CLUB_MEMBER_INACTIVE: 'ERR_CLUB_MEMBER_INACTIVE',
  ERR_CLUB_INVALID_SPEECH_PROJECT: 'ERR_CLUB_INVALID_SPEECH_PROJECT',
  ERR_CLUB_DUPLICATE_ANCHOR: 'ERR_CLUB_DUPLICATE_ANCHOR',
  ERR_CLUB_INVALID_EVAL_TARGET: 'ERR_CLUB_INVALID_EVAL_TARGET',
  ERR_CLUB_SELF_EVAL_FORBIDDEN: 'ERR_CLUB_SELF_EVAL_FORBIDDEN',
  ERR_CLUB_PII_FORBIDDEN: 'ERR_CLUB_PII_FORBIDDEN',
} as const);

export { clubBuildDemoSeedBundle } from './seed';
export {
  clubBuildDefaultLayoutCatalog,
  clubBuildDefaultPagesDoc,
  clubBuildDefaultUiConfig,
} from './seed-ui';
