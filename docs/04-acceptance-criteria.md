# 04 — 演講會管理後台功能驗收標準（Acceptance Criteria）

每個驗收條目皆對應至 `tests/unit/*.test.ts` Vitest 自動化測試：

- **AC-CLUB-01（一鍵種子與自動視圖投影）**：`Given` 已驗證的 `ADMIN`，`When` 呼叫 `club.demo.seed`，`Then` 建立完整去識別化展示資料，並自動生成 `public/club-public-info.json`、`public/club-public-events.json` 與 `member/club-member-view.json`。
- **AC-CLUB-02（自動時間軸與演講目的展開）**：`Given` 19:00 開會且含 `#speech`（IP / L1-1）區塊的例會，`When` 呼叫 `club.event.getAgenda`，`Then` 正確推算每段起訖時間與總時長，展開專案目的與計時燈號 `4-5-6`，並自動帶入 `#active` 常駐場地。
- **AC-CLUB-03（內部編號零外洩與來賓備註隔離）**：`Given` 例會含 `TM-XXX` 人員與得獎來賓 `GST-01`，`When` 訪客呼叫 `club.public.overview` 與 `club.event.getAgenda`，`Then` 輸出與 Markdown 中完全不含 `TM-` / `GST-` 代碼，得獎者正確顯示來賓 `publicName`，且絕不包含 `followUp` / `contactRef`。
- **AC-CLUB-04（草稿場次隔離）**：`Given` 狀態為 `draft` 的例會，`When` `GUEST` 查詢公開清單或該場議程，`Then` 公開清單隱藏該場次，且直接查詢該場議程被拒；`EDITOR` 則可檢視。
- **AC-CLUB-05（來賓個資防呆紅線）**：`Given` `ADMIN` 呼叫 `club.guest.upsert` 夾帶手機號碼、身分證字號或 Email，`When` 觸發 `clubHooks.onBeforeValidate`，`Then` 立即拒絕並回傳 `ERR_CLUB_PII_FORBIDDEN`。
- **AC-CLUB-06（在籍資格與備稿專案防呆）**：`Given` 非 `#active` 會員被排入例會角色，或 `#speech` 缺少有效 `pathway`/`level`，`When` 呼叫 `club.event.upsert`，`Then` 分別回傳 `ERR_CLUB_MEMBER_INACTIVE` 與 `ERR_CLUB_INVALID_SPEECH_PROJECT`。
- **AC-CLUB-07（永久會員編號保護與幹部職稱檢查）**：`Given` 嘗試刪除既有 `TM-001` 或指派無效幹部職位，`When` 寫入 `club-roster.json`，`Then` 分別拋出 `ERR_CLUB_MEMBER_DELETE_FORBIDDEN` 與 `ERR_CLUB_INVALID_OFFICER_ROLE`。
- **AC-CLUB-08（進階議程引擎與錨點防呆）**：`Given` 例會含 `#pre-meeting`、全域 `roles`、`officer:*` 預設帶入、`sp`/`ev` 錨點配對，`When` 展開議程或嘗試排入重複錨點／無效目標／講者自我講評，`Then` 正確往前推算入場時間並自動對應講者與計時速查表，違規排班則分別回傳 `ERR_CLUB_DUPLICATE_ANCHOR`、`ERR_CLUB_INVALID_EVAL_TARGET`、`ERR_CLUB_SELF_EVAL_FORBIDDEN`。
- **AC-CLUB-09（去識別化成品渲染）**：`Given` 已發布例會，`When` 呼叫 `club.event.renderArtifacts`，`Then` 輸出可直接列印 PDF 的 `agendaHtml`、4:5 宣傳海報 `promoHtml` 與 `socialPostText`，且全數不含 `TM-`/`GST-` 或真實分會名稱。
