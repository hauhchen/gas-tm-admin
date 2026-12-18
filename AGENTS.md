# AGENTS.md — `gas-tm-admin` 演講會管理後台開發契約

本專案為基於 **`gas-core`**（`git+https://github.com/hauhchen/gas-core.git#v1.0.0`）建置的獨立下游業務應用，運行於 Google Apps Script (GAS V8) + Google Drive。

---

## 1. 模組邊界與命名規範
- **領域前綴**：`Club`（型別／常數）／`club`（函式與 Action 命名空間 `club.*`），錯誤碼統一使用 `ERR_CLUB_*` 並透過 `GasAppError` 拋出。
- **ESM 與嚴格型別**：全面採用標準 ES Module（`import` / `export`），嚴禁尾隨底線 `_`、嚴禁 `enum` 與 `namespace`、嚴禁於 `src/` 引入任何 Node 內建模組。
- **純函式紅線**：`src/utils/` 內所有模組皆為無狀態純函式，嚴禁呼叫任何 GAS I/O（`DriveApp`、`CacheService`、`PropertiesService` 等）。
- **核心分離原則**：業務層一律透過 `gas-core` 匯出之原語（`createGasApp`、`exposeGasEntrypoints`、`coreMutateSsot`、`coreReadSsot`、`coreAssertMinRole`、`baseReadJson`、`baseWriteJson`）存取資料，不直接繞過核心操作 `DriveApp`。
- **機器可讀標頭**：每個 `src/` 檔案頂部保留 `@layer`、`@responsibility`、`@sideEffects`、`@invariants` 四欄標頭，單檔建議維持 ≤ 380 行。

---

## 2. 去識別化與隱私紅線
1. 種子資料與展示範例僅保留演講會通用結構代號（`TM-XXX`、`GST-XX`、`LOC-XX`、`Pathways`、`pres`/`vpe`/`vpm`/`vppr`/`sec`/`treas`/`saa`/`ipp`），嚴禁寫入真實分會名稱、真實地名或真實人員個資。
2. `public/` 公開視圖、Markdown 議程與 HTML／社群成品一律將 `TM-XXX` / `GST-XX` 轉換為公開顯示名，嚴禁外洩內部代號或來賓 `followUp`/`contactRef`。
3. `_vault/club-guests.enc.json` 寫入前強制經 `clubValidateGuestsDoc` 掃描，攔截手機、身分證／居留證與 Email（`ERR_CLUB_PII_FORBIDDEN`）。

---

## 3. 品質閘門與部署禁令
- 每次修改程式碼後必須執行 `npm run check`（`typecheck` → `vitest run` → `gas-core-build`）。
- 除非使用者明確下令，**嚴禁執行 `npm run push` 或 `npm run deploy`**。

---

## 4. 領域規格文件
- `docs/01-data-schema.md`：SSOT 資料結構與四分法儲存落點
- `docs/02-business-rules.md`：業務防呆、隱私紅線與 `ERR_CLUB_*` 錯誤碼
- `docs/03-api-contracts.md`：15 個 `club.*` API 契約
- `docs/04-acceptance-criteria.md`：AC-CLUB-01 ～ AC-CLUB-09 驗收標準
- `docs/context/`：`FEATURE-MAP.md`、`ACTIVE-PLAN.md`、`LESSONS-LEARNED.md`
