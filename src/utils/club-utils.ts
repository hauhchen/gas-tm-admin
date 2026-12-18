/**
 * @layer app
 * @responsibility 演講會後台無狀態純函式工具（時間軸推算、PII 個資偵測、脫敏稱呼解析、角色帶入與公開議程視圖展開）
 * @sideEffects 無（純函式）
 * @invariants 嚴禁呼叫任何 GAS I/O 服務；公開視圖解析必將 TM-/GST- 編號轉為公開顯示名
 */

import type {
  ClubAgendaBlockRecord,
  ClubAgendaTimelineItem,
  ClubDictsDoc,
  ClubEventRecord,
  ClubMeetingRolesMap,
  ClubMemberIndexRecord,
  ClubPathwayRecord,
  ClubPublicEventView,
  ClubRoleDictRecord,
  ClubRoleSummaryItem,
  ClubRosterDoc,
  ClubSectionDefRecord,
  ClubSpeechProjectRecord,
  ClubTimerRefItem,
  ClubVenueRecord,
} from '../types';
import { clubBuildAgendaMarkdown } from './agenda-markdown';

/** 將 HH:MM 時間加上指定分鐘數（支援負數，供 #pre-meeting 往前推算） */
export function clubAddMinutesToTime(startTime: string, deltaMinutes: number): string {
  const parts = String(startTime || '19:00').split(':');
  const baseHours = Number(parts[0] || 0);
  const baseMins = Number(parts[1] || 0);
  const rawTotal = baseHours * 60 + baseMins + Math.trunc(deltaMinutes || 0);
  const normalized = ((rawTotal % 1440) + 1440) % 1440;
  const hh = String(Math.floor(normalized / 60)).padStart(2, '0');
  const mm = String(normalized % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/** 將計時燈號（如 5-6-7）轉為規格區間字串（如 5'~7'） */
export function clubTimingToSpec(timing: string): string {
  const nums = String(timing || '')
    .split('-')
    .map((n) => n.trim())
    .filter(Boolean);
  return nums.length >= 2 ? `${nums[0]}'~${nums[nums.length - 1]}'` : String(timing || '');
}

/** 檢查陣列是否包含指定標籤（不分大小寫） */
export function clubHasTag(tags: string[] | undefined, targetTag: string): boolean {
  if (!Array.isArray(tags)) {
    return false;
  }
  const cleanTarget = String(targetTag || '').toLowerCase().trim();
  return tags.some((t) => String(t || '').toLowerCase().trim() === cleanTarget);
}

/** 偵測字串中是否包含禁止儲存的敏感個資（台灣手機、身分證／居留證字號、Email） */
export function clubFindSensitivePiiReason(text: string): string | null {
  const s = String(text || '');
  if (!s) {
    return null;
  }
  if (/09\d{2}[-.\s]?\d{3}[-.\s]?\d{3}/.test(s)) {
    return '偵測到疑似手機號碼';
  }
  if (/\b[A-Za-z][1289]\d{8}\b/.test(s)) {
    return '偵測到疑似身分證／居留證字號';
  }
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(s)) {
    return '偵測到疑似個人 Email 地址';
  }
  return null;
}

/** 依會員索引與單場來賓公開名稱，將內部編號 (TM-XXX / GST-XX) 轉為對外公開稱呼 */
export function clubResolvePublicName(
  id: string | null | undefined,
  memberById: Record<string, ClubMemberIndexRecord>,
  guestPublicNameById: Record<string, string>
): string | null {
  const cleanId = String(id || '').trim();
  if (!cleanId) {
    return null;
  }
  if (memberById[cleanId]) {
    return memberById[cleanId].displayName;
  }
  if (guestPublicNameById[cleanId]) {
    return guestPublicNameById[cleanId];
  }
  if (/^(TM|GST)-/i.test(cleanId)) {
    return 'TBA';
  }
  return cleanId;
}

/** 解析例會實際使用場地（未填 venueId 時自動帶入 #active 常駐場地） */
export function clubResolveEventVenue(event: ClubEventRecord, venues: ClubVenueRecord[]): ClubVenueRecord | null {
  const list = Array.isArray(venues) ? venues : [];
  if (event.venueId) {
    const matched = list.find((v) => v.venueId === event.venueId);
    if (matched) {
      return matched;
    }
  }
  const activeDefault = list.find((v) => clubHasTag(v.tags, '#active'));
  return activeDefault || list[0] || null;
}

/** 依區塊覆寫 → 幹部預設 → 全域會議角色優先序，解析區塊負責人員編號陣列 */
export function clubResolveBlockLeadIds(
  block: ClubAgendaBlockRecord,
  eventRoles: ClubMeetingRolesMap,
  officerMemberByRole: Record<string, string>,
  sectionDefByType: Record<string, ClubSectionDefRecord>
): string[] {
  if (Array.isArray(block.leadIds) && block.leadIds.length > 0) {
    return block.leadIds;
  }
  const secType = String(block.sectionType || '').trim();
  const secDef = secType ? sectionDefByType[secType] : null;
  const defRole = secDef ? String(secDef.defaultRole || 'none').trim() : 'none';
  if (!defRole || defRole === 'none') {
    return [];
  }
  if (defRole.startsWith('officer:')) {
    const offKey = defRole.slice(8).toLowerCase();
    return officerMemberByRole[offKey] ? [officerMemberByRole[offKey]] : [];
  }
  const roleHolder = (eventRoles as Record<string, string | undefined>)[defRole];
  return roleHolder ? [roleHolder] : [];
}

/** 萃取當期幹部主職對應之會員編號字典（主職優先於副手，排除已卸任 #stepped-down） */
export function clubBuildOfficerMemberMap(roster?: ClubRosterDoc | null): Record<string, string> {
  const map: Record<string, string> = {};
  if (!roster || !Array.isArray(roster.officerTerms)) {
    return map;
  }
  const currentTerm = roster.officerTerms.find((t) => t.status === 'current') || roster.officerTerms[0];
  if (!currentTerm || !Array.isArray(currentTerm.officers)) {
    return map;
  }
  currentTerm.officers.forEach((off) => {
    if (clubHasTag(off.tags, '#stepped-down')) {
      return;
    }
    if (!map[off.roleKey] || !clubHasTag(off.tags, '#assistant')) {
      map[off.roleKey] = off.memberId;
    }
  });
  return map;
}

/** 將例會主檔展開為完整時間軸、角色總表、計時速查表與脫敏後對外議程視圖 */
export function clubBuildPublicEventView(
  event: ClubEventRecord,
  dicts: ClubDictsDoc,
  memberById: Record<string, ClubMemberIndexRecord>,
  guestPublicNameById: Record<string, string>,
  officerMemberByRole?: Record<string, string>
): ClubPublicEventView {
  const officerMap = officerMemberByRole || {};
  const eventRoles: ClubMeetingRolesMap = event.roles || {};

  const pathwayByCode: Record<string, ClubPathwayRecord> = {};
  (dicts.pathways || []).forEach((p) => {
    pathwayByCode[p.code] = p;
  });

  const projectByLevel: Record<string, ClubSpeechProjectRecord> = {};
  (dicts.projects || []).forEach((proj) => {
    projectByLevel[proj.level] = proj;
  });

  const sectionDefByType: Record<string, ClubSectionDefRecord> = {};
  (dicts.sectionDefs || []).forEach((sd) => {
    sectionDefByType[sd.sectionType] = sd;
  });

  const roleDictByCode: Record<string, ClubRoleDictRecord> = {};
  (dicts.rolesDict || []).forEach((rd) => {
    roleDictByCode[rd.code] = rd;
  });

  // 預掃描 sp-N 演講錨點與 ev-N 對應講評員
  const speechByAnchor: Record<string, ClubAgendaBlockRecord> = {};
  const evalLeadBySpAnchor: Record<string, string> = {};
  let spAutoIdx = 0;
  let evAutoIdx = 0;

  (event.blocks || []).forEach((b) => {
    const isSp = b.sectionType === 'sp' || clubHasTag(b.tags, '#speech') || clubHasTag(b.tags, '#sharing');
    const isEvSlot = b.sectionType === 'ev' || Boolean(b.anchor && b.anchor.startsWith('ev-'));
    if (isSp) {
      spAutoIdx += 1;
      const anchor = b.anchor || `sp-${spAutoIdx}`;
      speechByAnchor[anchor] = b;
    } else if (isEvSlot) {
      evAutoIdx += 1;
      const targetAnchor = b.targetAnchor || (b.anchor ? b.anchor.replace(/^ev-/, 'sp-') : `sp-${evAutoIdx}`);
      if (b.leadIds && b.leadIds.length > 0) {
        evalLeadBySpAnchor[targetAnchor] = b.leadIds[0];
      }
    }
  });

  let elapsedMinutes = 0;
  let preStartTime: string | null = null;
  let preLabel: string | null = null;
  let resolvedTheme: string | undefined = event.theme;
  let resolvedThemeEn: string | undefined = event.themeEn;
  let resolvedWotd: string | undefined;
  let resolvedWotdZh: string | undefined;
  const speechPairings: string[] = [];
  const timerQuickRef: ClubTimerRefItem[] = [];
  let spIter = 0;
  let evIter = 0;

  const agendaTimeline: ClubAgendaTimelineItem[] = (event.blocks || []).map((block) => {
    const secType = String(block.sectionType || '').trim();
    const secDef = secType ? sectionDefByType[secType] : null;
    const durationMin =
      block.durationMin !== undefined && block.durationMin !== null
        ? Math.max(0, Number(block.durationMin))
        : secDef
          ? secDef.defaultDurationMin
          : 0;

    const isPreMeeting =
      clubHasTag(block.tags, '#pre-meeting') || (secDef ? clubHasTag(secDef.defaultTags, '#pre-meeting') : false);
    const isSpecial = clubHasTag(block.tags, '#special');
    const isSharing = clubHasTag(block.tags, '#sharing');
    const isSpeechBlock = secType === 'sp' || clubHasTag(block.tags, '#speech') || isSharing;
    const isEvSlot = secType === 'ev' || Boolean(block.anchor && block.anchor.startsWith('ev-'));

    let blockStart: string;
    let blockEnd: string;
    if (isPreMeeting) {
      blockStart = clubAddMinutesToTime(event.startTime, -durationMin);
      blockEnd = event.startTime;
      preStartTime = blockStart;
      preLabel = block.title || (secDef ? secDef.name : 'Reception & Social');
    } else {
      blockStart = clubAddMinutesToTime(event.startTime, elapsedMinutes);
      elapsedMinutes += durationMin;
      blockEnd = clubAddMinutesToTime(event.startTime, elapsedMinutes);
    }

    if (block.theme && !resolvedTheme) {
      resolvedTheme = block.theme;
      resolvedThemeEn = block.themeEn;
    }
    if (block.wotd && !resolvedWotd) {
      resolvedWotd = block.wotd;
      resolvedWotdZh = block.wotdZh;
    }

    const resolvedLeadIds = clubResolveBlockLeadIds(block, eventRoles, officerMap, sectionDefByType);
    const leadNames = resolvedLeadIds
      .map((lid) => clubResolvePublicName(lid, memberById, guestPublicNameById))
      .filter((n): n is string => Boolean(n));

    let speechInfo: ClubAgendaTimelineItem['speechInfo'] = null;
    let displayTitle = block.title || (secDef ? secDef.name : block.blockId);
    let specStr = block.durationSpec || '';
    const detailParts: string[] = [];

    if (isSpeechBlock) {
      spIter += 1;
      const spAnchor = block.anchor || `sp-${spIter}`;
      const pw = block.pathway ? pathwayByCode[block.pathway] : null;
      const proj = block.level ? projectByLevel[block.level] : null;
      const timing = block.timing || (proj ? proj.timing : '5-6-7');
      specStr = block.durationSpec || clubTimingToSpec(timing);

      const resolvedEvalId = block.evaluatorId || evalLeadBySpAnchor[spAnchor];
      const evalName = clubResolvePublicName(resolvedEvalId, memberById, guestPublicNameById) || undefined;
      const speakerName = leadNames[0] || 'TBA';
      const speakerRecord = resolvedLeadIds[0] ? memberById[resolvedLeadIds[0]] : null;
      if (leadNames.length > 0 && evalName) {
        speechPairings.push(`${evalName} (講評 ${speakerName})`);
      }

      const rawSpeechTitle = block.speechTitle || block.title;
      displayTitle = isSharing ? `Sharing: ${rawSpeechTitle}` : rawSpeechTitle;

      speechInfo = {
        speechTitle: rawSpeechTitle,
        speechTitleEn: block.speechTitleEn,
        pathwayCode: block.pathway || '',
        pathwayName: pw ? pw.nameZh : block.pathway || '',
        level: block.level || '',
        projectName: proj ? proj.nameZh : block.level || '',
        timing,
        purpose: proj ? proj.purpose : '',
        evaluatorName: evalName,
        speakerGender: speakerRecord ? speakerRecord.gender : undefined,
        speakerAvatarUrl: speakerRecord ? speakerRecord.avatarDataUrl : undefined,
      };

      const titleLine = block.speechTitleEn ? `${rawSpeechTitle} / ${block.speechTitleEn}` : rawSpeechTitle;
      detailParts.push(titleLine);
      if (proj) {
        detailParts.push(`${block.pathway || ''} ${proj.level} ${proj.nameZh}（計時：${timing}）`);
        detailParts.push(`專案目的：${proj.purpose}`);
      }
      timerQuickRef.push({ person: speakerName, label: displayTitle, timing, spec: specStr, kind: 'speech' });
    } else if (isEvSlot) {
      evIter += 1;
      const targetAnchor = block.targetAnchor || (block.anchor ? block.anchor.replace(/^ev-/, 'sp-') : `sp-${evIter}`);
      const targetSp = speechByAnchor[targetAnchor];
      const spLeadId = targetSp && targetSp.leadIds && targetSp.leadIds[0];
      const targetSpeakerName = clubResolvePublicName(spLeadId, memberById, guestPublicNameById) || 'Speaker';
      const timing = block.timing || '2-2.5-3';
      specStr = block.durationSpec || clubTimingToSpec(timing);
      displayTitle = block.title || `Individual Evaluation for ${targetSpeakerName}'s Speech`;
      detailParts.push(`講評對象：${targetSpeakerName}`);
      timerQuickRef.push({
        person: leadNames[0] || 'TBA',
        label: `講評 ${targetSpeakerName}`,
        timing,
        spec: specStr,
        kind: 'eval',
      });
    } else if (block.wotd) {
      detailParts.push(`介紹當日主題與每日一字：${block.wotd}${block.wotdZh ? `（${block.wotdZh}）` : ''}`);
    } else if (block.topicTheme) {
      detailParts.push(`出題方向：${block.topicTheme}`);
    } else if (clubHasTag(block.tags, '#ev') && speechPairings.length > 0) {
      detailParts.push(`講評陣容：${speechPairings.join('、')}`);
    } else if (block.note) {
      detailParts.push(block.note);
    }

    return {
      blockId: block.blockId,
      sectionType: secType || (isSpeechBlock ? 'sp' : isEvSlot ? 'ev' : 'custom'),
      anchor: block.anchor,
      startTime: blockStart,
      endTime: blockEnd,
      durationMin,
      isPreMeeting,
      isSpecial,
      isSharing,
      title: displayTitle,
      spec: specStr,
      tags: (block.tags || []).slice(),
      leadNames,
      listItems: Array.isArray(block.listItems) ? block.listItems.slice() : [],
      speechInfo,
      detailSummary: detailParts.join(' | ') || '-',
    };
  });

  const endTime = clubAddMinutesToTime(event.startTime, elapsedMinutes);
  const venue = clubResolveEventVenue(event, dicts.venues || []);
  const rolesSummary: ClubRoleSummaryItem[] = Object.keys(eventRoles)
    .filter((k) => Boolean((eventRoles as Record<string, string | undefined>)[k]))
    .map((code) => {
      const rd = roleDictByCode[code];
      const holderId = (eventRoles as Record<string, string | undefined>)[code];
      return {
        code,
        roleName: rd ? rd.fullName : code.toUpperCase(),
        roleNameZh: rd ? rd.nameZh : code.toUpperCase(),
        memberName: clubResolvePublicName(holderId, memberById, guestPublicNameById) || '-',
      };
    });

  const awards = {
    bestSpeaker: clubResolvePublicName(event.awards?.bestSpeakerId, memberById, guestPublicNameById),
    bestTableTopics: clubResolvePublicName(event.awards?.bestTableTopicsId, memberById, guestPublicNameById),
    bestEvaluator: clubResolvePublicName(event.awards?.bestEvaluatorId, memberById, guestPublicNameById),
  };

  const viewWithoutMd: Omit<ClubPublicEventView, 'agendaMarkdown'> = {
    eventId: event.eventId,
    type: event.type || 'meeting',
    meetingNo: event.meetingNo,
    title: event.title,
    'title--en': event['title--en'],
    date: event.date,
    preStartTime,
    preLabel,
    startTime: event.startTime,
    endTime,
    totalMinutes: elapsedMinutes,
    tags: (event.tags || []).slice(),
    status: event.status,
    agendaLayoutId: event.agendaLayoutId,
    posterLayoutId: event.posterLayoutId,
    note: event.note,
    hostName: clubResolvePublicName(eventRoles.tm, memberById, guestPublicNameById),
    signupUrl: event.signupUrl,
    promoHook: event.promoHook,
    venue,
    officerPresName: clubResolvePublicName(officerMap.pres, memberById, guestPublicNameById) || '-',
    officerVpeName: clubResolvePublicName(officerMap.vpe, memberById, guestPublicNameById) || '-',
    theme: resolvedTheme,
    themeEn: resolvedThemeEn,
    wotd: resolvedWotd,
    wotdZh: resolvedWotdZh,
    rolesSummary,
    timerQuickRef,
    awards,
    agendaTimeline,
  };

  const selectedAgendaLayout = (dicts.layouts?.agendaLayouts || []).find(
    (l) => l.layoutId === event.agendaLayoutId
  );

  return {
    ...viewWithoutMd,
    agendaMarkdown: clubBuildAgendaMarkdown(viewWithoutMd, dicts.profile, selectedAgendaLayout),
  };
}
