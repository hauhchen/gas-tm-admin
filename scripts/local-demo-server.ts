/**
 * gas-tm-admin 本機不聯網離線展示與模擬伺服器（直接驅動真實 gas-core + src/ 演講會業務引擎）
 * - 完全不連線 Google Drive / GAS 雲端，啟動即自動初始化並預載去識別化演講會展示假資料
 * - 100% 執行真實後端驗證鉤子（PII 攔截、在籍檢查、編輯鎖、樂觀鎖）與自動脫敏公開投影
 * - 支援 auth.demoRole 動態切換模擬角色（GUEST / MEMBER / EDITOR / ADMIN / OWNER）與 demo.reset 重置
 *
 * 使用方式：
 *   npm run ops:demo
 *   npx tsx scripts/local-demo-server.ts --port=8787 --role=ADMIN
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { BaseAuthContext, CoreApiRequest, CoreApiResponse, GasAppInstance } from 'gas-core';
import { clubCreateApp } from '../src/app';
import { installGasMockEnv } from 'gas-core/testing';

const DEMO_UI_PATH = path.resolve(process.cwd(), 'demo', 'index.html');

const cliArgs = process.argv.slice(2).reduce<Record<string, string>>((acc, arg) => {
  const m = arg.match(/^--([^=]+)=(.*)$/);
  if (m) acc[m[1]] = m[2];
  return acc;
}, {});

const PORT = Number(cliArgs.port || process.env.PORT || 8787);
const DEFAULT_ROLE = String(cliArgs.role || 'ADMIN').toUpperCase();
const MAX_BODY_BYTES = 5 * 1024 * 1024;
const DEMO_CLIENT_ID = 'offline-demo-client-id.apps.googleusercontent.com';

let appInstance: GasAppInstance;
let roleAuthMap: Record<string, BaseAuthContext> = {};

function bootstrapDemoRuntime(): CoreApiResponse {
  const env = installGasMockEnv();
  const futureExp = Math.floor(Date.now() / 1000) + 86400 * 30;
  const users = {
    OWNER: { token: 'demo-tok-owner', email: 'owner@demo.local', sub: 'sub-owner', externalRef: 'TM-002' },
    ADMIN: { token: 'demo-tok-admin', email: 'admin@demo.local', sub: 'sub-admin', externalRef: 'TM-001' },
    EDITOR: { token: 'demo-tok-editor', email: 'editor@demo.local', sub: 'sub-editor', externalRef: 'TM-003' },
    MEMBER: { token: 'demo-tok-member', email: 'member@demo.local', sub: 'sub-member', externalRef: 'TM-004' },
  } as const;

  const tokenClaims: Record<string, Record<string, unknown>> = {};
  for (const u of Object.values(users)) {
    tokenClaims[u.token] = {
      iss: 'https://accounts.google.com',
      aud: DEMO_CLIENT_ID,
      sub: u.sub,
      email: u.email,
      email_verified: true,
      exp: futureExp,
    };
  }

  env.setEffectiveUserEmail(users.OWNER.email);
  env.props['GBASE:SYS:GOOGLE_CLIENT_ID'] = DEMO_CLIENT_ID;
  env.props['GBASE:SYS:BACKUP_EMAIL'] = 'backup@demo.local';
  env.setFetchHandler((reqUrl) => {
    const match = reqUrl.match(/id_token=([^&]+)/);
    const token = match ? decodeURIComponent(match[1]) : '';
    const claims = tokenClaims[token];
    return claims
      ? { code: 200, text: JSON.stringify(claims) }
      : { code: 400, text: JSON.stringify({ error: 'invalid_token' }) };
  });

  appInstance = clubCreateApp();
  appInstance.initOrVerifySystem();

  const recoveryLog = env.logs.find((l) => l.includes('離線緊急救援碼 (僅顯示這一次): '));
  const recoveryCode = recoveryLog ? recoveryLog.split(': ').pop()!.trim() : '';

  const ownerUnlock = appInstance.dispatch({
    action: 'auth.unlockRecovery',
    auth: { idToken: users.OWNER.token, deviceId: 'demo-dev-owner' },
    payload: { recoveryCode, stableFingerprintHash: 'demo-fp-owner', deviceLabel: 'Offline Demo Owner' },
  });
  const ownerData = ownerUnlock.data as { deviceId: string; deviceToken: string };
  const ownerAuth: BaseAuthContext = {
    idToken: users.OWNER.token,
    deviceId: ownerData.deviceId,
    deviceToken: ownerData.deviceToken,
    stableFingerprintHash: 'demo-fp-owner',
  };

  appInstance.dispatch({
    action: 'authz.whitelist.upsert',
    auth: ownerAuth,
    payload: {
      email: users.OWNER.email,
      name: 'Demo OWNER',
      role: 'OWNER',
      status: 'ACTIVE',
      externalRef: users.OWNER.externalRef,
    },
  });

  roleAuthMap = { GUEST: {}, OWNER: ownerAuth };
  for (const roleName of ['ADMIN', 'EDITOR', 'MEMBER'] as const) {
    const u = users[roleName];
    appInstance.dispatch({
      action: 'authz.whitelist.upsert',
      auth: ownerAuth,
      payload: {
        email: u.email,
        name: `Demo ${roleName}`,
        role: roleName,
        status: 'ACTIVE',
        externalRef: u.externalRef,
      },
    });
    if (roleName === 'ADMIN' || roleName === 'EDITOR') {
      const reg = appInstance.dispatch({
        action: 'auth.approveDevice',
        auth: ownerAuth,
        payload: {
          targetEmail: u.email,
          deviceId: `demo-dev-${roleName.toLowerCase()}`,
          stableFingerprintHash: `demo-fp-${roleName.toLowerCase()}`,
          deviceLabel: `Offline Demo ${roleName}`,
        },
      });
      const regData = reg.data as { deviceId: string; deviceToken: string };
      roleAuthMap[roleName] = {
        idToken: u.token,
        deviceId: regData.deviceId,
        deviceToken: regData.deviceToken,
        stableFingerprintHash: `demo-fp-${roleName.toLowerCase()}`,
      };
    } else {
      roleAuthMap[roleName] = { idToken: u.token };
    }
  }

  return appInstance.dispatch({
    action: 'club.demo.seed',
    auth: ownerAuth,
    payload: {},
  });
}

interface DemoApiRequest extends CoreApiRequest {
  auth?: BaseAuthContext & { demoRole?: string };
}

function dispatchDemoRequest(reqObj: DemoApiRequest, method: 'GET' | 'POST' = 'POST'): CoreApiResponse {
  const action = String(reqObj?.action || '').trim();
  if (action === 'demo.reset') {
    const seedRes = bootstrapDemoRuntime();
    return {
      ok: true,
      requestId: String(reqObj.requestId || `demo-reset-${Date.now()}`),
      code: 'OK',
      message: '離線展示資料與演講會假資料已重置為初始狀態',
      data: seedRes.ok ? seedRes.data : { reset: true },
      meta: {
        serverTime: new Date().toISOString(),
        role: 'OWNER',
        readOnlyMode: false,
        version: '1.1.0-offline-demo',
      },
    };
  }

  const requestedRole = String(reqObj.auth?.demoRole || DEFAULT_ROLE).toUpperCase();
  const resolvedAuth: BaseAuthContext = reqObj.auth?.idToken
    ? reqObj.auth
    : method === 'GET'
      ? {}
      : roleAuthMap[requestedRole] || roleAuthMap.GUEST;

  return appInstance.dispatch({
    requestId: reqObj.requestId,
    idempotencyKey: reqObj.idempotencyKey,
    sitePath: reqObj.sitePath || 'default',
    action,
    lang: reqObj.lang || 'zh-TW',
    httpMethod: method,
    auth: resolvedAuth,
    payload: reqObj.payload || {},
  });
}

const initialSeed = bootstrapDemoRuntime();

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === 'GET') {
    const parsedUrl = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
    const queryObj: Record<string, string> = {};
    parsedUrl.searchParams.forEach((v, k) => {
      queryObj[k] = v;
    });

    if (!queryObj.action && (parsedUrl.pathname === '/' || parsedUrl.pathname === '/demo') && fs.existsSync(DEMO_UI_PATH)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(DEMO_UI_PATH, 'utf8'));
      return;
    }

    const result = dispatchDemoRequest(
      {
        action: queryObj.action || 'system.health',
        sitePath: queryObj.sitePath || 'default',
        lang: queryObj.lang || 'zh-TW',
        payload: queryObj,
      },
      'GET'
    );
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(result, null, 2));
    return;
  }

  if (req.method === 'POST') {
    let raw = '';
    let byteLen = 0;
    let aborted = false;
    req.on('data', (chunk: Buffer) => {
      byteLen += chunk.length;
      if (byteLen > MAX_BODY_BYTES) {
        aborted = true;
        res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, code: 'ERR_CORE_INVALID_REQUEST', message: '請求負載超過 5MB 上限' }));
        req.destroy();
        return;
      }
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      if (aborted) return;
      try {
        const body = (raw ? JSON.parse(raw) : {}) as DemoApiRequest;
        const result = dispatchDemoRequest(body, 'POST');
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result, null, 2));
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, code: 'ERR_CORE_INVALID_REQUEST', message: msg }));
      }
    });
    return;
  }

  res.writeHead(405);
  res.end('Method Not Allowed');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('==========================================================');
  console.log(`🚀 gas-tm-admin 本機離線展示伺服器已啟動: http://127.0.0.1:${PORT}`);
  console.log(`   👉 瀏覽器開啟後台與成品預覽頁面: http://127.0.0.1:${PORT}/`);
  console.log(`   👉 API 健康檢查 (JSON):          http://127.0.0.1:${PORT}/?action=system.health`);
  console.log('   執行引擎: 真實 gas-core + src/（記憶體沙盒）');
  console.log(`   預設模擬角色: ${DEFAULT_ROLE}（可在請求 auth.demoRole 切換 GUEST/MEMBER/EDITOR/ADMIN/OWNER）`);
  if (initialSeed.ok && initialSeed.data) {
    const s = initialSeed.data as {
      venueCount: number;
      memberCount: number;
      eventCount: number;
      guestCount: number;
    };
    console.log(
      `   已預載演講會假資料: ${s.venueCount} 場地 / ${s.memberCount} 會員 / ${s.eventCount} 例會 / ${s.guestCount} 來賓`
    );
  }
  console.log('==========================================================');
});
