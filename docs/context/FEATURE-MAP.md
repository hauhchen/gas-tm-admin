# FEATURE-MAP — 業務模組與跨目錄對應總表（Context-as-Code）

> **AI 檢索指令**：修改或新增任何業務功能前，先查本表定位該模組在各目錄中的對應檔案，確保型別、程式碼、規格與測試同步更新。

| 業務模組 (`Domain`) | 型別契約 (`src/types.ts`) | 程式碼實作 (`src/`) | 規格與契約 (`docs/`) | 驗收與單元測試 (`tests/unit/`) |
| :--- | :--- | :--- | :--- | :--- |
| **應用入口與組裝** (`bootstrap`) | `gas-core` 內建型別 | `src/app.ts`<br>`src/index.ts` | `01-data-schema.md`<br>`04-acceptance-criteria.md` | `smoke.test.ts` |
