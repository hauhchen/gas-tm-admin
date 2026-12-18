/**
 * @layer app
 * @responsibility 演講會脫敏視圖自動投影器（將 SSOT 主檔重算並寫入 public/ 與 member/ 分區，含 uiConfig、Pathways 與 Markdown 頁面）
 * @sideEffects 透過 gas-core baseReadJson / baseWriteJson 讀寫 Drive 分區
 * @invariants 寫入投影一律呼叫 baseWriteJson（勿呼 coreMutateSsot 以免遞迴）；公開視圖絕不外洩 TM-/GST- 或來賓追蹤欄位
 */

import { CORE_DEFAULTS, baseReadJson, baseWriteJson, type CoreRequestContext } from 'gas-core';
import {
  CLUB_FILES,
  clubBuildDefaultLayoutCatalog,
  clubBuildDefaultPagesDoc,
  clubBuildDefaultUiConfig,
  clubBuildDemoSeedBundle,
} from '../config';
import type {
  ClubDictsDoc,
  ClubEventsDoc,
  ClubGuestsDoc,
  ClubMemberIndexRecord,
  ClubMemberPortalView,
  ClubPagesDoc,
  ClubPastOfficerTermView,
  ClubPublicEventView,
  ClubPublicEventsView,
  ClubPublicInfoView,
  ClubPublicOfficerView,
  ClubPublicPagesView,
  ClubRosterDoc,
} from '../types';
import { clubBuildOfficerMemberMap, clubBuildPublicEventView, clubHasTag } from '../utils/club-utils';

/** 依據最新 SSOT 主檔重新計算並寫入 public/ 與 member/ 脫敏投影視圖 */
export function clubRebuildProjections(ctx: CoreRequestContext): void {
  const dictsRes = baseReadJson<ClubDictsDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.DICTS
  );
  const pagesRes = baseReadJson<ClubPagesDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.PAGES
  );
  const rosterRes = baseReadJson<ClubRosterDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.ROSTER
  );
  const eventsRes = baseReadJson<ClubEventsDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.EVENTS
  );
  const guestsRes = baseReadJson<ClubGuestsDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    '_vault',
    CLUB_FILES.GUESTS
  );

  const nowIso = new Date().toISOString();
  const dicts: ClubDictsDoc = dictsRes.ok && dictsRes.data ? dictsRes.data : clubBuildDemoSeedBundle().dicts;
  const pagesDoc: ClubPagesDoc =
    pagesRes.ok && pagesRes.data ? pagesRes.data : clubBuildDefaultPagesDoc(nowIso);
  const roster: ClubRosterDoc =
    rosterRes.ok && rosterRes.data
      ? rosterRes.data
      : { membersIndex: [], membershipPeriods: [], officerTerms: [], updatedAt: nowIso };
  const eventsDoc: ClubEventsDoc =
    eventsRes.ok && eventsRes.data ? eventsRes.data : { events: [], updatedAt: nowIso };
  const guestsDoc: ClubGuestsDoc =
    guestsRes.ok && guestsRes.data ? guestsRes.data : { guests: [], updatedAt: nowIso };

  const memberById: Record<string, ClubMemberIndexRecord> = {};
  (roster.membersIndex || []).forEach((m) => {
    memberById[m.memberId] = m;
  });

  // 僅提取單場來賓之 publicName（絕不讀取 followUp / contactRef / source 等內部追蹤欄位）
  const guestPublicNamesByEvent: Record<string, Record<string, string>> = {};
  (guestsDoc.guests || []).forEach((g) => {
    if (!guestPublicNamesByEvent[g.eventId]) {
      guestPublicNamesByEvent[g.eventId] = {};
    }
    guestPublicNamesByEvent[g.eventId][g.guestId] = g.publicName;
  });

  const actorEmail = ctx.identity ? ctx.identity.email : 'club-projection';

  // 1. 投影 public/club-public-info.json（分會簡介、UI/選單 JSON、場地、Pathways 與現任／前任脫敏幹部）
  const mapOfficerToPublic = (off: ClubRosterDoc['officerTerms'][number]['officers'][number]): ClubPublicOfficerView => {
    const m = memberById[off.memberId];
    return {
      roleKey: off.roleKey,
      titleZh: off.titleZh,
      titleEn: off.titleEn,
      displayName: m ? m.displayName : 'TBA',
      nameZh: m ? m.nameZh : '待定',
      isAssistant: clubHasTag(off.tags, '#assistant'),
      isSteppedDown: clubHasTag(off.tags, '#stepped-down'),
      note: off.note,
    };
  };

  const currentTerm = (roster.officerTerms || []).find((t) => t.status === 'current') || null;
  const publicOfficers: ClubPublicOfficerView[] = currentTerm
    ? (currentTerm.officers || []).map(mapOfficerToPublic)
    : [];
  const pastOfficerTerms: ClubPastOfficerTermView[] = (roster.officerTerms || [])
    .filter((t) => t.status === 'archived')
    .sort((a, b) => b.termStart.localeCompare(a.termStart))
    .map((term) => ({
      termId: term.termId,
      termStart: term.termStart,
      termEnd: term.termEnd,
      officers: (term.officers || []).map(mapOfficerToPublic),
    }));

  const activeVenue =
    (dicts.venues || []).find((v) => clubHasTag(v.tags, '#active')) || (dicts.venues || [])[0] || null;

  const publicInfo: ClubPublicInfoView = {
    profile: dicts.profile,
    uiConfig: dicts.uiConfig || clubBuildDefaultUiConfig(),
    layouts: dicts.layouts || clubBuildDefaultLayoutCatalog(),
    venues: dicts.venues || [],
    activeVenue,
    pathways: dicts.pathways || [],
    projects: dicts.projects || [],
    currentTermId: currentTerm ? currentTerm.termId : null,
    officers: publicOfficers,
    pastOfficerTerms,
    updatedAt: nowIso,
  };
  baseWriteJson(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'public',
    CLUB_FILES.PUBLIC_INFO,
    publicInfo,
    null,
    actorEmail
  );

  // 2. 投影 public/club-public-pages.json（分會資訊等可編輯 Markdown 網頁內容）
  const publicPages: ClubPublicPagesView = {
    pages: pagesDoc.pages || [],
    updatedAt: nowIso,
  };
  baseWriteJson(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'public',
    CLUB_FILES.PUBLIC_PAGES,
    publicPages,
    null,
    actorEmail
  );

  const officerMemberByRole = clubBuildOfficerMemberMap(roster);

  // 3. 投影 public/club-public-events.json（僅含 published / completed，附完整時間軸與脫敏 Markdown）
  const publicEventsList: ClubPublicEventView[] = (eventsDoc.events || [])
    .filter((ev) => ev.status === 'published' || ev.status === 'completed')
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((ev) =>
      clubBuildPublicEventView(
        ev,
        dicts,
        memberById,
        guestPublicNamesByEvent[ev.eventId] || {},
        officerMemberByRole
      )
    );

  const publicEvents: ClubPublicEventsView = {
    events: publicEventsList,
    updatedAt: nowIso,
  };
  baseWriteJson(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'public',
    CLUB_FILES.PUBLIC_EVENTS,
    publicEvents,
    null,
    actorEmail
  );

  // 4. 投影 member/club-member-view.json（ACTIVE 會員名冊與含草稿場次之空缺排班）
  const currentPeriod = (roster.membershipPeriods || []).find((p) => p.status === 'current') || null;
  const activeMembers = currentPeriod
    ? (currentPeriod.entries || [])
        .filter((entry) => clubHasTag(entry.tags, '#active'))
        .map((entry) => {
          const m = memberById[entry.memberId];
          const mentor = entry.mentorId ? memberById[entry.mentorId] : null;
          return {
            displayName: m ? m.displayName : 'Member',
            nameZh: m ? m.nameZh : '會員',
            tags: entry.tags || [],
            pathwayProgress: entry.pathwayProgress,
            mentorName: mentor ? mentor.displayName : null,
            avatarDataUrl: m?.avatarDataUrl,
            onLeave: Boolean(m?.onLeave),
            leaveEventIds: m?.leaveEventIds || [],
            leaveNote: m?.leaveNote,
          };
        })
    : [];

  const upcomingSchedules = (eventsDoc.events || []).map((ev) => {
    const openRoles = (ev.blocks || [])
      .filter((b) => (!b.leadIds || b.leadIds.length === 0) && b.title.indexOf('休息') === -1)
      .map((b) => b.title);
    return {
      eventId: ev.eventId,
      meetingNo: ev.meetingNo,
      title: ev.title,
      date: ev.date,
      startTime: ev.startTime,
      status: ev.status,
      openRoles,
    };
  });

  const memberView: ClubMemberPortalView = {
    currentPeriod: currentPeriod ? currentPeriod.period : null,
    activeMembers,
    upcomingSchedules,
    updatedAt: nowIso,
  };
  baseWriteJson(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'member',
    CLUB_FILES.MEMBER_VIEW,
    memberView,
    null,
    actorEmail
  );
}
