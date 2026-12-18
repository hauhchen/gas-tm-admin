# 02 — 演講會商業規則、隱私紅線與錯誤碼（Business Rules）

## 1. 核心業務防呆規則（由 `src/hooks/validators.ts` 透過 `clubHooks.onBeforeValidate` 強制把關）
1. **永久會員編號只增不刪**：`club-roster.json` 中既有的 `TM-XXX` 永久索引不可被刪除，違反時拋出 `ERR_CLUB_MEMBER_DELETE_FORBIDDEN`。
2. **幹部職位白名單**：幹部職稱 Key 必須屬於 8 主職（`pres`、`vpe`、`vpm`、`vppr`、`sec`、`treas`、`saa`、`ipp`），支援 `#assistant` 副手與 `#stepped-down` 卸任標記；不合法職位拋出 `ERR_CLUB_INVALID_OFFICER_ROLE`。
3. **在籍會員排班防呆**：排入例會全域會議角色（`roles`：`tm`/`ttm`/`tte`/`ge`/`ti`/`ah`/`ga`）與議程區塊正式角色（`leadIds`、`evaluatorId`、`evaluatorIds`）的會員編號，必須存在於當期在籍名單且具備 `#active` 標籤，違反時拋出 `ERR_CLUB_MEMBER_INACTIVE`。
4. **備稿演講專案與錨點防呆**：
   - 含 `#speech` 標籤之區塊必須填寫有效 `pathway` 與 `level`（`#sharing` 主題分享可自訂燈號免填 Pathways），違反拋出 `ERR_CLUB_INVALID_SPEECH_PROJECT`。
   - 同一場例會 `sp-N` 演講錨點不可重複（`ERR_CLUB_DUPLICATE_ANCHOR`）。
   - `ev-N` 個人講評引用的 `targetAnchor` 必須存在對應演講（`ERR_CLUB_INVALID_EVAL_TARGET`），且**講者不可擔任自己的個人講評員**（`ERR_CLUB_SELF_EVAL_FORBIDDEN`）。
5. **常駐場地自動帶入**：例會未填 `venueId` 時，自動關聯 `club-dicts.json` 中帶有 `#active` 標籤的常駐場地。
6. **例會狀態流轉**：支援 `draft` → `published` → `completed`（僅 `published` 與 `completed` 場次會投影至 `public/` 公開視圖）。

## 2. 隱私隔離紅線
1. **內部編號嚴禁外洩**：`public/` 公開視圖、自動生成的 `agendaMarkdown` 與 HTML／社群成品一律將 `TM-XXX` / `GST-XX` 轉換為公開顯示名稱，嚴禁出現 `TM-` 或 `GST-` 內部代碼。
2. **來賓個資最小化**：`_vault/club-guests.enc.json` 寫入前強制掃描文字欄位，若偵測到手機號碼（`09xxxxxxxx`）、身分證／居留證字號或 Email 地址，立即拒絕並拋出 `ERR_CLUB_PII_FORBIDDEN`。
3. **追蹤備註不對外**：產生公開得獎名單或議程時，僅允許讀取來賓的 `publicName`，嚴禁讀取 `followUp`、`contactRef` 或 `source`。

## 3. 自訂錯誤碼（`CLUB_ERRORS`）
- `ERR_CLUB_INVALID_PAYLOAD`：必要業務欄位缺失或格式不符
- `ERR_CLUB_NOT_FOUND`：找不到指定的例會、會員或字典項目
- `ERR_CLUB_MEMBER_DELETE_FORBIDDEN`：嘗試刪除既有的永久會員編號
- `ERR_CLUB_INVALID_OFFICER_ROLE`：不合法的幹部主職代號
- `ERR_CLUB_MEMBER_INACTIVE`：嘗試將非 `#active` 在籍會員排入正式例會角色
- `ERR_CLUB_INVALID_SPEECH_PROJECT`：`#speech` 區塊缺少或引用無效的 Pathways 路徑／關卡
- `ERR_CLUB_DUPLICATE_ANCHOR`：同一場例會重複定義演講錨點（如兩個 `sp-1`）
- `ERR_CLUB_INVALID_EVAL_TARGET`：講評區塊引用的演講錨點不存在
- `ERR_CLUB_SELF_EVAL_FORBIDDEN`：講者同時被排為自己的個人講評員
- `ERR_CLUB_PII_FORBIDDEN`：來賓紀錄包含禁止儲存之手機、身分證或 Email 個資
