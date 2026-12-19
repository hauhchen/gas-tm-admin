/**
 * @layer app
 * @responsibility gas-tm-admin 應用組裝工廠（空白骨架，供 GAS 入口與 Vitest 測試共用）
 * @sideEffects 無
 * @invariants 每次呼叫回傳獨立 GasAppInstance，後續於此掛載業務 actions 與 hooks
 */

import { createGasApp, type GasAppInstance } from 'gas-core';

/** 建立獨立的 GasAppInstance */
export function createApp(): GasAppInstance {
  return createGasApp({
    actions: {},
    hooks: {},
  });
}
