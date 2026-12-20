/**
 * @layer app-actions
 * @responsibility 演講會 Phase 1~3 共 51 個宣告式 Actions 統一組裝入口（48 個 club.* ＋ 3 個 admin-web SDUI 橋接）
 * @sideEffects 無（純組裝）
 * @invariants 所有 Action 皆屬於 club.* 命名空間，嚴禁與 gas-core 11 個保留命名空間衝突
 */

import type { CoreActionDefinition, CoreLifecycleHooks } from 'gas-core';
import { clubDefaultMeetingHooks } from '../hooks/meeting-hooks';
import type { ClubMeetingHooks } from '../types';
import { clubCreateAssetActions } from './assets';
import { clubCreateFinanceActions } from './finance';
import { clubCreateGuestActions } from './guests';
import { clubCreateMediaActions } from './media';
import { clubCreateMeetingConfigActions } from './meeting-config';
import { clubCreateMeetingActions } from './meetings';
import { clubCreateMemberActions } from './members';
import { clubCreatePeriodActions } from './periods';
import { clubCreateProfileActions } from './profile';
import { clubCreatePromoActions } from './promo';
import { clubCreateSettingsAndOfficerActions } from './settings-officers';
import { clubCreateUiSduiActions } from './ui-sdui';
import { clubCreateVenueActions } from './venues';

/** 鏈式組合預設與自訂 ClubMeetingHooks，確保預設安全防外洩守衛與狀態轉場稽核永不被覆寫停用 */
function composeMeetingHooks(base: ClubMeetingHooks, custom?: ClubMeetingHooks): ClubMeetingHooks {
  if (!custom || custom === base) {
    return base;
  }
  return {
    onBeforeAgendaValidate(ctx, meeting): void {
      base.onBeforeAgendaValidate?.(ctx, meeting);
      custom.onBeforeAgendaValidate?.(ctx, meeting);
    },
    onMeetingStatusChanged(ctx, meeting, fromStatus, toStatus): void {
      base.onMeetingStatusChanged?.(ctx, meeting, fromStatus, toStatus);
      custom.onMeetingStatusChanged?.(ctx, meeting, fromStatus, toStatus);
    },
    onAfterPostNotesSaved(ctx, meeting): void {
      base.onAfterPostNotesSaved?.(ctx, meeting);
      custom.onAfterPostNotesSaved?.(ctx, meeting);
    },
    onBeforeSocialPublish(ctx, payload) {
      const afterBase = base.onBeforeSocialPublish ? base.onBeforeSocialPublish(ctx, payload) : payload;
      return custom.onBeforeSocialPublish ? custom.onBeforeSocialPublish(ctx, afterBase) : afterBase;
    },
  };
}

/** 建立演講會所有宣告式 API Actions 註冊表（48 個 club.* ＋ 3 個 SDUI 橋接） */
export function clubCreateActions(
  hooks: CoreLifecycleHooks,
  meetingHooks?: ClubMeetingHooks
): Record<string, CoreActionDefinition> {
  const effectiveMeetingHooks = composeMeetingHooks(clubDefaultMeetingHooks, meetingHooks);
  const domainActions: Record<string, CoreActionDefinition> = {
    ...clubCreateSettingsAndOfficerActions(hooks),
    ...clubCreateMemberActions(hooks),
    ...clubCreatePeriodActions(hooks),
    ...clubCreateProfileActions(),
    ...clubCreateMediaActions(),
    ...clubCreateVenueActions(hooks),
    ...clubCreateMeetingConfigActions(hooks),
    ...clubCreateMeetingActions(hooks, effectiveMeetingHooks),
    ...clubCreateGuestActions(hooks),
    ...clubCreatePromoActions(hooks, effectiveMeetingHooks),
    ...clubCreateFinanceActions(),
    ...clubCreateAssetActions(hooks),
  };
  return {
    ...domainActions,
    ...clubCreateUiSduiActions(domainActions),
  };
}
