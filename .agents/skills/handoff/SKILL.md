---
name: handoff
description: 階段收工、準備切換對話或交接任務前觸發（亦支援 /handoff）。盤點本次異動、驗證交付狀態並整理精簡交接摘要。
---

# 階段收工與交接摘要（handoff）

## 執行步驟
1. 檢查當前分支與未提交變更（`git branch --show-current`、`git status -s`），確認所有修改與本次任務目標一致，未混入無關檔案。
2. 更新 `docs/context/ACTIVE-PLAN.md`（進度與下一步起點）；若有新增模組或踩坑經驗，同步精簡更新 `docs/context/FEATURE-MAP.md` 與 `docs/context/LESSONS-LEARNED.md`。
3. 修改程式碼（`src/`、`tests/` 或 `package.json`）時執行完整品質閘門：
   ```bash
   npm run check
   ```
4. **完成判定**：向使用者輸出精簡交接摘要後收尾，必含三欄：
   - **已完成項目**（含關鍵檔案與分支狀態）
   - **驗證結果**（`npm run check` 結論）
   - **待辦起點與待決事項**（下一個對話直接接手的第一步）
