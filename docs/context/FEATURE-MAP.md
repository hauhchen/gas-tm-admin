# FEATURE-MAP — 業務模組與跨目錄對應總表（Context-as-Code）

> **AI 檢索指令**：修改或新增任何業務功能前，先查本表定位該模組在各目錄中的對應檔案，確保型別、程式碼、規格與測試同步更新。

| 業務模組 (`Domain`) | 型別契約 (`src/types.ts`) | 程式碼實作 (`src/`) | 規格與契約 (`docs/`) | 驗收與單元測試 (`tests/unit/`) |
| :--- | :--- | :--- | :--- | :--- |
| **應用入口與組裝** (`bootstrap`) | `gas-core` 內建型別 | `src/app.ts`<br>`src/index.ts`<br>`src/config.ts` | `01-data-schema.md`<br>`04-acceptance-criteria.md` | `smoke.test.ts` |
| **分會敏感設定** (`settings`) | `ClubSettingsDoc` | `src/actions/settings-officers.ts`<br>`src/hooks/validators.ts` | `01` / `02` / `03` / `04` (`AC-USER-03`) | `rbac-and-settings.test.ts` |
| **幹部任期與區塊權限** (`officers`) | `ClubOfficersDoc`<br>`ClubPermissionScope` | `src/actions/settings-officers.ts`<br>`src/utils/rbac-utils.ts`<br>`src/hooks/index.ts` | `01` / `02` / `03` / `04` (`AC-USER-01~02`) | `rbac-and-settings.test.ts` |
| **會員名冊與個人自助** (`members` / `profile`) | `ClubMembersDoc`<br>`ClubMemberRecord` | `src/actions/members.ts`<br>`src/actions/periods.ts`<br>`src/actions/profile.ts`<br>`src/actions/helpers.ts`<br>`src/utils/member-utils.ts` | `01` / `02` / `03` / `04` (`AC-USER-04~06`) | `members-and-profile.test.ts` |
| **Avatar 與海報大頭照** (`media`) | `ClubMemberPhotoMeta`<br>`ClubStoredMediaFileDoc` | `src/actions/media.ts`<br>`src/utils/media-utils.ts` | `01` / `02` / `03` / `04` (`AC-USER-07~09`) | `media.test.ts` |
| **例會範本與議程引擎** (`meetings`) | `src/types-meetings.ts`<br>`ClubMeetingConfigDoc`<br>`ClubMeetingsYearDoc` | `src/actions/meeting-config.ts`<br>`src/actions/meetings.ts`<br>`src/actions/meeting-helpers.ts`<br>`src/utils/meeting-defaults.ts`<br>`src/utils/agenda-utils.ts`<br>`src/hooks/meeting-hooks.ts`<br>`src/hooks/meeting-projections.ts` | `01` §4 / `02` §7 / `03` §6~7 / `04` (`AC-MEETING-01~05`) | `meetings.test.ts` |
| **會後來賓加密追蹤** (`guests`) | `src/types-meetings.ts`<br>`ClubGuestsYearDoc`<br>`ClubGuestVisitRecord` | `src/actions/guests.ts` | `01` §4.3 / `02` §7.3 / `03` §8 / `04` (`AC-MEETING-06`) | `guests-and-promo.test.ts` |
| **活動媒體、海報與社群發佈** (`promo`) | `src/types-meetings.ts`<br>`ClubMeetingExternalLink`<br>`ClubSocialPublishLogRecord` | `src/actions/promo.ts`<br>`src/utils/artifact-renderers.ts`<br>`src/utils/social-publishers.ts` | `01` §4.2 / `02` §7.4 / `03` §9 / `04` (`AC-MEETING-07~09`) | `guests-and-promo.test.ts` |
| **租用場地清單管理** (`venues`) | `src/types-meetings.ts`<br>`ClubVenuesDoc`<br>`ClubVenueRecord`<br>`ClubVenueRentalInfo` | `src/actions/venues.ts`<br>`src/hooks/validators.ts`<br>`src/hooks/projections.ts` | `01` §4.1 / `02` §7.6 / `03` §10 / `04` (`AC-VENUE-01~03`) | `venues.test.ts` |
| **財務收支與彈性交接結算** (`finance`) | `src/types-finance.ts`<br>`ClubFinanceConfigDoc`<br>`ClubFinanceLedgerDoc` | `src/actions/finance.ts`<br>`src/actions/finance-handover.ts`<br>`src/actions/finance-helpers.ts`<br>`src/utils/finance-utils.ts`<br>`src/utils/finance-report-renderers.ts`<br>`src/hooks/finance-projections.ts` | `01` §5 / `02` §7.7 / `03` §11 / `04` (`AC-FINANCE-01~05`) | `finance.test.ts` |
| **分會資產與借用設備** (`assets`) | `src/types-assets.ts`<br>`ClubAssetsDoc`<br>`ClubAssetRecord` | `src/actions/assets.ts`<br>`src/utils/asset-utils.ts`<br>`src/utils/asset-report-renderers.ts`<br>`src/hooks/asset-validators.ts` | `01` §6 / `02` §7.8 / `03` §12 / `04` (`AC-ASSET-01~04`) | `assets.test.ts` |
| **前端 SDUI 與 SPA 工作台** (`web`) | `gas-core/admin-web`<br>`src/actions/ui-schemas.ts` | `src/actions/ui-sdui.ts`<br>`web/main.ts`<br>`web/pages/*.ts`<br>`scripts/dev-web-server.ts` | `03-api-contracts.md`<br>`gas-core/admin-web/AGENTS.md` | `ui-sdui.test.ts` |
