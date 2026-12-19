# 03 — 本專案自訂 API 介面契約（API Contracts）

> **使用說明**：記錄本專案宣告式業務 Action（嚴禁佔用 `gas-core` 11 個核心保留命名空間：`system.*`、`auth.*`、`authz.*`、`view.*`、`ssot.*`、`lock.*`、`audit.*`、`history.*`、`sheet.*`、`export.*`、`analytics.*`）。所有寫入與授權請求皆走 `POST text/plain;charset=utf-8`。

## 自訂 Action 清單
| Action | 最低角色 (`minRole`) | 寫入 (`isWriteAction`) | 說明 |
| :--- | :--- | :--- | :--- |
| _待規劃_ | — | — | 帳號／白名單／2FA／稽核直接使用 `gas-core` 內建 31 個 Action |
