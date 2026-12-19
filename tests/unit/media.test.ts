import { installGasMockEnv } from 'gas-core/testing';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import type { ClubMemberPhotoMeta, ClubPublicMembersView } from '../../src/types';

const TEST_CLIENT_ID = 'club-media-client.apps.googleusercontent.com';

// 1x1 合法 PNG（含真實 PNG 魔術數字 89 50 4E 47）
const VALID_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

function setupMediaSandbox() {
  const env = installGasMockEnv({ effectiveUserEmail: 'owner@club.local' });
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  env.props['GBASE:SYS:GOOGLE_CLIENT_ID'] = TEST_CLIENT_ID;
  env.props['GBASE:SYS:BACKUP_EMAIL'] = 'backup@club.local';

  const users = {
    owner: { token: 'tok-owner', email: 'owner@club.local', sub: 'sub-owner' },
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

  app.dispatch({
    action: 'club.member.upsert',
    auth: ownerAuth,
    payload: { member: { memberId: 'TM-001', nameZh: '陳公關', nickname: 'VPPR' }, linkEmail: users.vppr.email },
  });
  app.dispatch({
    action: 'club.member.upsert',
    auth: ownerAuth,
    payload: {
      member: { memberId: 'TM-002', nameZh: '林講者', nameEn: 'Grace Lin', nickname: 'Grace', allowPublicPhoto: false },
      linkEmail: users.member.email,
    },
  });
  app.dispatch({
    action: 'club.officer.upsertTerm',
    auth: ownerAuth,
    payload: {
      term: {
        termId: '2026-2027',
        status: 'CURRENT',
        assignments: [{ officerRole: 'vppr', memberId: 'TM-001' }],
      },
    },
  });

  const regVppr = app.dispatch({
    action: 'auth.approveDevice',
    auth: ownerAuth,
    payload: { targetEmail: users.vppr.email, deviceId: 'dev-vppr', stableFingerprintHash: 'fp-vppr' },
  });
  const vpprData = regVppr.data as { deviceId: string; deviceToken: string };
  const vpprAuth = {
    idToken: users.vppr.token,
    deviceId: vpprData.deviceId,
    deviceToken: vpprData.deviceToken,
    stableFingerprintHash: 'fp-vppr',
  };

  return { env, app, ownerAuth, vpprAuth, memberAuth: { idToken: users.member.token } };
}

describe('Phase 1 — Avatar 與多張海報大頭照獨立儲存、安全防呆與隱私授權 (AC-USER-07 ~ AC-USER-09)', () => {
  it('AC-USER-07：圖片獨立存檔不塞進名冊 JSON，並嚴格攔截 SVG、偽造標頭、超容量與超過 5 張上限', () => {
    const { env, app, memberAuth } = setupMediaSandbox();

    // 1. SVG 防 XSS 攔截
    const svgRes = app.dispatch({
      action: 'club.media.uploadPhoto',
      auth: memberAuth,
      payload: {
        kind: 'avatar',
        mimeType: 'image/svg+xml',
        dataBase64: Buffer.from('<svg><script>alert(1)</script></svg>').toString('base64'),
      },
    });
    expect(svgRes.ok).toBe(false);
    expect(svgRes.code).toBe('ERR_CLUB_UNSAFE_MEDIA_TYPE');

    // 2. 偽造 PNG 宣告但實際為純文字 -> 魔術數字攔截
    const fakePng = app.dispatch({
      action: 'club.media.uploadPhoto',
      auth: memberAuth,
      payload: {
        kind: 'avatar',
        mimeType: 'image/png',
        dataBase64: Buffer.from('not-a-real-png-at-all-123456').toString('base64'),
      },
    });
    expect(fakePng.ok).toBe(false);
    expect(fakePng.code).toBe('ERR_CLUB_UNSAFE_MEDIA_TYPE');

    // 3. 超過 100KB Avatar 上限攔截（前綴為合法 PNG 魔術數字但總長 > 100KB）
    const oversizedBuf = Buffer.concat([Buffer.from(VALID_PNG_B64, 'base64'), Buffer.alloc(102 * 1024)]);
    const tooLarge = app.dispatch({
      action: 'club.media.uploadPhoto',
      auth: memberAuth,
      payload: {
        kind: 'avatar',
        mimeType: 'image/png',
        dataBase64: oversizedBuf.toString('base64'),
      },
    });
    expect(tooLarge.ok).toBe(false);
    expect(tooLarge.code).toBe('ERR_CLUB_MEDIA_TOO_LARGE');

    // 4. 上傳合法 Avatar + 連續上傳 5 張海報大頭照 -> 第 6 張遭上限攔截
    const avatarOk = app.dispatch({
      action: 'club.media.uploadPhoto',
      auth: memberAuth,
      payload: { kind: 'avatar', mimeType: 'image/png', dataBase64: VALID_PNG_B64, label: '個人頭像' },
    });
    expect(avatarOk.ok).toBe(true);

    for (let i = 1; i <= 5; i++) {
      const p = app.dispatch({
        action: 'club.media.uploadPhoto',
        auth: memberAuth,
        payload: { kind: 'poster', mimeType: 'image/png', dataBase64: VALID_PNG_B64, label: `海報照 ${i}` },
      });
      expect(p.ok).toBe(true);
    }

    const sixth = app.dispatch({
      action: 'club.media.uploadPhoto',
      auth: memberAuth,
      payload: { kind: 'poster', mimeType: 'image/png', dataBase64: VALID_PNG_B64, label: '第 6 張' },
    });
    expect(sixth.ok).toBe(false);
    expect(sixth.code).toBe('ERR_CLUB_MEDIA_LIMIT_EXCEEDED');

    // 5. 確認 club-members.json 本身不含圖片 Base64 字串（徹底獨立儲存）
    const rawMembersJson = env.getRawFileContent(['site', 'default', 'data', 'club-members.json']);
    expect(rawMembersJson).toBeTruthy();
    expect(rawMembersJson).not.toContain(VALID_PNG_B64);
  });

  it('AC-USER-08 & AC-USER-09：刪除預設海報照自動遞補、未授權公開前僅本人與公關可讀、開啟授權後公開海報可讀且零個資外洩', () => {
    const { app, vpprAuth, memberAuth } = setupMediaSandbox();

    const p1 = app.dispatch({
      action: 'club.media.uploadPhoto',
      auth: memberAuth,
      payload: { kind: 'poster', mimeType: 'image/png', dataBase64: VALID_PNG_B64, label: '正式西裝' },
    });
    const p2 = app.dispatch({
      action: 'club.media.uploadPhoto',
      auth: memberAuth,
      payload: { kind: 'poster', mimeType: 'image/png', dataBase64: VALID_PNG_B64, label: '活潑風格' },
    });
    const photo1 = (p1.data as { photo: ClubMemberPhotoMeta }).photo;
    const photo2 = (p2.data as { photo: ClubMemberPhotoMeta }).photo;
    expect(photo1.isDefault).toBe(true);
    expect(photo2.isDefault).toBe(false);

    // 1. allowPublicPhoto=false 時：GUEST 讀圖遭 ERR_CLUB_MEDIA_FORBIDDEN；VPPR (media.write) 與本人可讀
    const guestDenied = app.dispatch({
      action: 'club.media.getPhoto',
      payload: { memberId: 'TM-002', photoId: photo1.photoId },
    });
    expect(guestDenied.ok).toBe(false);
    expect(guestDenied.code).toBe('ERR_CLUB_MEDIA_FORBIDDEN');

    const vpprRead = app.dispatch({
      action: 'club.media.getPhoto',
      auth: vpprAuth,
      payload: { memberId: 'TM-002', photoId: photo1.photoId },
    });
    expect(vpprRead.ok).toBe(true);
    expect((vpprRead.data as { dataBase64: string }).dataBase64).toBe(VALID_PNG_B64);

    // 2. 刪除預設第 1 張 -> 第 2 張自動遞補為 isDefault=true
    const del1 = app.dispatch({
      action: 'club.media.deletePhoto',
      auth: memberAuth,
      payload: { kind: 'poster', photoId: photo1.photoId },
    });
    expect(del1.ok).toBe(true);
    const remaining = (del1.data as { posterPhotos: ClubMemberPhotoMeta[] }).posterPhotos;
    expect(remaining).toHaveLength(1);
    expect(remaining[0].photoId).toBe(photo2.photoId);
    expect(remaining[0].isDefault).toBe(true);

    // 3. 會員開啟 allowPublicPhoto=true -> 公開投影出現 defaultPosterPhotoId 且 GUEST 可讀第 2 張，且零 TM-XXX/Email
    app.dispatch({
      action: 'club.profile.updateSelf',
      auth: memberAuth,
      payload: { allowPublicPhoto: true },
    });

    const pubMembers = app.dispatch({
      action: 'view.public',
      httpMethod: 'GET',
      payload: { fileName: 'club-public-members.json' },
    });
    expect(pubMembers.ok).toBe(true);
    const pubData = pubMembers.data as ClubPublicMembersView;
    const gracePub = pubData.members.find((m) => m.displayName === 'Grace');
    expect(gracePub?.defaultPosterPhotoId).toBe(photo2.photoId);
    expect(JSON.stringify(pubData)).not.toContain('TM-002');
    expect(JSON.stringify(pubData)).not.toContain('member@club.local');

    // 4. GUEST 僅憑公開視圖取得之不透明 photoId（不帶 memberId）即可安全取圖
    const guestAllowed = app.dispatch({
      action: 'club.media.getPhoto',
      payload: { photoId: gracePub!.defaultPosterPhotoId },
    });
    expect(guestAllowed.ok).toBe(true);
    expect((guestAllowed.data as { dataBase64: string }).dataBase64).toBe(VALID_PNG_B64);
  });
});
