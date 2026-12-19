/**
 * @layer app-actions
 * @responsibility 演講會 Phase 1 共 17 個宣告式 club.* API Actions 統一組裝入口
 * @sideEffects 無（純組裝）
 * @invariants 所有 Action 皆屬於 club.* 命名空間，嚴禁與 gas-core 11 個保留命名空間衝突
 */

import type { CoreActionDefinition, CoreLifecycleHooks } from 'gas-core';
import { clubCreateMediaActions } from './media';
import { clubCreateMemberActions } from './members';
import { clubCreatePeriodActions } from './periods';
import { clubCreateProfileActions } from './profile';
import { clubCreateSettingsAndOfficerActions } from './settings-officers';

/** 建立演講會 Phase 1 所有宣告式 API Actions 註冊表（17 個） */
export function clubCreateActions(hooks: CoreLifecycleHooks): Record<string, CoreActionDefinition> {
  return {
    ...clubCreateSettingsAndOfficerActions(hooks),
    ...clubCreateMemberActions(hooks),
    ...clubCreatePeriodActions(hooks),
    ...clubCreateProfileActions(),
    ...clubCreateMediaActions(),
  };
}
