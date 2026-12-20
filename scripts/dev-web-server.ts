/**
 * @layer dev-tools
 * @responsibility gas-tm-admin 本機離線整合開發伺服器（提供 dist/web 靜態檔並以多角色演講會沙盒直連真實 51 個後端 Actions）
 * @sideEffects 啟動本機 127.0.0.1 HTTP 伺服器（僅供本機開發預覽，不進入 GAS bundle）
 * @invariants 靜態檔案請求防範路徑穿越；僅綁定 127.0.0.1 本機介面
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { installGasMockEnv } from 'gas-core/testing';
import { createApp } from '../src/app';

const PORT = Number(process.env.PORT || 3100);
const WEB_DIR = path.resolve(process.cwd(), 'dist/web');
const CLIENT_ID = 'local-dev-club.apps.googleusercontent.com';

const MIME_MAP: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

function createSeededSandbox() {
  const env = installGasMockEnv({ effectiveUserEmail: 'owner@tatc.local' });
  const futureExp = Math.floor(Date.now() / 1000) + 86400;
  env.props['GBASE:SYS:GOOGLE_CLIENT_ID'] = CLIENT_ID;
  env.props['GBASE:SYS:BACKUP_EMAIL'] = 'backup@tatc.local';

  const personas = {
    owner: { token: 'tok-owner', email: 'owner@tatc.local', sub: 'sub-owner' },
    pres: { token: 'tok-pres', email: 'pres@tatc.local', sub: 'sub-pres' },
    vpe: { token: 'tok-vpe', email: 'vpe@tatc.local', sub: 'sub-vpe' },
    vpm: { token: 'tok-vpm', email: 'vpm@tatc.local', sub: 'sub-vpm' },
    vppr: { token: 'tok-vppr', email: 'vppr@tatc.local', sub: 'sub-vppr' },
    treas: { token: 'tok-treas', email: 'treas@tatc.local', sub: 'sub-treas' },
    saa: { token: 'tok-saa', email: 'saa@tatc.local', sub: 'sub-saa' },
    member: { token: 'tok-member', email: 'member@tatc.local', sub: 'sub-member' },
  } as const;

  env.setFetchHandler((url) => {
    for (const u of Object.values(personas)) {
      if (url.includes(`id_token=${u.token}`)) {
        return {
          code: 200,
          text: JSON.stringify({
            iss: 'https://accounts.google.com',
            aud: CLIENT_ID,
            sub: u.sub,
            email: u.email,
            email_verified: true,
            exp: futureExp,
          }),
        };
      }
    }
    return { code: 200, text: JSON.stringify({ id: 'mock-social-post-1' }) };
  });

  const app = createApp();
  app.initOrVerifySystem();

  const recLog = env.logs.find((l) => l.includes('離線緊急救援碼 (僅顯示這一次): '));
  const recoveryCode = recLog!.split(': ').pop()!.trim();
  const unlock = app.dispatch({
    action: 'auth.unlockRecovery',
    auth: { idToken: personas.owner.token, deviceId: 'dev-owner' },
    payload: { recoveryCode, stableFingerprintHash: 'fp-owner' },
  });
  const ownerAuth = {
    idToken: personas.owner.token,
    deviceId: (unlock.data as { deviceId: string }).deviceId,
    deviceToken: (unlock.data as { deviceToken: string }).deviceToken,
    stableFingerprintHash: 'fp-owner',
  };

  const authByPersona: Record<string, Record<string, string>> = { owner: ownerAuth };
  const seedMembers = [
    { key: 'pres', memberId: 'TM-001', nameZh: '王會長', nameEn: 'Alex Wang', nickname: 'Alex' },
    { key: 'vpe', memberId: 'TM-002', nameZh: '林教副', nameEn: 'Bella Lin', nickname: 'Bella' },
    { key: 'vpm', memberId: 'TM-003', nameZh: '陳會副', nameEn: 'Chloe Chen', nickname: 'Chloe' },
    { key: 'vppr', memberId: 'TM-004', nameZh: '張公關', nameEn: 'David Chang', nickname: 'David' },
    { key: 'treas', memberId: 'TM-005', nameZh: '周財長', nameEn: 'Eva Chou', nickname: 'Eva' },
    { key: 'saa', memberId: 'TM-006', nameZh: '許糾察', nameEn: 'Frank Hsu', nickname: 'Frank' },
    { key: 'member', memberId: 'TM-007', nameZh: '吳會員', nameEn: 'Grace Wu', nickname: 'Grace' },
  ] as const;

  for (const m of seedMembers) {
    const u = personas[m.key];
    app.dispatch({
      action: 'club.member.upsert',
      auth: ownerAuth,
      payload: {
        member: { memberId: m.memberId, nameZh: m.nameZh, nameEn: m.nameEn, nickname: m.nickname, allowPublicPhoto: true },
        linkEmail: u.email,
      },
    });
    if (m.key === 'member') {
      authByPersona[m.key] = { idToken: u.token };
    } else {
      const reg = app.dispatch({
        action: 'auth.approveDevice',
        auth: ownerAuth,
        payload: { targetEmail: u.email, deviceId: `dev-${m.key}`, stableFingerprintHash: `fp-${m.key}` },
      });
      const d = reg.data as { deviceId: string; deviceToken: string };
      authByPersona[m.key] = {
        idToken: u.token,
        deviceId: d.deviceId,
        deviceToken: d.deviceToken,
        stableFingerprintHash: `fp-${m.key}`,
      };
    }
  }

  // 設定分會、當屆幹部、租用場地、示範例會、財務與設備種子資料
  app.dispatch({
    action: 'club.settings.update',
    auth: ownerAuth,
    payload: {
      changeReason: '本機開發沙盒初始化',
      patch: { clubCode: 'TATC', clubId: '00123456', clubName: '台北示範演講會', 'clubName--en': 'Taipei Demo Club', foundedYear: 1998 },
    },
  });
  app.dispatch({
    action: 'club.officer.upsertTerm',
    auth: ownerAuth,
    payload: {
      term: {
        termId: '2026-2027',
        label: '第 12 屆',
        status: 'CURRENT',
        assignments: [
          { officerRole: 'pres', memberId: 'TM-001' },
          { officerRole: 'vpe', memberId: 'TM-002' },
          { officerRole: 'vpm', memberId: 'TM-003' },
          { officerRole: 'vppr', memberId: 'TM-004' },
          { officerRole: 'treas', memberId: 'TM-005' },
          { officerRole: 'saa', memberId: 'TM-006' },
        ],
      },
    },
  });
  app.dispatch({
    action: 'club.venue.upsert',
    auth: authByPersona.saa,
    payload: {
      venue: {
        venueId: 'LOC-01',
        name: '台北共學空間 A 室',
        venueType: 'HYBRID',
        status: 'ACTIVE',
        address: '台北市中正區忠孝西路 100 號',
        roomInfo: '5F 502',
        mapUrl: 'https://maps.google.com/?q=taipei-room-a',
        capacity: 35,
        rentalInfo: { feeSummary: '$2,400 / 場', contactName: '林經理', contactInfo: '0988-111-222' },
      },
    },
  });
  const m1 = app.dispatch({
    action: 'club.meeting.createFromTemplate',
    auth: authByPersona.vpe,
    payload: { date: '2026-10-14', meetingNo: 'No.150', theme: '勇敢站上舞台', templateId: 'tpl-regular' },
  });
  const m1Id = (m1.data as { meeting: { meetingId: string } }).meeting.meetingId;
  app.dispatch({ action: 'club.meeting.setStatus', auth: authByPersona.vpe, payload: { meetingId: m1Id, status: 'PUBLISHED' } });

  app.dispatch({
    action: 'club.finance.entry.upsert',
    auth: authByPersona.treas,
    payload: {
      termId: '2026-2027',
      label: '第 12 屆財務帳本',
      startDate: '2026-07-01',
      openingBalances: { 'ACC-CASH': 5000, 'ACC-BANK': 28000 },
      entry: { date: '2026-10-01', type: 'INCOME', amount: 14000, accountId: 'ACC-BANK', categoryId: 'cat-dues', title: '2026-OCT 會員會費', tags: ['#會費', '#2026-OCT'] },
    },
  });
  app.dispatch({
    action: 'club.asset.upsert',
    auth: authByPersona.saa,
    payload: {
      asset: { name: 'LED 紅黃綠計時燈', category: 'TIMER', ownershipType: 'CLUB_OWNED', purchaseAmount: 3500, custodianMemberId: 'TM-006', storageLocation: 'SAA 家中', bringToRegularMeeting: true },
    },
  });
  app.dispatch({
    action: 'club.asset.upsert',
    auth: authByPersona.saa,
    payload: {
      asset: { name: 'ThinkPad 簡報筆電', category: 'LAPTOP', ownershipType: 'MEMBER_LOANED', ownerMemberId: 'TM-002', custodianMemberId: 'TM-006', storageLocation: 'SAA 家中', bringToRegularMeeting: true },
    },
  });

  return { app, authByPersona };
}

const sandbox = createSeededSandbox();

const server = http.createServer((req, res) => {
  if (req.method === 'POST') {
    let raw = '';
    req.on('data', (chunk) => {
      raw += String(chunk);
    });
    req.on('end', () => {
      try {
        const body = JSON.parse(raw || '{}') as {
          action?: string;
          idempotencyKey?: string;
          payload?: Record<string, unknown>;
          auth?: { demoPersona?: string };
        };
        const persona = body.auth?.demoPersona || 'owner';
        const auth = sandbox.authByPersona[persona] || sandbox.authByPersona.owner;
        const result = sandbox.app.dispatch({
          action: body.action || 'system.health',
          idempotencyKey: body.idempotencyKey,
          httpMethod: 'POST',
          auth,
          payload: body.payload || {},
        });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result));
      } catch (err: unknown) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, code: 'ERR_BAD_JSON', message: String(err) }));
      }
    });
    return;
  }

  const reqPath = (req.url || '/').split('?')[0];
  const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  const fullPath = path.resolve(WEB_DIR, rel);
  if (!fullPath.startsWith(WEB_DIR) || !fs.existsSync(fullPath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  const ext = path.extname(fullPath);
  res.writeHead(200, { 'Content-Type': MIME_MAP[ext] || 'application/octet-stream' });
  fs.createReadStream(fullPath).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`✅ [gas-tm-admin] 本機離線整合沙盒已啟動：http://127.0.0.1:${PORT}`);
});
