# ACTIVE-PLAN — 當前開發任務計畫與交接狀態看板

> **使用說明**：每次開新對話執行 `/pre-dev-check` 時讀取本檔；階段收工或切換對話前執行 `/handoff` 更新並隨 Git 提交。

---

## 1. 當前目標（Current Objective）
- **任務名稱**：Phase 2 — 例會與特別活動（Agenda 專責生成、多會自訂範本與獎項、會後加密來賓追蹤、活動照片／影片連結、海報渲染與可插拔社群 API 發佈）
- **對應規格**：
  - `docs/01-data-schema.md`（§4：`ClubMeetingConfigDoc`、`ClubMeetingsYearDoc`、`ClubGuestsYearDoc`、`ClubSocialChannelsDoc`）
  - `docs/02-business-rules.md`（§7：`agenda.write` VPE 專責＋會長代理稽核、4 態例會生命週期、防自我講評、雙層來賓隱私、活動媒體與社群 Strategy 發佈器）
  - `docs/03-api-contracts.md`（§6～§9：14 個 Phase 2 宣告式 `club.*` Action）
  - `docs/04-acceptance-criteria.md`（`AC-MEETING-01` ～ `AC-MEETING-09`）

---

## 2. 進度清單（Checklist）
- [x] Phase 1 完成並提交（`7edf0dd`）：分會敏感設定、會員名冊、4/10 月會籍確認結算、7 月幹部強制預檢交接、個人自助設定與 Drive 照片（17 Actions / 10 測試通過）
- [x] 完成 Phase 2 需求對答與規格文件撰寫（`docs/01~04`）
- [x] 完成 Phase 2 後端實作、驗收測試與提交（`beb4b58`，全倉 31 Actions / 19 測試通過且 `npm run check` 綠燈）
- [x] 完成 Phase 2 `/gas-code-review` 語意審查並修補全部 9 項（整合至 `d675b0f`）
- [x] 完成獨立租用場地清單模組（`data/club-venues.json`、`club.venue.list/upsert/setDefault`、`rentalInfo` 幹部限定隱私隔離與 `AC-VENUE-01~03`；提交於 `952481c`）
- [x] 完成財務收支、衍生餘額與彈性交接結算模組及 `/gas-code-review` 修補（`_vault/club-finance-*`、9 個 `club.finance.*` Actions、三格式交接報表、會員去識別化彙總與 `AC-FINANCE-01~05`＋回歸測試；全倉 43 Actions / 8 測試檔 30 項全綠）
- [ ] Phase 3：`admin-web/` 前端介面整合（接上 Phase 1 + Phase 2 + 場地 + 財務真實 API）

---

## 3. 待決事項與交接備註（Handoff Notes）
- 財務收支與彈性交接結算模組（含全部 5 項審查修補與回歸測試）已通過 `npm run check`（30/30 測試與 GAS 打包全綠），目前保留於工作區等待提交。
- 後端核心五大領域（分會設定與幹部／會員名冊與媒體／三層議程與活動推廣／租用場地清單／財務收支與交接結算）已全數就緒，提交後即可進入 Phase 3（`admin-web/` 前端整合）。
