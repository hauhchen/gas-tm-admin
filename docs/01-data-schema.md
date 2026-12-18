# 01 — 演講會管理後台 SSOT 資料結構與儲存落點（Data Schema）

本設計採「人、地、事分離」與「隱私隔離」原則，所有資料依存取敏感度落點於 `gas-core` 四分法目錄：

| 分區 (`zone`) | 檔案名稱 (`fileName`) | 讀寫權限 | 對應 TS 介面 (`src/types.ts`) | 資料用途說明 |
| :--- | :--- | :--- | :--- | :--- |
| `data` | `club-dicts.json` | `EDITOR` 透過引擎寫入 | `ClubDictsDoc` | 站台 UI／選單 JSON（`uiConfig`）、場地清單（`LOC-XX`）、Pathways 路徑與專案目的字典、議程區塊標籤字典 |
| `data` | `club-pages.json` | `EDITOR` 透過引擎寫入 | `ClubPagesDoc` | 可編輯雙語 Markdown 網頁內容（分會介紹 `club-about`、分會位置 `club-location`、聯絡人 `club-contact`、交通方式 `club-transport`） |
| `data` | `club-roster.json` | `EDITOR` / `ADMIN` 寫入 | `ClubRosterDoc` | 永久會員編號索引（`TM-XXX`，只增不刪）、半年期在籍名單、年度 8 主職幹部團隊 |
| `data` | `club-events.json` | `EDITOR` 透過引擎寫入 | `ClubEventsDoc` | 例會與活動來源主檔（含期數、雙語標題、議程區塊、講評配對與得獎紀錄） |
| `_vault` | `club-guests.enc.json` | `ADMIN`（自動加密） | `ClubGuestsDoc` | 單場來賓簽到與追蹤管制檔（`GST-XX`；嚴禁存電話／身分證／Email） |
| `public` | `club-public-info.json` | 公開唯讀（自動投影） | `ClubPublicInfoView` | 分會公開簡介、UI 選單設定、Pathways 課程、公開場地與當期幹部名單 |
| `public` | `club-public-pages.json` | 公開唯讀（自動投影） | `ClubPublicPagesView` | 分會資訊等可編輯雙語 Markdown 網頁內容投影 |
| `public` | `club-public-events.json` | 公開唯讀（自動投影） | `ClubPublicEventsView` | 已發布例會清單、自動推算時間軸、展開演講目的與脫敏 Markdown 議程表 |
| `member` | `club-member-view.json` | `MEMBER` (`ACTIVE`) 唯讀（自動投影） | `ClubMemberPortalView` | 在籍會員進度與導師名冊、含草稿場次之角色排班與待認領空缺 |
