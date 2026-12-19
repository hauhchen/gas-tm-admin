/**
 * @layer app
 * @responsibility 演講會強型別 CoreLifecycleHooks 組裝（對接 gas-core SSOT 交易範本之 onBeforeValidate 與 onAfterWrite）
 * @sideEffects 委派 validators 與 projections 進行資料防呆與視圖重算
 * @invariants 監聽 5 個 SSOT 目標檔（dicts / pages / roster / events / guests），確保任何寫入皆受同等保護
 */

import { baseLogWarn, type CoreAlertEvent, type CoreLifecycleHooks, type CoreRequestContext } from 'gas-core';
import { CLUB_FILES } from '../config';
import type { ClubEventsDoc, ClubGuestsDoc, ClubPagesDoc, ClubRosterDoc } from '../types';
import { clubRebuildProjections } from './projections';
import {
  clubValidateEventsDoc,
  clubValidateGuestsDoc,
  clubValidatePagesDoc,
  clubValidateRosterDoc,
} from './validators';

const WATCHED_PROJECTION_PATHS: ReadonlyArray<string> = Object.freeze([
  `data/${CLUB_FILES.DICTS}`,
  `data/${CLUB_FILES.PAGES}`,
  `data/${CLUB_FILES.ROSTER}`,
  `data/${CLUB_FILES.EVENTS}`,
  `_vault/${CLUB_FILES.GUESTS}`,
]);

export const clubHooks: CoreLifecycleHooks = {
  onBeforeValidate(ctx: CoreRequestContext, targetPath: string, payload: unknown): void {
    if (targetPath === `data/${CLUB_FILES.ROSTER}`) {
      clubValidateRosterDoc(ctx, payload as ClubRosterDoc);
    } else if (targetPath === `data/${CLUB_FILES.EVENTS}`) {
      clubValidateEventsDoc(ctx, payload as ClubEventsDoc);
    } else if (targetPath === `_vault/${CLUB_FILES.GUESTS}`) {
      clubValidateGuestsDoc(payload as ClubGuestsDoc);
    } else if (targetPath === `data/${CLUB_FILES.PAGES}`) {
      clubValidatePagesDoc(payload as ClubPagesDoc);
    }
  },
  onAfterWrite(ctx: CoreRequestContext, targetPath: string): void {
    if (WATCHED_PROJECTION_PATHS.indexOf(targetPath) !== -1) {
      clubRebuildProjections(ctx);
    }
  },
  onAlert(event: CoreAlertEvent): void {
    baseLogWarn('club.core.alert', {
      code: event.code,
      source: event.source,
      severity: event.severity,
      sitePath: event.sitePath || 'default',
      alertMessage: event.message,
      detail: event.detail,
    });
  },
};
