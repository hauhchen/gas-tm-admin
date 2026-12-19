# `gas-tm-admin`

**基於 [`gas-core`](https://github.com/hauhchen/gas-core)（`v1.1.0`）建置的獨立下游應用骨架（Google Apps Script V8 + Google Drive）。**

> 備註：舊版演講會實作與展示資料已完整備份於分支 **`backup/legacy-v1`**；目前 `main` 為重新建構用之空白起始骨架。

## 專案結構

```text
gas-tm-admin/
├── .agents/
│   ├── .gas-core-sync.json  # 上游 gas-core AI 規範同步版本紀錄
│   ├── hooks.json           # PreToolUse 部署與高風險 Git 攔截守衛
│   ├── hooks/guard-deploy.js
│   └── skills/              # 下游適用 6 支 Skills（pre-dev-check / gas-ssot-builder / gas-code-review / gas-ops-debugger / gas-upstream-sync / handoff）
├── docs/
│   ├── 01-data-schema.md    # SSOT 資料結構規格
│   ├── 02-business-rules.md # 商業規則與錯誤碼
│   ├── 03-api-contracts.md  # 自訂業務 API 契約
│   ├── 04-acceptance-criteria.md
│   └── context/             # ACTIVE-PLAN / FEATURE-MAP / LESSONS-LEARNED
├── src/
│   ├── app.ts               # createGasApp 組裝工廠（後續掛載業務 actions / hooks）
│   ├── index.ts             # GAS 打包唯一入口（exposeGasEntrypoints）
│   └── appsscript.json      # GAS Manifest
├── tests/
│   └── unit/smoke.test.ts   # 使用 gas-core/testing 之最小煙霧測試
├── AGENTS.md                # AI 開發契約
├── package.json             # 依賴 gas-core#v1.1.0
├── tsconfig.json
└── vitest.config.ts
```

## 常用指令

```bash
npm install
npm run check       # tsc --noEmit -> vitest run -> gas-core-build (dist/Code.js)
npm run ops:demo    # 啟動 gas-core 內建離線展示伺服器
```
