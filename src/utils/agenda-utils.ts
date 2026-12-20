/**
 * @layer app-utils
 * @responsibility 演講會 Phase 2 議程區塊策略表、寫前規則驗證與單一純函式受眾編譯管線（clubCompileMeetingView）
 * @sideEffects 無（嚴格純函式，零 GAS I/O）
 * @invariants 公開受眾（public）嚴格去識別化，絕不輸出 TM-XXX、Email、未授權海報照或 memberOnly 線上會議連結
 */

import { GasAppError } from 'gas-core';
import { CLUB_ERRORS } from '../config';
import type {
  ClubAgendaBlockKind,
  ClubAgendaItemRecord,
  ClubCompiledMeetingView,
  ClubCompiledTimelineItem,
  ClubCompiledVenueView,
  ClubMeetingConfigDoc,
  ClubMeetingRecord,
  ClubMeetingRoleCode,
  ClubMemberRecord,
  ClubMembersDoc,
  ClubOfficerRoleCode,
  ClubOfficersDoc,
  ClubSettingsDoc,
  ClubVenueRecord,
  ClubVenuesDoc,
  ClubViewAudience,
} from '../types';
import { clubResolvePublicDisplayName } from './member-utils';
import { clubFindCurrentOfficerTerm } from './rbac-utils';

const HH_MM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** 以 HH:mm 為基準加減分鐘數（支援負數 #pre-meeting 往前推算） */
export function clubAddMinutesToTime(baseTime: string, deltaMinutes: number): string {
  const m = String(baseTime || '19:00').trim().match(HH_MM_RE);
  if (!m) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `無效的時間格式 (${baseTime})，須為 HH:mm`);
  }
  const total = (Number(m[1]) * 60 + Number(m[2]) + deltaMinutes + 1440 * 10) % 1440;
  const hh = String(Math.floor(total / 60)).padStart(2, '0');
  const mm = String(total % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export interface ClubAgendaBlockValidationContext {
  anchorMap: Record<string, ClubAgendaItemRecord>;
  memberStatusById: Record<string, string>;
}

export interface ClubAgendaBlockStrategy {
  validate?: (item: ClubAgendaItemRecord, ctx: ClubAgendaBlockValidationContext) => void;
}

/** 區塊規則策略註冊表（Strategy + Registry，消除分散的 if/else） */
export const CLUB_AGENDA_BLOCK_STRATEGIES: Readonly<Partial<Record<ClubAgendaBlockKind, ClubAgendaBlockStrategy>>> =
  Object.freeze({
    evaluation: {
      validate: (item, ctx) => {
        if (!item.targetAnchor) {
          return;
        }
        const target = ctx.anchorMap[item.targetAnchor];
        if (!target) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_AGENDA_INVALID_PAIRING,
            `講評區塊 ${item.itemId} 指向不存在的目標錨點 (${item.targetAnchor})`
          );
        }
        if (item.assigneeMemberId && target.assigneeMemberId && item.assigneeMemberId === target.assigneeMemberId) {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_AGENDA_INVALID_PAIRING,
            `禁止講者自我講評：${item.assigneeMemberId} 同時擔任 ${item.targetAnchor} 與其講評 (${item.itemId})`
          );
        }
      },
    },
    'prepared-speech': {
      validate: (item, ctx) => {
        if (item.assigneeMemberId && ctx.memberStatusById[item.assigneeMemberId] !== 'ACTIVE') {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
            `正式備稿講者必須為當前在籍會員 ACTIVE (${item.assigneeMemberId})，非正式會員請改填 assigneeGuestLabel`
          );
        }
      },
    },
  });

/** 驗證例會議程項目（時間、錨點唯一性、在籍檢查與區塊策略規則） */
export function clubValidateMeetingAgendaItems(
  meeting: ClubMeetingRecord,
  membersDoc: ClubMembersDoc
): void {
  if (!HH_MM_RE.test(String(meeting.startTime || ''))) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `例會開始時間格式無效 (${meeting.startTime})`);
  }
  const memberStatusById: Record<string, string> = {};
  for (const m of membersDoc.members || []) {
    memberStatusById[m.memberId] = m.membershipStatus;
  }

  const anchorMap: Record<string, ClubAgendaItemRecord> = {};
  for (const item of meeting.agendaItems || []) {
    if (!Number.isInteger(item.durationMinutes) || item.durationMinutes <= 0 || item.durationMinutes > 360) {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
        `議程項目 ${item.itemId} 的 durationMinutes 必須為 1~360 整數`
      );
    }
    if (item.assigneeMemberId && !memberStatusById[item.assigneeMemberId]) {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
        `議程項目 ${item.itemId} 指派了不存在的會員 (${item.assigneeMemberId})`
      );
    }
    if (item.anchor) {
      if (anchorMap[item.anchor]) {
        throw new GasAppError(
          CLUB_ERRORS.ERR_CLUB_AGENDA_INVALID_PAIRING,
          `議程中出現重複的錨點代碼 (${item.anchor})`
        );
      }
      anchorMap[item.anchor] = item;
    }
  }

  const vCtx: ClubAgendaBlockValidationContext = { anchorMap, memberStatusById };
  for (const item of meeting.agendaItems || []) {
    const strategy = CLUB_AGENDA_BLOCK_STRATEGIES[item.kind];
    if (strategy?.validate) {
      strategy.validate(item, vCtx);
    }
  }
}

/** 單一場地受眾編譯純函式（嚴格剝離 rentalInfo 與幹部個資，並依 onlineUrlMemberOnly 過濾公開線上連結） */
export function clubCompileVenueView(
  venueRec: ClubVenueRecord,
  audience: ClubViewAudience,
  lang: 'zh-TW' | 'en' = 'zh-TW'
): ClubCompiledVenueView {
  const localizedName = lang === 'en' && venueRec['name--en'] ? venueRec['name--en'] : venueRec.name;
  const localizedAddr = lang === 'en' && venueRec['address--en'] ? venueRec['address--en'] : venueRec.address;
  return {
    venueId: venueRec.venueId,
    name: localizedName,
    venueType: venueRec.venueType || 'PHYSICAL',
    ...(localizedAddr ? { address: localizedAddr } : {}),
    ...(venueRec.roomInfo ? { roomInfo: venueRec.roomInfo } : {}),
    ...(venueRec.mapUrl ? { mapUrl: venueRec.mapUrl } : {}),
    ...(venueRec.transportHint ? { transportHint: venueRec.transportHint } : {}),
    ...(typeof venueRec.capacity === 'number' && venueRec.capacity > 0 ? { capacity: venueRec.capacity } : {}),
    ...(venueRec.equipment ? { equipment: venueRec.equipment } : {}),
    ...(venueRec.onlineMeetingUrl && (audience !== 'public' || !venueRec.onlineUrlMemberOnly)
      ? { onlineMeetingUrl: venueRec.onlineMeetingUrl }
      : {}),
  };
}

/**
 * 單一純函式 4 步議程編譯管線（Resolve Assignees -> Compute Timeline -> Privacy Filter -> Enrich Metadata）
 * 所有畫面預覽、Markdown、A4 HTML、4:5 海報與社群貼文皆消費此統一輸出
 */
export function clubCompileMeetingView(
  meeting: ClubMeetingRecord,
  config: ClubMeetingConfigDoc,
  venuesDoc: ClubVenuesDoc,
  settings: ClubSettingsDoc,
  membersDoc: ClubMembersDoc,
  officersDoc: ClubOfficersDoc,
  audience: ClubViewAudience,
  lang: 'zh-TW' | 'en' = 'zh-TW'
): ClubCompiledMeetingView {
  const memberById: Record<string, ClubMemberRecord> = {};
  for (const m of membersDoc.members || []) {
    memberById[m.memberId] = m;
  }

  const officerByRole: Partial<Record<ClubOfficerRoleCode, string>> = {};
  const currentTerm = clubFindCurrentOfficerTerm(officersDoc);
  for (const a of currentTerm?.assignments || []) {
    if (!officerByRole[a.officerRole]) {
      officerByRole[a.officerRole] = a.memberId;
    }
  }

  const sectionDefByType: Record<string, (typeof config.sectionDefs)[number]> = {};
  for (const sd of config.sectionDefs || []) {
    sectionDefByType[sd.sectionType] = sd;
  }
  const pathwayByCode: Record<string, (typeof config.pathways)[number]> = {};
  for (const p of config.pathways || []) {
    pathwayByCode[p.code] = p;
  }
  const projectByLevel: Record<string, (typeof config.projects)[number]> = {};
  for (const pr of config.projects || []) {
    projectByLevel[pr.level] = pr;
  }

  const formatMemberName = (memberId?: string): string => {
    if (!memberId) return '';
    const m = memberById[memberId];
    return m ? clubResolvePublicDisplayName(m, lang) : '';
  };

  // Step 1: 解析每個區塊的實際負責人（顯式指定 > guestLabel > sectionDef.defaultRole 自動帶入）
  const resolveItemMemberId = (item: ClubAgendaItemRecord): string | undefined => {
    if (item.assigneeMemberId) return item.assigneeMemberId;
    if (item.assigneeGuestLabel) return undefined;
    const def = sectionDefByType[item.sectionType];
    if (!def || def.defaultRole === 'none') return undefined;
    if (def.defaultRole.startsWith('officer:')) {
      const roleCode = def.defaultRole.slice('officer:'.length) as ClubOfficerRoleCode;
      return officerByRole[roleCode];
    }
    return meeting.roles[def.defaultRole as ClubMeetingRoleCode];
  };

  // 先建立 evaluation 對應 speaker 的講評人對照
  const evaluatorByTargetAnchor: Record<string, string> = {};
  for (const item of meeting.agendaItems || []) {
    if (item.kind === 'evaluation' && item.targetAnchor) {
      const mId = resolveItemMemberId(item);
      const name = item.assigneeGuestLabel || formatMemberName(mId);
      if (name) {
        evaluatorByTargetAnchor[item.targetAnchor] = name;
      }
    }
  }

  // Step 2: 連鎖時間軸推算（#pre-meeting 往前推算不佔主時間軸）
  let cursorMinutes = 0;
  let preStartTime: string | null = null;
  const timeline: ClubCompiledTimelineItem[] = [];
  const timerQuickRef: ClubCompiledMeetingView['timerQuickRef'] = [];
  const speakerPhotoIdSet = new Set<string>();

  for (const item of meeting.agendaItems || []) {
    const isPre = item.kind === 'pre-meeting' || (item.tags || []).indexOf('#pre-meeting') !== -1;
    const startT = isPre
      ? clubAddMinutesToTime(meeting.startTime, -item.durationMinutes)
      : clubAddMinutesToTime(meeting.startTime, cursorMinutes);
    const endT = isPre ? meeting.startTime : clubAddMinutesToTime(meeting.startTime, cursorMinutes + item.durationMinutes);
    if (isPre && !preStartTime) {
      preStartTime = startT;
    }
    if (!isPre) {
      cursorMinutes += item.durationMinutes;
    }

    const resolvedMemberId = resolveItemMemberId(item);
    const resolvedMember = resolvedMemberId ? memberById[resolvedMemberId] : undefined;
    const displayAssignee = item.assigneeGuestLabel || formatMemberName(resolvedMemberId) || 'TBA';
    const pathway = item.pathwayCode ? pathwayByCode[item.pathwayCode] : undefined;
    const project = item.projectLevel ? projectByLevel[item.projectLevel] : undefined;
    const timingSpec = item.timingSpec || project?.timing;

    // Step 3: 照片隱私過濾（public 受眾僅允許 allowPublicPhoto === true 之 ACTIVE 會員預設照）
    let speakerPhotoId: string | undefined;
    if (item.kind === 'prepared-speech' && resolvedMember) {
      const canShowPhoto = audience === 'staff' || (resolvedMember.membershipStatus === 'ACTIVE' && resolvedMember.allowPublicPhoto);
      if (canShowPhoto) {
        const defPhoto =
          (resolvedMember.posterPhotos || []).find((p) => p.isDefault) || (resolvedMember.posterPhotos || [])[0];
        if (defPhoto) {
          speakerPhotoId = defPhoto.photoId;
          speakerPhotoIdSet.add(defPhoto.photoId);
        }
      }
    }

    const localizedTitle = lang === 'en' && item['title--en'] ? item['title--en'] : item.title;
    if (item.kind === 'prepared-speech' && timingSpec) {
      timerQuickRef.push({ person: displayAssignee, label: item.speechTitle || localizedTitle, timing: timingSpec, kind: 'speech' });
    } else if (item.kind === 'evaluation' && item.targetAnchor) {
      timerQuickRef.push({ person: displayAssignee, label: localizedTitle, timing: timingSpec || '2-2.5-3', kind: 'eval' });
    }

    timeline.push({
      itemId: item.itemId,
      sectionType: item.sectionType,
      kind: item.kind,
      title: localizedTitle,
      startTime: startT,
      endTime: endT,
      durationMinutes: item.durationMinutes,
      isPreMeeting: isPre,
      ...(item.anchor ? { anchor: item.anchor } : {}),
      ...(item.targetAnchor ? { targetAnchor: item.targetAnchor } : {}),
      displayAssignee,
      ...(item.speechTitle ? { speechTitle: item.speechTitle } : {}),
      ...(pathway ? { pathwayName: lang === 'en' ? pathway.name : pathway.nameZh } : {}),
      ...(project ? { projectName: lang === 'en' ? project.name : project.nameZh, projectPurpose: project.purpose } : {}),
      ...(timingSpec ? { timingSpec } : {}),
      ...(item.anchor && evaluatorByTargetAnchor[item.anchor] ? { evaluatorDisplayName: evaluatorByTargetAnchor[item.anchor] } : {}),
      ...(speakerPhotoId ? { speakerPhotoId } : {}),
      ...(audience !== 'public' && item.notes ? { notes: item.notes } : {}),
    });
  }

  // Step 4: 場地（允許歷史例會解析已停用 ARCHIVED 場地）、角色總覽、分會自訂獎項與版型富化
  const allVenues = venuesDoc.venues || [];
  const venueRec = meeting.venueId
    ? allVenues.find((v) => v.venueId === meeting.venueId)
    : (venuesDoc.defaultVenueId ? allVenues.find((v) => v.venueId === venuesDoc.defaultVenueId) : undefined) ||
      allVenues.find((v) => v.status !== 'ARCHIVED') ||
      allVenues[0];
  const venue = venueRec ? clubCompileVenueView(venueRec, audience, lang) : null;

  const rolesSummary = (config.rolesDict || [])
    .filter((r) => r.scope === 'global')
    .map((r) => {
      const mId = meeting.roles[r.code as ClubMeetingRoleCode];
      if (!mId) return null;
      return {
        code: r.code,
        roleName: lang === 'en' ? r.fullName : r.nameZh,
        displayName: formatMemberName(mId),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const awardCatById: Record<string, (typeof config.awardCategories)[number]> = {};
  for (const ac of config.awardCategories || []) {
    awardCatById[ac.awardId] = ac;
  }
  const awards = (meeting.postMeeting?.awards || []).map((w) => {
    const cat = awardCatById[w.awardId];
    return {
      awardId: w.awardId,
      awardLabel: cat ? (lang === 'en' && cat['label--en'] ? cat['label--en'] : cat.label) : w.awardId,
      winnerName: w.winnerGuestLabel || formatMemberName(w.winnerMemberId) || 'TBA',
      ...(w.note ? { note: w.note } : {}),
    };
  });

  const agendaLayout =
    (config.agendaLayouts || []).find((l) => l.layoutId === meeting.agendaLayoutId) || config.agendaLayouts[0];
  const posterLayout =
    (config.posterLayouts || []).find((l) => l.layoutId === meeting.posterLayoutId) || config.posterLayouts[0];

  const publicLinks = (meeting.media?.externalLinks || [])
    .filter((lk) => audience !== 'public' || lk.publicVisible)
    .map((lk) => ({ kind: lk.kind, title: lk.title, url: lk.url }));

  return {
    audience,
    lang,
    clubCode: settings.clubCode,
    clubName: lang === 'en' ? settings['clubName--en'] : settings.clubName,
    meetingId: meeting.meetingId,
    ...(meeting.meetingNo ? { meetingNo: meeting.meetingNo } : {}),
    meetingType: meeting.meetingType,
    specialTags: meeting.specialTags || [],
    status: meeting.status,
    date: meeting.date,
    preStartTime,
    startTime: meeting.startTime,
    endTime: clubAddMinutesToTime(meeting.startTime, cursorMinutes),
    totalMinutes: cursorMinutes,
    theme: lang === 'en' && meeting['theme--en'] ? meeting['theme--en'] : meeting.theme,
    ...(meeting.wordOfTheDay ? { wordOfTheDay: meeting.wordOfTheDay } : {}),
    ...(meeting.signupUrl ? { signupUrl: meeting.signupUrl } : {}),
    venue,
    rolesSummary,
    timerQuickRef,
    timeline,
    awards,
    guestCount: meeting.postMeeting?.guestCount || 0,
    guestPublicLabels: meeting.postMeeting?.guestPublicLabels || [],
    ...(audience !== 'public' && meeting.postMeeting?.notes ? { postNotes: meeting.postMeeting.notes } : {}),
    publicLinks,
    speakerPhotoIds: Array.from(speakerPhotoIdSet),
    agendaLayout,
    posterLayout,
    defaultHashtags: config.defaultHashtags || [],
  };
}
