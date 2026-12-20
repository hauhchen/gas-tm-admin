/**
 * @layer app-hooks
 * @responsibility 演講會 Phase 2 同步強型別領域事件鉤子（ClubMeetingHooks：議程驗證、狀態轉場稽核與社群發佈前最終脫敏守衛）
 * @sideEffects 透過 gas-core baseAppendAuditLog 記錄狀態轉場稽核（零直接 DriveApp 寫入）
 * @invariants onBeforeSocialPublish 必攔截未脫敏之內部會員編號（TM-XXX）與來賓編號（GST-XXX）外洩至外部社群
 */

import { CORE_DEFAULTS, GasAppError, baseAppendAuditLog } from 'gas-core';
import { CLUB_ERRORS, CLUB_FILES } from '../config';
import type { ClubMeetingHooks } from '../types';

const INTERNAL_ID_LEAK_RE = /\b(?:TM-\d{2,6}|GST-\d{4}-\d{2,6})\b/;

export const clubDefaultMeetingHooks: ClubMeetingHooks = {
  onMeetingStatusChanged(ctx, meeting, fromStatus, toStatus): void {
    const actor = ctx.identity ? ctx.identity.email : 'system';
    baseAppendAuditLog(CORE_DEFAULTS.ORG_NAMESPACE, ctx.sitePath, {
      action: 'CLUB_MEETING_STATUS_CHANGE',
      actor,
      resourceKey: `data/${CLUB_FILES.MEETINGS_INDEX}#${meeting.meetingId}`,
      fromStatus,
      toStatus,
    });
  },

  onBeforeSocialPublish(_ctx, payload) {
    if (INTERNAL_ID_LEAK_RE.test(payload.text)) {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
        '社群貼文內容包含未脫敏之內部編號（TM-XXX / GST-...），已自動攔截發佈'
      );
    }
    return payload;
  },
};
