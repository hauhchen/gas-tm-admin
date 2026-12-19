# LESSONS-LEARNED — 專案踩坑與架構決策備忘錄

> **精煉原則**：每條紀錄嚴格控制在 **3 行以內（現象 / 根因 / 解法）**，避免檔案膨脹稀釋 AI 注意力。

---

## 1. 上游核心與邊界決策
- **帳號權限與業務資料分離**：使用者帳號、RBAC（`auth.*`/`authz.*`）、2FA 與 WAL 稽核統一委派 `gas-core`；業務會員名冊僅透過白名單 `externalRef` 關聯（避免重複維護使用者表）。
- **測試夾具統一來源**：單元測試與離線展示一律使用 `gas-core/testing`（`installGasMockEnv`），不再複製維護獨立 `gas-mock.ts`，同步獲得真實 GAS 配額硬上限驗證。
- **換行符正規化**：Windows 開發環境務必保留 `.gitattributes` 強制 LF，避免 shebang 或 ESM 工具鏈出現跨平台差異。
