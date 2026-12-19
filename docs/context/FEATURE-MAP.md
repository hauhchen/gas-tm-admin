# FEATURE-MAP — 業務模組與跨目錄對應總表（Context-as-Code）

> **AI 檢索指令**：修改或新增任何業務功能前，先查本表定位該模組在各目錄中的對應檔案，確保型別、程式碼、規格與測試同步更新。

| 業務模組 (`Domain`) | 型別契約 (`src/types.ts`) | 程式碼實作 (`src/`) | 規格與契約 (`docs/`) | 驗收與單元測試 (`tests/unit/`) |
| :--- | :--- | :--- | :--- | :--- |
| **應用入口與組裝** (`bootstrap`) | `gas-core` 內建型別 | `src/app.ts`<br>`src/index.ts`<br>`src/config.ts` | `01-data-schema.md`<br>`04-acceptance-criteria.md` | `smoke.test.ts` |
| **分會敏感設定** (`settings`) | `ClubSettingsDoc` | `src/actions/settings-officers.ts`<br>`src/hooks/validators.ts` | `01` / `02` / `03` / `04` (`AC-USER-03`) | `rbac-and-settings.test.ts` |
| **幹部任期與區塊權限** (`officers`) | `ClubOfficersDoc`<br>`ClubPermissionScope` | `src/actions/settings-officers.ts`<br>`src/utils/rbac-utils.ts`<br>`src/hooks/index.ts` | `01` / `02` / `03` / `04` (`AC-USER-01~02`) | `rbac-and-settings.test.ts` |
| **會員名冊與個人自助** (`members` / `profile`) | `ClubMembersDoc`<br>`ClubMemberRecord` | `src/actions/members.ts`<br>`src/actions/periods.ts`<br>`src/actions/profile.ts`<br>`src/actions/helpers.ts`<br>`src/utils/member-utils.ts` | `01` / `02` / `03` / `04` (`AC-USER-04~06`) | `members-and-profile.test.ts` |
| **Avatar 與海報大頭照** (`media`) | `ClubMemberPhotoMeta`<br>`ClubStoredMediaFileDoc` | `src/actions/media.ts`<br>`src/utils/media-utils.ts` | `01` / `02` / `03` / `04` (`AC-USER-07~09`) | `media.test.ts` |
