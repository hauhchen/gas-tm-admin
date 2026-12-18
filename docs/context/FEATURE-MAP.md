# FEATURE-MAP — 演講會管理後台跨目錄對應總表

| 業務模組 (`Domain`) | 型別契約 | 程式碼實作 (`src/`) | 規格與契約 (`docs/`) | 驗收與單元測試 (`tests/unit/`) |
| :--- | :--- | :--- | :--- | :--- |
| **常數、種子與純函式工具** (`utils`) | `src/types.ts` | `src/config.ts`<br>`src/utils/club-utils.ts`<br>`src/utils/agenda-markdown.ts`<br>`src/utils/html-renderers.ts` | `01-data-schema.md`<br>`02-business-rules.md` | `club-utils.test.ts` |
| **防呆驗證與視圖投影** (`hooks`) | `src/types.ts` | `src/hooks/validators.ts`<br>`src/hooks/projections.ts`<br>`src/hooks/index.ts` | `01-data-schema.md`<br>`02-business-rules.md` | `club-actions.test.ts` |
| **字典／名冊／例會／來賓 API** (`actions`) | `src/types.ts` | `src/actions/index.ts`<br>`src/app.ts`<br>`src/index.ts` | `03-api-contracts.md`<br>`04-acceptance-criteria.md` | `club-actions.test.ts` |
| **本機離線展示與後台介面** (`demo`) | `src/types.ts` | `scripts/local-demo-server.ts`<br>`demo/index.html` | `03-api-contracts.md` | `club-actions.test.ts` |
