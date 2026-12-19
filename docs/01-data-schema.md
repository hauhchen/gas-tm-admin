# 01 — 本專案 SSOT 資料結構與儲存分區規格（Data Schema）

> **使用說明**：定義本專案於 Google Drive 四分法（`public` / `member` / `data` / `_vault`）之資料檔與型別對應；帳號與系統 RBAC 委派 `gas-core` 管理，業務主檔僅保留關聯鍵（如 `externalRef`）。

| 分區 (`zone`) | 檔案名稱 (`fileName`) | 讀寫權限 | 對應 TS 介面 (`src/types.ts`) | 資料用途說明 |
| :--- | :--- | :--- | :--- | :--- |
| `public` | _待規劃_ | 公開唯讀（自動投影） | _待規劃_ | 前台免登入瀏覽之去識別化公開視圖（由 `hooks.onAfterWrite` 產出） |
| `member` | _待規劃_ | `MEMBER` (`ACTIVE`) 唯讀 | _待規劃_ | 會員登入後可查閱之專屬視圖 |
| `data` | _待規劃_ | `EDITOR` 以上透過 `coreMutateSsot` 寫入 | _待規劃_ | 業務主資料（SSOT），自動觸發樂觀鎖與寫前快照 |
| `_vault` | _待規劃_ | `ADMIN` 以上（自動加密） | _待規劃_ | 敏感業務資料（由 `gas-core` 自動加密儲存） |
