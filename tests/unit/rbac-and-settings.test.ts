import { installGasMockEnv } from 'gas-core/testing';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import type { ClubPublicInfoView, ClubSelfProfileResult } from '../../src/types';

const TEST_CLIENT_ID = 'club-phase1-client.apps.googleusercontent.com';

function setupPhase1Sandbox() {
  const env = installGasMockEnv({ effectiveUserEmail: 'owner@club.local' });
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  env.props['GBASE:SYS:GOOGLE_CLIENT_ID'] = TEST_CLIENT_ID;
  env.props['GBASE:SYS:BACKUP_EMAIL'] = 'backup@club.local';

  const users = {
    owner: { token: 'tok-owner', email: 'owner@club.local', sub: 'sub-owner' },
    pres: { token: 'tok-pres', email: 'pres@club.local', sub: 'sub-pres' },
    vpm: { token: 'tok-vpm', email: 'vpm@club.local', sub: 'sub-vpm' },
    vppr: { token: 'tok-vppr', email: 'vppr@club.local', sub: 'sub-vppr' },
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

  // 建立 4 位會員並綁定白名單 externalRef（基礎白名單角色皆為 MEMBER，由當屆幹部表動態授權）
  const seedMembers = [
    { memberId: 'TM-001', nameZh: '王會長', nameEn: 'Alex Wang', nickname: 'Alex', email: users.pres.email },
    { memberId: 'TM-002', nameZh: '林會員', nameEn: 'Bella Lin', nickname: 'Bella', email: users.vpm.email },
    { memberId: 'TM-003', nameZh: '陳公關', nameEn: 'Chloe Chen', nickname: 'Chloe', email: users.vppr.email },
    { memberId: 'TM-004', nameZh: '張一般', nameEn: 'David Chang', nickname: 'David', email: users.member.email },
  ];
  for (const m of seedMembers) {
    const up = app.dispatch({
      action: 'club.member.upsert',
      auth: ownerAuth,
      payload: {
        member: { memberId: m.memberId, nameZh: m.nameZh, nameEn: m.nameEn, nickname: m.nickname },
        linkEmail: m.email,
      },
    });
    expect(up.ok).toBe(true);
  }

  // 為會長、VPM、VPPR 綁定 2FA 設備（方便後續幹部動態升級為 ADMIN/EDITOR 時可直接寫入）
  const bindDevice = (email: string, token: string, tag: string) => {
    const reg = app.dispatch({
      action: 'auth.approveDevice',
      auth: ownerAuth,
      payload: { targetEmail: email, deviceId: `dev-${tag}`, stableFingerprintHash: `fp-${tag}` },
    });
    const d = reg.data as { deviceId: string; deviceToken: string };
    return { idToken: token, deviceId: d.deviceId, deviceToken: d.deviceToken, stableFingerprintHash: `fp-${tag}` };
  };

  const presAuth = bindDevice(users.pres.email, users.pres.token, 'pres');
  const vpmAuth = bindDevice(users.vpm.email, users.vpm.token, 'vpm');
  const vpprAuth = bindDevice(users.vppr.email, users.vppr.token, 'vppr');
  const memberAuth = { idToken: users.member.token };

  return { env, app, ownerAuth, presAuth, vpmAuth, vpprAuth, memberAuth };
}

describe('Phase 1 — 分會敏感設定與 7 月幹部任期特定區塊權限 (AC-USER-01 ~ AC-USER-03)', () => {
  it('AC-USER-01：5~6 月預建 UPCOMING 幹部表不提前生效，7 月 activateTerm 交接後即時切換系統角色與區塊權限', () => {
    const { app, ownerAuth, presAuth, vpmAuth, vpprAuth } = setupPhase1Sandbox();

    // 1. 預建 2026-2027（7/1~隔年6/30）UPCOMING 幹部表：尚未生效前 VPM 仍為一般 MEMBER
    const createUpcoming = app.dispatch({
      action: 'club.officer.upsertTerm',
      auth: ownerAuth,
      payload: {
        term: {
          termId: '2026-2027',
          label: '第 12 屆',
          status: 'UPCOMING',
          assignments: [
            { officerRole: 'pres', memberId: 'TM-001' },
            { officerRole: 'vpm', memberId: 'TM-002' },
            { officerRole: 'vppr', memberId: 'TM-003' },
          ],
        },
      },
    });
    expect(createUpcoming.ok).toBe(true);

    const beforeHandover = app.dispatch({ action: 'club.profile.getSelf', auth: vpmAuth });
    expect(beforeHandover.ok).toBe(true);
    expect(beforeHandover.meta.role).toBe('MEMBER');
    expect((beforeHandover.data as ClubSelfProfileResult).effectiveScopes).toEqual([]);

    // 2. 7 月交接啟用 2026-2027 -> pres 變 ADMIN，vpm/vppr 變 EDITOR 且各自取得對應區塊權限
    const activate = app.dispatch({
      action: 'club.officer.activateTerm',
      auth: ownerAuth,
      payload: { termId: '2026-2027' },
    });
    expect(activate.ok).toBe(true);

    const presSelf = app.dispatch({ action: 'club.profile.getSelf', auth: presAuth });
    expect(presSelf.meta.role).toBe('ADMIN');
    expect((presSelf.data as ClubSelfProfileResult).effectiveScopes).toContain('settings.write');

    const vpmSelf = app.dispatch({ action: 'club.profile.getSelf', auth: vpmAuth });
    expect(vpmSelf.meta.role).toBe('EDITOR');
    expect((vpmSelf.data as ClubSelfProfileResult).effectiveScopes).toEqual(['roster.write', 'guests.write']);

    const vpprSelf = app.dispatch({ action: 'club.profile.getSelf', auth: vpprAuth });
    expect(vpprSelf.meta.role).toBe('EDITOR');
    expect((vpprSelf.data as ClubSelfProfileResult).effectiveScopes).toEqual(['media.write']);

    // 3. 非會員系統 OWNER 呼叫 club.profile.getSelf 不應 404，安全回傳 member=null + 完整 effectiveScopes
    const ownerSelf = app.dispatch({ action: 'club.profile.getSelf', auth: ownerAuth });
    expect(ownerSelf.ok).toBe(true);
    expect((ownerSelf.data as ClubSelfProfileResult).member).toBeNull();
    expect((ownerSelf.data as ClubSelfProfileResult).canEditSelf).toBe(false);
    expect((ownerSelf.data as ClubSelfProfileResult).effectiveScopes).toContain('settings.write');

    // 4. 次年 7 月交接給 2027-2028（TM-004 接下任會長，但 TM-004 尚未綁定 2FA 設備！）
    const nextTerm = app.dispatch({
      action: 'club.officer.upsertTerm',
      auth: presAuth,
      payload: {
        term: {
          termId: '2027-2028',
          label: '第 13 屆',
          status: 'UPCOMING',
          assignments: [{ officerRole: 'pres', memberId: 'TM-004' }],
        },
      },
    });
    expect(nextTerm.ok).toBe(true);

    // 4a. 交接前預檢 dryRun=true 回報 ready=false；正式交接未過必拋 ERR_CLUB_HANDOVER_PRECHECK_FAILED 且現任會長權限不轉移
    const precheckFail = app.dispatch({
      action: 'club.officer.activateTerm',
      auth: presAuth,
      payload: { termId: '2027-2028', dryRun: true },
    });
    expect(precheckFail.ok).toBe(true);
    expect((precheckFail.data as { ready: boolean; blockingReasons: string[] }).ready).toBe(false);

    const blockedHandover = app.dispatch({
      action: 'club.officer.activateTerm',
      auth: presAuth,
      payload: { termId: '2027-2028' },
    });
    expect(blockedHandover.ok).toBe(false);
    expect(blockedHandover.code).toBe('ERR_CLUB_HANDOVER_PRECHECK_FAILED');
    // 現任會長仍保有 ADMIN，不會鎖死！
    expect(app.dispatch({ action: 'club.profile.getSelf', auth: presAuth }).meta.role).toBe('ADMIN');

    // 4b. 現任會長於交接前先呼叫 auth.approveDevice 預先核准下任會長 (TM-004) 設備 -> 再交接成功！
    const approveIncoming = app.dispatch({
      action: 'auth.approveDevice',
      auth: presAuth,
      payload: { targetEmail: 'member@club.local', deviceId: 'dev-m4', stableFingerprintHash: 'fp-m4' },
    });
    expect(approveIncoming.ok).toBe(true);

    const handoverNext = app.dispatch({
      action: 'club.officer.activateTerm',
      auth: presAuth,
      payload: { termId: '2027-2028' },
    });
    expect(handoverNext.ok).toBe(true);
    expect((handoverNext.data as { archivedTermIds: string[] }).archivedTermIds).toEqual(['2026-2027']);

    const vpmAfterStepDown = app.dispatch({ action: 'club.profile.getSelf', auth: vpmAuth });
    expect(vpmAfterStepDown.meta.role).toBe('MEMBER');
    expect((vpmAfterStepDown.data as ClubSelfProfileResult).effectiveScopes).toEqual([]);
  });

  it('AC-USER-02：幹部特定區塊權限嚴格隔離，且嚴禁透過 extraScopes 下放 settings.write 給非會長', () => {
    const { app, ownerAuth, vpprAuth } = setupPhase1Sandbox();

    // 嘗試把 settings.write 透過 extraScopes 塞給 vppr -> 必遭驗證攔截
    const illegalGrant = app.dispatch({
      action: 'club.officer.upsertTerm',
      auth: ownerAuth,
      payload: {
        term: {
          termId: '2026-2027',
          status: 'CURRENT',
          assignments: [
            { officerRole: 'pres', memberId: 'TM-001' },
            { officerRole: 'vppr', memberId: 'TM-003', extraScopes: ['settings.write'] },
          ],
        },
      },
    });
    expect(illegalGrant.ok).toBe(false);
    expect(illegalGrant.code).toBe('ERR_CLUB_SCOPE_FORBIDDEN');

    // 合法設定 vppr（僅 media.write）
    const okTerm = app.dispatch({
      action: 'club.officer.upsertTerm',
      auth: ownerAuth,
      payload: {
        term: {
          termId: '2026-2027',
          status: 'CURRENT',
          assignments: [
            { officerRole: 'pres', memberId: 'TM-001' },
            { officerRole: 'vppr', memberId: 'TM-003' },
          ],
        },
      },
    });
    expect(okTerm.ok).toBe(true);

    // vppr 嘗試修改會員名冊 -> 遭 ERR_CLUB_SCOPE_FORBIDDEN 攔截
    const vpprEditMember = app.dispatch({
      action: 'club.member.upsert',
      auth: vpprAuth,
      payload: { member: { memberId: 'TM-004', nameZh: '越權修改' } },
    });
    expect(vpprEditMember.ok).toBe(false);
    expect(vpprEditMember.code).toBe('ERR_CLUB_SCOPE_FORBIDDEN');

    // vppr 嘗試修改分會敏感設定 -> 遭 ERR_CORE_AUTHZ_FORBIDDEN 攔截
    const vpprEditSettings = app.dispatch({
      action: 'club.settings.update',
      auth: vpprAuth,
      payload: { patch: { clubCode: 'HACK' }, changeReason: '測試越權' },
    });
    expect(vpprEditSettings.ok).toBe(false);
    expect(vpprEditSettings.code).toBe('ERR_CORE_AUTHZ_FORBIDDEN');
  });

  it('AC-USER-03：會長更新分會代號/ID/中英文名與彈性創立年份（僅填年份不偽造日期），必填 changeReason 並更新公開投影與稽核', () => {
    const { app, ownerAuth, presAuth } = setupPhase1Sandbox();

    app.dispatch({
      action: 'club.officer.upsertTerm',
      auth: ownerAuth,
      payload: {
        term: {
          termId: '2026-2027',
          label: '第 12 屆',
          status: 'CURRENT',
          assignments: [{ officerRole: 'pres', memberId: 'TM-001' }],
        },
      },
    });

    // 1. 缺 changeReason 必遭攔截
    const missingReason = app.dispatch({
      action: 'club.settings.update',
      auth: presAuth,
      payload: {
        patch: { clubCode: 'TATC', clubId: '00123456', clubName: '示範演講會', 'clubName--en': 'Demo Club' },
      },
    });
    expect(missingReason.ok).toBe(false);
    expect(missingReason.code).toBe('ERR_CLUB_CHANGE_REASON_REQUIRED');

    // 2. foundedYear 與 foundedDate 年份矛盾必遭攔截
    const mismatchYear = app.dispatch({
      action: 'club.settings.update',
      auth: presAuth,
      payload: {
        patch: { foundedYear: 1998, foundedDate: '1999-05' },
        changeReason: '校正創立時間',
      },
    });
    expect(mismatchYear.ok).toBe(false);
    expect(mismatchYear.code).toBe('ERR_CLUB_INVALID_PAYLOAD');

    // 3. 合法更新（只知創立年份 1998，不填 foundedDate）
    const okUpdate = app.dispatch({
      action: 'club.settings.update',
      auth: presAuth,
      payload: {
        patch: {
          clubCode: 'TATC',
          clubId: '00123456',
          clubName: '演講展示分會',
          'clubName--en': 'Demo Speaking Club',
          foundedYear: 1998,
          district: 'D67',
        },
        changeReason: '初始化分會正式代號與創立年份',
      },
    });
    expect(okUpdate.ok).toBe(true);

    // 驗證公開投影立即同步且零 TM-XXX 外洩
    const pubInfoRes = app.dispatch({
      action: 'view.public',
      httpMethod: 'GET',
      payload: { fileName: 'club-public-info.json' },
    });
    expect(pubInfoRes.ok).toBe(true);
    const pubInfo = pubInfoRes.data as ClubPublicInfoView;
    expect(pubInfo.clubCode).toBe('TATC');
    expect(pubInfo.clubId).toBe('00123456');
    expect(pubInfo.foundedYear).toBe(1998);
    expect(pubInfo.foundedDate).toBeUndefined();
    expect(pubInfo.currentOfficers[0].displayName).toBe('Alex');
    expect(JSON.stringify(pubInfo)).not.toContain('TM-001');

    // 驗證 WAL 稽核日誌留存 CLUB_SETTINGS_UPDATE
    const auditRes = app.dispatch({ action: 'audit.list', auth: ownerAuth, payload: { limit: 20 } });
    expect(auditRes.ok).toBe(true);
    expect((auditRes.data as Array<{ action: string }>).some((e) => e.action === 'CLUB_SETTINGS_UPDATE')).toBe(true);
  });
});
