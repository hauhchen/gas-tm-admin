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

---

## 6. Phase 2 — 例會設定與多會範本（Meeting Config）

### `club.meetingConfig.get`
- **最低角色**：`MEMBER`（`isWriteAction: false`）
- **回傳**：`{ config: ClubMeetingConfigDoc, lastUpdated: string | null }`（含週期規則、場地、議程範本、自訂獎項字典）

### `club.meetingConfig.update`
- **最低角色**：`EDITOR`（`isWriteAction: true`，需 `agenda.write` ＋ 2FA）
- **輸入 Payload**：`{ patch: Partial<ClubMeetingConfigDoc>, proxyReason?: string, expectedLastUpdated?: string | null }`
- **防呆**：非 VPE 緊急代理必填 `proxyReason`；驗證範本區塊時間與獎項代碼唯一性。

---

## 7. Phase 2 — 例會、議程與會後紀錄（Meetings）

### `club.meeting.list`
- **最低角色**：`MEMBER`（`isWriteAction: false`）
- **輸入 Payload**：`{ year?: number, status?: ClubMeetingStatus, meetingType?: ClubMeetingType }`
- **說明**：讀取 `club-meetings-index.json`；一般會員僅回傳 `PUBLISHED`/`COMPLETED`，幹部可看全部狀態。

### `club.meeting.get`
- **最低角色**：`MEMBER`（`isWriteAction: false`）
- **輸入 Payload**：`{ meetingId: string }`
- **回傳**：`{ meeting: ClubMeetingRecord, computedTimeline: Array<ClubAgendaItemRecord & { startTime: string; endTime: string; displayAssignee: string }>, lastUpdated: string | null }`（`DRAFT` 場次限幹部存取）。

### `club.meeting.createFromTemplate`
- **最低角色**：`EDITOR`（`isWriteAction: true`，需 `agenda.write` ＋ 2FA）
- **輸入 Payload**：`{ templateId?: string, meetingType?: ClubMeetingType, date: string, startTime?: string, meetingNo?: string, theme: string, specialTags?: string[], venueId?: string, proxyReason?: string }`
- **說明**：依分會範本建立新例會（預設 `DRAFT`）並寫入對應年度檔 `club-meetings-YYYY.json` 與索引檔。

### `club.meeting.updateAgenda`
- **最低角色**：`EDITOR`（`isWriteAction: true`，需 `agenda.write` ＋ 2FA）
- **輸入 Payload**：`{ meetingId: string, patch: { theme?, 'theme--en'?, date?, startTime?, venueId?, wordOfTheDay?, specialTags?, agendaItems? }, proxyReason?: string, unlockReason?: string, expectedLastUpdated?: string | null }`
- **防呆**：僅 VPE 專責（會長／OWNER 代理必填 `proxyReason`）；若例會為 `COMPLETED` 須帶 `unlockReason`；驗證 `sp-N`/`ev-N` 防自我講評與在籍身分。

### `club.meeting.setStatus`
- **最低角色**：`EDITOR`（`isWriteAction: true`，需 `agenda.write` ＋ 2FA）
- **輸入 Payload**：`{ meetingId: string, status: ClubMeetingStatus, reason?: string, proxyReason?: string, expectedLastUpdated?: string | null }`
- **說明**：切換 `DRAFT`/`PUBLISHED`/`COMPLETED`/`CANCELLED` 並重建公開與會員視圖投影。

### `club.meeting.updatePostNotes`
- **最低角色**：`EDITOR`（`isWriteAction: true`，需 `meetingNotes.write` 或 `agenda.write` ＋ 2FA）
- **輸入 Payload**：`{ meetingId: string, awards?: ClubAwardWinnerRecord[], notes?: string, guestCount?: number, guestPublicLabels?: string[], expectedLastUpdated?: string | null }`
- **說明**：登錄會後最佳講者等自訂獎項得主、會後備註與去識別化來賓摘要（驗證 `awardId` 存在於分會自訂獎項字典）。

---

## 8. Phase 2 — 會後來賓加密追蹤（Encrypted Guests）

### `club.guest.list`
- **最低角色**：`EDITOR`（`isWriteAction: false`，需 `guests.write` 或 `agenda.write` ＋ 2FA）
- **輸入 Payload**：`{ year: number, meetingId?: string, followUpStatus?: string }`
- **說明**：讀取 `_vault/club-guests-YYYY.enc.json`（僅 VPM / VPE / 會長 / OWNER 可讀）。

### `club.guest.upsert`
- **最低角色**：`EDITOR`（`isWriteAction: true`，需 `guests.write` 或 `agenda.write` ＋ 2FA）
- **輸入 Payload**：`{ year: number, guest: Partial<ClubGuestVisitRecord> & { meetingId: string; publicLabel: string } }`
- **說明**：寫入加密區 `_vault/club-guests-YYYY.enc.json`（完整保護聯絡方式與跟進備註），並自動將該場例會之去識別化 `guestCount` 與 `guestPublicLabels` 同步回例會主檔。

---

## 9. Phase 2 — 活動照片／影片連結與海報／社群發佈（Promotion）

### `club.promo.uploadMeetingPhoto`
- **最低角色**：`EDITOR`（`isWriteAction: true`，需 `media.write` 或 `agenda.write` ＋ 2FA）
- **輸入 Payload**：`{ meetingId: string, label?: string, mimeType: ClubAllowedPhotoMime, dataBase64: string, setAsDefault?: boolean }`
- **防呆**：魔術數字檢核（WebP/JPEG/PNG，禁 SVG）、≤ 500KB、單場上限 10 張，存於 `data/media/meetings/<meetingId>/`。

### `club.promo.updateMediaLinks`
- **最低角色**：`EDITOR`（`isWriteAction: true`，需 `media.write` 或 `agenda.write` ＋ 2FA）
- **輸入 Payload**：`{ meetingId: string, externalLinks: ClubMeetingExternalLink[] }`
- **防呆**：驗證所有外部相簿與影片連結皆為 `https://`（不透過 GAS 上傳影片大檔）。

### `club.promo.renderArtifacts`
- **最低角色**：`MEMBER`（`isWriteAction: false`；`DRAFT` 場次限幹部預覽）
- **輸入 Payload**：`{ meetingId: string, lang?: 'zh-TW' | 'en' }`
- **回傳**：`{ agendaMarkdown: string, agendaHtml: string, posterHtml: string, socialCopyText: string, speakerPhotoIds: string[] }`（全程去識別化，僅引用 `allowPublicPhoto === true` 講者海報照，且不外洩 `memberOnly` 線上連結）。

### `club.promo.publishSocial`
- **最低角色**：`EDITOR`（`isWriteAction: true`，需 `media.write` ＋ 2FA；正式發佈必帶 `idempotencyKey`）
- **輸入 Payload**：`{ meetingId: string, channelType: 'line' | 'facebook' | 'webhook', channelId: string, text: string, imagePhotoId?: string, dryRun?: boolean }`
- **說明**：`dryRun: true` 回傳發送預覽負載；正式發佈由可插拔 Strategy 發佈器呼叫外部社群 API，記錄結果於 `promotion.publishLogs[]` 與 WAL 稽核。

---

## 10. Phase 2+ — 租用場地清單管理（Venues，`data/club-venues.json`）

### `club.venue.list`
- **最低角色**：`MEMBER`（`isWriteAction: false`）
- **輸入 Payload**：`{ status?: 'ACTIVE' | 'BACKUP' | 'ARCHIVED', includeArchived?: boolean }`
- **回傳**：`{ venues: ClubVenueRecord[], defaultVenueId: string | null, total: number, lastUpdated: string | null }`
- **隱私守衛**：一般 `MEMBER` 查詢時自動剝離 `rentalInfo` 與 `createdBy`/`updatedBy`；幹部（`EDITOR` 以上）可檢視完整租借窗口與備註。

### `club.venue.upsert`
- **最低角色**：`EDITOR`（`isWriteAction: true` ＋ 2FA；所有當屆幹部皆可維護）
- **輸入 Payload**：`{ venue: Partial<ClubVenueRecord> & { name: string }, expectedLastUpdated?: string | null }`
- **防呆**：自動生成 `LOC-01` 流水號（或驗證自訂 `venueId` 字元集）；驗證 `mapUrl` / `onlineMeetingUrl` / `rentalInfo.bookingUrl` 為 `https://`；禁止直接停用（`ARCHIVED`）現任 `defaultVenueId`；寫入成功自動重建 `public/club-public-info.json` 與 `public/club-public-meetings.json`。

### `club.venue.setDefault`
- **最低角色**：`EDITOR`（`isWriteAction: true`，需 `agenda.write` ＋ 2FA；限 VPE／會長／OWNER）
- **輸入 Payload**：`{ venueId: string, expectedLastUpdated?: string | null }`
- **防呆**：目標場地須存在且狀態不得為 `ARCHIVED`；切換後自動更新公開投影之常駐場地。

---

## 11. 財務收支、餘額統計與彈性交接結算（Finance，`_vault/club-finance-*`）

### `club.finance.config.get`
- **最低角色**：`EDITOR`（`isWriteAction: false`）
- **回傳**：`{ config: ClubFinanceConfigDoc, lastUpdated: string | null }`

### `club.finance.config.update`
- **最低角色**：`EDITOR`（`isWriteAction: true`，需 `finance.write` ＋ 2FA）
- **輸入 Payload**：`{ patch: Partial<ClubFinanceConfigDoc>, proxyReason?: string, expectedLastUpdated?: string | null }`
- **防呆**：非財務長（會長／OWNER）代理必填 `proxyReason`；維護資金帳戶、分類字典、常用 Tag 與會員彙總開關。

### `club.finance.term.list`
- **最低角色**：`EDITOR`（`isWriteAction: false`）
- **回傳**：`{ terms: ClubFinanceTermIndexEntry[], total: number }`（列出所有已開立任期帳本之狀態、起始日、結算日與結餘摘要）

### `club.finance.ledger.get`
- **最低角色**：`EDITOR`（`isWriteAction: false`）
- **輸入 Payload**：`{ termId: string, type?: 'INCOME' | 'EXPENSE' | 'TRANSFER', accountId?: string, categoryId?: string, tag?: string, includeVoided?: boolean }`
- **回傳**：`{ ledger: ClubFinanceLedgerDoc, entries: ClubFinanceEntryRecord[], summary: ClubFinanceSummaryView, lastUpdated: string | null }`

### `club.finance.summary.get`
- **最低角色**：`MEMBER`（`isWriteAction: false`）
- **輸入 Payload**：`{ termId?: string }`
- **說明**：一般會員查閱去識別化財務彙總（需 `config.memberSummaryVisible === true`，否則僅幹部可查）；嚴格不回傳逐筆明細、`note`、`accountHint` 或 `TM-XXX`。

### `club.finance.entry.upsert`
- **最低角色**：`EDITOR`（`isWriteAction: true`，需 `finance.write` ＋ 2FA；支援 `idempotencyKey` 防重送重複入帳）
- **輸入 Payload**：`{ termId: string, startDate?: string, openingBalances?: Record<string, number>, entry: Partial<ClubFinanceEntryRecord> & { date: string; type: 'INCOME' | 'EXPENSE' | 'TRANSFER'; amount: number; accountId: string; title: string }, proxyReason?: string, unlockReason?: string, expectedLastUpdated?: string | null }`
- **防呆**：金額必為正整數、`TRANSFER` 須帶不同 `toAccountId`、`receiptUrl` 限 `https://`；`CLOSED` 帳本未帶 `unlockReason` 拋 `ERR_CLUB_FINANCE_TERM_CLOSED`；成功寫入後重建會員財務彙總投影與任期索引。

### `club.finance.entry.void`
- **最低角色**：`EDITOR`（`isWriteAction: true`，需 `finance.write` ＋ 2FA）
- **輸入 Payload**：`{ termId: string, entryId: string, voidReason: string, proxyReason?: string, unlockReason?: string, expectedLastUpdated?: string | null }`
- **防呆**：禁止硬刪除，作廢必填 `voidReason`（3～200 字），作廢分錄立即自衍生餘額排除並保留於明細稽核軌跡。

### `club.finance.report.generate`
- **最低角色**：`EDITOR`（`isWriteAction: false`）
- **輸入 Payload**：`{ termId: string, fromDate?: string, toDate?: string, tag?: string, categoryId?: string, accountId?: string, outgoingTreasurerName?: string, incomingTreasurerName?: string, presidentName?: string }`
- **回傳**：`{ summary: ClubFinanceSummaryView, markdown: string, handoverHtml: string, csv: string }`（含分類統計、Tag 統計、月統計、各帳戶餘額對帳與交接三方簽核欄；CSV 防公式注入）。

### `club.finance.term.close`
- **最低角色**：`EDITOR`（`isWriteAction: true` ＋ 2FA；限當屆財務長 `treas`、當屆會長 `pres` 或系統 `OWNER`）
- **輸入 Payload**：`{ termId: string, settlementDate: string, nextTermId?: string, nextStartDate?: string, handoverNote?: string, incomingTreasurerName?: string, expectedLastUpdated?: string | null }`
- **說明**：彈性交接結算：鎖定 `termId` 帳本（`CLOSED`）並封存 `closingSnapshot`；若提供 `nextTermId`，自動將本屆各帳戶期末餘額 1 元不差結轉為下屆 `openingBalances`，並寫入 `CLUB_FINANCE_TERM_CLOSE` WAL 稽核。

---

## 12. 資產與借用設備清冊（Assets，`data/club-assets.json`）

### `club.asset.list`
- **最低角色**：`MEMBER`（`isWriteAction: false`）
- **輸入 Payload**：`{ ownershipType?: ClubAssetOwnershipType, status?: ClubAssetStatus, category?: ClubAssetCategory, custodianMemberId?: string, bringToRegularMeeting?: boolean, includeClosed?: boolean }`
- **隱私守衛**：全體會員可唯讀查閱設備清單與目前保管狀態；一般 `MEMBER` 自動剝離 `serialNo`、`ownerContactNote`、`createdBy`/`updatedBy` 與移交 `recordedBy`。

### `club.asset.upsert`
- **最低角色**：`EDITOR`（`isWriteAction: true` ＋ 2FA）
- **輸入 Payload**：`{ asset: Partial<ClubAssetRecord> & { name: string }, changeNote?: string, expectedLastUpdated?: string | null }`
- **防呆**：自動配置 `AST-001` 流水號；檢核所有權欄位、`purchaseAmount` 正整數與 `photoUrl` 為 `https://`；非當屆 `saa` 變更必寫入 `CLUB_ASSET_NON_SAA_CHANGE` WAL 稽核。

### `club.asset.transferCustody`
- **最低角色**：`EDITOR`（`isWriteAction: true` ＋ 2FA）
- **輸入 Payload**：`{ assetIds: string[], toCustodianMemberId?: string, toCustodianLabel?: string, storageLocation?: string, transferDate?: string, note?: string, expectedLastUpdated?: string | null }`
- **說明**：支援單件或批次（交接整批公物）移交保管人，單次 `coreMutateSsot` 寫入並更新 `custodyHistory[]` 與 `CLUB_ASSET_CUSTODY_TRANSFER` 稽核；非 `saa` 操作同步留存 `CLUB_ASSET_NON_SAA_CHANGE`。

### `club.asset.returnOrRetire`
- **最低角色**：`EDITOR`（`isWriteAction: true` ＋ 2FA；`RETIRED` 限 `saa`/`treas`/`pres`/`OWNER`）
- **輸入 Payload**：`{ assetId: string, action: 'RETURN' | 'RETIRE', date?: string, reason: string, expectedLastUpdated?: string | null }`
- **防呆**：借用物歸還標記 `RETURNED`、公產報廢標記 `RETIRED`（禁止硬刪除）；強制必填 `reason`（3～200 字）。

### `club.asset.report.generate`
- **最低角色**：`EDITOR`（`isWriteAction: false`）
- **輸入 Payload**：`{ outgoingCustodianName?: string, incomingSaaName?: string, presidentName?: string }`
- **回傳**：`{ summary: ClubAssetSummaryView, packingList: ClubAssetRecord[], markdown: string, handoverHtml: string, csv: string }`（分區列示「分會自有」與「個人／外部借用」、例會攜帶清單、`INACTIVE` 會員未點交提醒與三方簽核欄）。
