# AGENTS.md — `gas-tm-admin` 開發契約（空白骨架）

本專案為基於 **`gas-core`**（`git+https://github.com/hauhchen/gas-core.git#v1.1.0`）建置的獨立下游應用，運行於 Google Apps Script (GAS V8) + Google Drive。

> [!NOTE]
> 舊版完整實作（含舊 `src/`、`demo/`、`docs/`、`tests/`）已完整封存於本機備份分支 **`backup/legacy-v1`**；目前 `main` 已清理為乾淨空白骨架以重新建構。

---

## 1. 核心邊界與開發規範
- **標準 ESM 與嚴格型別**：全面使用 `import` / `export`，禁用 `enum`、`namespace` 與 GAS 執行期 `async`／Node 內建模組。
- **核心分離原則**：帳號、RBAC 權限（`auth.*`、`authz.*`、`externalRef`）、2FA、WAL 稽核與四分法儲存一律委派 `gas-core`，業務層僅實作自身領域模型、Action 與 `CoreLifecycleHooks`。
- **測試夾具**：測試環境一律使用 `gas-core/testing`（`installGasMockEnv`），不再自行複製維護 Mock。
- **機器可讀標頭**：每個 `src/` 檔案頂部保留 `@layer`、`@responsibility`、`@sideEffects`、`@invariants` 四欄標頭。

## 2. 標準作業、Skills 與部署禁令
- **開發前**：執行 `/pre-dev-check`（核對 `docs/01~04` 與 `docs/context/ACTIVE-PLAN.md`）。
- **實作與審查**：依 `gas-ssot-builder` 實作 → 每次修改必跑 `npm run check`（`typecheck` → `vitest run` → `gas-core-build`）→ 提交前執行 `/gas-code-review` → 收工執行 `/handoff`。
- **可用 Skills（`.agents/skills/`）**：`pre-dev-check`、`gas-ssot-builder`、`gas-code-review`、`gas-ops-debugger`、`gas-upstream-sync`、`handoff`（來源版本記錄於 `.agents/.gas-core-sync.json`）。
- **部署禁令（軟規則 ＋ `.agents/hooks.json` 系統攔截）**：除非使用者明確下令，**嚴禁執行 `npm run push`、`npm run deploy`、`clasp push` 或 `clasp deploy`**。

## 3. 領域規格與工作記憶文件
- `docs/01-data-schema.md`：SSOT 資料結構與四分法儲存落點
- `docs/02-business-rules.md`：商業規則、隱私紅線與自訂錯誤碼
- `docs/03-api-contracts.md`：自訂業務 Action 契約
- `docs/04-acceptance-criteria.md`：Given-When-Then 驗收標準
- `docs/context/`：`ACTIVE-PLAN.md`、`FEATURE-MAP.md`、`LESSONS-LEARNED.md`
