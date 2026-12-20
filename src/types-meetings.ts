/**
 * @layer app-types
 * @responsibility Phase 2 例會三層議程組裝架構（子議程積木／範本／版型）、按年例會主檔、編譯視圖、加密來賓、社群發佈器與領域鉤子型別
 * @sideEffects 無（純型別定義）
 * @invariants 禁用 enum 與 namespace；所有公開編譯視圖嚴禁包含內部編號（TM-XXX）、Email 或 memberOnly 線上連結
 */

import type { CoreRequestContext } from 'gas-core';
import type { ClubMemberPhotoMeta, ClubOfficerRoleCode } from './types';

export type ClubMeetingType = 'REGULAR' | 'CONTEST' | 'INDUCTION' | 'ANNIVERSARY' | 'JOINT' | 'CUSTOM';

export type ClubMeetingRoleCode = 'tm' | 'ttm' | 'tte' | 'ge' | 'ti' | 'ah' | 'ga';

export type ClubMeetingStatus = 'DRAFT' | 'PUBLISHED' | 'COMPLETED' | 'CANCELLED';

export type ClubViewAudience = 'public' | 'member' | 'staff';

export type ClubSocialChannelType = 'line' | 'facebook' | 'webhook';

export type ClubAgendaBlockKind =
  | 'pre-meeting'
  | 'opening'
  | 'role-intro'
  | 'prepared-speech'
  | 'table-topics'
  | 'break'
  | 'evaluation'
  | 'awards'
  | 'ceremony'
  | 'contest'
  | 'custom';

export interface ClubScheduleRule {
  cadence: 'BIWEEKLY' | 'WEEKLY' | 'MONTHLY_TWICE' | 'CUSTOM';
  weekday: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  defaultStartTime: string;
  defaultDurationMinutes: number;
}

export type ClubVenueType = 'PHYSICAL' | 'ONLINE' | 'HYBRID';

export type ClubVenueStatus = 'ACTIVE' | 'BACKUP' | 'ARCHIVED';

/** 租用場地內部資訊（僅幹部可見，嚴禁外洩至一般會員、海報或公開投影） */
export interface ClubVenueRentalInfo {
  feeSummary?: string;
  contactName?: string;
  contactInfo?: string;
  bookingUrl?: string;
  accessNotes?: string;
}

export interface ClubVenueRecord {
  venueId: string;
  name: string;
  'name--en'?: string;
  venueType: ClubVenueType;
  status: ClubVenueStatus;
  address?: string;
  'address--en'?: string;
  roomInfo?: string;
  mapUrl?: string;
  transportHint?: string;
  capacity?: number;
  equipment?: string;
  onlineMeetingUrl?: string;
  onlineUrlMemberOnly: boolean;
  rentalInfo?: ClubVenueRentalInfo;
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;
}

/** 獨立場地清單主檔（data/club-venues.json） */
export interface ClubVenuesDoc {
  defaultVenueId?: string;
  venues: ClubVenueRecord[];
  updatedAt: string;
  updatedBy?: string;
}

/** 公開／編譯後場地視圖（型別層強制零 rentalInfo 與幹部個資） */
export interface ClubCompiledVenueView {
  venueId: string;
  name: string;
  venueType: ClubVenueType;
  address?: string;
  roomInfo?: string;
  mapUrl?: string;
  transportHint?: string;
  capacity?: number;
  equipment?: string;
  onlineMeetingUrl?: string;
}

export interface ClubRoleDictRecord {
  code: ClubMeetingRoleCode | 'sp' | 'ev';
  fullName: string;
  nameZh: string;
  scope: 'global' | 'slot';
}

export interface ClubSectionDefRecord {
  sectionType: string;
  kind: ClubAgendaBlockKind;
  name: string;
  nameZh: string;
  defaultDurationMinutes: number;
  defaultRole: 'none' | ClubMeetingRoleCode | `officer:${ClubOfficerRoleCode}`;
  defaultTags?: string[];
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

export interface ClubAwardCategoryRecord {
  awardId: string;
  label: string;
  'label--en'?: string;
  active: boolean;
}

export interface ClubAgendaLayoutTemplate {
  layoutId: string;
  name: string;
  themeStyle: 'classic' | 'theme-focus';
  showPathway: boolean;
  showPurpose: boolean;
  showRolesSummary: boolean;
  showTimerRef: boolean;
  showPreMeeting: boolean;
  footerText?: string;
}

export interface ClubPosterLayoutTemplate {
  layoutId: string;
  name: string;
  themeStyle: 'classic-split' | 'theme-hero';
  showAvatar: boolean;
  showEvaluator: boolean;
  showRolesFooter: boolean;
  badgeText: string;
  ctaText: string;
}

export interface ClubAgendaItemRecord {
  itemId: string;
  sectionType: string;
  kind: ClubAgendaBlockKind;
  title: string;
  'title--en'?: string;
  durationMinutes: number;
  anchor?: string;
  targetAnchor?: string;
  assigneeMemberId?: string;
  assigneeGuestLabel?: string;
  speechTitle?: string;
  pathwayCode?: string;
  projectLevel?: string;
  timingSpec?: string;
  tags?: string[];
  notes?: string;
  extensions?: Record<string, Record<string, unknown>>;
}

export interface ClubAgendaTemplateRecord {
  templateId: string;
  meetingType: ClubMeetingType;
  name: string;
  description?: string;
  defaultAgendaLayoutId?: string;
  defaultPosterLayoutId?: string;
  items: ClubAgendaItemRecord[];
}

export interface ClubMeetingConfigDoc {
  scheduleRule: ClubScheduleRule;
  rolesDict: ClubRoleDictRecord[];
  sectionDefs: ClubSectionDefRecord[];
  pathways: ClubPathwayRecord[];
  projects: ClubSpeechProjectRecord[];
  awardCategories: ClubAwardCategoryRecord[];
  agendaTemplates: ClubAgendaTemplateRecord[];
  agendaLayouts: ClubAgendaLayoutTemplate[];
  posterLayouts: ClubPosterLayoutTemplate[];
  defaultHashtags?: string[];
  updatedAt: string;
  updatedBy: string;
}

export interface ClubAwardWinnerRecord {
  awardId: string;
  winnerMemberId?: string;
  winnerGuestLabel?: string;
  note?: string;
}

export interface ClubMeetingExternalLink {
  linkId: string;
  kind: 'album' | 'video';
  title: string;
  url: string;
  speakerMemberId?: string;
  publicVisible: boolean;
  addedAt: string;
  addedBy: string;
}

export interface ClubSocialPublishLogRecord {
  publishId: string;
  channelType: ClubSocialChannelType;
  channelId: string;
  status: 'SUCCESS' | 'FAILED' | 'DRY_RUN';
  externalPostId?: string;
  summary: string;
  errorMessage?: string;
  publishedAt: string;
  publishedBy: string;
}

export interface ClubMeetingRecord {
  meetingId: string;
  meetingNo?: string;
  meetingType: ClubMeetingType;
  specialTags: string[];
  status: ClubMeetingStatus;
  date: string;
  startTime: string;
  venueId?: string;
  roles: Partial<Record<ClubMeetingRoleCode, string>>;
  theme: string;
  'theme--en'?: string;
  wordOfTheDay?: string;
  templateId?: string;
  agendaLayoutId?: string;
  posterLayoutId?: string;
  signupUrl?: string;
  extensions?: Record<string, Record<string, unknown>>;
  agendaItems: ClubAgendaItemRecord[];
  postMeeting: {
    guestCount: number;
    guestPublicLabels: string[];
    awards: ClubAwardWinnerRecord[];
    notes: string;
    updatedAt?: string;
    updatedBy?: string;
  };
  media: {
    photos: ClubMemberPhotoMeta[];
    externalLinks: ClubMeetingExternalLink[];
  };
  promotion: {
    posterHeadline?: string;
    socialCopyDraft?: string;
    publishLogs: ClubSocialPublishLogRecord[];
  };
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface ClubMeetingsYearDoc {
  year: number;
  meetings: ClubMeetingRecord[];
  updatedAt: string;
}

export interface ClubMeetingIndexEntry {
  meetingId: string;
  year: number;
  meetingNo?: string;
  meetingType: ClubMeetingType;
  specialTags: string[];
  status: ClubMeetingStatus;
  date: string;
  startTime: string;
  theme: string;
  'theme--en'?: string;
  updatedAt: string;
}

export interface ClubMeetingsIndexDoc {
  entries: ClubMeetingIndexEntry[];
  updatedAt: string;
}

export interface ClubGuestVisitRecord {
  guestId: string;
  meetingId: string;
  publicLabel: string;
  fullName?: string;
  contactInfo?: string;
  source?: string;
  followUpStatus: 'NEW' | 'CONTACTED' | 'JOINED' | 'ARCHIVED';
  convertedMemberId?: string;
  followUpNote?: string;
  updatedAt: string;
  updatedBy: string;
}

export interface ClubGuestsYearDoc {
  year: number;
  guests: ClubGuestVisitRecord[];
  updatedAt: string;
}

export interface ClubSocialChannelConfig {
  channelId: string;
  channelType: ClubSocialChannelType;
  label: string;
  endpointUrl?: string;
  accessToken?: string;
  pageId?: string;
  targetId?: string;
  enabled: boolean;
}

export interface ClubSocialChannelsDoc {
  channels: ClubSocialChannelConfig[];
  updatedAt: string;
}

export interface ClubCompiledTimelineItem {
  itemId: string;
  sectionType: string;
  kind: ClubAgendaBlockKind;
  title: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  isPreMeeting: boolean;
  anchor?: string;
  targetAnchor?: string;
  displayAssignee: string;
  speechTitle?: string;
  pathwayName?: string;
  projectName?: string;
  projectPurpose?: string;
  timingSpec?: string;
  evaluatorDisplayName?: string;
  speakerPhotoId?: string;
  notes?: string;
}

export interface ClubCompiledMeetingView {
  audience: ClubViewAudience;
  lang: 'zh-TW' | 'en';
  clubCode: string;
  clubName: string;
  meetingId: string;
  meetingNo?: string;
  meetingType: ClubMeetingType;
  specialTags: string[];
  status: ClubMeetingStatus;
  date: string;
  preStartTime: string | null;
  startTime: string;
  endTime: string;
  totalMinutes: number;
  theme: string;
  wordOfTheDay?: string;
  signupUrl?: string;
  venue: ClubCompiledVenueView | null;
  rolesSummary: Array<{ code: string; roleName: string; displayName: string }>;
  timerQuickRef: Array<{ person: string; label: string; timing: string; kind: 'speech' | 'eval' }>;
  timeline: ClubCompiledTimelineItem[];
  awards: Array<{ awardId: string; awardLabel: string; winnerName: string; note?: string }>;
  guestCount: number;
  guestPublicLabels: string[];
  postNotes?: string;
  publicLinks: Array<{ kind: 'album' | 'video'; title: string; url: string }>;
  speakerPhotoIds: string[];
  agendaLayout: ClubAgendaLayoutTemplate;
  posterLayout: ClubPosterLayoutTemplate;
  defaultHashtags: string[];
}

export interface ClubPublicMeetingsView {
  meetings: ClubCompiledMeetingView[];
  projectedAt: string;
}

export interface ClubSocialPublishPayload {
  meetingId: string;
  channelType: ClubSocialChannelType;
  channelId: string;
  text: string;
  imagePhotoId?: string;
}

export interface ClubMeetingHooks {
  onBeforeAgendaValidate?: (ctx: CoreRequestContext, meeting: ClubMeetingRecord) => void;
  onMeetingStatusChanged?: (
    ctx: CoreRequestContext,
    meeting: ClubMeetingRecord,
    fromStatus: ClubMeetingStatus,
    toStatus: ClubMeetingStatus
  ) => void;
  onAfterPostNotesSaved?: (ctx: CoreRequestContext, meeting: ClubMeetingRecord) => void;
  onBeforeSocialPublish?: (ctx: CoreRequestContext, payload: ClubSocialPublishPayload) => ClubSocialPublishPayload;
}
