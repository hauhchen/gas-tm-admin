# ACTIVE-PLAN — 當前開發任務計畫與交接狀態看板

> **使用說明**：每次開新對話執行 `/pre-dev-check` 時讀取本檔；階段收工或切換對話前執行 `/handoff` 更新並隨 Git 提交。

---

## 1. 當前目標（Current Objective）
- **任務名稱**：Phase 1 — 使用者（會員名冊）、幹部任期特定區塊權限、分會敏感設定與 Avatar／多張海報大頭照管理
- **對應規格**：
  - `docs/01-data-schema.md`（`ClubSettingsDoc`、`ClubMembersDoc`、`ClubOfficersDoc`、`media/members/<memberId>/`）
  - `docs/02-business-rules.md`（幹部區塊權限矩陣、`ACTIVE → INACTIVE` 自動停權、自助白名單、圖片安全上限）
  - `docs/03-api-contracts.md`（17 個 `club.*` 宣告式 Action 契約，含 4/10 月會籍確認結算、換綁 Email 與 7 月幹部強制預檢交接）
  - `docs/04-acceptance-criteria.md`（`AC-USER-01` ～ `AC-USER-09`）
- **已完成實作檔案**：
  - `src/types.ts`、`src/config.ts`
  - `src/utils/rbac-utils.ts`、`src/utils/member-utils.ts`、`src/utils/media-utils.ts`
  - `src/hooks/validators.ts`、`src/hooks/projections.ts`、`src/hooks/index.ts`
  - `src/actions/{helpers,settings-officers,members,periods,profile,media,index}.ts`、`src/app.ts`
  - `tests/unit/{rbac-and-settings,members-and-profile,media}.test.ts`

---

## 2. 進度清單（Checklist）
- [x] 升級 `gas-core` 至 `v1.1.0`（含 `gas-core/testing`）與空白骨架初始化
- [x] 同步 `.agents/`（6 支下游專用 Skills ＋ 部署攔截 Hook）
- [x] 完成 Phase 1 規格對答並撰寫 `docs/01~04`（使用者、幹部區塊權限、敏感設定、海報照片）
- [x] 完成 Phase 1 後端（17 個 `club.*` Actions ＋ `clubHooks`）與 Vitest 驗收測試（`AC-USER-01` ～ `AC-USER-09`）並通過 `npm run check`
- [ ] 規劃後續 Phase 2（例會議程／海報產生器／`admin-web/` 前端介面整合）

---

## 3. 待決事項與交接備註（Handoff Notes）
- Phase 1（分會敏感設定、會員名冊與 4/10 月會籍確認結算、7 月幹部任期與特定區塊權限、個人自助設定與 Avatar／海報照片）已完成實作與驗收測試；待使用者確認合併／提交後，即可規劃 Phase 2（例會議程／海報產生器／`admin-web/` 前端介面整合）。
