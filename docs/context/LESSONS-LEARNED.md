# LESSONS-LEARNED — 演講會專案開發備忘

- **隱私隔離必須在投影層完成**：SSOT 主檔保留 `TM-XXX` 與 `GST-XX` 維持關聯穩定，但 `onAfterWrite` 產出的 `public/` 視圖與 Markdown 議程一律替換為公開顯示名並嚴禁讀取來賓追蹤備註。
- **PII 偵測放在 `onBeforeValidate`**：寫入 `_vault/club-guests.enc.json` 前以純函式掃描所有字串欄位，提前擋下手機號碼、身分證與 Email，避免敏感個資落盤。
- **`onAfterWrite` 寫入投影勿遞迴觸發自身**：投影視圖直接呼叫 `baseWriteJson` 寫入 `public/` 與 `member/`（而非 `coreMutateSsot`），避免無限遞迴與多餘熔斷計數消耗。
- **強型別 Hooks 共享同一份實例**：`clubHooks` 同時傳入 `createGasApp({ hooks: clubHooks })` 與 `clubCreateActions(clubHooks)`，確保經由 `club.*` 與內建 `ssot.mutate` 寫入皆觸發同一套驗證與投影規則。
