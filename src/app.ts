/**
 * @layer app
 * @responsibility 演講會應用組裝工廠（供 GAS 入口、單元測試與本機離線展示伺服器共用，無頂層副作用）
 * @sideEffects 無
 * @invariants 每次呼叫回傳獨立 GasAppInstance，完整掛載 15 個 club.* Actions 與 clubHooks
 */

import { createGasApp, type GasAppInstance } from 'gas-core';
import { clubCreateActions } from './actions';
import { clubHooks } from './hooks';

/** 建立獨立的演講會管理後台 GasAppInstance */
export function clubCreateApp(): GasAppInstance {
  return createGasApp({
    actions: clubCreateActions(clubHooks),
    hooks: clubHooks,
  });
}
