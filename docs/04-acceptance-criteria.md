# 04 — 本專案功能驗收標準（Acceptance Criteria）

> **驗證原則**：每個 AC 條目須於 `tests/unit/*.test.ts`（使用 `gas-core/testing` 之 `installGasMockEnv`）具備對應自動化測試案例，並通過 `npm run check`。

---

## 基礎啟動
- **AC-BOOT-01（核心啟動）**：`Given` 乾淨 GAS 記憶體沙盒，`When` 呼叫 `GET system.health`，`Then` 回傳 `ok: true` 且 `meta.version === '1.1.0'`（已由 `tests/unit/smoke.test.ts` 覆蓋）。

## 使用者、幹部特定區塊權限與敏感設定（Phase 1）
- **AC-USER-01（7 月幹部交接前強制檢查與權限轉移）**：`Given` 現任會長預建 `2026-2027`（`status: 'UPCOMING'`）新屆幹部表，若缺少下任會長 `pres`、有新幹部未綁 Google 帳號，或下任會長尚未完成 2FA 設備綁定，`When` 呼叫 `club.officer.activateTerm`，`Then` 遭攔截回傳 `ERR_CLUB_HANDOVER_PRECHECK_FAILED` 且**現任會長與幹部權限完全不轉移**；補齊下任會長設備綁定後再交接，`Then` 舊屆轉 `ARCHIVED`、新屆轉 `CURRENT`，下任會長即時取得 `ADMIN`、新幹部取得對應 `EDITOR` 與區塊權限，舊會長／幹部自動降回 `MEMBER`。
- **AC-USER-02（幹部特定區塊隔離）**：`Given` 當屆公關副社長 `vppr`（僅有 `media.write`，無 `roster.write`），`When` 嘗試呼叫 `club.member.upsert` 修改他人正式姓名或 `club.settings.update` 修改分會名稱，`Then` 遭拒絕並回傳 `ERR_CLUB_SCOPE_FORBIDDEN` 或 `ERR_CORE_AUTHZ_FORBIDDEN`。
- **AC-USER-03（會長／管理者覆寫權限與敏感設定保護）**：`Given` 當屆會長 `pres`（`ADMIN` ＋ 2FA），`When` 呼叫 `club.settings.update` 修改分會名稱但未帶 `changeReason`，`Then` 回傳 `ERR_CLUB_CHANGE_REASON_REQUIRED`；補上 `changeReason` 後寫入成功、留下 `CLUB_SETTINGS_UPDATE` WAL 稽核日誌，且 `public/club-public-info.json` 立即更新。
- **AC-USER-04（一般會員自助設定與受保護欄位攔截）**：`Given` 當前正式會員 `MEMBER`（透過 `externalRef = TM-004` 綁定），`When` 呼叫 `club.profile.updateSelf` 修改 `nickname`、`nameEn` 與 `allowPublicPhoto`，`Then` 即時生效；若嘗試修改 `nameZh` 或 `membershipStatus`，`Then` 回傳 `ERR_CLUB_FIELD_FORBIDDEN`。
- **AC-USER-05（永久會員只增不刪）**：`Given` 名冊已存在 `TM-001`，`When` 任何寫入嘗試從 `club-members.json` 移除 `TM-001`，`Then` 遭 `hooks.onBeforeValidate` 攔截並回傳 `ERR_CLUB_MEMBER_DELETE_FORBIDDEN`。
- **AC-USER-06（4 月／10 月會籍繳費結算、非正式會員唯讀瀏覽與換綁 Email 撤設備）**：`Given` `2026-10` 期別開啟，財務登錄已繳費會員後由 `vpm` 呼叫 `club.member.settlePeriod`，`Then` 未繳名單含當屆幹部時回傳 `ERR_CLUB_ACTIVE_OFFICER_CONFLICT`；排除後正式結算，未續繳會員轉為 `INACTIVE` 且**仍可透過已綁定之 Google 帳號登入唯讀檢視（`club.profile.getSelf` 回傳 `canEditSelf: false`）**，但呼叫 `club.profile.updateSelf` 或 `club.media.uploadPhoto` 遭拒（`ERR_CORE_AUTHZ_FORBIDDEN`）；呼叫 `club.member.relinkEmail` 換綁新信箱時同步撤銷舊信箱 2FA 設備並確保 1 會員僅綁 1 啟用信箱。
- **AC-USER-07（Avatar 與多張海報照獨立儲存與張數／格式防呆）**：`Given` 正式會員上傳合法 WebP/PNG 頭像與海報照，`When` 呼叫 `club.media.uploadPhoto`，`Then` 圖片存於 Drive 獨立檔案且 `club-members.json` 僅含索引（不含 Base64）；上傳 SVG 回傳 `ERR_CLUB_UNSAFE_MEDIA_TYPE`、超過 100KB/500KB 回傳 `ERR_CLUB_MEDIA_TOO_LARGE`、海報照超過 5 張回傳 `ERR_CLUB_MEDIA_LIMIT_EXCEEDED`。
- **AC-USER-08（海報預設照遞補與刪除清理）**：`Given` 會員已上傳 2 張海報照且第 1 張為預設，`When` 刪除第 1 張，`Then` 對應 Drive 檔被軟刪除且第 2 張自動遞補為 `isDefault: true`。
- **AC-USER-09（照片隱私授權與公開脫敏）**：`Given` 會員 `allowPublicPhoto === false`，`When` 未登入 `GUEST` 或非相關人員呼叫 `club.media.getPhoto` 或讀取 `public/club-public-members.json`，`Then` 無法取得該會員照片（`ERR_CLUB_MEDIA_FORBIDDEN`）且公開視圖零 `TM-XXX` 與 Email 外洩；會員改設 `allowPublicPhoto: true` 後公開海報才可讀取。

---

## 例會議程、特別活動、會後來賓與海報社群推廣（Phase 2）
- **AC-MEETING-01（多會範本與特別例會建立）**：`Given` VPE 設定雙週三 19:00 規則與多套範本（標準、`CONTEST` 會內賽、`INDUCTION` 歡迎入會、`ANNIVERSARY` 週年慶）及自訂獎項字典，`When` 呼叫 `club.meeting.createFromTemplate`，`Then` 正確產生 `DRAFT` 例會並寫入對應年度檔 `club-meetings-YYYY.json` 與輕量索引，且 `#pre-meeting` 往前推算不佔主時間軸。
- **AC-MEETING-02（Agenda 嚴格 VPE 專責與會長緊急代理稽核）**：`Given` 合法 `DRAFT` 例會，`When` `vpm` 或 `vppr` 嘗試呼叫 `club.meeting.updateAgenda`，`Then` 遭拒回傳 `ERR_CLUB_SCOPE_FORBIDDEN`；`When` 會長（`pres`）代理編輯但未帶 `proxyReason`，`Then` 回傳 `ERR_CLUB_PROXY_REASON_REQUIRED`；補上 `proxyReason` 後修改成功並留下 `CLUB_AGENDA_PROXY_EDIT` WAL 稽核。
- **AC-MEETING-03（演講講評配對與防自我講評）**：`Given` 議程含 `sp-1`（講者 `TM-001`）與 `ev-1`（`targetAnchor: 'sp-1'`），`When` 嘗試將 `ev-1` 指派給同一人 `TM-001` 或指向不存在錨點，`Then` 遭攔截回傳 `ERR_CLUB_AGENDA_INVALID_PAIRING`。
- **AC-MEETING-04（例會狀態流轉與結案議程鎖定）**：`Given` `DRAFT` 例會不出現於公開視圖，`When` VPE 發布為 `PUBLISHED`，`Then` 自動投影至 `public/club-public-meetings.json`；`When` 轉為 `COMPLETED` 後嘗試未帶 `unlockReason` 修改議程，`Then` 回傳 `ERR_CLUB_AGENDA_LOCKED`。
- **AC-MEETING-05（多會自訂獎項與會後備註）**：`Given` 分會於 `club-meeting-config.json` 自訂獎項字典，`When` VPE 或秘書（`meetingNotes.write`）呼叫 `club.meeting.updatePostNotes` 登錄最佳講者得主（含來賓獲獎）與備註，`Then` 驗證 `awardId` 合法並成功寫入。
- **AC-MEETING-06（會後來賓雙層加密隔離）**：`Given` VPM 呼叫 `club.guest.upsert` 寫入含手機與跟進備註的來賓紀錄，`When` 檢查儲存位置與權限，`Then` 個資僅加密存於 `_vault/club-guests-YYYY.enc.json`（一般會員與公關無權讀取），例會主檔與公開視圖僅同步去識別化 `guestCount` 與 `guestPublicLabels`（零手機／Email 外洩）。
- **AC-MEETING-07（活動精選照與外部影片連結防呆）**：`Given` 公關（`media.write`）上傳精選活動照與外部 YouTube／Google Photos 連結，`Then` 照片獨立存於 `data/media/meetings/<meetingId>/`（攔截 SVG、>500KB、超過 10 張），影片連結僅接受 `https://`（非 `https://` 回傳 `ERR_CLUB_INVALID_EXTERNAL_URL`）。
- **AC-MEETING-08（一鍵渲染去識別化海報、Markdown 議程與社群文案）**：`Given` 已發布例會，`When` 呼叫 `club.promo.renderArtifacts`，`Then` 產出 Markdown 議程、A4 HTML、4:5 海報 HTML 與社群文案，僅引用 `allowPublicPhoto === true` 講者預設海報照，且零 `TM-XXX`、零 Email、零 `memberOnly` 線上連結外洩。
- **AC-MEETING-09（可插拔社群 API 發佈、預覽與防重送）**：`Given` 已於 `_vault/club-social-channels.enc.json` 設定 Webhook／LINE／FB 通道，`When` VPPR 先呼叫 `dryRun: true` 預覽再帶 `idempotencyKey` 正式呼叫 `club.promo.publishSocial`，`Then` 透過 Strategy 發佈器呼叫外部端點並寫入 `promotion.publishLogs[]`；同 `idempotencyKey` 重送絕不重複呼叫外部社群 API。
- **AC-VENUE-01（獨立場地清單、全幹部可維護與預設場地專責切換）**：`Given` 任一當屆幹部（如 SAA 或 VPPR）呼叫 `club.venue.upsert` 新增租用場地（含 `rentalInfo` 窗口與租金），`When` 其嘗試呼叫 `club.venue.setDefault` 切換常駐場地，`Then` 新增成功並自動配置 `LOC-XX`，但 `setDefault` 遭 `ERR_CLUB_SCOPE_FORBIDDEN` 攔截；改由 VPE 或會長呼叫 `club.venue.setDefault` 成功並立即同步至 `public/club-public-info.json` 之 `defaultVenue`。
- **AC-VENUE-02（租借內部資訊與線上連結隱私隔離）**：`Given` 場地含 `rentalInfo`（聯絡電話、租金、訂場連結）與 `onlineUrlMemberOnly: true` 之 Zoom 連結，`When` 一般 `MEMBER` 呼叫 `club.venue.list`、或外部讀取 `public/club-public-info.json`、`public/club-public-meetings.json` 與 `club.promo.renderArtifacts`，`Then` 皆嚴格剝離 `rentalInfo`（零聯絡電話與租金外洩），公開視圖亦不洩漏 `memberOnly` 線上連結；唯有幹部（`EDITOR` 以上）可見完整 `rentalInfo`。
- **AC-VENUE-03（例會切換備用場地與停用保留歷史防呆）**：`Given` 已建立常駐場地 `LOC-01` 與備用場地 `LOC-02`，`When` 嘗試直接將 `defaultVenueId` (`LOC-01`) 改為 `ARCHIVED`，`Then` 遭攔截拒絕；將例會切換至 `LOC-02` 後再停用 `LOC-02`，`club.venue.list` 預設選單隱藏 `LOC-02`，但該歷史例會透過 `club.meeting.get` 與海報渲染仍能完整顯示 `LOC-02` 名稱、地址與地圖連結。
- **AC-FINANCE-01（財務長專責、他幹部唯讀與會長代理稽核）**：`Given` 當屆財務長 `treas`、會長 `pres` 與非財務幹部 `vpe`，`When` `vpe` 呼叫 `club.finance.entry.upsert`，`Then` 遭 `ERR_CLUB_SCOPE_FORBIDDEN` 攔截；`pres` 未帶 `proxyReason` 遭 `ERR_CLUB_PROXY_REASON_REQUIRED` 攔截，補帶 `proxyReason` 成功並寫入 `CLUB_FINANCE_PROXY_EDIT` WAL 稽核；`vpe` 呼叫 `club.finance.ledger.get` 可唯讀監督。
- **AC-FINANCE-02（衍生餘額、帳戶互轉與作廢不刪除）**：`Given` 期初現金 `5,000`、銀行 `20,000`，`When` 財務長記帳收入會費 `12,000`（入現金）、支出場地費 `2,400`（出現金）、內部互轉 `10,000`（現金轉銀行），再將一筆誤記支出 `1,000` 呼叫 `club.finance.entry.void` 作廢，`Then` 總收入 `12,000`、總支出 `2,400`（互轉不虛增收支、作廢不計入），現金餘額 `4,600`、銀行餘額 `30,000`、總餘額 `34,600`，且作廢紀錄完整保留原因。
- **AC-FINANCE-03（細項備註、多維度 Tag 統計與交接三格式報表）**：`Given` 多筆附帶 `note`、`tags`（如 `#場地費`、`#會內賽`、`#2026-OCT`）與收據連結的分錄，`When` 呼叫 `club.finance.report.generate`，`Then` 正確產出按分類、按 Tag、按月、按帳戶統計，並輸出 Markdown、含三方簽核欄之 A4 HTML（跳脫 XSS）與防公式注入之 CSV（`=SUM(...)` 類字串自動加前綴跳脫）。
- **AC-FINANCE-04（彈性交接結算、鎖帳與自動結轉下屆期初）**：`Given` 原會長或財務長於提早交接日（如 `2027-06-20`）呼叫 `club.finance.term.close` 並指定 `nextTermId: '2027-2028'`，`When` 結算完成後嘗試修改 `2026-2027` 帳目，`Then` 原屆狀態變 `CLOSED` 且未帶 `unlockReason` 遭 `ERR_CLUB_FINANCE_TERM_CLOSED` 攔截；同時 `2027-2028` 自動建立且各帳戶 `openingBalances` 與上屆期末餘額分毫不差，WAL 寫入 `CLUB_FINANCE_TERM_CLOSE`。
- **AC-FINANCE-05（會員去識別化彙總隔離與零公開外洩）**：`Given` 帳本含會員繳費備註（含 `TM-003`、收據號與銀行末五碼 `accountHint`），`When` 一般 `MEMBER` 呼叫 `club.finance.ledger.get` 與 `club.finance.summary.get`，`Then` `ledger.get` 遭 `ERR_CORE_AUTHZ_FORBIDDEN` 攔截，`summary.get` 與 `member/club-member-finance-summary.json` 僅回傳去識別化總收支、餘額與分類／Tag 統計（零 `TM-003`、零 `note`、零 `accountHint`），且 `public/` 絕不存在任何財務檔案。
- **AC-ASSET-01（SAA 主責管理與他幹部異動強制記錄）**：`Given` 當屆 `saa` 與非 SAA 幹部 `vpe`，`When` `saa` 新增分會自有投影機（自動配號 `AST-001`）且 `vpe` 修改設備現況或新增會員借用筆電（`AST-002`），`Then` 兩者皆寫入成功，且 `vpe` 的異動自動於 WAL 寫入 `CLUB_ASSET_NON_SAA_CHANGE`（註記操作者、職稱與異動項目），`saa` 本人操作則不觸發非 SAA 警告稽核。
- **AC-ASSET-02（所有權驗證、批次保管移交與歸還／報廢分權）**：`Given` 自有計時燈 `AST-001` 與會員出借筆電 `AST-002`，`When` 交接時呼叫 `club.asset.transferCustody` 批次移交 `['AST-001', 'AST-002']` 給新保管人，再測試 `vpe` 嘗試報廢 `AST-001`，`Then` 批次移交於單次交易完成並記錄 `custodyHistory[]` 與 `CLUB_ASSET_CUSTODY_TRANSFER`；`vpe` 報廢遭 `ERR_CLUB_SCOPE_FORBIDDEN` 攔截，改由 `saa` 報廢自有設備或歸還借用筆電皆成功且保留歷史紀錄。
- **AC-ASSET-03（會員唯讀查閱與敏感欄位遮蔽）**：`Given` 設備含 `serialNo`、`ownerContactNote` 與移交紀錄，`When` 一般 `MEMBER` 呼叫 `club.asset.list`，`Then` 可檢視所有設備名稱、自有／借用狀態、保管人與例會攜帶標記，但自動剝離 `serialNo`、`ownerContactNote`、`createdBy`/`updatedBy` 與 `recordedBy`，且 `public/` 絕無任何資產檔。
- **AC-ASSET-04（交接盤點三格式報表與非正式會員點交提醒）**：`Given` 已有自有設備、會員借用筆電（其出借會員已轉 `INACTIVE`）與例會必帶裝備，`When` 呼叫 `club.asset.report.generate`，`Then` 輸出正確分區統計、`packingList`、`inactiveMemberAlerts` 提醒，以及防 XSS 之 A4 簽核點交 HTML、Markdown 與防公式注入 CSV。
