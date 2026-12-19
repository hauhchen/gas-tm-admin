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
  | 'settings.write'   // 不可輕易變更之分會核心設定（限會長／管理者）
  | 'officers.write'   // 幹部任期指派與額外權限覆寫（限會長／管理者）
  | 'roster.write'     // 會員名冊、正式姓名與正式／非正式狀態管理
  | 'events.write'     // 例會、議程與排班編輯（保留給後續模組）
  | 'media.write'      // 海報素材、宣傳版面與公開頁面編輯
  | 'guests.write'     // 來賓追蹤管理（保留給後續模組）
  | 'finance.write';   // 財務／會費紀錄（保留給後續模組）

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
