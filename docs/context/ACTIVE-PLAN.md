# ACTIVE-PLAN — 當前開發任務計畫與交接狀態看板

> **使用說明**：每次開新對話執行 `/pre-dev-check` 時讀取本檔；階段收工或切換對話前執行 `/handoff` 更新並隨 Git 提交。

---

## 1. 當前目標（Current Objective）
- **任務名稱**：空白骨架初始化完成，待規劃第一階段演講會業務資料模型與介面架構
- **對應規格**：`docs/01-data-schema.md` ～ `docs/04-acceptance-criteria.md`
- **參考備份**：舊版實作已完整封存於 `backup/legacy-v1` 分支

---

## 2. 進度清單（Checklist）
- [x] 升級 `gas-core` 至 `v1.1.0`（含 `gas-core/testing`）
- [x] 備份舊版內容至 `backup/legacy-v1` 並清理 `main` 為空白起始骨架
- [x] 同步 `.agents/`（6 支下游專用 Skills ＋ 部署攔截 Hook）與 `docs/` 規格骨架
- [ ] 規劃新版本業務資料結構（`01-data-schema.md`）與前端架構（是否接入 `admin-web/`）

---

## 3. 待決事項與交接備註（Handoff Notes）
- 下一個 Session 請先執行 `/pre-dev-check`，確認新版業務範圍與資料契約後再開始撰寫 `src/`。
