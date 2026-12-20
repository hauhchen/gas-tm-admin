import { installGasMockEnv } from 'gas-core/testing';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';

const TEST_CLIENT_ID = 'club-sdui-client.apps.googleusercontent.com';

function setupSduiSandbox() {
  const env = installGasMockEnv({ effectiveUserEmail: 'owner@club.local' });
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  env.props['GBASE:SYS:GOOGLE_CLIENT_ID'] = TEST_CLIENT_ID;
  env.props['GBASE:SYS:BACKUP_EMAIL'] = 'backup@club.local';

  const users = {
    owner: { token: 'tok-owner', email: 'owner@club.local', sub: 'sub-owner' },
    member: { token: 'tok-member', email: 'member@club.local', sub: 'sub-member' },
  } as const;

  env.setFetchHandler((url) => {
    for (const u of Object.values(users)) {
      if (url.includes(`id_token=${u.token}`)) {
        return {
          code: 200,
          text: JSON.stringify({
            iss: 'https://accounts.google.com',
            aud: TEST_CLIENT_ID,
            sub: u.sub,
            email: u.email,
            email_verified: true,
            exp: futureExp,
          }),
        };
      }
    }
    return { code: 400, text: JSON.stringify({ error: 'invalid_token' }) };
  });

  const app = createApp();
  app.initOrVerifySystem();

  const recLog = env.logs.find((l) => l.includes('離線緊急救援碼 (僅顯示這一次): '));
  const recoveryCode = recLog!.split(': ').pop()!.trim();
  const unlock = app.dispatch({
    action: 'auth.unlockRecovery',
    auth: { idToken: users.owner.token, deviceId: 'dev-owner' },
    payload: { recoveryCode, stableFingerprintHash: 'fp-owner' },
  });
  const ownerAuth = {
    idToken: users.owner.token,
    deviceId: (unlock.data as { deviceId: string }).deviceId,
    deviceToken: (unlock.data as { deviceToken: string }).deviceToken,
    stableFingerprintHash: 'fp-owner',
  };

  app.dispatch({
    action: 'club.member.upsert',
    auth: ownerAuth,
    payload: {
      member: { memberId: 'TM-001', nameZh: '王會員', nameEn: 'Alex Wang', nickname: 'Alex' },
      linkEmail: users.member.email,
    },
  });

  return { app, ownerAuth, memberAuth: { idToken: users.member.token } };
}

describe('Phase 3 — admin-web SDUI 3-Endpoint 橋接整合 (app.bootstrap / page.load / batch.commit)', () => {
  it('app.bootstrap 依角色回傳過濾後選單、即時 KPI 卡片與字典', () => {
    const { app, ownerAuth, memberAuth } = setupSduiSandbox();

    const ownerBoot = app.dispatch({ action: 'app.bootstrap', auth: ownerAuth });
    expect(ownerBoot.ok).toBe(true);
    const ownerData = ownerBoot.data as {
      manifest: { menu: Array<{ pageId: string }>; widgets: Array<{ id: string }> };
      dictionaries: Record<string, unknown[]>;
    };
    expect(ownerData.manifest.menu.length).toBe(8);
    expect(ownerData.manifest.widgets.length).toBeGreaterThanOrEqual(4);
    expect(Array.isArray(ownerData.dictionaries.venues)).toBe(true);
    expect(Array.isArray(ownerData.dictionaries.financeAccounts)).toBe(true);

    // 一般會員僅見 MEMBER 級選單，不含 club.settings / club.members / club.guests，且不含財務帳戶字典
    const memberBoot = app.dispatch({ action: 'app.bootstrap', auth: memberAuth });
    expect(memberBoot.ok).toBe(true);
    const memberData = memberBoot.data as {
      manifest: { menu: Array<{ pageId: string }> };
      dictionaries: Record<string, unknown[]>;
    };
    const memberPages = memberData.manifest.menu.map((m) => m.pageId);
    expect(memberPages).toContain('club.meetings');
    expect(memberPages).toContain('club.venues');
    expect(memberPages).toContain('club.assets');
    expect(memberPages).toContain('club.finance');
    expect(memberPages).toContain('club.myProfile');
    expect(memberPages).not.toContain('club.settings');
    expect(memberPages).not.toContain('club.members');
    expect(memberData.dictionaries.financeAccounts).toBeUndefined();
  });

  it('page.load 支援全 8 大頁面載入並嚴格攔截一般會員越權讀取管理頁', () => {
    const { app, ownerAuth, memberAuth } = setupSduiSandbox();

    const allPages = [
      'club.members',
      'club.venues',
      'club.guests',
      'club.meetings',
      'club.assets',
      'club.finance',
      'club.myProfile',
      'club.settings',
    ];
    for (const pageId of allPages) {
      const res = app.dispatch({ action: 'page.load', auth: ownerAuth, payload: { pageId } });
      expect(res.ok).toBe(true);
      expect((res.data as { pageId: string }).pageId).toBe(pageId);
    }

    // 一般會員越權載入 club.settings 遭拒；載入 club.finance 僅回傳去識別化彙總
    const denied = app.dispatch({ action: 'page.load', auth: memberAuth, payload: { pageId: 'club.settings' } });
    expect(denied.ok).toBe(false);
    expect(denied.code).toBe('ERR_CORE_AUTHZ_FORBIDDEN');

    const memberFinance = app.dispatch({ action: 'page.load', auth: memberAuth, payload: { pageId: 'club.finance' } });
    expect(memberFinance.ok).toBe(true);
    expect((memberFinance.data as { rows: Array<{ visible: boolean }> }).rows[0].visible).toBe(true);
  });

  it('batch.commit 支援多頁批次寫入（會員與場地）、單筆錯誤隔離與 20 筆上限防呆', () => {
    const { app, ownerAuth } = setupSduiSandbox();

    const batchRes = app.dispatch({
      action: 'batch.commit',
      idempotencyKey: 'sdui-batch-01',
      auth: ownerAuth,
      payload: {
        changes: [
          {
            clientChangeId: 'c-1',
            pageId: 'club.members',
            op: 'create',
            recordKey: 'new-1',
            data: { nameZh: '批次新會員', nameEn: 'Batch Member', nickname: 'Batch' },
          },
          {
            clientChangeId: 'c-2',
            pageId: 'club.venues',
            op: 'create',
            recordKey: 'new-2',
            data: { name: '批次新場地', venueType: 'PHYSICAL', status: 'ACTIVE', mapUrl: 'https://maps.google.com/?q=b' },
          },
          {
            clientChangeId: 'c-3',
            pageId: 'club.venues',
            op: 'create',
            recordKey: 'bad-3',
            data: { name: '非法連結場地', venueType: 'PHYSICAL', status: 'ACTIVE', mapUrl: 'http://insecure.local' },
          },
        ],
      },
    });
    expect(batchRes.ok).toBe(true);
    const results = (batchRes.data as { results: Array<{ clientChangeId: string; ok: boolean; error?: { rawCode?: string } }> })
      .results;
    expect(results[0].ok).toBe(true);
    expect(results[1].ok).toBe(true);
    expect(results[2].ok).toBe(false);
    expect(results[2].error?.rawCode).toBe('ERR_CLUB_INVALID_EXTERNAL_URL');

    // 超過 20 筆上限必遭攔截
    const tooMany = app.dispatch({
      action: 'batch.commit',
      auth: ownerAuth,
      payload: {
        changes: Array.from({ length: 21 }, (_, i) => ({
          clientChangeId: `x-${i}`,
          pageId: 'club.venues',
          op: 'create',
          recordKey: `k-${i}`,
          data: { name: `V${i}` },
        })),
      },
    });
    expect(tooMany.ok).toBe(false);
    expect(tooMany.code).toBe('ERR_CLUB_INVALID_PAYLOAD');
  });
});
