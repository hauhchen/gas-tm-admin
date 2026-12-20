# LESSONS-LEARNED — 專案踩坑與架構決策備忘錄

> **精煉原則**：每條紀錄嚴格控制在 **3 行以內（現象 / 根因 / 解法）**，避免檔案膨脹稀釋 AI 注意力。

---

## 1. 上游核心與邊界決策
- **帳號權限與業務資料分離**：使用者帳號、RBAC（`auth.*`/`authz.*`）、2FA 與 WAL 稽核統一委派 `gas-core`；業務會員名冊僅透過白名單 `externalRef` 關聯（避免重複維護使用者表）。
- **測試夾具統一來源**：單元測試與離線展示一律使用 `gas-core/testing`（`installGasMockEnv`），不再複製維護獨立 `gas-mock.ts`，同步獲得真實 GAS 配額硬上限驗證。
- **換行符正規化**：Windows 開發環境務必保留 `.gitattributes` 強制 LF，避免 shebang 或 ESM 工具鏈出現跨平台差異。

## 2. 與 `backup/legacy-v1` 議程設計比對紀錄
- **保留並升級之舊版精華**：承襲 `sectionDefs`（18 個可重用子議程積木）、`rolesDict`（全域功能角色一次指派自動帶入）、`pathways`／`projects`（自動產出計時員速查表 `timerQuickRef`）與 `agendaLayouts`／`posterLayouts` 視覺版型開關。
- **新版補強之舊版缺口**：例會改為按年分檔 `club-meetings-YYYY.json` ＋ 輕量索引防 GAS 單檔膨脹；獎項改為各分會可自訂之 `awardCategories[]`；新增第 2 層 `agendaTemplates[]` 直接由 `sectionDefs` 組裝一般／會內賽／入會／週年慶範本，並以 `clubCompileMeetingView` 管線、3 策略註冊表與 `ClubMeetingHooks` 解耦。
