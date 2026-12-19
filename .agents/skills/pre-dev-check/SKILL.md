---
name: pre-dev-check
description: 開始新功能開發、模組重構或架構調整前的規劃閘門（亦支援 /pre-dev-check）。僅做架構、分層、設計模式與測試規劃核對，不直接修改程式碼；核對通過後再進入 gas-ssot-builder 實作階段。
---

# 開發前架構與契約核對（pre-dev-check）

## 執行步驟
1. 確認已掌握根目錄 `AGENTS.md`，並讀取 `docs/context/ACTIVE-PLAN.md` 與 `docs/context/FEATURE-MAP.md` 掌握當前進度與模組落點。
2. 依本次任務僅按需載入 1～2 份直接相關的業務規格（`docs/01-data-schema.md` ～ `docs/04-acceptance-criteria.md`），不盲目全量讀取。
3. 針對即將執行的修改，逐項核對並向使用者簡要確認：
   - **核心分離與命名空間**：確認不重複造輪子（帳號／RBAC／2FA／稽核委派 `gas-core`），自訂 Action 不佔用 `gas-core` 11 個保留命名空間；純邏輯抽離至無 GAS I/O 副作用之 `src/utils/`；GAS 執行期層不引入 Node 內建模組與 `async`。
   - **設計模式對齊**：確認透過 `CoreActionDefinition` 宣告式權限、`coreMutateSsot`（Template Method）與強型別 `CoreLifecycleHooks`（`onBeforeValidate` / `onAfterWrite` / `onAlert`）實作。
   - **AI-First 命名與模組標頭**：確認 `kebab-case` 檔名、領域前綴與標準動詞（禁用模糊動詞）、數值單位後綴、使用 `GasAppError`、檔案頂部具 4 欄契約標頭（`@layer`、`@responsibility`、`@sideEffects`、`@invariants`）。
   - **測試規劃**：列出要補齊的 Vitest 測試案例（統一使用 `gas-core/testing` 的 `installGasMockEnv`）。
4. **完成判定**：向使用者呈現上述核對結論並取得確認前，不直接寫入或修改 `src/` 程式碼。
