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
