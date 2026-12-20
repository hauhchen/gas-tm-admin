# 02 — 本專案商業規則、權限矩陣與錯誤碼（Business Rules）

---

## 1. 角色階層與「幹部特定區塊編輯權限」矩陣

### 1.1 業務身分 → `gas-core` 系統基礎角色映射（`hooks.onResolveUserRole`）
1. 白名單顯式為 `OWNER` 者維持 `OWNER`（最高管理者，不受幹部換屆影響）。
2. 若該帳號透過 `externalRef` 綁定之 `memberId` 為當前正式會員（`membershipStatus === 'ACTIVE'`）：
   - 於 `club-officers.json` 之**當屆任期（`isCurrent === true`）**擔任 `pres`（會長）→ 動態升級為至少 **`ADMIN`**。
   - 於當屆任期擔任其餘幹部（`vpe` / `vpm` / `vppr` / `sec` / `treas` / `saa` / `ipp`）→ 動態升級為至少 **`EDITOR`**（寫入時自動受 `gas-core` 2FA 設備綁定保護）。
   - 未擔任當屆幹部之一般正式會員 → 維持 **`MEMBER`**。
3. **7 月年度幹部交接流程（現任會長確認下任會長 ＋ 強制交接前檢查）**：
   - 演講會幹部年度固定為 **每年 7/1 ～ 隔年 6/30**（如 `2026-2027`）。
   - 5～6 月改選後，現任會長／管理者可先建立 `status: 'UPCOMING'`（`isCurrent: false`）之新屆幹部表，**尚未交接前不影響現任幹部權限**。
   - 7 月正式交接時，由現任會長／管理者執行 `club.officer.activateTerm`（支援 `dryRun: true` 先預檢）：
     - **強制交接前檢查（Handover Pre-Flight Gate，任一未通過直接拋出 `ERR_CLUB_HANDOVER_PRECHECK_FAILED`，不轉移權限！）**：
       1. 目標屆別必須指派至少一位**下任會長（`pres`）**。
       2. 所有新屆指派幹部皆須為**當前正式會員（`membershipStatus === 'ACTIVE'`）**。
       3. 所有新屆指派幹部皆須**已綁定啟用中之 Google 白名單帳號（`externalRef === memberId` 且 `accountStatus === 'ACTIVE'`）**。
       4. **下任會長（`pres`）必須已完成 2FA 設備綁定**（`approved-devices.json` 至少有 1 台未過期核准設備；現任會長可於交接前先呼叫 `auth.approveDevice` 預先核准，杜絕交接當下鎖死）。
     - 全部檢查通過後，原 `CURRENT` 轉 `ARCHIVED`、新屆轉 `CURRENT`，權限即時轉移並寫入 `CLUB_OFFICER_HANDOVER` WAL 稽核。

### 1.2 當屆幹部職稱 → 預設可編輯區塊（`CLUB_OFFICER_DEFAULT_SCOPES`）
- **`OWNER` / `ADMIN`（管理者與會長 `pres`）**：自動擁有全部 `ClubPermissionScope`（含敏感設定 `settings.write` 與幹部管理 `officers.write`）。
- **其餘當屆幹部預設區塊映射**：

| 幹部代碼 | 職稱 | 預設可編輯區塊 (`ClubPermissionScope[]`) |
| :--- | :--- | :--- |
| `pres` | 會長 | 全部（映射為 `ADMIN`，含 `settings.write`、`officers.write`） |
| `vpe` | 教育副社長 | `['agenda.write', 'meetingNotes.write', 'roster.write']` |
| `vpm` | 會員副社長 | `['roster.write', 'guests.write']` |
| `vppr` | 公關副社長 | `['media.write']` |
| `sec` | 秘書 | `['roster.write', 'meetingNotes.write']` |
| `treas` | 財務 | `['finance.write']` |
| `saa` | 總務 | `['meetingNotes.write']` |
| `ipp` | 前任會長 | `['officers.write']`（或視分會需求以覆寫微調） |

- **會長／管理者覆寫**：可於當屆幹部指派中設定 `extraScopes` / `revokedScopes` 微調單一幹部的區塊權限；唯 **`settings.write` 嚴禁授予非 `ADMIN`/`OWNER` 角色**，且 **`agenda.write` 預設僅屬於 `vpe`**（會長與 `OWNER` 僅作緊急代理，修改時強制填寫 `proxyReason` 並寫入 WAL 稽核）。
- **有效權限計算公式**：`effectiveScopes = (defaultScopes ∪ extraScopes) \ revokedScopes`（若同人當屆兼任多職，取各職聯集）。

---

## 2. 「不可輕易變更資料」保護規則（`club-settings.json`）
- **權限門檻**：僅 `ADMIN` 以上（會長／系統管理者，且已通過 `gas-core` 2FA 設備綁定）且具 `settings.write` 可呼叫 `club.settings.update`。
- **變更原因必填**：API 負載必須提供非空 `changeReason`（3～200 字），否則拋出 `ERR_CLUB_CHANGE_REASON_REQUIRED`。
- **強制審計**：每次變更寫入 WAL 稽核日誌（`CLUB_SETTINGS_UPDATE`），完整記錄 `before` / `after` 差異欄位與 `changeReason`。
- **防呆限制**：`clubCode`（大寫英數連字號 2～20 字）、`clubId`、`clubName`、`clubName--en` 不可清空；`foundedYear` 若填寫須為合理西元 4 位整數（`1924`～當年），`foundedDate` 選填且僅接受 `YYYY-MM` 或 `YYYY-MM-DD`（前 4 碼須與 `foundedYear` 一致，不強迫偽造日期）；前端編輯介面須設計二次輸入確認框。

---

## 3. 會籍週期（4 月／10 月繳費確認）、Google 帳號唯一綁定與非正式會員唯讀規則
1. **永久編號只增不刪（Append-Only `memberId`）**：
   - `memberId` 格式規範為 `TM-XXX`（或大寫英數連字號，建立後不可變更）。
   - `hooks.onBeforeValidate` 嚴禁從 `club-members.json` 刪除任何既有的 `memberId`（違反拋出 `ERR_CLUB_MEMBER_DELETE_FORBIDDEN`），避免歷屆議程與幹部紀錄斷鏈。
2. **Google 帳號登入與唯讀瀏覽原則（非正式會員仍可進來看，但不可編輯）**：
   - 只要會員綁定過 Google 帳號（`gas-core` 白名單 `externalRef = memberId` 且未遭管理者主動停權），**不論正式（`ACTIVE`）或非正式（`INACTIVE`）皆可登入系統瀏覽唯讀資訊**（`club.profile.getSelf`、`club.settings.get`、`club.officer.listTerms`、`view.member`）。
   - **非正式會員（`INACTIVE`）嚴格唯讀**：不可編輯個人資料（`club.profile.updateSelf`）、不可上傳／修改／刪除照片（`club.media.*`），亦不可擔任幹部或編輯任何業務資料。
   - **1 會員 ↔ 1 啟用 Google Email 唯一性**：系統禁止兩個啟用中的白名單 Email 同時綁定同一個 `memberId`（違反拋出 `ERR_CLUB_EMAIL_LINK_CONFLICT`）；會員更換 Google 信箱時須透過 `club.member.relinkEmail` 原子轉移並自動撤銷舊信箱之 2FA 設備憑證。
3. **4 月／10 月半年度會籍繳費確認（不採硬時間自動鎖帳，改採「登錄確認 ＋ 顯式結算」）**：
   - 每年固定 2 期會籍：**4 月期（`YYYY-04`：4/1～9/30）**與 **10 月期（`YYYY-10`：10/1～隔年 3/31）**。
   - 進入繳費期時，由財務（`finance.write`）或會員副社長（`roster.write`）逐筆或批次登錄已繳費會員（寫入 `member.paidPeriodIds`，並將未在籍但已續繳者恢復為 `ACTIVE`）。
   - 待收費寬限期結束後，由具 `roster.write` 權限之幹部／管理者執行 **期別會籍結算（`club.member.settlePeriod`）**：
     - 支援 `dryRun: true` 先預覽「本期未繳費清單」與「是否包含當屆在任幹部（因 7 月任期橫跨 10 月與 4 月兩次繳費）」。
     - 正式結算時，將未在當期 `paidPeriodIds` 名單中之 `ACTIVE` 會員批次轉為 `INACTIVE`（**保留歷史名冊與 Google 唯讀登入權限，不再自動停權**）；若未繳費名單內仍有**當屆在任幹部**，則攔截並拋出 `ERR_CLUB_ACTIVE_OFFICER_CONFLICT`。
4. **單筆狀態切換（`ACTIVE` ↔ `INACTIVE`）**：
   - 僅具 `roster.write` 權限之幹部／管理者可手動切換 `membershipStatus`。
   - 轉為 `INACTIVE` 前必先確認非當屆幹部（否則拋出 `ERR_CLUB_ACTIVE_OFFICER_CONFLICT`）；轉換後保留其歷史名冊與唯讀瀏覽能力，並記錄 `CLUB_MEMBER_STATUS_CHANGE` 稽核。若因違規需徹底停用登入帳號，則另由 `ADMIN`/`OWNER` 呼叫 `gas-core` 白名單停權。

---

## 4. 一般正式會員自助設定邊界（`club.profile.updateSelf`）
- **身分鎖定**：僅允許 `MEMBER` 以上且 `membershipStatus === 'ACTIVE'` 的登入者修改**本人**紀錄（由後端依 `ctx.identity.email` → `externalRef` 解析，絕不接受 payload 指定他人 `memberId`）。
- **可自助修改欄位白名單（即時生效）**：
  - `nickname`（1～40 字）、`nameEn`（0～60 字）
  - `allowPublicPhoto`（boolean）、`publicDisplayNameMode`（`'nickname' | 'nameZh' | 'nameEn'`）
  - 照片操作經專屬 `club.media.*` Action（Avatar 替換、海報大頭照新增／改標籤／設預設／刪除）
- **禁止自助修改欄位**（若 payload 傳入一律拒絕或拋出 `ERR_CLUB_FIELD_FORBIDDEN`）：
  - `memberId`、`nameZh`、`membershipStatus`、`inactiveReason`、`educationTitle`、`joinedAt`。
- **公開顯示名稱解析優先序**：
  - 依會員 `publicDisplayNameMode` 取值，若該欄位為空則依序回退：`nickname || nameZh || nameEn`（英文語系優先 `nameEn || nickname || nameZh`）；公開視圖絕不外洩 `TM-XXX` 與 Email。

---

## 5. Avatar 與多張海報大頭照安全與 GAS 容量紅線
- **獨立儲存不塞 JSON**：二進位圖片一律存於 Drive 專屬資料夾 `media/members/<memberId>/`，`club-members.json` 僅存 `ClubMemberPhotoMeta` 索引（確保名冊 JSON 維持輕量、不觸發 GAS `CacheService` 50KB/100KB 上限）。
- **格式白名單（防 XSS）**：僅允許 `image/webp`、`image/jpeg`、`image/png`；嚴格驗證 Data URL / Base64 標頭與位元組魔術數字（Magic Bytes），**嚴禁 `image/svg+xml` 或任何腳本類型**（違反拋出 `ERR_CLUB_UNSAFE_MEDIA_TYPE`）。
- **大小與張數上限（常數強制帶單位後綴）**：
  - `CLUB_AVATAR_MAX_BYTES = 100 * 1024`（100KB，建議前端 Canvas 壓縮至 256×256）
  - `CLUB_POSTER_PHOTO_MAX_BYTES = 500 * 1024`（500KB，建議前端 Canvas 壓縮至長邊 ≤ 1200px）
  - `CLUB_POSTER_PHOTO_MAX_COUNT = 5`（每人海報大頭照上限 5 張；超出拋出 `ERR_CLUB_MEDIA_LIMIT_EXCEEDED`）
- **預設海報照不變量**：`posterPhotos` 非空時，必有且僅有 1 張 `isDefault === true`（刪除預設張時自動遞補第 1 張）。
- **隱私授權門檻**：當 `allowPublicPhoto === false` 時，公開視圖與公開海報 API 不得回傳該會員的 `posterPhotos` 或 `avatar` 檔（僅限會員本人或具 `media.write`/`roster.write` 權限之幹部於後台預覽）。
- **併發隔離**：圖片上傳寫入獨立 Drive 檔，會員個人資料與圖片更新採輕量樂觀鎖，不與幹部整份名冊／例會 90 秒編輯鎖互卡。

---

## 6. 自訂錯誤碼表（統一使用 `GasAppError` 拋出）

| 錯誤碼 | 觸發條件 |
| :--- | :--- |
| `ERR_CLUB_INVALID_PAYLOAD` | 必填欄位缺漏、字串超長或格式不符 |
| `ERR_CLUB_NOT_FOUND` | 查無指定 `memberId`、`termId` 或 `photoId` |
| `ERR_CLUB_SCOPE_FORBIDDEN` | 雖具備 `EDITOR` 基礎角色，但未擁有該操作所需之 `ClubPermissionScope` |
| `ERR_CLUB_FIELD_FORBIDDEN` | 一般會員嘗試於 `profile.updateSelf` 修改受保護欄位（如 `nameZh`、`membershipStatus`） |
| `ERR_CLUB_CHANGE_REASON_REQUIRED` | 修改分會敏感設定時未填寫 `changeReason` |
| `ERR_CLUB_MEMBER_DELETE_FORBIDDEN` | 嘗試刪除既有永久會員編號 `TM-XXX` |
| `ERR_CLUB_ACTIVE_OFFICER_CONFLICT` | 嘗試將當屆在任幹部直接轉為 `INACTIVE`（須先調整幹部表） |
| `ERR_CLUB_OFFICER_TERM_INVALID` | 同時標記超過 1 屆 `isCurrent: true`、職稱不在 8 主職白名單，或指派非 `ACTIVE` 會員 |
| `ERR_CLUB_HANDOVER_PRECHECK_FAILED` | 7 月幹部交接前檢查未通過（缺下任會長 `pres`、新幹部未綁 Google 帳號、非正式會員，或下任會長尚未完成 2FA 設備綁定） |
| `ERR_CLUB_EMAIL_LINK_CONFLICT` | 同一 `memberId` 已綁定其他啟用中 Google 信箱，或該信箱已綁定其他會員 |
| `ERR_CLUB_UNSAFE_MEDIA_TYPE` | 上傳非 WebP/JPEG/PNG 圖片（例如 SVG）或檔案標頭檢核不符 |
| `ERR_CLUB_MEDIA_TOO_LARGE` | 圖片超過 `100KB`（Avatar）或 `500KB`（海報照）上限 |
| `ERR_CLUB_MEDIA_LIMIT_EXCEEDED` | 海報大頭照超過每人 5 張上限 |
| `ERR_CLUB_MEDIA_FORBIDDEN` | 嘗試存取未授權公開（`allowPublicPhoto: false`）之他人照片 |
| `ERR_CLUB_AGENDA_LOCKED` | 嘗試直接修改已結案（`COMPLETED`）例會之議程而未提供 `unlockReason` |
| `ERR_CLUB_PROXY_REASON_REQUIRED` | 非 VPE（會長或 OWNER）緊急代理編輯議程時未填寫 `proxyReason` |
| `ERR_CLUB_AGENDA_INVALID_PAIRING` | 議程 `sp-N`/`ev-N` 錨點重複、講評目標不存在或講者自我講評 |
| `ERR_CLUB_INVALID_EXTERNAL_URL` | 活動相簿或影片連結非 `https://` 安全網址 |
| `ERR_CLUB_SOCIAL_CHANNEL_NOT_CONFIGURED` | 指定的社群發佈通道（LINE / FB / Webhook）尚未設定加密憑證 |
| `ERR_CLUB_SOCIAL_PUBLISH_FAILED` | 外部社群 API 呼叫失敗（含 HTTP 狀態與原因，寫入 `publishLogs`） |
| `ERR_CLUB_FINANCE_TERM_CLOSED` | 嘗試修改已交接結算（`CLOSED`）任期帳本而未提供 `unlockReason` |
| `ERR_CLUB_FINANCE_INVALID_ENTRY` | 金額非正整數、帳戶／分類無效、互轉帳戶相同或作廢未填 `voidReason` |

---

## 7. Phase 2 — 例會議程、特別活動、會後來賓與社群發佈規則

### 7.1 議程（Agenda）專責權限與代理稽核
- **VPE 專責**：例會議程建立、範本維護、議程內容編輯與狀態發布（`agenda.write`）預設**僅授予當屆 `vpe`（教育副社長）**；其餘幹部（`vpm`/`vppr`/`sec`/`treas`/`saa`）僅具唯讀權限，無法改動議程內容。
- **會長／OWNER 緊急代理**：僅系統 `OWNER` 與當屆會長（`pres`）可於緊急情境代理修改議程，但 API 強制要求填寫 `proxyReason`（3～200 字），否則拋出 `ERR_CLUB_PROXY_REASON_REQUIRED`，並寫入 `CLUB_AGENDA_PROXY_EDIT` WAL 稽核留證。

### 7.2 時間軸連鎖推算、特別活動與排班防呆
- **自動連鎖時間軸**：純函式依 `startTime` 與各區塊 `durationMinutes` 自動推算每段起迄時間；`kind === 'pre-meeting'` 採負偏移往前推算（如 19:00 開會、會前 30 分鐘 → 18:30），不消耗主時間軸。
- **排班與配對防呆**：
  - 排入正式角色之 `assigneeMemberId` 須存在於名冊（若為 `INACTIVE` 非正式會員，僅允許改填 `assigneeGuestLabel` 作為友會／校友來賓登台，不可佔用正式會員席位）。
  - 同一場例會 `anchor` 不可重複；`evaluation` 若指定 `targetAnchor`，該目標必須存在且**禁止講者與講評者為同一 `memberId`（防自我講評）**，違反拋出 `ERR_CLUB_AGENDA_INVALID_PAIRING`。
- **例會狀態流轉**：
  - `DRAFT`：僅幹部可見，不進入 `public/club-public-meetings.json`。
  - `PUBLISHED`：自動投影至公開與會員視圖，可供公關（`vppr`）一鍵生成海報與社群發文。
  - `COMPLETED`：開放登錄會後最佳獎項、備註、來賓與活動媒體；原議程預設鎖定防誤改（若 VPE 需補修正，須帶 `unlockReason` 並留稽核）。
  - `CANCELLED`：保留記錄與取消原因，不出現在預告清單。

### 7.3 會後來賓分層與隱私紅線
- **雙層隔離**：詳細個資（`fullName`、`contactInfo`、`followUpNote`）一律寫入加密保險箱 **`_vault/club-guests-YYYY.enc.json`**（僅 `guests.write` VPM / VPE / 會長 / OWNER 可讀寫）；例會主檔（`data/club-meetings-YYYY.json`）與公開視圖僅同步 `guestCount` 與去識別化 `guestPublicLabels`（如「來賓 Sam」）。
- **轉會籍閉環**：來賓入會成為正式會員後，可於加密來賓檔填寫 `convertedMemberId = TM-XXX` 並標記 `followUpStatus = 'JOINED'`。

### 7.4 活動照片／影片與可插拔社群發佈安全規則
- **活動照片與影片邊界**：
  - 精選活動照存於 `data/media/meetings/<meetingId>/`，沿用 Phase 1 魔術數字驗證（僅 WebP/JPEG/PNG，禁 SVG）、單張 ≤ `500KB`、**單場例會上限 `10` 張**（`CLUB_MEETING_PHOTO_MAX_COUNT = 10`）。
  - 活動相簿與影片一律存 `https://` 外部連結（YouTube / Google Drive / Google Photos / Reels），**嚴禁透過 GAS 上傳影片二進位檔**。
- **海報與社群發佈（Strategy 外掛 ＋ 防重送）**：
  - 渲染宣傳海報時，僅引用 `allowPublicPhoto === true` 會員之預設海報照，並強制去識別化（零 `TM-XXX`、零 Email、零 `memberOnly` 線上會議連結）。
  - `club.promo.publishSocial` 強制由 `media.write`（VPPR）／會長／OWNER **預覽確認後手動觸發**（支援 `dryRun: true`）；正式發佈強制要求帶入 **`idempotencyKey`**（搭配 `gas-core` 冪等中介層防網路重試重複發文）。
  - 社群通道採用 Strategy 介面（`line` / `facebook` / `webhook`），平台憑證加密存於 `_vault/club-social-channels.enc.json`，每次發佈結果（含 `externalPostId` 或失敗訊息）完整寫入該例會 `promotion.publishLogs[]` 與 WAL 稽核。

### 7.5 彈性擴充架構契約（Pipeline ＋ 3 策略表 ＋ 同步 `ClubMeetingHooks`）
- **單一純函式編譯管線（`clubCompileMeetingView`）**：所有議程展示、Markdown、A4 HTML、4:5 海報與社群文案一律消費同一個依受眾（`public` / `member` / `staff`）編譯脫敏後的 `ClubCompiledMeetingView`（自動解析 `roles`、`officer:*`、`pathways/projects` 計時規格與 `timerQuickRef`）。
- **三層可組合策略表**：
  1. `CLUB_AGENDA_BLOCK_STRATEGIES`：依區塊 `kind` 註冊專屬驗證與格式化（避免 `if/else` 硬編碼特別活動）。
  2. `CLUB_ARTIFACT_RENDERERS`：可抽換成品渲染器（`markdown` / `agenda-a4-html` / `poster-4x5-html` / `social-copy`，支援 `agendaLayouts` / `posterLayouts` 版型參數）。
  3. `CLUB_SOCIAL_PUBLISHERS`：可插拔社群發佈策略（`webhook` / `line` / `facebook`）。

### 7.6 獨立租用場地清單治理（`data/club-venues.json`）
- **獨立主檔與狀態生命週期**：場地清單獨立存於 `data/club-venues.json`（`ClubVenuesDoc`），與 `club-meeting-config.json` 完全解耦。禁止硬刪除既有場地，改以 `status: 'ACTIVE' | 'BACKUP' | 'ARCHIVED'` 管理（停用後歷史例會仍可完整顯示原地點；現任常駐預設場地 `defaultVenueId` 不可直接設為 `ARCHIVED`）。
- **分權維護**：所有當屆幹部（`EDITOR` 以上，含 SAA／VPE／VPM／VPPR／秘書／財務等）皆可透過 `club.venue.upsert` 新增或更新場地清單；**切換常駐預設場地（`club.venue.setDefault`）限 VPE（`agenda.write`）、會長或系統 `OWNER`**。
- **租借內部資訊隱私隔離**：`rentalInfo`（租金參考、場地聯絡窗口、訂場連結與開門注意事項）與 `createdBy`/`updatedBy` **僅幹部（`EDITOR` 以上）可見**；一般會員呼叫 `club.venue.list`、以及 `public/club-public-info.json`（`defaultVenue`）、`public/club-public-meetings.json` 與所有渲染海報／議程成品一律自動剝離 `rentalInfo`。
- **安全連結檢核**：所有非空 `mapUrl`、`onlineMeetingUrl` 與 `rentalInfo.bookingUrl` 強制限定 `https://`。

### 7.7 財務收支、衍生餘額與彈性交接結算規則（`_vault/club-finance-*`）
- **財務長專責 ＋ 會長緊急代理**：收支入帳、作廢與設定維護（`finance.write`）預設**僅授予當屆財務長（`treas`）**；非 `treas` 之會長（`pres`）／`OWNER` 緊急代理編輯帳目時**強制必填 `proxyReason`**（3～200 字）並寫入 `CLUB_FINANCE_PROXY_EDIT` WAL 稽核。
- **彈性交接結算權**：因分會交接典禮可能提早或延後舉行，`club.finance.term.close` 由**原財務長（`treas`）、原會長（`pres`）或系統 `OWNER`** 於實際交接前手動設定 `settlementDate` 執行結算，鎖定本屆帳本（`CLOSED`）並自動將各帳戶期末餘額結轉為下屆 `nextTermId` 的期初餘額（`openingBalances`），寫入 `CLUB_FINANCE_TERM_CLOSE` WAL 稽核。
- **會計不變量（衍生餘額與不可硬刪除）**：
  - 金額一律為**正整數**（`Number.isSafeInteger(amount) && amount > 0`），防浮點誤差。
  - 各帳戶餘額與總餘額皆由純函式依 `openingBalances + INCOME - EXPENSE ± TRANSFER` 即時推算（`TRANSFER` 帳戶互轉不虛增總收入／總支出）。
  - 禁止硬刪除帳目，一律以 `club.finance.entry.void` 標記 `VOIDED` 並必填 `voidReason`；已結算（`CLOSED`）帳本預設鎖定，補修正須帶 `unlockReason` 並寫入 `CLUB_FINANCE_UNLOCK_EDIT` WAL 稽核。
- **三層隱私隔離**：
  - `public/`：永遠零財務資料。
  - `MEMBER`（一般會員）：透過 `club.finance.summary.get`（或 `member/club-member-finance-summary.json`）僅見去識別化彙總（總收支、餘額、分類與 Tag 統計），絕不揭露逐筆明細、`note`、`accountHint` 或 `TM-XXX`。
  - `EDITOR`+（當屆幹部）：可唯讀查詢完整帳本明細與產出交接報表（Markdown / A4 HTML / 防公式注入 CSV）。

### 7.8 資產與借用設備管理規則（`data/club-assets.json`）
- **SAA 主責管理 ＋ 他幹部異動強制留痕**：
  - 設備清冊平常由**糾察員（`saa`）**主責維護與保管移交；其餘當屆幹部（`EDITOR`+）在協助採購、代帶設備或緊急情況下亦可執行 `club.asset.upsert` / `transferCustody` / `returnOrRetire`，但**只要操作者非當屆 `saa`，系統必於寫入成功後自動寫入 `CLUB_ASSET_NON_SAA_CHANGE` WAL 稽核**（記錄操作者 Email、所屬幹部職稱、異動動作與 `changeNote`）。
  - **公產報廢除帳（`RETIRED`）限 `saa` / `treas` / `pres` / `OWNER`** 執行，並強制必填 `reason`（3～200 字）；禁止硬刪除既有資產。
- **所有權與保管人分離不變量**：
  - `MEMBER_LOANED` 必綁定有效 `ownerMemberId`（`TM-XXX`）；`EXTERNAL_LOANED` 必填 `ownerExternalName`；`RETURNED` 僅適用於借用物（不可用於 `CLUB_OWNED`）；`RETIRED` 僅適用於 `CLUB_OWNED`。
  - 支援**單件或批次移交保管人（`transferCustody`）**，單次 `coreMutateSsot` 寫入並追加 `custodyHistory[]`（保留最近 30 筆防單檔膨脹）。
  - 盤點報表自動比對會員名冊，若 `INACTIVE` 非正式會員仍列為使用中設備的**保管人或出借人**，自動產生 `inactiveMemberAlerts` 提醒點交／歸還。
- **隱私邊界**：`public/` 零資產資料；全體會員（`MEMBER`+）可唯讀呼叫 `club.asset.list` 查看設備清冊與保管狀況，但系統自動剝離 `serialNo`、`ownerContactNote`、`createdBy`、`updatedBy` 與移交紀錄 `recordedBy`。
- **同步強型別領域鉤子（`ClubMeetingHooks`）**：提供 `onBeforeAgendaValidate`、`onMeetingStatusChanged`、`onAfterPostNotesSaved`、`onBeforeSocialPublish` 四個零侵入擴充點。
