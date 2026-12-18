# ACTIVE-PLAN — 演講會管理後台開發進度看板

## 1. 當前目標
- **任務名稱**：將演講會管理後台獨立為現代化 ESM 專案（對接 `gas-core#v1.0.0`）
- **對應規格**：`docs/01-data-schema.md` ～ `docs/04-acceptance-criteria.md`

## 2. 進度清單
- [x] 建立獨立 `gas-tm-admin` ESM 專案骨架並鎖定 `gas-core#v1.0.0`
- [x] 遷移並重構 `src/types.ts`、`src/config.ts`、`src/utils/` 純函式與渲染器
- [x] 重構 `src/hooks/` 強型別 `CoreLifecycleHooks`（防呆驗證與自動脫敏投影）
- [x] 重構 `src/actions/` 15 個宣告式 `club.*` Actions 與 `src/app.ts` / `src/index.ts`
- [x] 遷移 `demo/index.html` 與 ESM 版 `scripts/local-demo-server.ts`
- [x] 遷移 Vitest 測試（`tests/unit/club-utils.test.ts`、`club-actions.test.ts`）並通過 `npm run check`
