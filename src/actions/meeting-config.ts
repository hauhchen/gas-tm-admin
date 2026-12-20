/**
 * @layer app-actions
 * @responsibility Phase 2 分會例會設定、子議程積木、多套活動範本、自訂獎項與版型管理 Actions（2 個）
 * @sideEffects 透過 coreMutateSsot 更新 data/club-meeting-config.json 並觸發公開例會視圖重建
 * @invariants 修改例會範本與獎項字典限 VPE（或會長／OWNER 帶 proxyReason 緊急代理）
 */

import {
  GasAppError,
  coreMutateSsot,
  type CoreActionDefinition,
  type CoreLifecycleHooks,
  type CoreMutateResult,
} from 'gas-core';
import { CLUB_ERRORS, CLUB_FILES } from '../config';
import type { ClubMeetingConfigDoc } from '../types';
import {
  clubAppendAgendaProxyAuditIfNeeded,
  clubAssertAgendaWriteOrProxy,
  clubLoadMeetingConfig,
} from './meeting-helpers';

/** 建立分會例會設定與範本管理 Actions（2 個） */
export function clubCreateMeetingConfigActions(
  hooks: CoreLifecycleHooks
): Record<string, CoreActionDefinition> {
  return {
    'club.meetingConfig.get': {
      minRole: 'MEMBER',
      isWriteAction: false,
      handler: (ctx) => {
        const loaded = clubLoadMeetingConfig(ctx);
        return { config: loaded.data, lastUpdated: loaded.lastUpdated };
      },
    },

    'club.meetingConfig.update': {
      minRole: 'EDITOR',
      isWriteAction: true,
      handler: (ctx, payload): CoreMutateResult & { config: ClubMeetingConfigDoc } => {
        const proxyCheck = clubAssertAgendaWriteOrProxy(ctx, payload.proxyReason);

        const patch = payload.patch as Partial<ClubMeetingConfigDoc> | undefined;
        if (!patch || typeof patch !== 'object') {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'patch 物件為必填');
        }

        const loaded = clubLoadMeetingConfig(ctx);
        const prev = loaded.data;
        const actor = ctx.identity ? ctx.identity.email : 'vpe';
        const nowIso = new Date().toISOString();

        const nextDoc: ClubMeetingConfigDoc = {
          scheduleRule: patch.scheduleRule || prev.scheduleRule,
          venues: Array.isArray(patch.venues) ? patch.venues : prev.venues,
          rolesDict: Array.isArray(patch.rolesDict) ? patch.rolesDict : prev.rolesDict,
          sectionDefs: Array.isArray(patch.sectionDefs) ? patch.sectionDefs : prev.sectionDefs,
          pathways: Array.isArray(patch.pathways) ? patch.pathways : prev.pathways,
          projects: Array.isArray(patch.projects) ? patch.projects : prev.projects,
          awardCategories: Array.isArray(patch.awardCategories) ? patch.awardCategories : prev.awardCategories,
          agendaTemplates: Array.isArray(patch.agendaTemplates) ? patch.agendaTemplates : prev.agendaTemplates,
          agendaLayouts: Array.isArray(patch.agendaLayouts) ? patch.agendaLayouts : prev.agendaLayouts,
          posterLayouts: Array.isArray(patch.posterLayouts) ? patch.posterLayouts : prev.posterLayouts,
          defaultHashtags: Array.isArray(patch.defaultHashtags) ? patch.defaultHashtags : prev.defaultHashtags,
          updatedAt: nowIso,
          updatedBy: actor,
        };

        const result = coreMutateSsot(
          ctx,
          {
            zone: 'data',
            fileName: CLUB_FILES.MEETING_CONFIG,
            payload: nextDoc,
            expectedLastUpdated:
              payload.expectedLastUpdated !== undefined
                ? (payload.expectedLastUpdated as string | null)
                : loaded.lastUpdated,
          },
          hooks
        );

        clubAppendAgendaProxyAuditIfNeeded(ctx, proxyCheck, `data/${CLUB_FILES.MEETING_CONFIG}`);
        return { ...result, config: nextDoc };
      },
    },
  };
}
