/**
 * @layer app-utils
 * @responsibility 演講會 Phase 2 預設設定工廠（承襲舊版 18 個子議程積木、rolesDict、11 Pathways、4 套特別活動範本與雙版型）
 * @sideEffects 無（純工廠函式，零 GAS I/O）
 * @invariants 100% 去識別化通用預設值，各分會皆可透過 club-meeting-config.json 覆寫客製
 */

import type {
  ClubAgendaItemRecord,
  ClubAgendaLayoutTemplate,
  ClubAgendaTemplateRecord,
  ClubAwardCategoryRecord,
  ClubMeetingConfigDoc,
  ClubPathwayRecord,
  ClubPosterLayoutTemplate,
  ClubRoleDictRecord,
  ClubSectionDefRecord,
  ClubSpeechProjectRecord,
  ClubVenuesDoc,
} from '../types';

export const CLUB_DEFAULT_ROLES_DICT: ReadonlyArray<ClubRoleDictRecord> = Object.freeze([
  { code: 'tm', fullName: 'Toastmaster of the Evening', nameZh: '總主持人', scope: 'global' },
  { code: 'ttm', fullName: 'Table Topics Master', nameZh: '即席問答主持人', scope: 'global' },
  { code: 'tte', fullName: 'Table Topics Evaluator', nameZh: '即席問答講評員', scope: 'global' },
  { code: 'ge', fullName: 'General Evaluator', nameZh: '總講評', scope: 'global' },
  { code: 'ti', fullName: 'Timer', nameZh: '計時員', scope: 'global' },
  { code: 'ah', fullName: 'Ah-Counter', nameZh: '贅字官', scope: 'global' },
  { code: 'ga', fullName: 'Grammarian', nameZh: '語法官', scope: 'global' },
  { code: 'sp', fullName: 'Prepared Speaker', nameZh: '備稿講者', scope: 'slot' },
  { code: 'ev', fullName: 'Individual Evaluator', nameZh: '個人講評員', scope: 'slot' },
]);

export const CLUB_DEFAULT_SECTION_DEFS: ReadonlyArray<ClubSectionDefRecord> = Object.freeze([
  { sectionType: 'reception', kind: 'pre-meeting', name: 'Reception & Social', nameZh: '會前報到交流', defaultDurationMinutes: 30, defaultRole: 'none', defaultTags: ['#pre-meeting'] },
  { sectionType: 'warmup', kind: 'opening', name: 'Warm Up', nameZh: '暖場互動', defaultDurationMinutes: 10, defaultRole: 'none' },
  { sectionType: 'saa-opening', kind: 'opening', name: 'Meeting Opening', nameZh: '糾察員開場', defaultDurationMinutes: 3, defaultRole: 'officer:saa' },
  { sectionType: 'president-opening', kind: 'opening', name: "President's Call to Order", nameZh: '會長宣布開會', defaultDurationMinutes: 3, defaultRole: 'officer:pres' },
  { sectionType: 'tm-opening', kind: 'role-intro', name: "Toastmaster's Prologue", nameZh: '總主持人開場', defaultDurationMinutes: 4, defaultRole: 'tm' },
  { sectionType: 'guest-intro', kind: 'role-intro', name: 'Guests Introduction', nameZh: '來賓介紹', defaultDurationMinutes: 5, defaultRole: 'tm' },
  { sectionType: 'tm-briefing', kind: 'role-intro', name: 'Assistants Briefing', nameZh: '計時與功能團隊介紹', defaultDurationMinutes: 3, defaultRole: 'tm' },
  { sectionType: 'sp', kind: 'prepared-speech', name: 'Prepared Speech', nameZh: '備稿演講', defaultDurationMinutes: 8, defaultRole: 'none' },
  { sectionType: 'tabletopic', kind: 'table-topics', name: 'Table Topics', nameZh: '即席問答', defaultDurationMinutes: 20, defaultRole: 'ttm' },
  { sectionType: 'intermission', kind: 'break', name: 'Intermission', nameZh: '中場休息', defaultDurationMinutes: 10, defaultRole: 'tm' },
  { sectionType: 'talent-show', kind: 'custom', name: 'Special Showcase', nameZh: '特別節目', defaultDurationMinutes: 20, defaultRole: 'none' },
  { sectionType: 'ti-report', kind: 'evaluation', name: 'Timer Report', nameZh: '計時員報告', defaultDurationMinutes: 2, defaultRole: 'ti' },
  { sectionType: 'ge-briefing', kind: 'evaluation', name: 'General Evaluation', nameZh: '總講評開場', defaultDurationMinutes: 3, defaultRole: 'ge' },
  { sectionType: 'ev', kind: 'evaluation', name: 'Speech Evaluation', nameZh: '個人演講講評', defaultDurationMinutes: 4, defaultRole: 'none' },
  { sectionType: 'tte-report', kind: 'evaluation', name: 'Table Topics Evaluation', nameZh: '即席問答講評', defaultDurationMinutes: 6, defaultRole: 'tte' },
  { sectionType: 'ev-closing', kind: 'evaluation', name: 'Overall Evaluation', nameZh: '總講評總結', defaultDurationMinutes: 4, defaultRole: 'ge' },
  { sectionType: 'awards', kind: 'awards', name: 'Awards & Voting', nameZh: '最佳獎項頒獎', defaultDurationMinutes: 5, defaultRole: 'tm' },
  { sectionType: 'tm-closing', kind: 'opening', name: "Toastmaster's Epilogue", nameZh: '總主持人結語', defaultDurationMinutes: 3, defaultRole: 'tm' },
  { sectionType: 'president-closing', kind: 'opening', name: "President's Closing", nameZh: '會長閉幕致詞', defaultDurationMinutes: 3, defaultRole: 'officer:pres' },
  { sectionType: 'induction-ceremony', kind: 'ceremony', name: 'New Member Induction', nameZh: '新會員入會宣誓儀式', defaultDurationMinutes: 15, defaultRole: 'officer:pres' },
  { sectionType: 'contest-briefing', kind: 'contest', name: 'Contest Briefing', nameZh: '會內賽規則說明', defaultDurationMinutes: 10, defaultRole: 'none' },
  { sectionType: 'contest-speech', kind: 'contest', name: 'Contest Speech', nameZh: '會內賽正式比賽', defaultDurationMinutes: 40, defaultRole: 'none' },
  { sectionType: 'anniversary-ceremony', kind: 'ceremony', name: 'Anniversary Celebration', nameZh: '分會週年慶典與切蛋糕', defaultDurationMinutes: 25, defaultRole: 'officer:pres' },
]);

export const CLUB_DEFAULT_PATHWAYS: ReadonlyArray<ClubPathwayRecord> = Object.freeze([
  { code: 'PM', name: 'Presentation Mastery', nameZh: '演講精進' },
  { code: 'DL', name: 'Dynamic Leadership', nameZh: '動態領導' },
  { code: 'IP', name: 'Innovative Planning', nameZh: '創新企劃' },
  { code: 'VC', name: 'Visionary Communication', nameZh: '願景溝通' },
  { code: 'MS', name: 'Motivational Strategies', nameZh: '激勵策略' },
  { code: 'EC', name: 'Effective Coaching', nameZh: '有效教練' },
  { code: 'PI', name: 'Persuasive Influence', nameZh: '說服影響' },
  { code: 'EH', name: 'Engaging Humor', nameZh: '幽默風趣' },
  { code: 'LD', name: 'Leadership Development', nameZh: '領導發展' },
  { code: 'SR', name: 'Strategic Relationships', nameZh: '策略關係' },
  { code: 'TC', name: 'Team Collaboration', nameZh: '團隊合作' },
]);

export const CLUB_DEFAULT_PROJECTS: ReadonlyArray<ClubSpeechProjectRecord> = Object.freeze([
  { level: 'L1-1', name: 'Ice Breaker', nameZh: '破冰演講', timing: '4-5-6', purpose: '自我介紹並展現個人特質，踏出公開演講的第一步。' },
  { level: 'L1-2', name: 'Writing a Speech with Purpose', nameZh: '有目的的撰寫演講', timing: '5-6-7', purpose: '設定清晰的演講核心目標，並組織有邏輯的架構。' },
  { level: 'L1-3', name: 'Vocal Variety and Body Language', nameZh: '聲音變化與肢體語言', timing: '5-6-7', purpose: '運用語調高低、語速停頓與肢體動作強化感染力。' },
  { level: 'L1-4', name: 'Evaluation and Feedback', nameZh: '講評與回饋', timing: '5-6-7', purpose: '練習接受講評回饋並在後續演講中實際應用改進。' },
  { level: 'L2-1', name: 'Understanding Your Leadership Style', nameZh: '了解你的領導風格', timing: '5-6-7', purpose: '辨識自身的領導風格及其對團隊互動的影響。' },
]);

export const CLUB_DEFAULT_AWARDS: ReadonlyArray<ClubAwardCategoryRecord> = Object.freeze([
  { awardId: 'best-speaker', label: '最佳備稿講者', 'label--en': 'Best Prepared Speaker', active: true },
  { awardId: 'best-table-topics', label: '最佳即席講者', 'label--en': 'Best Table Topics Speaker', active: true },
  { awardId: 'best-evaluator', label: '最佳講評員', 'label--en': 'Best Evaluator', active: true },
]);

export const CLUB_DEFAULT_AGENDA_LAYOUTS: ReadonlyArray<ClubAgendaLayoutTemplate> = Object.freeze([
  {
    layoutId: 'agenda-classic',
    name: '經典教育版議程',
    themeStyle: 'classic',
    showPathway: true,
    showPurpose: true,
    showRolesSummary: true,
    showTimerRef: true,
    showPreMeeting: true,
    footerText: 'Toastmasters International — Where Leaders Are Made',
  },
  {
    layoutId: 'agenda-theme',
    name: '主題焦點精簡版',
    themeStyle: 'theme-focus',
    showPathway: true,
    showPurpose: false,
    showRolesSummary: true,
    showTimerRef: false,
    showPreMeeting: true,
  },
]);

export const CLUB_DEFAULT_POSTER_LAYOUTS: ReadonlyArray<ClubPosterLayoutTemplate> = Object.freeze([
  {
    layoutId: 'poster-classic',
    name: '經典雙欄海報',
    themeStyle: 'classic-split',
    showAvatar: true,
    showEvaluator: true,
    showRolesFooter: true,
    badgeText: 'REGULAR MEETING',
    ctaText: '歡迎來賓免費旁聽體驗！',
  },
  {
    layoutId: 'poster-theme',
    name: '特別活動主視覺海報',
    themeStyle: 'theme-hero',
    showAvatar: true,
    showEvaluator: false,
    showRolesFooter: false,
    badgeText: 'SPECIAL EVENT',
    ctaText: '立即報名搶先卡位！',
  },
]);

function makeItem(
  idx: number,
  sectionType: string,
  overrides: Partial<ClubAgendaItemRecord> = {}
): ClubAgendaItemRecord {
  const def = CLUB_DEFAULT_SECTION_DEFS.find((d) => d.sectionType === sectionType) || CLUB_DEFAULT_SECTION_DEFS[0];
  return {
    itemId: `item-${idx}`,
    sectionType: def.sectionType,
    kind: def.kind,
    title: def.nameZh,
    'title--en': def.name,
    durationMinutes: def.defaultDurationMinutes,
    ...(def.defaultTags ? { tags: def.defaultTags.slice() } : {}),
    ...overrides,
  };
}

export function clubBuildDefaultTemplates(): ClubAgendaTemplateRecord[] {
  return [
    {
      templateId: 'tpl-regular',
      meetingType: 'REGULAR',
      name: '雙週標準例會（2 小時）',
      description: '含會前報到、2 場備稿演講與講評、即席問答、中場休息與頒獎',
      defaultAgendaLayoutId: 'agenda-classic',
      defaultPosterLayoutId: 'poster-classic',
      items: [
        makeItem(1, 'reception'),
        makeItem(2, 'saa-opening'),
        makeItem(3, 'president-opening'),
        makeItem(4, 'tm-opening'),
        makeItem(5, 'guest-intro'),
        makeItem(6, 'tm-briefing'),
        makeItem(7, 'sp', { anchor: 'sp-1', title: '備稿演講 1', 'title--en': 'Prepared Speech 1' }),
        makeItem(8, 'sp', { anchor: 'sp-2', title: '備稿演講 2', 'title--en': 'Prepared Speech 2' }),
        makeItem(9, 'intermission'),
        makeItem(10, 'tabletopic'),
        makeItem(11, 'ge-briefing'),
        makeItem(12, 'ev', { anchor: 'ev-1', targetAnchor: 'sp-1', title: '個人講評 1', 'title--en': 'Evaluation 1' }),
        makeItem(13, 'ev', { anchor: 'ev-2', targetAnchor: 'sp-2', title: '個人講評 2', 'title--en': 'Evaluation 2' }),
        makeItem(14, 'tte-report'),
        makeItem(15, 'ti-report'),
        makeItem(16, 'ev-closing'),
        makeItem(17, 'awards'),
        makeItem(18, 'president-closing'),
      ],
    },
    {
      templateId: 'tpl-contest',
      meetingType: 'CONTEST',
      name: '會內演講比賽範本',
      defaultAgendaLayoutId: 'agenda-theme',
      defaultPosterLayoutId: 'poster-theme',
      items: [
        makeItem(1, 'reception'),
        makeItem(2, 'saa-opening'),
        makeItem(3, 'president-opening'),
        makeItem(4, 'contest-briefing'),
        makeItem(5, 'contest-speech'),
        makeItem(6, 'intermission'),
        makeItem(7, 'awards', { title: '比賽結果公布與頒獎', 'title--en': 'Contest Results & Awards', durationMinutes: 15 }),
        makeItem(8, 'president-closing'),
      ],
    },
    {
      templateId: 'tpl-induction',
      meetingType: 'INDUCTION',
      name: '歡迎新會員入會例會範本',
      defaultAgendaLayoutId: 'agenda-classic',
      defaultPosterLayoutId: 'poster-theme',
      items: [
        makeItem(1, 'reception'),
        makeItem(2, 'saa-opening'),
        makeItem(3, 'president-opening'),
        makeItem(4, 'induction-ceremony'),
        makeItem(5, 'tm-opening'),
        makeItem(6, 'sp', { anchor: 'sp-1', title: '備稿演講 1', 'title--en': 'Prepared Speech 1' }),
        makeItem(7, 'tabletopic'),
        makeItem(8, 'ev', { anchor: 'ev-1', targetAnchor: 'sp-1', title: '個人講評 1', 'title--en': 'Evaluation 1' }),
        makeItem(9, 'awards'),
        makeItem(10, 'president-closing'),
      ],
    },
    {
      templateId: 'tpl-anniversary',
      meetingType: 'ANNIVERSARY',
      name: '分會週年慶特別例會範本',
      defaultAgendaLayoutId: 'agenda-theme',
      defaultPosterLayoutId: 'poster-theme',
      items: [
        makeItem(1, 'reception'),
        makeItem(2, 'saa-opening'),
        makeItem(3, 'president-opening'),
        makeItem(4, 'anniversary-ceremony'),
        makeItem(5, 'talent-show'),
        makeItem(6, 'intermission'),
        makeItem(7, 'awards', { title: '年度特別表揚與致謝', 'title--en': 'Annual Recognition' }),
        makeItem(8, 'president-closing'),
      ],
    },
  ];
}

/** 建立預設之獨立場地清單主檔（data/club-venues.json） */
export function clubBuildDefaultVenuesDoc(): ClubVenuesDoc {
  return {
    defaultVenueId: 'LOC-01',
    venues: [
      {
        venueId: 'LOC-01',
        name: '預設例會場地',
        'name--en': 'Default Meeting Venue',
        venueType: 'PHYSICAL',
        status: 'ACTIVE',
        onlineUrlMemberOnly: true,
      },
    ],
    updatedAt: new Date(0).toISOString(),
    updatedBy: 'system',
  };
}

/** 建立預設之分會例會設定檔（雙週三 19:00、2 小時、23 塊子議程積木與 4 套範本） */
export function clubBuildDefaultMeetingConfigDoc(): ClubMeetingConfigDoc {
  return {
    scheduleRule: {
      cadence: 'BIWEEKLY',
      weekday: 3,
      defaultStartTime: '19:00',
      defaultDurationMinutes: 120,
    },
    rolesDict: CLUB_DEFAULT_ROLES_DICT.map((r) => ({ ...r })),
    sectionDefs: CLUB_DEFAULT_SECTION_DEFS.map((s) => ({ ...s })),
    pathways: CLUB_DEFAULT_PATHWAYS.map((p) => ({ ...p })),
    projects: CLUB_DEFAULT_PROJECTS.map((p) => ({ ...p })),
    awardCategories: CLUB_DEFAULT_AWARDS.map((a) => ({ ...a })),
    agendaTemplates: clubBuildDefaultTemplates(),
    agendaLayouts: CLUB_DEFAULT_AGENDA_LAYOUTS.map((l) => ({ ...l })),
    posterLayouts: CLUB_DEFAULT_POSTER_LAYOUTS.map((l) => ({ ...l })),
    defaultHashtags: ['#Toastmasters', '#PublicSpeaking'],
    updatedAt: new Date(0).toISOString(),
    updatedBy: 'system',
  };
}
