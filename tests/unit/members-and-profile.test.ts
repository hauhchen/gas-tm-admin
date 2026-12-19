import { installGasMockEnv } from 'gas-core/testing';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import type { ClubMemberRecord } from '../../src/types';

const TEST_CLIENT_ID = 'club-member-client.apps.googleusercontent.com';

function setupMembersSandbox() {
  const env = installGasMockEnv({ effectiveUserEmail: 'owner@club.local' });
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  env.props['GBASE:SYS:GOOGLE_CLIENT_ID'] = TEST_CLIENT_ID;
  env.props['GBASE:SYS:BACKUP_EMAIL'] = 'backup@club.local';

  const users = {
    owner: { token: 'tok-owner', email: 'owner@club.local', sub: 'sub-owner' },
    vpm: { token: 'tok-vpm', email: 'vpm@club.local', sub: 'sub-vpm' },
    treas: { token: 'tok-treas', email: 'treas@club.local', sub: 'sub-treas' },
    m1: { token: 'tok-m1', email: 'm1@club.local', sub: 'sub-m1' },
    m2: { token: 'tok-m2', email: 'm2@club.local', sub: 'sub-m2' },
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

  for (const row of [
    { id: 'TM-001', zh: '林會員長', en: 'Vpm Lin', nick: 'Vpm', email: users.vpm.email },
    { id: 'TM-002', zh: '周財務', en: 'Treas Chou', nick: 'Treas', email: users.treas.email },
    { id: 'TM-003', zh: '張小明', en: 'Ming Chang', nick: 'Ming', email: users.m1.email },
    { id: 'TM-004', zh: '李小華', en: 'Hua Lee', nick: 'Hua', email: users.m2.email },
  ]) {
    app.dispatch({
      action: 'club.member.upsert',
      auth: ownerAuth,
      payload: {
        member: { memberId: row.id, nameZh: row.zh, nameEn: row.en, nickname: row.nick },
        linkEmail: row.email,
      },
    });
  }

  app.dispatch({
    action: 'club.officer.upsertTerm',
    auth: ownerAuth,
    payload: {
      term: {
        termId: '2026-2027',
        status: 'CURRENT',
        assignments: [
          { officerRole: 'vpm', memberId: 'TM-001' },
          { officerRole: 'treas', memberId: 'TM-002' },
        ],
      },
    },
  });

  const bind = (email: string, token: string, tag: string) => {
    const reg = app.dispatch({
      action: 'auth.approveDevice',
      auth: ownerAuth,
      payload: { targetEmail: email, deviceId: `dev-${tag}`, stableFingerprintHash: `fp-${tag}` },
    });
    const d = reg.data as { deviceId: string; deviceToken: string };
    return { idToken: token, deviceId: d.deviceId, deviceToken: d.deviceToken, stableFingerprintHash: `fp-${tag}` };
  };

  return {
    app,
    ownerAuth,
    vpmAuth: bind(users.vpm.email, users.vpm.token, 'vpm'),
    treasAuth: bind(users.treas.email, users.treas.token, 'treas'),
    m1Auth: { idToken: users.m1.token },
    m2Auth: { idToken: users.m2.token },
  };
}

describe('Phase 1 — 會員自助設定、只增不刪與 4/10 月會籍繳費結算 (AC-USER-04 ~ AC-USER-06)', () => {
  it('AC-USER-04：一般會員可自助更新暱稱／英文名／公開偏好，嘗試修改正式中文名或狀態必遭攔截', () => {
    const { app, m1Auth } = setupMembersSandbox();

    // 1. 合法自助修改
    const okSelf = app.dispatch({
      action: 'club.profile.updateSelf',
      auth: m1Auth,
      payload: { nickname: 'Sunny Ming', nameEn: 'Sunny M. Chang', allowPublicPhoto: true },
    });
    expect(okSelf.ok).toBe(true);
    expect((okSelf.data as ClubMemberRecord).nickname).toBe('Sunny Ming');
    expect((okSelf.data as ClubMemberRecord).allowPublicPhoto).toBe(true);

    // 2. 企圖改正式中文名 -> ERR_CLUB_FIELD_FORBIDDEN
    const badZh = app.dispatch({
      action: 'club.profile.updateSelf',
      auth: m1Auth,
      payload: { nameZh: '偷改名字' },
    });
    expect(badZh.ok).toBe(false);
    expect(badZh.code).toBe('ERR_CLUB_FIELD_FORBIDDEN');

    // 3. 企圖改會員狀態 -> ERR_CLUB_FIELD_FORBIDDEN
    const badStatus = app.dispatch({
      action: 'club.profile.updateSelf',
      auth: m1Auth,
      payload: { membershipStatus: 'INACTIVE' },
    });
    expect(badStatus.ok).toBe(false);
    expect(badStatus.code).toBe('ERR_CLUB_FIELD_FORBIDDEN');
  });

  it('AC-USER-05：透過 ssot.mutate 企圖刪除既有永久會員編號 TM-001 必遭 onBeforeValidate 攔截', () => {
    const { app, ownerAuth } = setupMembersSandbox();

    const list = app.dispatch({ action: 'club.member.list', auth: ownerAuth });
    const data = list.data as { periods: unknown[]; members: ClubMemberRecord[]; lastUpdated: string };
    const withoutFirst = data.members.filter((m) => m.memberId !== 'TM-001');

    const delAttempt = app.dispatch({
      action: 'ssot.mutate',
      auth: ownerAuth,
      payload: {
        zone: 'data',
        fileName: 'club-members.json',
        data: { periods: data.periods, members: withoutFirst, updatedAt: new Date().toISOString() },
        expectedLastUpdated: data.lastUpdated,
      },
    });
    expect(delAttempt.ok).toBe(false);
    expect(delAttempt.code).toBe('ERR_CLUB_MEMBER_DELETE_FORBIDDEN');
  });

  it('AC-USER-06：4/10 月繳費確認與結算（當屆幹部衝突防呆、非正式會員保留唯讀瀏覽但禁止編輯）', () => {
    const { app, vpmAuth, treasAuth, m1Auth, m2Auth } = setupMembersSandbox();

    // 1. 財務 (finance.write) 登錄 2026-10 已繳費名單：先只登錄 TM-001 與 TM-003（尚漏當屆財務 TM-002 與一般會員 TM-004）
    const dues1 = app.dispatch({
      action: 'club.member.confirmDues',
      auth: treasAuth,
      payload: { periodId: '2026-10', memberIds: ['TM-001', 'TM-003'] },
    });
    expect(dues1.ok).toBe(true);

    // 2. VPM 先跑 dryRun 預覽 -> 應回報未繳名單與當屆幹部衝突 (TM-002)
    const dry = app.dispatch({
      action: 'club.member.settlePeriod',
      auth: vpmAuth,
      payload: { periodId: '2026-10', dryRun: true },
    });
    expect(dry.ok).toBe(true);
    const dryData = dry.data as { unpaidMemberIds: string[]; conflictingOfficerMemberIds: string[] };
    expect(dryData.unpaidMemberIds).toEqual(['TM-002', 'TM-004']);
    expect(dryData.conflictingOfficerMemberIds).toEqual(['TM-002']);

    // 3. 若未解決當屆幹部 TM-002 直接正式結算 -> 遭 ERR_CLUB_ACTIVE_OFFICER_CONFLICT 攔截
    const blockedSettle = app.dispatch({
      action: 'club.member.settlePeriod',
      auth: vpmAuth,
      payload: { periodId: '2026-10', dryRun: false },
    });
    expect(blockedSettle.ok).toBe(false);
    expect(blockedSettle.code).toBe('ERR_CLUB_ACTIVE_OFFICER_CONFLICT');

    // 4. 補登當屆幹部 TM-002 已繳費後正式結算 -> TM-004 轉 INACTIVE，但仍保留 Google 帳號唯讀登入權限
    const dues2 = app.dispatch({
      action: 'club.member.confirmDues',
      auth: treasAuth,
      payload: { periodId: '2026-10', memberIds: ['TM-002'] },
    });
    expect(dues2.ok).toBe(true);

    const settleOk = app.dispatch({
      action: 'club.member.settlePeriod',
      auth: vpmAuth,
      payload: { periodId: '2026-10', dryRun: false },
    });
    expect(settleOk.ok).toBe(true);
    const settleData = settleOk.data as { inactivatedMemberIds: string[] };
    expect(settleData.inactivatedMemberIds).toEqual(['TM-004']);

    // 5. 驗證 TM-004 (非正式會員) 仍可登入唯讀瀏覽 (canEditSelf=false)，但不可編輯個人資料
    expect(app.dispatch({ action: 'club.profile.getSelf', auth: m1Auth }).ok).toBe(true);
    const m2Self = app.dispatch({ action: 'club.profile.getSelf', auth: m2Auth });
    expect(m2Self.ok).toBe(true);
    expect((m2Self.data as { canEditSelf: boolean }).canEditSelf).toBe(false);
    expect(app.dispatch({ action: 'club.settings.get', auth: m2Auth }).ok).toBe(true);

    const m2TryEdit = app.dispatch({
      action: 'club.profile.updateSelf',
      auth: m2Auth,
      payload: { nickname: '非正式偷改' },
    });
    expect(m2TryEdit.ok).toBe(false);
    expect(m2TryEdit.code).toBe('ERR_CORE_AUTHZ_FORBIDDEN');

    // 6. club.member.list 應附帶脫敏帳號與設備綁定摘要
    const rosterAfter = app.dispatch({ action: 'club.member.list', auth: vpmAuth });
    const listMembers = (
      rosterAfter.data as {
        members: Array<ClubMemberRecord & { accountLinked: boolean; accountStatus: string | null; deviceBound: boolean }>;
      }
    ).members;
    const tm001 = listMembers.find((m) => m.memberId === 'TM-001');
    const tm004 = listMembers.find((m) => m.memberId === 'TM-004');
    expect(tm001?.accountLinked).toBe(true);
    expect(tm001?.deviceBound).toBe(true);
    expect(tm004?.membershipStatus).toBe('INACTIVE');
    expect(tm004?.accountStatus).toBe('ACTIVE');
    expect(tm004?.deviceBound).toBe(false);
  });

  it('Code Review 回歸驗證：linkEmail 絕不降級 OWNER、1 會員僅綁 1 啟用信箱、relinkEmail 撤銷舊設備與 paidPeriodIds 防呆', () => {
    const { app, ownerAuth, vpmAuth, m1Auth } = setupMembersSandbox();

    // 1. P0：OWNER 綁定自己信箱 linkEmail 絕不可被降級為 MEMBER
    const linkOwner = app.dispatch({
      action: 'club.member.upsert',
      auth: ownerAuth,
      payload: {
        member: { memberId: 'TM-099', nameZh: '最高管理者', nickname: 'Boss' },
        linkEmail: 'owner@club.local',
      },
    });
    expect(linkOwner.ok).toBe(true);
    const ownerStatus = app.dispatch({ action: 'auth.status', auth: ownerAuth });
    expect((ownerStatus.data as { role: string; externalRef?: string }).role).toBe('OWNER');
    expect((ownerStatus.data as { externalRef?: string }).externalRef).toBe('TM-099');

    // 2. 1 會員 ↔ 1 啟用信箱唯一性：企圖幫已綁 m1@club.local 的 TM-003 再綁第二個信箱 -> ERR_CLUB_EMAIL_LINK_CONFLICT
    const dupLink = app.dispatch({
      action: 'club.member.upsert',
      auth: vpmAuth,
      payload: { member: { memberId: 'TM-003', nameZh: '張小明' }, linkEmail: 'm1-second@club.local' },
    });
    expect(dupLink.ok).toBe(false);
    expect(dupLink.code).toBe('ERR_CLUB_EMAIL_LINK_CONFLICT');

    // 3. relinkEmail 換綁 Google 信箱：同步撤銷舊信箱 (vpm@club.local) 的 2FA 設備憑證
    const relink = app.dispatch({
      action: 'club.member.relinkEmail',
      auth: ownerAuth,
      payload: { memberId: 'TM-001', newEmail: 'vpm-new@club.local' },
    });
    expect(relink.ok).toBe(true);
    const relinkData = relink.data as { oldEmails: string[]; newEmail: string; revokedDeviceCount: number };
    expect(relinkData.oldEmails).toEqual(['vpm@club.local']);
    expect(relinkData.newEmail).toBe('vpm-new@club.local');
    expect(relinkData.revokedDeviceCount).toBe(1);

    // 4. paidPeriodIds 格式防呆（僅許 YYYY-04 / YYYY-10）
    const badPeriod = app.dispatch({
      action: 'club.member.upsert',
      auth: ownerAuth,
      payload: { member: { memberId: 'TM-003', nameZh: '張小明', paidPeriodIds: ['2026-05'] } },
    });
    expect(badPeriod.ok).toBe(false);
    expect(badPeriod.code).toBe('ERR_CLUB_INVALID_PAYLOAD');
    expect(app.dispatch({ action: 'club.profile.getSelf', auth: m1Auth }).ok).toBe(true);
  });
});
