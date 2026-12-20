/**
 * @layer app
 * @responsibility gas-tm-admin 應用組裝工廠（掛載 Phase 1~2 共 31 個 club.* Actions、clubHooks、clubMeetingHooks 與冪等守衛中介層）
 * @sideEffects 無
 * @invariants 每次呼叫回傳獨立 GasAppInstance，完整掛載強型別 CoreLifecycleHooks 與社群發佈強制冪等鍵守衛
 */

import { createGasApp, GasAppError, type CoreMiddleware, type GasAppInstance } from 'gas-core';
import { clubCreateActions } from './actions';
import { CLUB_ERRORS } from './config';
import { clubHooks } from './hooks';
import type { ClubMeetingHooks } from './types';

/** 強制正式社群發佈（dryRun !== true）必帶 idempotencyKey，防止 GAS 網路重試造成重複發文 */
const clubRequireSocialIdempotencyMiddleware: CoreMiddleware = (mCtx, next) => {
  if (
    mCtx.actionName === 'club.promo.publishSocial' &&
    !Boolean(mCtx.payload.dryRun) &&
    !String(mCtx.request.idempotencyKey || '').trim()
  ) {
    throw new GasAppError(
      CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
      '正式社群發佈（dryRun=false）必帶 idempotencyKey 以防止重複發文'
    );
  }
  return next();
};

/** 建立獨立的 GasAppInstance（可選擇注入額外 ClubMeetingHooks 覆寫預設行為） */
export function createApp(meetingHooks?: ClubMeetingHooks): GasAppInstance {
  return createGasApp({
    actions: clubCreateActions(clubHooks, meetingHooks),
    hooks: clubHooks,
    middlewares: [clubRequireSocialIdempotencyMiddleware],
  });
}
