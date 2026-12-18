/**
 * @layer app
 * @responsibility 演講會管理後台 20 個宣告式 API Actions 統一組裝入口
 * @sideEffects 無（純組裝）
 * @invariants 所有 Action 皆屬於 club.* 命名空間，不與 gas-core 保留命名空間衝突
 */

import type { CoreActionDefinition, CoreLifecycleHooks } from 'gas-core';
import { clubCreateDictsRosterActions } from './dicts-roster';
import { clubCreateEventsGuestsActions } from './events-guests';
import { clubCreateProfileActions } from './profile';

/** 建立演講會管理後台所有宣告式 API Actions 註冊表 */
export function clubCreateActions(hooks: CoreLifecycleHooks): Record<string, CoreActionDefinition> {
  return {
    ...clubCreateDictsRosterActions(hooks),
    ...clubCreateEventsGuestsActions(hooks),
    ...clubCreateProfileActions(),
  };
}
