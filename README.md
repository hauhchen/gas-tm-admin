# `gas-tm-admin`

**Toastmasters / Speaking Club Management Backend powered by [`gas-core`](https://github.com/hauhchen/gas-core) (Google Apps Script V8 + Google Drive).**  
**基於 [`gas-core`](https://github.com/hauhchen/gas-core) 建置的演講會管理後台（無頭 GAS V8 + Google Drive SSOT 系統）。**

---

## English Overview

### Highlights
- **Modular ESM Architecture**: Consumes `gas-core` (`#v1.1.0`) via standard ES Modules (`gas-core` + `gas-core/testing`) and bundles cleanly into a single GAS `dist/Code.js` via `gas-core-build`.
- **De-identified SSOT & Privacy Guardrails**:
  - `data/`: `club-dicts.json`, `club-roster.json`, `club-events.json`
  - `_vault/` (AES/HMAC-CTR encrypted): `club-guests.enc.json` with strict PII rejection (`ERR_CLUB_PII_FORBIDDEN` for phone numbers, national IDs, emails).
  - `public/` & `member/` auto-projected de-identified views (`TM-XXX`/`GST-XX` never leak to public views).
- **20 Declarative `club.*` Actions** + **Strong-Typed `CoreLifecycleHooks`** (`onBeforeValidate`, `onAfterWrite`, `onAlert`, plus `externalRef` member binding):
  - Permanent member ID append-only protection, 8-officer whitelist, `#active` member scheduling guard, `#speech` Pathways validation, `sp-N`/`ev-N` anchor & anti-self-evaluation checks.
  - One-click artifact rendering: Markdown agenda, printable A4 PDF HTML, 4:5 promotional poster HTML, and bilingual social post copy.
- **Offline Local Demo & Vitest Suite**: Run the complete backend + interactive admin/preview UI locally with zero Google Drive calls.

### Quick Start
```bash
npm install
npm run check       # tsc --noEmit -> vitest run -> gas-core-build (dist/Code.js)
npm run ops:demo    # Start local offline demo server at http://127.0.0.1:8787/
```

---

## 繁體中文說明

### 核心特色
- **現代化 ESM 套件分離架構**：透過 Git tag（`gas-core#v1.1.0`）引用核心安全、儲存引擎與官方測試夾具（`gas-core/testing`），支援 `externalRef` 帳號與會員代號綁定、`onAlert` 告警鉤子與 `idempotencyKey` 冪等防重送，並以 `gas-core-build` 一鍵打包為 GAS 單檔 `dist/Code.js` 與驗證 5 大頂層入口。
- **四分法資料與隱私隔離紅線**：
  - `data/`：字典（`club-dicts.json`）、名冊（`club-roster.json`）、例會主檔（`club-events.json`）
  - `_vault/`（自動加密）：來賓追蹤檔（`club-guests.enc.json`），寫入前強制攔截手機號碼、身分證字號與 Email（`ERR_CLUB_PII_FORBIDDEN`）
  - `public/` 與 `member/`：寫後自動重建脫敏投影，公開輸出絕不外洩 `TM-XXX`、`GST-XX` 或內部追蹤備註
- **完整業務防呆與一鍵成品渲染**：
  - 永久會員只增不刪、8 主職幹部白名單、在籍會員排班檢查、`#speech` 專案檢查、`sp-N`/`ev-N` 錨點配對與禁止自我講評
  - 一鍵輸出 Markdown 議程表、A4 列印 PDF HTML、4:5 宣傳海報 HTML 與 FB/LINE 社群文案
- **完全離線本機展示伺服器**：`npm run ops:demo` 直接在記憶體沙盒驅動真實 `gas-core` + `src/` 引擎與 `demo/index.html` 介面。

### 專案目錄
```text
src/
  index.ts                 # GAS 打包入口（exposeGasEntrypoints）
  app.ts                   # createGasApp 工廠（共用給 GAS、Vitest 與本機 Demo）
  types.ts                 # 演講會領域型別契約（Club*）
  config.ts                # 檔名常數、8 主職白名單、ERR_CLUB_* 與去識別化種子
  appsscript.json          # GAS Manifest
  utils/
    club-utils.ts          # 無狀態純函式（時間軸推算、PII 偵測、公開視圖展開）
    agenda-markdown.ts     # 純函式 Markdown 議程表生成器
    html-renderers.ts      # 純函式 A4 HTML / 4:5 海報 HTML / 社群文案渲染器
  hooks/
    validators.ts          # onBeforeValidate 寫前業務防呆與 PII 紅線檢查
    projections.ts         # onAfterWrite 公開／會員脫敏投影重建
    index.ts               # CoreLifecycleHooks 組裝
  actions/
    index.ts               # 20 個宣告式 club.* API Actions
demo/
  index.html               # 本機離線展示管理後台與成品預覽頁面
docs/                      # 資料結構、商業規則、API 契約與驗收標準
scripts/
  local-demo-server.ts     # 本機離線模擬伺服器（使用 gas-core/testing）
tests/
  unit/                    # Vitest 單元與整合驗收測試（AC-CLUB-01 ~ AC-CLUB-09，使用 gas-core/testing）
```

### 常用指令
```bash
npm run typecheck   # TypeScript 嚴格型別檢查
npm run test        # Vitest 單元與 AC 驗收測試
npm run build       # 使用 gas-core-build 打包 dist/Code.js 並驗證 GAS 5 大入口
npm run check       # 執行 typecheck -> test -> build 完整閘門
npm run ops:demo    # 啟動本機離線展示伺服器 (http://127.0.0.1:8787/)
```

### 升級 `gas-core` 版本
```bash
npm install git+https://github.com/hauhchen/gas-core.git#v1.x.x
npm run check
```
