/**
 * @layer app
 * @responsibility 演講會 SSOT 寫前驗證規則（永久會員只增不刪、8 主職幹部白名單、在籍排班、錨點防呆與來賓 PII 紅線）
 * @sideEffects 透過 gas-core baseReadJson 讀取名冊與字典以核對參照完整性
 * @invariants 任何違規一律拋出對應 ERR_CLUB_* GasAppError 中止寫入，嚴禁放行敏感個資落盤
 */

import { CORE_DEFAULTS, GasAppError, baseReadJson, type CoreRequestContext } from 'gas-core';
import { CLUB_ERRORS, CLUB_FILES, CLUB_OFFICER_ROLE_KEYS } from '../config';
import type { ClubDictsDoc, ClubEventsDoc, ClubGuestsDoc, ClubPagesDoc, ClubRosterDoc } from '../types';
import { clubFindSensitivePiiReason, clubHasTag } from '../utils/club-utils';

/** 驗證演講會名冊：永久會員只增不刪＋幹部職位必須屬於 8 主職白名單 */
export function clubValidateRosterDoc(ctx: CoreRequestContext, nextDoc: ClubRosterDoc): void {
  if (!nextDoc || !Array.isArray(nextDoc.membersIndex)) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'membersIndex 格式不合法');
  }

  // 1. 檢查永久會員索引只增不刪
  const existingRes = baseReadJson<ClubRosterDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.ROSTER
  );
  if (existingRes.ok && existingRes.data && Array.isArray(existingRes.data.membersIndex)) {
    const nextIdSet: Record<string, boolean> = {};
    nextDoc.membersIndex.forEach((m) => {
      if (m && m.memberId) {
        nextIdSet[m.memberId] = true;
      }
    });
    existingRes.data.membersIndex.forEach((oldMember) => {
      if (oldMember && oldMember.memberId && !nextIdSet[oldMember.memberId]) {
        throw new GasAppError(
          CLUB_ERRORS.ERR_CLUB_MEMBER_DELETE_FORBIDDEN,
          `永久會員編號只增不刪，禁止刪除 ${oldMember.memberId}`
        );
      }
    });
  }

  // 2. 檢查幹部職位必須屬於 8 主職白名單
  (nextDoc.officerTerms || []).forEach((term) => {
    (term.officers || []).forEach((off) => {
      if (CLUB_OFFICER_ROLE_KEYS.indexOf(off.roleKey) === -1) {
        throw new GasAppError(
          CLUB_ERRORS.ERR_CLUB_INVALID_OFFICER_ROLE,
          `不合法的幹部職位代號 (${off.roleKey})`
        );
      }
    });
  });
}

/** 驗證例會主檔：排班人員須為當期 #active 在籍會員＋錨點不重複＋不可自我講評＋#speech 須填有效路徑與關卡 */
export function clubValidateEventsDoc(ctx: CoreRequestContext, nextDoc: ClubEventsDoc): void {
  if (!nextDoc || !Array.isArray(nextDoc.events)) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'events 格式不合法');
  }

  const rosterRes = baseReadJson<ClubRosterDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.ROSTER
  );
  const dictsRes = baseReadJson<ClubDictsDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.DICTS
  );

  // 彙整當期在籍 #active 會員集合
  const activeMemberSet: Record<string, boolean> = {};
  let hasActivePeriod = false;
  if (rosterRes.ok && rosterRes.data && Array.isArray(rosterRes.data.membershipPeriods)) {
    const currentPeriod = rosterRes.data.membershipPeriods.find((p) => p.status === 'current');
    if (currentPeriod && Array.isArray(currentPeriod.entries)) {
      hasActivePeriod = true;
      currentPeriod.entries.forEach((entry) => {
        if (entry && entry.memberId && clubHasTag(entry.tags, '#active')) {
          activeMemberSet[entry.memberId] = true;
        }
      });
    }
  }

  // 彙整合法 Pathways 與專案關卡集合
  const pathwaySet: Record<string, boolean> = {};
  const projectSet: Record<string, boolean> = {};
  let hasCurriculum = false;
  if (dictsRes.ok && dictsRes.data) {
    hasCurriculum = true;
    (dictsRes.data.pathways || []).forEach((p) => {
      pathwaySet[p.code] = true;
    });
    (dictsRes.data.projects || []).forEach((proj) => {
      projectSet[proj.level] = true;
    });
  }

  const assertActiveMember = (memberId: string | undefined, eventId: string): void => {
    const cleanId = String(memberId || '').trim();
    if (!cleanId || !hasActivePeriod || !/^TM-/i.test(cleanId)) {
      return;
    }
    if (!activeMemberSet[cleanId]) {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_MEMBER_INACTIVE,
        `場次 ${eventId} 的排班人員 ${cleanId} 非當期 #active 在籍會員`
      );
    }
  };

  nextDoc.events.forEach((ev) => {
    if (ev.roles) {
      Object.keys(ev.roles).forEach((rKey) => {
        const holder = (ev.roles as Record<string, string | undefined>)[rKey];
        if (holder) {
          assertActiveMember(holder, ev.eventId);
        }
      });
    }

    // 預掃描演講錨點防重複，並建立 spAnchor -> speakerId 對照供講評防呆使用
    const spSpeakerByAnchor: Record<string, string> = {};
    let spAutoIdx = 0;
    (ev.blocks || []).forEach((block) => {
      const isSp =
        block.sectionType === 'sp' || clubHasTag(block.tags, '#speech') || clubHasTag(block.tags, '#sharing');
      if (isSp) {
        spAutoIdx += 1;
        const anchor = block.anchor || `sp-${spAutoIdx}`;
        if (spSpeakerByAnchor[anchor] !== undefined) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_DUPLICATE_ANCHOR,
            `場次 ${ev.eventId} 重複定義演講錨點 ${anchor}`
          );
        }
        spSpeakerByAnchor[anchor] = (block.leadIds && block.leadIds[0]) || '';
      }
    });

    let evAutoIdx = 0;
    (ev.blocks || []).forEach((block) => {
      (block.leadIds || []).forEach((lid) => {
        assertActiveMember(lid, ev.eventId);
      });
      if (block.evaluatorId) {
        assertActiveMember(block.evaluatorId, ev.eventId);
      }
      (block.evaluatorIds || []).forEach((eid) => {
        assertActiveMember(eid, ev.eventId);
      });

      // 講評節點防呆：檢查目標演講錨點存在且不可自我講評
      const isEvSlot = block.sectionType === 'ev' || Boolean(block.anchor && block.anchor.startsWith('ev-'));
      if (isEvSlot) {
        evAutoIdx += 1;
        const targetAnchor =
          block.targetAnchor || (block.anchor ? block.anchor.replace(/^ev-/, 'sp-') : `sp-${evAutoIdx}`);
        if (spSpeakerByAnchor[targetAnchor] === undefined) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_INVALID_EVAL_TARGET,
            `場次 ${ev.eventId} 的講評區塊 ${block.anchor || block.blockId} 找不到對應演講 ${targetAnchor}`
          );
        }
        const evalLeadId = (block.leadIds && block.leadIds[0]) || '';
        const targetSpeakerId = spSpeakerByAnchor[targetAnchor];
        if (evalLeadId && targetSpeakerId && evalLeadId === targetSpeakerId) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_SELF_EVAL_FORBIDDEN,
            `講者 ${targetSpeakerId} 不可同時擔任自己的個人講評員 (${targetAnchor})`
          );
        }
      }

      // 內嵌 evaluatorId 亦不可與講者本人相同
      if (block.evaluatorId && block.leadIds && block.leadIds.indexOf(block.evaluatorId) !== -1) {
        throw new GasAppError(
          CLUB_ERRORS.ERR_CLUB_SELF_EVAL_FORBIDDEN,
          `講者 ${block.evaluatorId} 不可擔任自己的個人講評員`
        );
      }

      if (clubHasTag(block.tags, '#speech')) {
        const pw = String(block.pathway || '').trim();
        const lv = String(block.level || '').trim();
        if (!pw || !lv || (hasCurriculum && (!pathwaySet[pw] || !projectSet[lv]))) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_INVALID_SPEECH_PROJECT,
            `場次 ${ev.eventId} 的 #speech 區塊缺少或引用無效的 pathway/level (${pw}/${lv})`
          );
        }
      }
    });
  });
}

/** 驗證來賓加密追蹤檔：嚴禁儲存手機號碼、身分證字號或 Email */
export function clubValidateGuestsDoc(nextDoc: ClubGuestsDoc): void {
  if (!nextDoc || !Array.isArray(nextDoc.guests)) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'guests 格式不合法');
  }

  nextDoc.guests.forEach((g) => {
    const fieldsToScan = [
      g.internalLabel,
      g.publicName,
      g.source,
      g.contactRef || '',
      g.participation || '',
      g.followUp || '',
    ];
    fieldsToScan.forEach((val) => {
      const reason = clubFindSensitivePiiReason(val);
      if (reason) {
        throw new GasAppError(
          CLUB_ERRORS.ERR_CLUB_PII_FORBIDDEN,
          `來賓 ${g.guestId || ''} 違反個資最小化紅線（${reason}）`
        );
      }
    });
  });
}

/** 驗證可編輯 Markdown 網頁文件（club-pages.json）：檢查 slug 格式與必填欄位 */
export function clubValidatePagesDoc(nextDoc: ClubPagesDoc): void {
  if (!nextDoc || !Array.isArray(nextDoc.pages)) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'pages 格式不合法');
  }

  const seenSlugs: Record<string, boolean> = {};
  nextDoc.pages.forEach((p) => {
    const slug = String(p?.slug || '').trim();
    if (!slug || !/^[a-z0-9-]+$/.test(slug)) {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
        `Markdown 頁面 slug 不合法 (${slug || 'empty'})，僅允許小寫英數與連字號`
      );
    }
    if (seenSlugs[slug]) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `重複的 Markdown 頁面 slug (${slug})`);
    }
    seenSlugs[slug] = true;
    if (!String(p.title || '').trim()) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `頁面 ${slug} 缺少 title`);
    }
  });
}
