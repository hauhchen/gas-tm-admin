---
name: gas-upstream-sync
description: 當準備升級 gas-core 版本、檢核公開 ESM exports 相容性，或同步上游 AI 規範至本專案時觸發（亦支援 /gas-upstream-sync）。不適用於日常功能開發與單純除錯。
---

# gas-core 下游升級與同步助手（gas-upstream-sync）

本專案透過 Git Tag 依賴安裝與升級上游核心套件 `gas-core`。

## 下游升級步驟
1. 更新 `package.json` 中的 `gas-core` Git tag（例如 `#v1.1.0` → `#v1.2.0`）。
2. 執行 `npm install`（npm 會自動執行 `gas-core` 的 `prepare` 腳本建置最新 ESM 與 `.d.ts`）。
3. 核對 `.agents/.gas-core-sync.json` 與上游 `gas-core` 版本是否一致；若有新增或調整之 Skills / Hooks，同步更新 `.agents/` 託管區（絕不覆寫專案私有之 `AGENTS.md` 與 `docs/`）。
4. 執行本專案完整品質閘門：
   ```bash
   npm run check
   ```
   確認型別檢查、單元測試與 `gas-core-build` 打包全數通過後，才依使用者指示提交或部署。

## 完成判定
- `package.json` 版本更新完成、`npm install` 自動編譯成功、`.agents/.gas-core-sync.json` 已同步，且 `npm run check` 全數通過。
