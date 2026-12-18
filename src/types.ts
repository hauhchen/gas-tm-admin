/**
 * @layer types
 * @responsibility 演講會管理後台（Demo Speaking Club）領域型別契約（字典、UI 設定、Markdown 頁面、名冊、例會、來賓與脫敏視圖）
 * @sideEffects 無
 * @invariants 零執行期外部依賴；禁止 enum 與 namespace；所有公開視圖型別嚴禁包含內部個資與追蹤欄位
 */

import type { CoreUserRole } from 'gas-core';

export type ClubOfficerRoleKey = 'pres' | 'vpe' | 'vpm' | 'vppr' | 'sec' | 'treas' | 'saa' | 'ipp';

export type ClubMeetingRoleKey = 'tm' | 'ttm' | 'tte' | 'ge' | 'ti' | 'ah' | 'ga';

export type ClubEventStatus = 'draft' | 'published' | 'completed';

export type ClubEventType = 'meeting' | 'contest' | 'workshop' | 'special';

export type ClubPeriodStatus = 'current' | 'archived' | 'upcoming';

export type ClubGender = 'm' | 'f';

export type ClubMenuItemType = 'builtin' | 'markdown' | 'group';

export interface ClubMenuItemRecord {
  id: string;
  label: string;
  'label--en': string;
  icon: string;
  type: ClubMenuItemType;
  target: string;
  minRole: CoreUserRole;
  visible: boolean;
  order: number;
  children?: ClubMenuItemRecord[];
}

export interface ClubUiConfigRecord {
  siteTitle: string;
  'siteTitle--en': string;
  footerCopyright: string;
  'footerCopyright--en': string;
  poweredBy: string;
  menuItems: ClubMenuItemRecord[];
}

export interface ClubMarkdownPageRecord {
  slug: string;
  title: string;
  'title--en': string;
  contentMd: string;
  'contentMd--en': string;
  updatedAt: string;
  updatedBy?: string;
}

export interface ClubPagesDoc {
  pages: ClubMarkdownPageRecord[];
  updatedAt: string;
}

export interface ClubPublicPagesView {
  pages: ClubMarkdownPageRecord[];
  updatedAt: string;
}

export type ClubAgendaLayoutStyle = 'classic' | 'theme-focus';

export type ClubPosterLayoutStyle = 'classic-split' | 'theme-hero';

export interface ClubAgendaLayoutTemplate {
  layoutId: string;
  name: string;
  description: string;
  themeStyle: ClubAgendaLayoutStyle;
  showPathway: boolean;
  showPurpose: boolean;
  showThemeHighlight: boolean;
  showRolesSummary: boolean;
  showTimerRef: boolean;
  showPreMeeting: boolean;
  speechGroupLabel: string;
  evalGroupLabel: string;
  footerText: string;
}

export interface ClubPosterLayoutTemplate {
  layoutId: string;
  name: string;
  description: string;
  themeStyle: ClubPosterLayoutStyle;
  showAvatar: boolean;
  showEvaluator: boolean;
  showHighlights: boolean;
  showRolesFooter: boolean;
  badgeText: string;
  ctaText: string;
}

export interface ClubLayoutCatalog {
  agendaLayouts: ClubAgendaLayoutTemplate[];
  posterLayouts: ClubPosterLayoutTemplate[];
}

export interface ClubSelfProfileView {
  memberId: string;
  displayName: string;
  nameZh: string;
  gender?: ClubGender;
  avatarDataUrl?: string;
  onLeave: boolean;
  leaveEventIds: string[];
  leaveNote?: string;
}

export interface ClubProfileRecord {
  clubName: string;
  'clubName--en': string;
  clubMeta?: string;
  clubSocial?: string;
  tagline: string;
  'tagline--en': string;
  meetingSchedule: string;
  'meetingSchedule--en': string;
  guestFeeNote?: string;
  defaultAvatarPath: string;
}

export interface ClubVenueRecord {
  venueId: string;
  name: string;
  'name--en': string;
  address: string;
  'address--en': string;
  mapUrl?: string;
  access?: string;
  capacity?: number;
  equipment?: string;
  tags: string[];
}

export interface ClubPathwayRecord {
  code: string;
  name: string;
  nameZh: string;
}

export interface ClubSpeechProjectRecord {
  level: string;
  name: string;
  nameZh: string;
  timing: string;
  purpose: string;
}

export interface ClubSectionTagRecord {
  tag: string;
  category: 'core' | 'feature';
  description: string;
}

export interface ClubRoleDictRecord {
  code: string;
  fullName: string;
  nameZh: string;
  scope: 'global' | 'slot';
  note?: string;
}

export interface ClubSectionDefRecord {
  sectionType: string;
  name: string;
  nameZh?: string;
  defaultDurationMin: number;
  defaultRole: string;
  defaultTags?: string[];
}

export interface ClubDictsDoc {
  profile: ClubProfileRecord;
  uiConfig?: ClubUiConfigRecord;
  layouts?: ClubLayoutCatalog;
  venues: ClubVenueRecord[];
  pathways: ClubPathwayRecord[];
  projects: ClubSpeechProjectRecord[];
  sections: ClubSectionTagRecord[];
  rolesDict?: ClubRoleDictRecord[];
  sectionDefs?: ClubSectionDefRecord[];
  updatedAt: string;
}

export interface ClubMemberIndexRecord {
  memberId: string;
  displayName: string;
  nameZh: string;
  gender?: ClubGender;
  avatarPath?: string;
  avatarDataUrl?: string;
  loginEmail?: string;
  onLeave?: boolean;
  leaveEventIds?: string[];
  leaveNote?: string;
  joinedAt?: string;
}

export interface ClubMembershipEntry {
  memberId: string;
  tags: string[];
  pathwayProgress?: string;
  mentorId?: string | null;
}

export interface ClubMembershipPeriodRecord {
  period: string;
  validFrom: string;
  validTo: string;
  status: ClubPeriodStatus;
  entries: ClubMembershipEntry[];
}

export interface ClubOfficerAssignment {
  roleKey: ClubOfficerRoleKey;
  memberId: string;
  titleZh: string;
  titleEn: string;
  note?: string;
  tags: string[];
}

export interface ClubOfficerTermRecord {
  termId: string;
  termStart: string;
  termEnd: string;
  status: ClubPeriodStatus;
  officers: ClubOfficerAssignment[];
}

export interface ClubRosterDoc {
  membersIndex: ClubMemberIndexRecord[];
  membershipPeriods: ClubMembershipPeriodRecord[];
  officerTerms: ClubOfficerTermRecord[];
  updatedAt: string;
}

export type ClubMeetingRolesMap = Partial<Record<ClubMeetingRoleKey, string>>;

export interface ClubAgendaBlockRecord {
  blockId: string;
  sectionType?: string;
  anchor?: string;
  targetAnchor?: string;
  title: string;
  durationMin?: number;
  tags: string[];
  leadIds: string[];
  theme?: string;
  themeEn?: string;
  wotd?: string;
  wotdZh?: string;
  speechTitle?: string;
  speechTitleEn?: string;
  pathway?: string;
  level?: string;
  timing?: string;
  durationSpec?: string;
  evaluatorId?: string;
  evaluatorIds?: string[];
  topicTheme?: string;
  listItems?: string[];
  note?: string;
}

export interface ClubEventAwardsRecord {
  bestSpeakerId?: string | null;
  bestTableTopicsId?: string | null;
  bestEvaluatorId?: string | null;
}

export interface ClubEventRecord {
  eventId: string;
  type: ClubEventType;
  meetingNo: number;
  title: string;
  'title--en': string;
  theme?: string;
  themeEn?: string;
  date: string;
  startTime: string;
  venueId?: string | null;
  roles?: ClubMeetingRolesMap;
  tags: string[];
  status: ClubEventStatus;
  agendaLayoutId?: string;
  posterLayoutId?: string;
  note?: string;
  signupUrl?: string;
  promoHook?: string;
  posterPath?: string;
  photos?: string[];
  publicVideos?: string[];
  awards?: ClubEventAwardsRecord;
  blocks: ClubAgendaBlockRecord[];
  updatedAt: string;
}

export interface ClubEventsDoc {
  events: ClubEventRecord[];
  updatedAt: string;
}

export interface ClubGuestRecord {
  guestId: string;
  eventId: string;
  managerId?: string;
  internalLabel: string;
  publicName: string;
  tags: string[];
  source: string;
  invitedById?: string | null;
  contactRef?: string;
  participation?: string;
  followUp?: string;
  updatedAt: string;
}

export interface ClubGuestsDoc {
  guests: ClubGuestRecord[];
  updatedAt: string;
}

export interface ClubTimerRefItem {
  person: string;
  label: string;
  timing: string;
  spec: string;
  kind: 'speech' | 'eval';
}

export interface ClubRoleSummaryItem {
  code: string;
  roleName: string;
  roleNameZh: string;
  memberName: string;
}

export interface ClubAgendaTimelineItem {
  blockId: string;
  sectionType: string;
  anchor?: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  isPreMeeting: boolean;
  isSpecial: boolean;
  isSharing: boolean;
  title: string;
  spec: string;
  tags: string[];
  leadNames: string[];
  listItems: string[];
  speechInfo?: {
    speechTitle: string;
    speechTitleEn?: string;
    pathwayCode: string;
    pathwayName: string;
    level: string;
    projectName: string;
    timing: string;
    purpose: string;
    evaluatorName?: string;
    speakerGender?: ClubGender;
    speakerAvatarUrl?: string;
  } | null;
  detailSummary: string;
}

export interface ClubPublicEventView {
  eventId: string;
  type: ClubEventType;
  meetingNo: number;
  title: string;
  'title--en': string;
  date: string;
  preStartTime?: string | null;
  preLabel?: string | null;
  startTime: string;
  endTime: string;
  totalMinutes: number;
  tags: string[];
  status: ClubEventStatus;
  agendaLayoutId?: string;
  posterLayoutId?: string;
  note?: string;
  hostName?: string | null;
  signupUrl?: string;
  promoHook?: string;
  venue: ClubVenueRecord | null;
  officerPresName?: string;
  officerVpeName?: string;
  theme?: string;
  themeEn?: string;
  wotd?: string;
  wotdZh?: string;
  rolesSummary: ClubRoleSummaryItem[];
  timerQuickRef: ClubTimerRefItem[];
  awards: {
    bestSpeaker: string | null;
    bestTableTopics: string | null;
    bestEvaluator: string | null;
  };
  agendaTimeline: ClubAgendaTimelineItem[];
  agendaMarkdown: string;
}

export interface ClubRenderedArtifactsResult {
  eventId: string;
  agendaMarkdown: string;
  agendaHtml: string;
  promoHtml: string;
  socialPostText: string;
}

export interface ClubPublicOfficerView {
  roleKey: ClubOfficerRoleKey;
  titleZh: string;
  titleEn: string;
  displayName: string;
  nameZh: string;
  isAssistant: boolean;
  isSteppedDown: boolean;
  note?: string;
}

export interface ClubPastOfficerTermView {
  termId: string;
  termStart: string;
  termEnd: string;
  officers: ClubPublicOfficerView[];
}

export interface ClubPublicInfoView {
  profile: ClubProfileRecord;
  uiConfig: ClubUiConfigRecord;
  layouts: ClubLayoutCatalog;
  venues: ClubVenueRecord[];
  activeVenue: ClubVenueRecord | null;
  pathways: ClubPathwayRecord[];
  projects: ClubSpeechProjectRecord[];
  currentTermId: string | null;
  officers: ClubPublicOfficerView[];
  pastOfficerTerms: ClubPastOfficerTermView[];
  updatedAt: string;
}

export interface ClubPublicEventsView {
  events: ClubPublicEventView[];
  updatedAt: string;
}

export interface ClubMemberPortalView {
  currentPeriod: string | null;
  activeMembers: Array<{
    displayName: string;
    nameZh: string;
    tags: string[];
    pathwayProgress?: string;
    mentorName: string | null;
    avatarDataUrl?: string;
    onLeave?: boolean;
    leaveEventIds?: string[];
    leaveNote?: string;
  }>;
  upcomingSchedules: Array<{
    eventId: string;
    meetingNo: number;
    title: string;
    date: string;
    startTime: string;
    status: ClubEventStatus;
    openRoles: string[];
  }>;
  updatedAt: string;
}

export interface ClubDemoSeedBundle {
  dicts: ClubDictsDoc;
  pages: ClubPagesDoc;
  roster: ClubRosterDoc;
  events: ClubEventsDoc;
  guests: ClubGuestsDoc;
}
