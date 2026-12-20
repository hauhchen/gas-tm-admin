/**
 * @layer admin-shell
 * @responsibility gas-tm-admin 前端 SPA 進入點（自動偵測 GAS 環境走 GasAdapter 或本機沙盒走 HttpAdapter，掛載 5 個 Custom 互動頁）
 * @sideEffects 操控瀏覽器 DOM 與呼叫 gas-core/admin-web mountAdminWebApp
 * @invariants 單一入口支援 GAS WebApp、靜態部署與 --pwa 建置；零 innerHTML、零 .style.
 */

import {
  type AdminUserRole,
  type ApiClient,
  type MountedAdminWebApp,
  createGasAdapter,
  createHttpAdapter,
  mountAdminWebApp,
} from 'gas-core/admin-web';
import type { ClubWebDeps } from './dom-helpers';
import { createAssetsWorkspaceRenderer } from './pages/assets-workspace-page';
import { createFinanceWorkspaceRenderer } from './pages/finance-workspace-page';
import { createMeetingsStudioRenderer } from './pages/meetings-studio-page';
import { createMemberHubRenderer } from './pages/member-hub-page';
import { createSettingsOfficersRenderer } from './pages/settings-officers-page';

const DEV_PERSONAS = [
  { id: 'owner', label: '系統管理者 (OWNER)' },
  { id: 'pres', label: '現任會長 (pres / ADMIN)' },
  { id: 'vpe', label: '教育副社長 (vpe / 議程專責)' },
  { id: 'vpm', label: '會員副社長 (vpm / 名冊與來賓)' },
  { id: 'vppr', label: '公關副社長 (vppr / 海報與社群)' },
  { id: 'treas', label: '財務長 (treas / 財務專責)' },
  { id: 'saa', label: '糾察員 (saa / 設備與場地)' },
  { id: 'member', label: '一般正式會員 (MEMBER)' },
] as const;

let activePersona = 'owner';
let mountedApp: MountedAdminWebApp | null = null;

function isGasWebAppRuntime(): boolean {
  const g = globalThis as { google?: { script?: { run?: unknown } } };
  return Boolean(g.google?.script?.run);
}

function createClubApiClient(): ApiClient {
  if (isGasWebAppRuntime()) {
    return createGasAdapter();
  }
  return createHttpAdapter({
    endpointUrl: './',
    fetchImpl: async (input, init) => {
      if (init && typeof init.body === 'string') {
        try {
          const parsed = JSON.parse(init.body) as Record<string, unknown>;
          const nextAuth =
            parsed.auth && typeof parsed.auth === 'object'
              ? { ...(parsed.auth as Record<string, unknown>), demoPersona: activePersona }
              : { demoPersona: activePersona };
          return fetch(input, { ...init, body: JSON.stringify({ ...parsed, auth: nextAuth }) });
        } catch {
          return fetch(input, init);
        }
      }
      return fetch(input, init);
    },
  });
}

const apiClient = createClubApiClient();
let latestDictionaries: Record<string, Array<{ value: string; label: string }>> = {};

const webDeps: ClubWebDeps = {
  apiClient,
  getRole: (): AdminUserRole => mountedApp?.store.getAuth()?.role || 'GUEST',
  getDictionaries: () => latestDictionaries,
  reloadPage: () => {
    void mountedApp?.reloadCurrentPage(true);
  },
};

async function bootApp(): Promise<void> {
  const rootEl = document.getElementById('app');
  if (!rootEl) return;

  if (mountedApp) {
    mountedApp.destroy();
    mountedApp = null;
  }

  const bootPreview = await apiClient.invoke<unknown, { dictionaries?: Record<string, Array<{ value: string; label: string }>> }>({
    action: 'app.bootstrap',
  });
  latestDictionaries = bootPreview.ok && bootPreview.data?.dictionaries ? bootPreview.data.dictionaries : {};

  mountedApp = await mountAdminWebApp({
    root: rootEl,
    apiClient,
    customPages: {
      'tm.meetingsStudio': createMeetingsStudioRenderer(webDeps),
      'tm.financeWorkspace': createFinanceWorkspaceRenderer(webDeps),
      'tm.assetsWorkspace': createAssetsWorkspaceRenderer(webDeps),
      'tm.settingsAndOfficers': createSettingsOfficersRenderer(webDeps),
      'tm.memberHub': createMemberHubRenderer(webDeps),
    },
  });
}

/** 僅於非 GAS 本機離線沙盒環境顯示幹部角色切換工具列 */
function mountDevSandboxBarIfLocal(): void {
  if (isGasWebAppRuntime()) return;
  const bar = document.getElementById('dev-sandbox-bar');
  if (!bar) return;

  bar.setAttribute('data-role', 'topbar');
  const title = document.createElement('span');
  title.setAttribute('data-role', 'badge');
  title.setAttribute('data-state', 'active');
  title.textContent = 'gas-tm-admin 整合沙盒（gas-core/admin-web ✕ 51 真實後端 Actions）';

  const controls = document.createElement('div');
  controls.setAttribute('data-role', 'action-buttons');
  const label = document.createElement('label');
  label.setAttribute('data-role', 'field-label');
  label.textContent = '切換演講會身分';

  const select = document.createElement('select');
  select.setAttribute('data-role', 'input');
  for (const p of DEV_PERSONAS) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.label;
    if (p.id === activePersona) opt.selected = true;
    select.append(opt);
  }
  select.addEventListener('change', () => {
    activePersona = select.value;
    void bootApp();
  });

  controls.append(label, select);
  bar.replaceChildren(title, controls);
}

mountDevSandboxBarIfLocal();
void bootApp();
