/**
 * @layer app-actions
 * @responsibility gas-tm-admin 前端 admin-web SDUI 選單與 8 大業務頁面 PageSchema 宣告（Zero GAS I/O）
 * @sideEffects 無（純宣告式規格表）
 * @invariants 所有頁面皆對應既有 48 個 club.* Actions，嚴禁暴露 _vault 憑證或繞過角色權限
 */

import type { CoreUserRole } from 'gas-core';

export interface ClubUiMenuEntry {
  pageId: string;
  label: string;
  group?: string;
  minRole: CoreUserRole;
}

export interface ClubUiFieldSpec {
  key: string;
  label: string;
  type: 'text' | 'email' | 'number' | 'select' | 'date' | 'boolean' | 'json' | 'markdown';
  required?: boolean;
  readOnly?: boolean;
  searchable?: boolean;
  sortable?: boolean;
  options?: Array<{ value: string; label: string }>;
  dictionaryKey?: string;
}

export interface ClubUiActionSpec {
  id: string;
  label: string;
  minRole?: CoreUserRole;
  isWriteAction?: boolean;
  danger?: boolean;
  confirmMessage?: string;
}

export interface ClubUiPageSchema {
  id: string;
  title: string;
  mode: 'crud' | 'custom';
  componentKey?: string;
  minRole: CoreUserRole;
  keyField: string;
  fields: ClubUiFieldSpec[];
  actions?: ClubUiActionSpec[];
  rowActions?: ClubUiActionSpec[];
  allowRawToggle?: boolean;
}

export const CLUB_UI_MENU: ReadonlyArray<ClubUiMenuEntry> = Object.freeze([
  { pageId: 'club.meetings', label: '例會與三層議程', group: '分會核心', minRole: 'MEMBER' },
  { pageId: 'club.members', label: '會員名冊與會籍', group: '分會核心', minRole: 'EDITOR' },
  { pageId: 'club.venues', label: '租用場地清單', group: '場地與設備', minRole: 'MEMBER' },
  { pageId: 'club.assets', label: '資產與借用設備', group: '場地與設備', minRole: 'MEMBER' },
  { pageId: 'club.guests', label: '會後來賓追蹤', group: '推廣與財務', minRole: 'EDITOR' },
  { pageId: 'club.finance', label: '財務收支與交接', group: '推廣與財務', minRole: 'MEMBER' },
  { pageId: 'club.myProfile', label: '我的資料與頭像', group: '個人專區', minRole: 'MEMBER' },
  { pageId: 'club.settings', label: '分會設定與幹部交接', group: '系統治理', minRole: 'ADMIN' },
]);

export const CLUB_UI_PAGE_SCHEMAS: Readonly<Record<string, ClubUiPageSchema>> = Object.freeze({
  'club.members': {
    id: 'club.members',
    title: '會員名冊與會籍管理',
    mode: 'crud',
    minRole: 'EDITOR',
    keyField: 'memberId',
    allowRawToggle: true,
    fields: [
      { key: 'memberId', label: '會員編號 (自動配號可留空)', type: 'text', searchable: true, sortable: true },
      { key: 'nameZh', label: '中文姓名', type: 'text', required: true, searchable: true, sortable: true },
      { key: 'nameEn', label: '英文姓名', type: 'text', searchable: true },
      { key: 'nickname', label: '暱稱 / 公開稱呼', type: 'text', searchable: true },
      {
        key: 'membershipStatus',
        label: '會籍狀態',
        type: 'select',
        sortable: true,
        options: [
          { value: 'ACTIVE', label: '在籍正式會員 (ACTIVE)' },
          { value: 'INACTIVE', label: '非正式會員 (INACTIVE)' },
        ],
      },
      { key: 'educationTitle', label: '教育頭銜 (如 DTM)', type: 'text' },
      { key: 'allowPublicPhoto', label: '授權公開海報照', type: 'boolean' },
      { key: 'linkEmail', label: '綁定 Google 信箱 (選填)', type: 'email' },
    ],
    actions: [{ id: 'create', label: '新增會員', minRole: 'EDITOR', isWriteAction: true }],
    rowActions: [{ id: 'edit', label: '編輯', minRole: 'EDITOR', isWriteAction: true }],
  },

  'club.venues': {
    id: 'club.venues',
    title: '租用場地清單',
    mode: 'crud',
    minRole: 'MEMBER',
    keyField: 'venueId',
    fields: [
      { key: 'venueId', label: '場地代碼 (留空自動 LOC-XX)', type: 'text', searchable: true, sortable: true },
      { key: 'name', label: '場地名稱', type: 'text', required: true, searchable: true, sortable: true },
      {
        key: 'venueType',
        label: '場地類型',
        type: 'select',
        options: [
          { value: 'PHYSICAL', label: '實體場地' },
          { value: 'HYBRID', label: '實體＋線上混合' },
          { value: 'ONLINE', label: '純線上會議' },
        ],
      },
      {
        key: 'status',
        label: '狀態',
        type: 'select',
        sortable: true,
        options: [
          { value: 'ACTIVE', label: '常駐可用 (ACTIVE)' },
          { value: 'BACKUP', label: '備用場地 (BACKUP)' },
          { value: 'ARCHIVED', label: '停用保留歷史 (ARCHIVED)' },
        ],
      },
      { key: 'address', label: '地址', type: 'text', searchable: true },
      { key: 'roomInfo', label: '樓層／教室', type: 'text' },
      { key: 'mapUrl', label: 'Google 地圖連結 (https://)', type: 'text' },
      { key: 'transportHint', label: '交通停車提示', type: 'text' },
      { key: 'capacity', label: '容納人數', type: 'number' },
      { key: 'equipment', label: '現場設備摘要', type: 'text' },
      { key: 'onlineMeetingUrl', label: '線上會議連結 (https://)', type: 'text' },
      { key: 'onlineUrlMemberOnly', label: '線上連結僅限會員可見', type: 'boolean' },
    ],
    actions: [{ id: 'create', label: '新增租用場地', minRole: 'EDITOR', isWriteAction: true }],
    rowActions: [{ id: 'edit', label: '編輯場地', minRole: 'EDITOR', isWriteAction: true }],
  },

  'club.guests': {
    id: 'club.guests',
    title: '會後來賓追蹤（加密保險箱）',
    mode: 'crud',
    minRole: 'EDITOR',
    keyField: 'guestId',
    fields: [
      { key: 'guestId', label: '來賓編號 (留空自動)', type: 'text', searchable: true },
      { key: 'meetingId', label: '來訪例會代碼', type: 'select', required: true, dictionaryKey: 'meetings' },
      { key: 'publicLabel', label: '公開稱呼 (例：來賓 Sam)', type: 'text', required: true, searchable: true },
      { key: 'fullName', label: '真實姓名 (加密)', type: 'text', searchable: true },
      { key: 'contactInfo', label: '聯絡方式 (加密)', type: 'text' },
      { key: 'source', label: '得知管道', type: 'text' },
      {
        key: 'followUpStatus',
        label: '跟進狀態',
        type: 'select',
        sortable: true,
        options: [
          { value: 'NEW', label: '新來賓 (NEW)' },
          { value: 'CONTACTED', label: '已聯繫 (CONTACTED)' },
          { value: 'JOINED', label: '已入會 (JOINED)' },
          { value: 'ARCHIVED', label: '封存 (ARCHIVED)' },
        ],
      },
      { key: 'followUpNote', label: '跟進備註 (加密)', type: 'text' },
    ],
    actions: [{ id: 'create', label: '登記來賓', minRole: 'EDITOR', isWriteAction: true }],
    rowActions: [{ id: 'edit', label: '編輯跟進', minRole: 'EDITOR', isWriteAction: true }],
  },

  'club.meetings': {
    id: 'club.meetings',
    title: '例會、三層議程、海報與社群推廣',
    mode: 'custom',
    componentKey: 'tm.meetingsStudio',
    minRole: 'MEMBER',
    keyField: 'meetingId',
    fields: [],
  },

  'club.finance': {
    id: 'club.finance',
    title: '財務收支、餘額與交接結算',
    mode: 'custom',
    componentKey: 'tm.financeWorkspace',
    minRole: 'MEMBER',
    keyField: 'termId',
    fields: [],
  },

  'club.assets': {
    id: 'club.assets',
    title: '分會自有與借用設備清冊',
    mode: 'custom',
    componentKey: 'tm.assetsWorkspace',
    minRole: 'MEMBER',
    keyField: 'assetId',
    fields: [],
  },

  'club.myProfile': {
    id: 'club.myProfile',
    title: '我的個人資料與海報頭像',
    mode: 'custom',
    componentKey: 'tm.memberHub',
    minRole: 'MEMBER',
    keyField: 'memberId',
    fields: [],
  },

  'club.settings': {
    id: 'club.settings',
    title: '分會敏感設定與 7 月幹部交接',
    mode: 'custom',
    componentKey: 'tm.settingsAndOfficers',
    minRole: 'ADMIN',
    keyField: 'clubCode',
    fields: [],
  },
});
