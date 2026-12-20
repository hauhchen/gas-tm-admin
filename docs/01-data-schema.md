# 01 — 本專案 SSOT 資料結構與儲存分區規格（Data Schema）

> **核心邊界**：系統帳號（Google Email）、2FA 設備綁定、WAL 稽核與基礎 RBAC（`OWNER` / `ADMIN` / `EDITOR` / `MEMBER` / `GUEST`）統一委派 **`gas-core`**（`_vault/whitelist.enc.json`）；本專案以白名單之 **`externalRef = memberId`** 單向關聯業務會員資料，不在公開或名冊 JSON 混存系統憑證。

---

## 1. Google Drive 四分法與媒體儲存總覽

| 分區 (`zone` / 目錄) | 檔案名稱 (`fileName`) | 讀寫權限 | 對應 TS 介面 (`src/types.ts`) | 資料用途說明 |
| :--- | :--- | :--- | :--- | :--- |
| `data` | `club-settings.json` | 讀：`MEMBER` 以上（公開摘要另投影）<br>寫：`ADMIN` 以上（`settings.write`） | `ClubSettingsDoc` | **不可輕易變更之分會核心設定**（分會代號 `clubCode`、官方 `clubId`、中英文名稱、創立年份／日期、時區、預設語系） |
| `data` | `club-members.json` | 讀：`MEMBER`（經脫敏視圖）／幹部（完整）<br>寫：`roster.write` 幹部或會員本人自助欄位 | `ClubMembersDoc` | 演講會會員主檔（主鍵 `memberId` 只增不刪，照片僅存索引中繼資料） |
| `data` | `club-officers.json` | 讀：`MEMBER` 以上<br>寫：`ADMIN` 以上（`officers.write`） | `ClubOfficersDoc` | 歷屆與當屆幹部任期表＋自訂區塊權限覆寫（與會員基本檔分離） |
| `data`（媒體子目錄） | `media/members/<memberId>/<photoId>.<ext>` | 寫：會員本人或 `roster.write`／`media.write` 幹部<br>讀：依 `allowPublicPhoto` 與權限分流 | Drive 二進位檔（WebP / JPEG / PNG） | 會員 Avatar 與多張海報用大頭照原檔（絕不以 Base64 塞入主名冊 JSON） |
| `public` | `club-public-info.json` | 公開唯讀（`GUEST`，自動投影） | `ClubPublicInfoView` | 分會公開名稱與當屆幹部公開顯示名（零 `TM-XXX`、零 Email） |
| `public` | `club-public-members.json` | 公開唯讀（`GUEST`，自動投影） | `ClubPublicMembersView` | 僅含在籍會員之公開顯示名與已授權（`allowPublicPhoto: true`）之預設海報照索引 |
| `member` | `club-member-directory.json` | `MEMBER`（`ACTIVE`）唯讀（自動投影） | `ClubMemberDirectoryView` | 會員通訊錄／名冊視圖（含當前幹部標記、暱稱與頭像索引，不含系統帳號 Email） |
| `_vault` | `whitelist.enc.json`（由 `gas-core` 託管） | `ADMIN` 以上（自動加密） | `CoreWhitelistStore` | 系統登入白名單，透過 `externalRef` 對應 `ClubMemberRecord.memberId` |
| `data` | `club-meeting-config.json` | 讀：`MEMBER` 以上<br>寫：`agenda.write`（VPE／會長） | `ClubMeetingConfigDoc` | **[Phase 2]** 分會專屬例會週期（如雙週三）、場地清單、多套議程範本（含會內賽／入會／週年慶）與自訂獎項字典 |
| `data` | `club-meetings-index.json` | 讀：`MEMBER`（已發布）／幹部（全部）<br>寫：`agenda.write`／`meetingNotes.write` | `ClubMeetingsIndexDoc` | **[Phase 2]** 歷年例會輕量索引（期數、日期、類型、狀態，供快速列表免全量讀年檔） |
| `data` | `club-meetings-YYYY.json` | 讀：`MEMBER`（非草稿）／幹部（全部）<br>寫：依區塊權限分流 | `ClubMeetingsYearDoc` | **[Phase 2]** 按年分檔之例會主檔（時間軸議程、會後獎項與備註、去識別化來賓摘要、活動媒體索引、社群發文紀錄） |
| `data`（媒體子目錄） | `media/meetings/<meetingId>/<photoId>.media.json` | 寫：`media.write`／`agenda.write`<br>讀：依例會公開狀態分流 | `ClubStoredMediaFileDoc` | **[Phase 2]** 精選活動照片原檔（WebP/JPEG/PNG ≤ 500KB，單場上限 10 張；影片一律存外部連結不進 Drive） |
| `public` | `club-public-meetings.json` | 公開唯讀（`GUEST`，自動投影） | `ClubPublicMeetingsView` | **[Phase 2]** 近期公開例會（`PUBLISHED`/`COMPLETED`）之去識別化議程、公開獎項與公開海報素材 |
| `_vault` | `club-guests-YYYY.enc.json` | `guests.write`（VPM）／VPE／`ADMIN`（自動加密） | `ClubGuestsYearDoc` | **[Phase 2]** 按年加密之會後來賓詳細聯絡與跟進追蹤紀錄（嚴禁外洩至 `data/` 或 `public/`） |
| `_vault` | `club-social-channels.enc.json` | `ADMIN` 以上設定；`media.write` 發佈時僅於後端讀取 | `ClubSocialChannelsDoc` | **[Phase 2]** 社群 API 發佈通道設定與加密憑證（LINE / Facebook / Webhook，絕不回傳明文 Token） |

---

## 2. 核心 TypeScript 型別契約規劃（`src/types.ts`）

### 2.1 不可輕易變更之分會設定（`data/club-settings.json`）
```ts
export interface ClubSettingsDoc {
  clubCode: string;              // 分會代號／縮寫（如 TATC，大寫英數連字號 2~20 字，敏感設定）
  clubId: string;                // 分會官方編號／ID（Toastmasters Club ID，如 00000000，敏感設定）
  clubName: string;              // 分會正式中文名稱（敏感設定）
  'clubName--en': string;        // 分會正式英文名稱（支援 baseProjectJsonLang，敏感設定）
  foundedYear?: number;          // 創立年份（4 位西元整數，如 1998；僅知年份時填此欄即可，免偽造 01-01）
  foundedDate?: string;          // 選填精確創立日期（支援 YYYY-MM 或 YYYY-MM-DD；有填時前 4 碼須與 foundedYear 一致）
  district?: string;             // 區部／分部代號（選填）
  defaultTimezone: string;       // 預設時區（預設 Asia/Taipei）
  defaultLang: 'zh-TW' | 'en';   // 預設語系
  updatedAt: string;
  updatedBy: string;
}
```

### 2.2 會員主檔（`data/club-members.json`）
```ts
export type ClubMembershipStatus = 'ACTIVE' | 'INACTIVE';

export type ClubInactiveReason = 'ALUMNI' | 'ON_LEAVE' | 'HONORARY' | 'PROSPECT';

export type ClubPublicDisplayNameMode = 'nickname' | 'nameZh' | 'nameEn';

export type ClubAllowedPhotoMime = 'image/webp' | 'image/jpeg' | 'image/png';

export interface ClubMemberPhotoMeta {
  photoId: string;               // 唯一照片代碼（如 ph-avatar 或 ph-01）
  fileId: string;                // Google Drive File ID（存放於 media/members/<memberId>/）
  label: string;                 // 用途標籤（如「正式西裝」、「活潑風格」，≤ 30 字）
  mimeType: ClubAllowedPhotoMime;
  sizeBytes: number;             // 實際檔案位元組數
  isDefault: boolean;            // 是否為海報預設大頭照（posterPhotos 中至多 1 張為 true）
  uploadedAt: string;
  uploadedBy: string;
}

export type ClubMembershipPeriodHalf = 'APR' | 'OCT'; // APR = 4/1~9/30；OCT = 10/1~隔年3/31

export interface ClubMembershipPeriodRecord {
  periodId: string;              // 標準代碼：YYYY-04（4/1~9/30）或 YYYY-10（10/1~隔年3/31）
  label: string;                 // 顯示名稱（如 2026 年 4 月期）
  half: ClubMembershipPeriodHalf;
  startDate: string;             // YYYY-04-01 或 YYYY-10-01
  endDate: string;               // YYYY-09-30 或 (YYYY+1)-03-31
  status: 'OPEN' | 'SETTLED';    // OPEN=繳費確認中 | SETTLED=已完成結算
  isCurrent: boolean;            // 全表至多 1 筆為 true
  settledAt?: string;
  settledBy?: string;
}

export interface ClubMemberRecord {
  memberId: string;              // 不可變永久編號（如 TM-001，只增不刪；由 gas-core 白名單 externalRef 綁定）
  nameZh: string;                // 正式中文姓名（僅幹部／管理者可改）
  nameEn: string;                // 英文名稱（會員可自助改）
  nickname: string;              // 暱稱／對外稱呼（會員可自助改）
  membershipStatus: ClubMembershipStatus; // ACTIVE=當前正式會員 | INACTIVE=非正式會員
  paidPeriodIds: string[];       // 已完成繳費確認會籍之期別清單（如 ['2026-04', '2026-10']）
  inactiveReason?: ClubInactiveReason;    // 僅 INACTIVE 時選填，供 VPM 追蹤
  educationTitle?: string;       // 選填教育頭銜（如 DTM、PM3，供海報與議程顯示）
  avatar?: ClubMemberPhotoMeta;  // 個人頭像小圖示（獨立 Drive 檔索引）
  posterPhotos: ClubMemberPhotoMeta[];    // 多張海報用大頭照索引（上限 5 張）
  allowPublicPhoto: boolean;     // 隱私開關：是否同意照片用於公開海報與公開頁（預設 false，由會員自助開啟）
  publicDisplayNameMode: ClubPublicDisplayNameMode; // 公開顯示名稱優先規則（預設 'nickname'）
  joinedAt?: string;             // 入會日期（ISO Date，選填）
  updatedAt: string;
  updatedBy: string;
}

export interface ClubMembersDoc {
  periods: ClubMembershipPeriodRecord[]; // 4 月／10 月半年度會籍期別表
  members: ClubMemberRecord[];
  updatedAt: string;
}
```

### 2.3 幹部任期表與特定區塊權限（`data/club-officers.json`）
```ts
export type ClubOfficerRoleCode =
  | 'pres'   // 會長 President
  | 'vpe'    // 教育副社長 VP Education
  | 'vpm'    // 會員副社長 VP Membership
  | 'vppr'   // 公關副社長 VP Public Relations
  | 'sec'    // 秘書 Secretary
  | 'treas'  // 財務 Treasurer
  | 'saa'    // 總務 Sergeant at Arms
  | 'ipp';   // 前任會長 Immediate Past President

export type ClubPermissionScope =
  | 'settings.write'      // 不可輕易變更之分會核心設定（限會長／管理者）
  | 'officers.write'      // 幹部任期指派與額外權限覆寫（限會長／管理者）
  | 'roster.write'        // 會員名冊、正式姓名與正式／非正式狀態管理
  | 'agenda.write'        // [Phase 2] 例會議程編輯與範本設定（VPE 專責；會長／OWNER 僅緊急代理並留稽核）
  | 'meetingNotes.write'  // [Phase 2] 會後獎項得主、備註與來賓去識別化摘要（VPE／秘書）
  | 'media.write'         // 海報素材、活動照片／影片連結與社群發文（VPPR）
  | 'guests.write'        // [Phase 2] 會後來賓加密追蹤名冊（VPM）
  | 'finance.write';      // 財務／會費紀錄（財務）

export interface ClubOfficerAssignment {
  officerRole: ClubOfficerRoleCode;
  memberId: string;                     // 對應 ClubMemberRecord.memberId
  extraScopes?: ClubPermissionScope[];  // 會長／管理者可額外加掛之特定區塊權限覆寫
  revokedScopes?: ClubPermissionScope[]; // 會長／管理者可撤銷之預設區塊權限覆寫
}

export type ClubOfficerTermStatus = 'UPCOMING' | 'CURRENT' | 'ARCHIVED';

export interface ClubOfficerTermRecord {
  termId: string;                // 演講會年度屆別代碼（如 2026-2027，固定 7/1 ~ 隔年 6/30）
  label: string;                 // 顯示名稱（如 第 12 屆 / 2026-2027 年度）
  startDate: string;             // 預設 YYYY-07-01（7 月交接上任）
  endDate: string;               // 預設 (YYYY+1)-06-30
  status: ClubOfficerTermStatus; // UPCOMING=改選待交接 | CURRENT=當屆生效 | ARCHIVED=歷屆封存
  isCurrent: boolean;            // 與 status === 'CURRENT' 嚴格一致，全表至多僅允許 1 筆為 true
  activatedAt?: string;          // 7 月正式交接啟用時間
  activatedBy?: string;
  assignments: ClubOfficerAssignment[];
  updatedAt: string;
  updatedBy: string;
}

export interface ClubOfficersDoc {
  terms: ClubOfficerTermRecord[];
  updatedAt: string;
}
```

---

## 3. 與 `gas-core` 白名單關聯規則
- **系統帳號 → 業務會員**：`gas-core` 白名單 `CoreWhitelistEntry.externalRef` 填入 `TM-XXX`，登入後由後端透過 `coreGetWhitelistUserEntry(ctx.sitePath, email)?.externalRef` 解析 `memberId`（嚴禁由前端 payload 自行傳入他人 `memberId`）。
- **無系統帳號之歷史／非正式會員**：允許僅存在於 `club-members.json`（不佔用白名單名額），歷史議程與歷屆幹部表仍可完整顯示其公開名稱。

---

## 4. Phase 2 — 例會、三層議程組裝架構、會後紀錄與社群推廣型別規劃

> **對齊 `backup/legacy-v1` 並升級之三層可組合議程架構**：
> 1. **第 1 層 — 子議程積木庫與字典（`sectionDefs` / `rolesDict` / `pathways` / `projects` / `awardCategories`）**：承襲舊版 18 個標準子議程積木（`reception`、`saa-opening`、`sp`、`ev`、`tabletopic`、`ti-report` 等）＋ 全域角色自動帶入（`tm`/`ttm`/`tte`/`ge`/`ti`/`ah`/`ga` 與 `officer:pres`/`officer:saa`）＋ Pathways 專案計時規格（自動生成計時員速查表 `timerQuickRef`）。
> 2. **第 2 層 — 活動結構範本（`agendaTemplates[]`）**：以子議程積木清單組裝出各類例會範本（標準雙週例會、會內賽、歡迎入會、週年慶、聯合例會），一鍵生成例會草稿。
> 3. **第 3 層 — 輸出呈現版型（`agendaLayouts[]` / `posterLayouts[]`）**：承襲舊版可切換之 Agenda 與海報版型設定（控制 `showPathway`/`showPurpose`/`showTimerRef`/`showAvatar`/`badgeText`/`ctaText` 等開關），由單一純函式編譯管線 `clubCompileMeetingView` 驅動所有成品。

### 4.1 分會例會設定、子議程積木庫與多會範本（`data/club-meeting-config.json`）
```ts
export type ClubMeetingType =
  | 'REGULAR'      // 一般雙週例會
  | 'CONTEST'      // 會內賽
  | 'INDUCTION'    // 歡迎新會員入會儀式
  | 'ANNIVERSARY'  // 分會週年慶
  | 'JOINT'        // 聯合例會
  | 'CUSTOM';      // 自訂特別活動

export type ClubMeetingRoleCode = 'tm' | 'ttm' | 'tte' | 'ge' | 'ti' | 'ah' | 'ga';

export type ClubAgendaBlockKind =
  | 'pre-meeting'      // 會前報到準備（負偏移，不佔用主時間軸）
  | 'opening'          // 總務／會長開場
  | 'role-intro'       // 總主持人與功能角色介紹
  | 'prepared-speech'  // 備稿演講（支援 anchor: sp-N 與 Pathways 專案）
  | 'table-topics'     // 即席演講
  | 'break'            // 中場休息
  | 'evaluation'       // 講評（支援 targetAnchor: sp-N，禁止自我講評）
  | 'awards'           // 頒獎與票選結果
  | 'ceremony'         // 入會宣誓／交接／週年慶儀式
  | 'contest'          // 競賽環節
  | 'custom';          // 自訂區塊

export interface ClubScheduleRule {
  cadence: 'BIWEEKLY' | 'WEEKLY' | 'MONTHLY_TWICE' | 'CUSTOM';
  weekday: 0 | 1 | 2 | 3 | 4 | 5 | 6; // 例：3 = 星期三
  defaultStartTime: string;           // 例：'19:00'
  defaultDurationMinutes: number;     // 例：120（2 小時）
}

export type ClubVenueType = 'PHYSICAL' | 'ONLINE' | 'HYBRID';

export type ClubVenueStatus = 'ACTIVE' | 'BACKUP' | 'ARCHIVED';

/** 租用場地內部資訊（僅幹部可見，嚴禁外洩至一般會員、海報或 public/ 公開視圖） */
export interface ClubVenueRentalInfo {
  feeSummary?: string;                // 租金參考（例：'$2,400 / 2.5 小時'）
  contactName?: string;               // 場地聯絡窗口
  contactInfo?: string;               // 電話／LINE／Email（內部聯絡資訊）
  bookingUrl?: string;                // 線上訂場連結（強制 https://）
  accessNotes?: string;               // 領鑰匙／投影轉接頭／垃圾清運注意事項
}

export interface ClubVenueRecord {
  venueId: string;                    // 如 LOC-01（僅允許英數字與 ._-）
  name: string;
  'name--en'?: string;
  venueType: ClubVenueType;           // 實體／線上／混合
  status: ClubVenueStatus;            // ACTIVE=常駐可選 / BACKUP=備用可選 / ARCHIVED=停用保留歷史
  address?: string;
  'address--en'?: string;
  roomInfo?: string;                  // 樓層／教室名稱（例：3F 302 室）
  mapUrl?: string;                    // Google Maps 連結（強制 https://）
  transportHint?: string;             // 捷運／停車指示
  capacity?: number;                  // 建議容納人數
  equipment?: string;                 // 設備摘要（投影機／無線麥克風等）
  onlineMeetingUrl?: string;          // 線上連結（強制 https://，可設 memberOnly）
  onlineUrlMemberOnly: boolean;
  rentalInfo?: ClubVenueRentalInfo;   // 僅幹部可見之租借內部資訊
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;
}

/** 獨立場地主檔（data/club-venues.json，與議程範本完全解耦） */
export interface ClubVenuesDoc {
  defaultVenueId?: string;            // 常駐預設場地（僅 VPE / 會長 / OWNER 可切換）
  venues: ClubVenueRecord[];
  updatedAt: string;
  updatedBy?: string;
}

export interface ClubRoleDictRecord {
  code: ClubMeetingRoleCode | 'sp' | 'ev';
  fullName: string;
  nameZh: string;
  scope: 'global' | 'slot';           // global=填一次自動帶入全部對應子議程；slot=逐段指派
}

export interface ClubSectionDefRecord {
  sectionType: string;                // 子議程積木鍵（如 reception / saa-opening / sp / tabletopic / ev / contest-speech）
  kind: ClubAgendaBlockKind;
  name: string;
  nameZh: string;
  defaultDurationMinutes: number;
  defaultRole: 'none' | ClubMeetingRoleCode | `officer:${ClubOfficerRoleCode}`;
  defaultTags?: string[];
}

export interface ClubPathwayRecord {
  code: string;                       // 如 PM / DL / IP / VC / MS / EC / PI / EH / LD / SR / TC
  name: string;
  nameZh: string;
}

export interface ClubSpeechProjectRecord {
  level: string;                      // 如 L1-1 / L1-2
  name: string;
  nameZh: string;
  timing: string;                     // 如 4-5-6 / 5-6-7（自動供計時員速查表使用）
  purpose: string;
}

export interface ClubAwardCategoryRecord {
  awardId: string;                    // 分會自訂獎項代碼（如 best-speaker / best-tt / best-eval）
  label: string;
  'label--en'?: string;
  active: boolean;
}

export interface ClubAgendaLayoutTemplate {
  layoutId: string;                   // 如 agenda-classic / agenda-theme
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
  layoutId: string;                   // 如 poster-classic / poster-theme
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
  sectionType: string;                // 參照 ClubSectionDefRecord.sectionType
  kind: ClubAgendaBlockKind;
  title: string;
  'title--en'?: string;
  durationMinutes: number;            // 正整數；pre-meeting 往前推算不消耗主時間
  anchor?: string;                    // 例：'sp-1' / 'ev-1'
  targetAnchor?: string;              // 講評對應講者錨點（如 'sp-1'）
  assigneeMemberId?: string;          // 內部會員編號（留空時依 sectionDef.defaultRole 自動帶入）
  assigneeGuestLabel?: string;        // 非會員／友會講者公開稱呼（如「友會講者 Leo」）
  speechTitle?: string;
  pathwayCode?: string;               // 對應 ClubPathwayRecord.code
  projectLevel?: string;              // 對應 ClubSpeechProjectRecord.level
  timingSpec?: string;                // 可覆寫預設 timing（如 5-6-7）
  tags?: string[];
  notes?: string;
  extensions?: Record<string, Record<string, unknown>>; // 特別活動專屬欄位槽
}

export interface ClubAgendaTemplateRecord {
  templateId: string;                 // 如 tpl-regular / tpl-contest / tpl-induction / tpl-anniversary
  meetingType: ClubMeetingType;
  name: string;
  description?: string;
  defaultAgendaLayoutId?: string;
  defaultPosterLayoutId?: string;
  items: ClubAgendaItemRecord[];      // 由 sectionDefs 子議程積木組裝而成之結構清單
}

export interface ClubMeetingConfigDoc {
  scheduleRule: ClubScheduleRule;
  rolesDict: ClubRoleDictRecord[];
  sectionDefs: ClubSectionDefRecord[]; // 第 1 層：可重用子議程積木清單
  pathways: ClubPathwayRecord[];
  projects: ClubSpeechProjectRecord[];
  awardCategories: ClubAwardCategoryRecord[];
  agendaTemplates: ClubAgendaTemplateRecord[]; // 第 2 層：以子議程組裝之活動範本
  agendaLayouts: ClubAgendaLayoutTemplate[];   // 第 3 層：Agenda 輸出視覺版型
  posterLayouts: ClubPosterLayoutTemplate[];   // 第 3 層：宣傳海報視覺版型
  defaultHashtags?: string[];
  updatedAt: string;
  updatedBy: string;
}
```

### 4.2 按年例會主檔（`data/club-meetings-YYYY.json`）與索引（`data/club-meetings-index.json`）
```ts
export type ClubMeetingStatus = 'DRAFT' | 'PUBLISHED' | 'COMPLETED' | 'CANCELLED';

export interface ClubAwardWinnerRecord {
  awardId: string;                    // 對應 ClubAwardCategoryRecord.awardId
  winnerMemberId?: string;
  winnerGuestLabel?: string;          // 若來賓獲獎（如最佳即席講者）
  note?: string;
}

export interface ClubMeetingExternalLink {
  linkId: string;
  kind: 'album' | 'video';            // album=外部相簿 | video=外部影片（YouTube / Drive / Reels）
  title: string;
  url: string;                        // 僅允許 https://
  speakerMemberId?: string;           // 選填：關聯演講者
  publicVisible: boolean;
  addedAt: string;
  addedBy: string;
}

export interface ClubSocialPublishLogRecord {
  publishId: string;
  channelType: 'line' | 'facebook' | 'webhook';
  channelId: string;
  status: 'SUCCESS' | 'FAILED' | 'DRY_RUN';
  externalPostId?: string;
  summary: string;
  errorMessage?: string;
  publishedAt: string;
  publishedBy: string;
}

export interface ClubMeetingRecord {
  meetingId: string;                  // 如 2026-05-06_M143
  meetingNo?: string;                 // 期數標籤（如 M143，特別場可留空）
  meetingType: ClubMeetingType;
  specialTags: string[];              // 如 ['會內賽']、['歡迎入會']、['28 週年慶']
  status: ClubMeetingStatus;
  date: string;                       // YYYY-MM-DD
  startTime: string;                  // HH:mm（如 19:00）
  venueId?: string;
  roles: Partial<Record<ClubMeetingRoleCode, string>>; // 本場全域功能角色（tm/ttm/tte/ge/ti/ah/ga -> memberId）
  theme: string;                      // 本次例會主題
  'theme--en'?: string;
  wordOfTheDay?: string;              // 每日一字（選填）
  templateId?: string;
  agendaLayoutId?: string;            // 指定輸出 Agenda 視覺版型
  posterLayoutId?: string;            // 指定輸出海報視覺版型
  signupUrl?: string;
  extensions?: Record<string, Record<string, unknown>>; // 特別活動擴充槽（如 contest / induction / anniversary）
  agendaItems: ClubAgendaItemRecord[];
  postMeeting: {
    guestCount: number;               // 去識別化來賓總數
    guestPublicLabels: string[];      // 去識別化來賓稱呼（如 ['來賓 Sam']）
    awards: ClubAwardWinnerRecord[];  // 最佳講者等分會自訂獎項得主
    notes: string;                    // 會後總結與備註
    updatedAt?: string;
    updatedBy?: string;
  };
  media: {
    photos: ClubMemberPhotoMeta[];    // 存放於 media/meetings/<meetingId>/（≤ 500KB，上限 10 張）
    externalLinks: ClubMeetingExternalLink[]; // 外部相簿與影片連結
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
```

### 4.3 加密會後來賓追蹤檔（`_vault/club-guests-YYYY.enc.json`）
```ts
export interface ClubGuestVisitRecord {
  guestId: string;                    // 如 GST-2026-001
  meetingId: string;
  publicLabel: string;                // 去識別化稱呼（同步至例會摘要，如「來賓 Sam」）
  fullName?: string;                  // 僅加密存放於 _vault/
  contactInfo?: string;               // 電話／Email／LINE ID（僅加密存放於 _vault/，絕不外洩至 data/ 或 public/）
  source?: string;                    // 來源管道（如 FB 海報、會員邀請）
  followUpStatus: 'NEW' | 'CONTACTED' | 'JOINED' | 'ARCHIVED';
  convertedMemberId?: string;         // 轉正式會員後對應 TM-XXX
  followUpNote?: string;
  updatedAt: string;
  updatedBy: string;
}

export interface ClubGuestsYearDoc {
  year: number;
  guests: ClubGuestVisitRecord[];
  updatedAt: string;
}
```

---

## 5. 財務收支、餘額與交接結算（Finance，全程加密存於 `_vault/`）

### 5.1 財務設定與帳戶／分類／標籤字典（`_vault/club-finance-config.enc.json`）
```ts
export type ClubFinanceAccountType = 'CASH' | 'BANK' | 'EWALLET' | 'OTHER';
export type ClubFinanceEntryType = 'INCOME' | 'EXPENSE' | 'TRANSFER';
export type ClubFinanceEntryStatus = 'POSTED' | 'VOIDED';
export type ClubFinanceTermStatus = 'OPEN' | 'CLOSED';

export interface ClubFinanceAccountRecord {
  accountId: string;                  // 例：ACC-CASH / ACC-BANK
  name: string;                       // 例：現金零用金 / 郵局分會專戶
  accountType: ClubFinanceAccountType;
  accountHint?: string;               // 僅幹部可見（例：郵局末五碼 12345，絕不投影至 member 彙總）
  active: boolean;
}

export interface ClubFinanceCategoryRecord {
  categoryId: string;                 // 例：cat-dues / cat-ti-fee / cat-venue / cat-refreshment
  label: string;
  flow: 'INCOME' | 'EXPENSE' | 'BOTH';
  active: boolean;
}

export interface ClubFinanceConfigDoc {
  currency: string;                   // 預設 'TWD'
  memberSummaryVisible: boolean;      // 預設 true（允許一般會員看去識別化彙總報表）
  accounts: ClubFinanceAccountRecord[];
  categories: ClubFinanceCategoryRecord[];
  suggestedTags: string[];            // 常用統計標籤（如 #會費 / #場地費 / #會內賽 / #週年慶）
  updatedAt: string;
  updatedBy?: string;
}
```

### 5.2 按任期切分之加密帳本（`_vault/club-finance-ledger-<termId>.enc.json`）與索引（`_vault/club-finance-terms-index.enc.json`）
```ts
export interface ClubFinanceEntryRecord {
  entryId: string;                    // 例：FIN-2026-2027-0001
  date: string;                       // YYYY-MM-DD
  type: ClubFinanceEntryType;         // INCOME | EXPENSE | TRANSFER
  amount: number;                     // 正整數（最小貨幣單位，嚴禁浮點數）
  accountId: string;                  // 入帳帳戶（INCOME）或出帳帳戶（EXPENSE / TRANSFER 轉出）
  toAccountId?: string;               // TRANSFER 專用：轉入帳戶（須不同於 accountId）
  categoryId?: string;                // INCOME / EXPENSE 必填主分類
  title: string;                      // 項目摘要（例：2026-OCT 會員會費、10 月例會場地租金）
  note?: string;                      // 自由細項備註（僅幹部可見）
  tags: string[];                     // 多維度統計標籤（正規化為 #tag）
  receiptNo?: string;                 // 發票／收據號碼
  receiptUrl?: string;                // 收據掃描檔 https:// 連結
  relatedMeetingId?: string;
  relatedVenueId?: string;
  relatedPeriodId?: string;
  relatedMemberId?: string;
  status: ClubFinanceEntryStatus;     // POSTED | VOIDED（禁硬刪除）
  voidReason?: string;
  voidedAt?: string;
  voidedBy?: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface ClubFinanceClosingSnapshot {
  settlementDate: string;             // 實際交接結算日（YYYY-MM-DD，可提早或延後）
  nextTermId?: string;                // 結轉目標下屆任期代碼
  totalOpeningBalance: number;
  totalIncome: number;
  totalExpense: number;
  netChange: number;
  totalClosingBalance: number;
  closingBalancesByAccount: Record<string, number>;
  handoverNote?: string;
  incomingTreasurerName?: string;
  closedAt: string;
  closedBy: string;
}

export interface ClubFinanceLedgerDoc {
  termId: string;                     // 對應幹部任期（如 2026-2027）
  label?: string;                     // 例：第 12 屆財務帳本
  startDate: string;                  // 帳本起始日（YYYY-MM-DD，彈性對齊上屆結算日）
  status: ClubFinanceTermStatus;      // OPEN | CLOSED
  openingBalances: Record<string, number>; // 各帳戶期初餘額（整數，可由上屆自動結轉）
  entries: ClubFinanceEntryRecord[];
  closingSnapshot?: ClubFinanceClosingSnapshot;
  updatedAt: string;
  updatedBy?: string;
}
```

### 5.3 一般會員去識別化財務彙總投影（`member/club-member-finance-summary.json`）
- 僅含當前／最近已結算任期之去識別化彙總（`termId`、`status`、`startDate`、`settlementDate`、`currency`、`totalOpeningBalance`、`totalIncome`、`totalExpense`、`netChange`、`totalClosingBalance`、各帳戶名稱與餘額、分類小計、Tag 小計、月份小計）。
- **嚴禁包含**逐筆明細、`note`、`receiptNo`/`receiptUrl`、`accountHint`、個人姓名或 `TM-XXX`；`public/` 永不輸出任何財務資料。

---

## 6. 分會資產與借用設備清冊（Assets，`data/club-assets.json`）

```ts
export type ClubAssetCategory =
  | 'LAPTOP'      // 筆電
  | 'PROJECTOR'   // 投影機
  | 'TIMER'       // 計時燈／計時工具
  | 'AUDIO'       // 麥克風／喇叭／音響
  | 'MEETING_KIT' // 會旗／議事槌／講台／海報架
  | 'ACCESSORY'   // 延長線／HDMI 轉接頭／線材
  | 'OTHER';      // 其他設備

export type ClubAssetOwnershipType =
  | 'CLUB_OWNED'      // 分會添購／自有公產
  | 'MEMBER_LOANED'   // 會員長期出借
  | 'EXTERNAL_LOANED'; // 外部單位／非會員借用

export type ClubAssetStatus = 'IN_USE' | 'NEEDS_REPAIR' | 'RETURNED' | 'RETIRED';

export interface ClubAssetCustodyRecord {
  transferId: string;
  date: string;                       // YYYY-MM-DD
  fromCustodianLabel: string;
  toCustodianMemberId?: string;
  toCustodianLabel: string;
  note?: string;
  recordedAt: string;
  recordedBy: string;                 // 一般會員查詢時自動剝離
}

export interface ClubAssetRecord {
  assetId: string;                    // 自動配號 AST-001
  name: string;
  category: ClubAssetCategory;
  brandModel?: string;
  serialNo?: string;                  // 僅幹部可見
  ownershipType: ClubAssetOwnershipType;
  ownerMemberId?: string;             // MEMBER_LOANED 必填（TM-XXX）
  ownerExternalName?: string;         // EXTERNAL_LOANED 必填
  ownerContactNote?: string;          // 僅幹部可見
  loanTermsNote?: string;             // 借用約定說明
  acquiredDate?: string;              // YYYY-MM-DD
  purchaseAmount?: number;            // 正整數（分會添購參考金額）
  relatedFinanceEntryId?: string;     // 選填：關聯財務支出單號 FIN-...
  status: ClubAssetStatus;            // IN_USE | NEEDS_REPAIR | RETURNED | RETIRED
  custodianMemberId?: string;         // 目前保管會員 TM-XXX
  custodianLabel?: string;            // 目前保管人稱呼／寄放對象
  storageLocation?: string;           // 存放位置提示（例：SAA 家中／會所寄放櫃）
  bringToRegularMeeting: boolean;     // 是否為例會必帶裝備
  conditionNote?: string;             // 設備現況／待修備註
  photoUrl?: string;                  // 設備照片／保固書 https:// 連結
  tags: string[];
  returnedDate?: string;              // RETURNED 歸還日
  returnNote?: string;
  retiredDate?: string;               // RETIRED 報廢／除帳日
  retiredReason?: string;             // RETIRED 必填原因
  custodyHistory: ClubAssetCustodyRecord[]; // 保留最近 30 筆移交軌跡
  createdAt: string;
  createdBy: string;                  // 一般會員查詢時自動剝離
  updatedAt: string;
  updatedBy: string;                  // 一般會員查詢時自動剝離
}

export interface ClubAssetsDoc {
  assets: ClubAssetRecord[];
  updatedAt: string;
  updatedBy?: string;
}
```
