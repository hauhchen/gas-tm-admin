/**
 * @layer app
 * @responsibility gas-tm-admin 唯一 GAS Bundle 打包入口（建立應用實例並掛載 GAS 5 大頂層入口）
 * @sideEffects 呼叫 exposeGasEntrypoints 將 doGet/doPost/initOrVerifySystem/runDailyMaintenanceJob/runWeeklyBackupJob 掛載至 global
 * @invariants 保持入口極薄，所有商業邏輯拆分至 src/actions、src/hooks 與 src/utils
 */

import { exposeGasEntrypoints } from 'gas-core';
import { clubCreateApp } from './app';

exposeGasEntrypoints(clubCreateApp());
