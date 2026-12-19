# 03 — 本專案自訂 API 介面契約（API Contracts）

> **協定紅線**：所有自訂 Action 統一使用 `club.*` 命名空間（嚴禁佔用 `gas-core` 11 個核心保留命名空間）；除標示 `allowGet: true` 者外，一律走 `POST text/plain;charset=utf-8` 並支援選用 `idempotencyKey`。系統白名單與 2FA 裝置管理直接使用 `gas-core` 內建 `auth.*` / `authz.*` Action。

---

## 1. 分會不可輕易變更設定（Settings）

### `club.settings.get`
- **最低角色**：`MEMBER`（`isWriteAction: false`）
- **回傳**：`{ settings: ClubSettingsDoc, lastUpdated: string | null }`（公開摘要由 `view.public` 讀取 `club-public-info.json`）

### `club.settings.update`
- **最低角色**：`ADMIN`（`isWriteAction: true`，需 `settings.write` ＋ 2FA）
- **輸入 Payload**：`{ patch: Partial<Pick<ClubSettingsDoc, 'clubCode' | 'clubId' | 'clubName' | 'clubName--en' | 'foundedYear' | 'foundedDate' | 'district' | 'defaultTimezone' | 'defaultLang'>>, changeReason: string, expectedLastUpdated?: string | null }`
- **防呆**：`changeReason` 必填（3～200 字）；驗證 `clubCode`/`clubId`/`clubName` 非空與 `foundedYear`/`foundedDate` 彈性精度一致性；透過 `coreMutateSsot` 寫入 `data/club-settings.json`，寫入 WAL 稽核並自動重建 `public/club-public-info.json`。

---

## 2. 幹部任期與區塊權限（Officers）

### `club.officer.listTerms`
- **最低角色**：`MEMBER`（`isWriteAction: false`）
- **回傳**：`{ terms: ClubOfficerTermRecord[], currentTermId: string | null, defaultScopeMap: Record<ClubOfficerRoleCode, ClubPermissionScope[]>, lastUpdated: string | null }`

### `club.officer.upsertTerm`
- **最低角色**：`ADMIN`（`isWriteAction: true`，需 `officers.write` ＋ 2FA）
- **輸入 Payload**：`{ term: ClubOfficerTermRecord, expectedLastUpdated?: string | null }`
- **防呆**：驗證 8 主職白名單、起迄日期符合 7 月年度（`YYYY-07-01` ～ `(YYYY+1)-06-30`）、所有指派對象皆為 `ACTIVE` 會員、全表至多 1 筆 `CURRENT`，並禁止對非 `ADMIN` 角色授予 `settings.write`（改選後可先建 `status: 'UPCOMING'` 預備）。

### `club.officer.activateTerm`
- **最低角色**：`ADMIN`（`isWriteAction: true`，需 `officers.write` ＋ 2FA）
- **輸入 Payload**：`{ termId: string, dryRun?: boolean, expectedLastUpdated?: string | null }`
- **說明**：執行 **7 月幹部正式交接（由現任會長確認下任會長並經強制交接前檢查）**：
  - 檢查項目：1) 必含下任會長 `pres`；2) 所有指派幹部皆為 `ACTIVE` 會員；3) 所有指派幹部皆已綁定啟用中 Google 帳號；4) 下任會長已完成 2FA 設備綁定。
  - `dryRun: true` 回傳 `{ ready, checks, blockingReasons }` 供交接前確認；正式交接時任一條件未過直接拋出 `ERR_CLUB_HANDOVER_PRECHECK_FAILED`（絕不轉移權限）；全部通過後原 `CURRENT` 轉 `ARCHIVED`、新屆轉 `CURRENT`，寫入 `CLUB_OFFICER_HANDOVER` WAL 稽核並重建公開視圖。

---

## 3. 會員名冊管理（Members — 幹部端）

### `club.member.list`
- **最低角色**：`EDITOR`（`isWriteAction: false`，需 `roster.write` 或 `media.write` 或 `events.write` 或 `finance.write`）
- **輸入 Payload**：`{ status?: 'ACTIVE' | 'INACTIVE', keyword?: string }`
- **回傳**：`{ periods, members: Array<ClubMemberRecord & { accountLinked: boolean; accountStatus: CoreAccountStatus | null; deviceBound: boolean }>, total: number, lastUpdated: string | null }`

### `club.member.upsert`
- **最低角色**：`EDITOR`（`isWriteAction: true`，需 `roster.write` ＋ 2FA）
- **輸入 Payload**：`{ member: Partial<ClubMemberRecord> & { nameZh: string }, linkEmail?: string, expectedLastUpdated?: string | null }`
- **說明**：新增時自動產生或驗證唯一 `memberId`（`TM-XXX`），更新時禁止刪除既有會員；帶入 `linkEmail` 時（`VPM` 或 `ADMIN`/`OWNER` 皆可為尚未綁定之會員建立 `MEMBER` 綁定，嚴格檢查 1 會員 ↔ 1 啟用信箱唯一性，絕不降級既有 `ADMIN`/`OWNER`）。

### `club.member.relinkEmail`
- **最低角色**：`ADMIN`（`isWriteAction: true`，需 `roster.write` ＋ 2FA）
- **輸入 Payload**：`{ memberId: string, newEmail: string }`
- **說明**：會員更換 Google 登入信箱之標準原子閉環——檢查 `newEmail` 未綁定其他會員 → 自動撤銷舊信箱所有 2FA 設備憑證並將舊白名單設為 `SUSPENDED` 且解除 `externalRef` → 新信箱建立或更新白名單並綁定 `externalRef = memberId`，寫入 `CLUB_MEMBER_RELINK_EMAIL` 稽核。

### `club.member.setStatus`
- **最低角色**：`EDITOR`（`isWriteAction: true`，需 `roster.write` ＋ 2FA）
- **輸入 Payload**：`{ memberId: string, membershipStatus: 'ACTIVE' | 'INACTIVE', inactiveReason?: ClubInactiveReason, expectedLastUpdated?: string | null }`
- **說明**：單筆調整會員會籍狀態；轉為 `INACTIVE` 前先檢核非當屆幹部，轉為非正式會員後**保留歷史名冊與唯讀 Google 登入能力（不自動停權，但禁止編輯個人資料與業務資料）**。

### `club.member.confirmDues`
- **最低角色**：`EDITOR`（`isWriteAction: true`，需 `finance.write` 或 `roster.write` ＋ 2FA）
- **輸入 Payload**：`{ periodId: string, memberIds: string[], expectedLastUpdated?: string | null }`
- **說明**：**4 月／10 月會籍繳費登錄**；批次將指定 `memberIds` 加入該期 `paidPeriodIds`（若期別尚未存在自動建立 `YYYY-04` 或 `YYYY-10`），同步將狀態設為 `ACTIVE`。

### `club.member.settlePeriod`
- **最低角色**：`EDITOR`（`isWriteAction: true`，需 `roster.write` ＋ 2FA）
- **輸入 Payload**：`{ periodId: string, dryRun?: boolean, inactiveReason?: ClubInactiveReason, expectedLastUpdated?: string | null }`
- **說明**：**4 月／10 月期別會籍結算**；`dryRun: true` 回傳未繳當期會費之待轉 `INACTIVE` 名單與受影響之當屆幹部衝突警示；正式執行時若無當屆幹部衝突，批次將未續繳者轉為 `INACTIVE`（保留歷史名冊與唯讀瀏覽權限，不自動停權白名單），並標記該期 `status: 'SETTLED'` 與寫入 WAL 稽核。

---

## 4. 一般會員個人自助設定（Self-Service Profile）

### `club.profile.getSelf`
- **最低角色**：`MEMBER`（`isWriteAction: false`，需帳號 `ACTIVE`；非正式會員與非會員 `OWNER`/`ADMIN` 皆可正常讀取）
- **回傳**：`{ member: ClubMemberRecord | null, canEditSelf: boolean, currentOfficerRoles: ClubOfficerRoleCode[], effectiveScopes: ClubPermissionScope[], lastUpdated: string | null }`
- **說明**：正式會員 `canEditSelf: true`；非正式會員可唯讀查看且 `canEditSelf: false`；非會員之 `OWNER`/`ADMIN` 安全回傳 `member: null` 與完整 `effectiveScopes`。

### `club.profile.updateSelf`
- **最低角色**：`MEMBER`（`isWriteAction: true`，需帳號 `ACTIVE` 且 `membershipStatus === 'ACTIVE'`）
- **輸入 Payload**：`{ nickname?: string, nameEn?: string, allowPublicPhoto?: boolean, publicDisplayNameMode?: ClubPublicDisplayNameMode, expectedLastUpdated?: string | null }`
- **防呆**：僅接受上述自助欄位白名單；若夾帶 `nameZh` / `membershipStatus` / `memberId` 等受保護欄位一律拋出 `ERR_CLUB_FIELD_FORBIDDEN`。

---

## 5. Avatar 與多張海報大頭照管理（Media）

### `club.media.uploadPhoto`
- **最低角色**：`MEMBER`（`isWriteAction: true`，`MEMBER` 限本人；具 `roster.write` 或 `media.write` 之幹部可代指定 `targetMemberId` 上傳）
- **輸入 Payload**：`{ targetMemberId?: string, kind: 'avatar' | 'poster', label?: string, mimeType: ClubAllowedPhotoMime, dataBase64: string, setAsDefault?: boolean }`
- **防呆**：驗證魔術數字與 MIME（禁 SVG）、大小（Avatar ≤ 100KB / Poster ≤ 500KB）與上限（Poster ≤ 5 張）；圖片寫入 Drive `media/members/<memberId>/`，僅將 `ClubMemberPhotoMeta` 索引寫回 `club-members.json`。

### `club.media.updatePhotoMeta`
- **最低角色**：`MEMBER`（`isWriteAction: true`，限本人或具 `roster.write`/`media.write` 權限幹部）
- **輸入 Payload**：`{ targetMemberId?: string, photoId: string, label?: string, setAsDefault?: boolean }`
- **說明**：修改海報大頭照標籤或切換預設海報照（保證 `posterPhotos` 至多 1 張 `isDefault: true`）。

### `club.media.deletePhoto`
- **最低角色**：`MEMBER`（`isWriteAction: true`，限本人或具 `roster.write`/`media.write` 權限幹部）
- **輸入 Payload**：`{ targetMemberId?: string, kind: 'avatar' | 'poster', photoId?: string }`
- **說明**：自 `club-members.json` 移除索引並軟刪除對應 Drive 圖片檔；若刪除預設海報照則自動遞補下一張為預設。

### `club.media.getPhoto`
- **最低角色**：`GUEST`（`isWriteAction: false`，`allowGet: false`，走 `POST`；匿名請求受每小時頻率限制保護）
- **輸入 Payload**：`{ photoId: string, memberId?: string }`（未提供 `memberId` 時直接依不透明 `photoId` 查找，確保公開視圖不外洩 `TM-XXX`）
- **權限分流**：
  - 會員本人或具 `roster.write` / `media.write` 權限之幹部／管理者：一律可讀取（供個人預覽與後台產生海報）。
  - 其餘會員或 `GUEST`：僅於該會員 `membershipStatus === 'ACTIVE'` 且 `allowPublicPhoto === true` 時回傳 `{ mimeType, dataBase64, label }`，否則拋出 `ERR_CLUB_MEDIA_FORBIDDEN`。
