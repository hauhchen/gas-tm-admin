/**
 * @layer app
 * @responsibility GAS 打包唯一入口（掛載 5 大頂層 GAS 函式）
 * @sideEffects 透過 exposeGasEntrypoints 掛載 doGet / doPost / initOrVerifySystem / runDailyMaintenanceJob / runWeeklyBackupJob
 * @invariants 保持入口極薄，業務邏輯統一收斂於 src/app.ts 與子模組
 */

import { exposeGasEntrypoints } from 'gas-core';
import { createApp } from './app';

exposeGasEntrypoints(createApp());
