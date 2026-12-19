/**
 * @layer app
 * @responsibility gas-tm-admin 應用組裝工廠（掛載 Phase 1 共 16 個 club.* Actions 與 clubHooks，供 GAS 入口與 Vitest 測試共用）
 * @sideEffects 無
 * @invariants 每次呼叫回傳獨立 GasAppInstance，完整掛載強型別 CoreLifecycleHooks
 */

import { createGasApp, type GasAppInstance } from 'gas-core';
import { clubCreateActions } from './actions';
import { clubHooks } from './hooks';

/** 建立獨立的 GasAppInstance */
export function createApp(): GasAppInstance {
  return createGasApp({
    actions: clubCreateActions(clubHooks),
    hooks: clubHooks,
  });
}
