# 03 — 演講會管理後台 API 契約（API Contracts）

所有寫入與授權請求皆透過 `gas-core` Router（`POST text/plain;charset=utf-8`）分派；標示支援 GET 之公開查詢亦可透過 `GET ?action=...` 存取，或搭配核心內建 `view.public` / `view.member`。

| Action | 最低角色 | 寫入 | 支援 GET | 說明與關鍵 Payload |
| :--- | :---: | :---: | :---: | :--- |
| `club.public.overview` | `GUEST` | 否 | 是 | 讀取分會公開簡介、UI 標題／選單 JSON、Pathways 課程、Markdown 分會資訊頁、當期幹部與已發布例會清單（已脫敏） |
| `club.page.list` | `EDITOR` | 否 | 否 | 讀取可編輯雙語 Markdown 網頁原始檔（`data/club-pages.json`） |
| `club.page.upsert` | `EDITOR` | 是 | 否 | 新增或更新指定 `slug` 之雙語 Markdown 網頁內容（`page: ClubMarkdownPageRecord`），自動更新公開投影與稽核日誌 |
| `club.dict.get` | `EDITOR` | 否 | 否 | 讀取完整場地、Pathways 課程與議程標籤字典 |
| `club.venue.upsert` | `EDITOR` | 是 | 否 | 新增或更新場地（`venue: ClubVenueRecord`, `expectedLastUpdated?`），自動重算公開投影 |
| `club.curriculum.upsert` | `EDITOR` | 是 | 否 | 新增或更新 Pathways 路徑或專案目的（`pathway?`, `project?`, `expectedLastUpdated?`） |
| `club.roster.get` | `EDITOR` | 否 | 否 | 讀取永久會員索引、在籍期別名單與年度幹部團隊 |
| `club.member.upsert` | `EDITOR` | 是 | 否 | 新增或更新永久會員索引（`member: ClubMemberIndexRecord`） |
| `club.membership.upsert` | `EDITOR` | 是 | 否 | 新增或更新指定期別在籍會員清單（`period: ClubMembershipPeriodRecord`） |
| `club.officer.upsert` | `ADMIN` | 是 | 否 | 新增或更新年度幹部團隊（`term: ClubOfficerTermRecord`） |
| `club.event.list` | `EDITOR` | 否 | 否 | 列出全部例會（含 `draft` / `published` / `completed`） |
| `club.event.upsert` | `EDITOR` | 是 | 否 | 新增或更新例會主檔與議程區塊（`event: ClubEventRecord`），自動驗證並重建公開議程 |
| `club.event.getAgenda` | `GUEST` / `EDITOR` | 否 | 是（限已發布） | 取得指定例會（`eventId`）之自動計算時間軸、角色總表、計時速查表與脫敏 Markdown 議程表（草稿需 `EDITOR`） |
| `club.event.renderArtifacts` | `GUEST` / `EDITOR` | 否 | 是（限已發布） | 一次渲染指定例會之四大成品：`agendaMarkdown`、可列印 A4 PDF `agendaHtml`、4:5 宣傳海報 `promoHtml` 與 `socialPostText` 文案 |
| `club.guest.list` | `ADMIN` | 否 | 否 | 讀取加密來賓追蹤名單（`_vault/` 高敏管制檔，可傳 `eventId` 過濾） |
| `club.guest.upsert` | `ADMIN` | 是 | 否 | 新增或更新單場來賓紀錄（`guest: ClubGuestRecord`；自動攔截敏感個資） |
| `club.demo.seed` | `ADMIN` | 是 | 否 | 一鍵寫入去識別化展示假資料（字典、名冊、示範雙語例會與來賓）並自動產生全部投影 |
