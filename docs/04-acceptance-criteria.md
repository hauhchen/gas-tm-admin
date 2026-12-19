# 04 — 本專案功能驗收標準（Acceptance Criteria）

> **使用說明**：以 Given-When-Then 格式定義驗收標準，每個條目須在 `tests/unit/*.test.ts`（使用 `gas-core/testing`）具對應自動化測試案例。

- **AC-BOOT-01（基礎核心啟動）**：`Given` 乾淨 GAS 記憶體沙盒，`When` 呼叫 `GET system.health`，`Then` 回傳 `ok: true` 且 `meta.version === '1.1.0'`（已由 `tests/unit/smoke.test.ts` 覆蓋）。
- _其餘業務驗收條件待於需求確認後補齊。_
