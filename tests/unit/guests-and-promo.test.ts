import { installGasMockEnv } from 'gas-core/testing';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import type { ClubMeetingRecord, ClubPublicMeetingsView } from '../../src/types';

const TEST_CLIENT_ID = 'club-phase2-promo.apps.googleusercontent.com';

// 1x1 合法 PNG（含真實 PNG 魔術數字 89 50 4E 47）
const VALID_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

function setupPromoSandbox(customHooks?: Parameters<typeof createApp>[0]) {
  const env = installGasMockEnv({ effectiveUserEmail: 'owner@club.local' });
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  env.props['GBASE:SYS:GOOGLE_CLIENT_ID'] = TEST_CLIENT_ID;
  env.props['GBASE:SYS:BACKUP_EMAIL'] = 'backup@club.local';

  const users = {
    owner: { token: 'tok-owner', email: 'owner@club.local', sub: 'sub-owner' },
    vpe: { token: 'tok-vpe', email: 'vpe@club.local', sub: 'sub-vpe' },
    vpm: { token: 'tok-vpm', email: 'vpm@club.local', sub: 'sub-vpm' },
    vppr: { token: 'tok-vppr', email: 'vppr@club.local', sub: 'sub-vppr' },
    memberA: { token: 'tok-ma', email: 'ma@club.local', sub: 'sub-ma' },
    memberB: { token: 'tok-mb', email: 'mb@club.local', sub: 'sub-mb' },
  } as const;

  let webhookCallCount = 0;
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
    if (url === 'https://hooks.example.org/club-social') {
      webhookCallCount += 1;
      return {
        code: 200,
        text: JSON.stringify({ id: `ext-post-${webhookCallCount}` }),
      };
    }
    return { code: 400, text: JSON.stringify({ error: 'unexpected_url' }) };
  });

  const app = createApp(customHooks);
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

  const seedMembers = [
    { memberId: 'TM-001', nameZh: '王教副', nameEn: 'Alex Wang', nickname: 'Alex', email: users.vpe.email, allow: true },
    { memberId: 'TM-002', nameZh: '林會副', nameEn: 'Bella Lin', nickname: 'Bella', email: users.vpm.email, allow: true },
    { memberId: 'TM-003', nameZh: '陳公關', nameEn: 'Chloe Chen', nickname: 'Chloe', email: users.vppr.email, allow: true },
    { memberId: 'TM-004', nameZh: '許公開', nameEn: 'Sunny Hsu', nickname: 'Sunny', email: users.memberA.email, allow: true },
    { memberId: 'TM-005', nameZh: '吳低調', nameEn: 'Quiet Wu', nickname: 'Quiet', email: users.memberB.email, allow: false },
  ];

  for (const m of seedMembers) {
    const up = app.dispatch({
      action: 'club.member.upsert',
      auth: ownerAuth,
      payload: {
        member: {
          memberId: m.memberId,
          nameZh: m.nameZh,
          nameEn: m.nameEn,
          nickname: m.nickname,
          allowPublicPhoto: m.allow,
        },
        linkEmail: m.email,
      },
    });
    expect(up.ok).toBe(true);
  }

  const bindDevice = (email: string, token: string, tag: string) => {
    const reg = app.dispatch({
      action: 'auth.approveDevice',
      auth: ownerAuth,
      payload: { targetEmail: email, deviceId: `dev-${tag}`, stableFingerprintHash: `fp-${tag}` },
    });
    const d = reg.data as { deviceId: string; deviceToken: string };
    return { idToken: token, deviceId: d.deviceId, deviceToken: d.deviceToken, stableFingerprintHash: `fp-${tag}` };
  };

  const vpeAuth = bindDevice(users.vpe.email, users.vpe.token, 'vpe');
  const vpmAuth = bindDevice(users.vpm.email, users.vpm.token, 'vpm');
  const vpprAuth = bindDevice(users.vppr.email, users.vppr.token, 'vppr');
  const memberAAuth = { idToken: users.memberA.token };
  const memberBAuth = { idToken: users.memberB.token };

  app.dispatch({
    action: 'club.officer.upsertTerm',
    auth: ownerAuth,
    payload: {
      term: {
        termId: '2026-2027',
        label: '第 12 屆',
        status: 'CURRENT',
        assignments: [
          { officerRole: 'vpe', memberId: 'TM-001' },
          { officerRole: 'vpm', memberId: 'TM-002' },
          { officerRole: 'vppr', memberId: 'TM-003' },
        ],
      },
    },
  });

  // 為 TM-004 (allowPublicPhoto=true) 與 TM-005 (allowPublicPhoto=false) 各上傳一張海報照
  const upPhotoA = app.dispatch({
    action: 'club.media.uploadPhoto',
    auth: vpprAuth,
    payload: {
      targetMemberId: 'TM-004',
      kind: 'poster',
      label: 'Sunny 海報照',
      mimeType: 'image/png',
      dataBase64: VALID_PNG_B64,
    },
  });
  expect(upPhotoA.ok).toBe(true);
  const photoIdA = (upPhotoA.data as { photo: { photoId: string } }).photo.photoId;

  const upPhotoB = app.dispatch({
    action: 'club.media.uploadPhoto',
    auth: vpprAuth,
    payload: {
      targetMemberId: 'TM-005',
      kind: 'poster',
      label: 'Quiet 海報照',
      mimeType: 'image/png',
      dataBase64: VALID_PNG_B64,
    },
  });
  expect(upPhotoB.ok).toBe(true);
  const photoIdB = (upPhotoB.data as { photo: { photoId: string } }).photo.photoId;

  // 設定含 memberOnly Zoom 連結之場地
  const updCfg = app.dispatch({
    action: 'club.meetingConfig.update',
    auth: vpeAuth,
    payload: {
      patch: {
        venues: [
          {
            venueId: 'venue-hybrid',
            name: '台北混合場地',
            address: '台北市信義區 100 號',
            onlineMeetingUrl: 'https://zoom.us/j/999888777',
            onlineUrlMemberOnly: true,
          },
        ],
      },
    },
  });
  expect(updCfg.ok).toBe(true);

  // 建立並發佈一場例會（含 2 位講者：Sunny 公開照、Quiet 不公開照）
  const created = app.dispatch({
    action: 'club.meeting.createFromTemplate',
    auth: vpeAuth,
    payload: {
      date: '2026-11-11',
      meetingNo: 'No.160',
      venueId: 'venue-hybrid',
      theme: '雙十一演講之夜',
    },
  });
  expect(created.ok).toBe(true);
  const meeting = (created.data as { meeting: ClubMeetingRecord }).meeting;
  const patchedItems = meeting.agendaItems.map((it) => {
    if (it.anchor === 'sp-1') {
      return { ...it, assigneeMemberId: 'TM-004', speechTitle: '擁抱舞台', pathwayCode: 'PM', projectLevel: 'L1-1' };
    }
    if (it.anchor === 'sp-2') {
      return { ...it, assigneeMemberId: 'TM-005', speechTitle: '沉靜的力量', pathwayCode: 'DL', projectLevel: 'L1-2' };
    }
    return it;
  });
  const updAgenda = app.dispatch({
    action: 'club.meeting.updateAgenda',
    auth: vpeAuth,
    payload: { meetingId: meeting.meetingId, patch: { agendaItems: patchedItems } },
  });
  expect(updAgenda.ok).toBe(true);
  const pubMtg = app.dispatch({
    action: 'club.meeting.setStatus',
    auth: vpeAuth,
    payload: { meetingId: meeting.meetingId, status: 'PUBLISHED' },
  });
  expect(pubMtg.ok).toBe(true);

  return {
    env,
    app,
    ownerAuth,
    vpeAuth,
    vpmAuth,
    vpprAuth,
    memberAAuth,
    memberBAuth,
    meetingId: meeting.meetingId,
    photoIdA,
    photoIdB,
    getWebhookCallCount: () => webhookCallCount,
  };
}

describe('Phase 2 — 加密來賓、活動媒體／影片連結、脫敏海報與冪等社群發佈 (AC-MEETING-06 ~ AC-MEETING-09)', () => {
  it('AC-MEETING-06：會後來賓敏感聯絡資料加密存於 _vault/，VPPR 與一般會員無權檢視，例會與公開投影零外洩', () => {
    const { app, vpmAuth, vpprAuth, memberAAuth, meetingId } = setupPromoSandbox();

    // 1. VPM 寫入來賓詳細資料（含手機與跟進備註）
    const upsertRes = app.dispatch({
      action: 'club.guest.upsert',
      auth: vpmAuth,
      payload: {
        guest: {
          meetingId,
          publicLabel: '來賓 Sam',
          fullName: '陳山姆',
          contactInfo: '0912-345-678 / sam@guest.tw',
          source: '親友介紹',
          followUpStatus: 'CONTACTED',
          followUpNote: '對 Pathways 有高度興趣，下週提醒繳費入會',
        },
      },
    });
    expect(upsertRes.ok).toBe(true);
    expect((upsertRes.data as { syncedMeetingGuestCount: number }).syncedMeetingGuestCount).toBe(1);

    // 2. VPPR 與一般會員不得讀取 _vault 來賓名冊
    const vpprList = app.dispatch({ action: 'club.guest.list', auth: vpprAuth, payload: { year: 2026 } });
    expect(vpprList.ok).toBe(false);
    expect(vpprList.code).toBe('ERR_CLUB_SCOPE_FORBIDDEN');

    const memberList = app.dispatch({ action: 'club.guest.list', auth: memberAAuth, payload: { year: 2026 } });
    expect(memberList.ok).toBe(false);
    expect(memberList.code).toBe('ERR_CORE_AUTHZ_FORBIDDEN');

    // 3. VPM 讀取加密名冊可取得完整聯絡資訊
    const vpmList = app.dispatch({
      action: 'club.guest.list',
      auth: vpmAuth,
      payload: { year: 2026, meetingId },
    });
    expect(vpmList.ok).toBe(true);
    expect((vpmList.data as { total: number }).total).toBe(1);

    // 4. 驗證例會主檔與公開投影只同步去識別化人數與 publicLabel，零電話/全名/跟進備註
    const mtgRes = app.dispatch({ action: 'club.meeting.get', auth: memberAAuth, payload: { meetingId } });
    const mtgJson = JSON.stringify(mtgRes.data);
    expect(mtgJson).toContain('來賓 Sam');
    expect(mtgJson).not.toContain('0912-345-678');
    expect(mtgJson).not.toContain('陳山姆');
    expect(mtgJson).not.toContain('下週提醒繳費入會');

    const pubViewRes = app.dispatch({
      action: 'view.public',
      httpMethod: 'GET',
      payload: { fileName: 'club-public-meetings.json' },
    });
    const pubJson = JSON.stringify(pubViewRes.data as ClubPublicMeetingsView);
    expect(pubJson).toContain('來賓 Sam');
    expect(pubJson).not.toContain('0912-345-678');
    expect(pubJson).not.toContain('sam@guest.tw');
  });

  it('AC-MEETING-07：活動精選照魔術數字／500KB／10 張防呆且實體獨立存於 data/media/meetings/；影片連結僅接受 https://', () => {
    const { app, vpprAuth, meetingId } = setupPromoSandbox();

    // 1. 偽裝 SVG 必遭攔截
    const fakeSvgB64 = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8').toString('base64');
    const badMime = app.dispatch({
      action: 'club.promo.uploadMeetingPhoto',
      auth: vpprAuth,
      payload: { meetingId, mimeType: 'image/png', dataBase64: fakeSvgB64 },
    });
    expect(badMime.ok).toBe(false);
    expect(badMime.code).toBe('ERR_CLUB_UNSAFE_MEDIA_TYPE');

    // 2. 超過 500KB PNG 必遭攔截
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const bigPng = Buffer.concat([pngHeader, Buffer.alloc(515 * 1024, 0x01)]).toString('base64');
    const tooBig = app.dispatch({
      action: 'club.promo.uploadMeetingPhoto',
      auth: vpprAuth,
      payload: { meetingId, mimeType: 'image/png', dataBase64: bigPng },
    });
    expect(tooBig.ok).toBe(false);
    expect(tooBig.code).toBe('ERR_CLUB_MEDIA_TOO_LARGE');

    // 3. 連續上傳 10 張合法 PNG 成功，第 11 張必遭 ERR_CLUB_MEDIA_LIMIT_EXCEEDED
    for (let i = 1; i <= 10; i++) {
      const up = app.dispatch({
        action: 'club.promo.uploadMeetingPhoto',
        auth: vpprAuth,
        payload: { meetingId, label: `精選照 ${i}`, mimeType: 'image/png', dataBase64: VALID_PNG_B64 },
      });
      expect(up.ok).toBe(true);
    }
    const eleventh = app.dispatch({
      action: 'club.promo.uploadMeetingPhoto',
      auth: vpprAuth,
      payload: { meetingId, label: '第 11 張', mimeType: 'image/png', dataBase64: VALID_PNG_B64 },
    });
    expect(eleventh.ok).toBe(false);
    expect(eleventh.code).toBe('ERR_CLUB_MEDIA_LIMIT_EXCEEDED');

    // 確認例會 JSON 不含 Base64 實體
    const mtgRes = app.dispatch({ action: 'club.meeting.get', auth: vpprAuth, payload: { meetingId } });
    expect(JSON.stringify(mtgRes.data)).not.toContain(VALID_PNG_B64);

    // 4. 外部影片連結：http:// 遭拒，https:// YouTube 連結成功
    const badUrl = app.dispatch({
      action: 'club.promo.updateMediaLinks',
      auth: vpprAuth,
      payload: {
        meetingId,
        externalLinks: [{ kind: 'video', title: '不安全影片', url: 'http://example.com/v.mp4' }],
      },
    });
    expect(badUrl.ok).toBe(false);
    expect(badUrl.code).toBe('ERR_CLUB_INVALID_EXTERNAL_URL');

    const okUrl = app.dispatch({
      action: 'club.promo.updateMediaLinks',
      auth: vpprAuth,
      payload: {
        meetingId,
        externalLinks: [
          { kind: 'video', title: 'Sunny 破冰錄影', url: 'https://youtu.be/demo123', speakerMemberId: 'TM-004' },
          { kind: 'album', title: 'Google 相簿全集', url: 'https://photos.app.goo.gl/demoAlbum' },
        ],
      },
    });
    expect(okUrl.ok).toBe(true);
  });

  it('AC-MEETING-08：一鍵海報／議程渲染僅含 allowPublicPhoto=true 講者照片，絕不外洩 TM-XXX、Email 或 memberOnly Zoom 連結', () => {
    const { app, memberAAuth, meetingId, photoIdA, photoIdB } = setupPromoSandbox();

    const rendered = app.dispatch({
      action: 'club.promo.renderArtifacts',
      auth: memberAAuth,
      payload: { meetingId, lang: 'zh-TW' },
    });
    expect(rendered.ok).toBe(true);
    const data = rendered.data as {
      agendaMarkdown: string;
      agendaHtml: string;
      posterHtml: string;
      socialCopyText: string;
      speakerPhotoIds: string[];
    };

    // 僅包含 Sunny (allowPublicPhoto=true) 的照片，不含 Quiet (allowPublicPhoto=false)
    expect(data.speakerPhotoIds).toContain(photoIdA);
    expect(data.speakerPhotoIds).not.toContain(photoIdB);
    expect(data.posterHtml).toContain(photoIdA);
    expect(data.posterHtml).not.toContain(photoIdB);

    // 全程零內部編號、零 Email、零 memberOnly Zoom 連結
    const allText = `${data.agendaMarkdown}\n${data.agendaHtml}\n${data.posterHtml}\n${data.socialCopyText}`;
    expect(allText).toContain('雙十一演講之夜');
    expect(allText).not.toContain('TM-004');
    expect(allText).not.toContain('TM-005');
    expect(allText).not.toContain('ma@club.local');
    expect(allText).not.toContain('https://zoom.us/j/999888777');
  });

  it('AC-MEETING-09：社群 API 發佈支援 dryRun、onBeforeSocialPublish 防外洩守衛、強制 idempotencyKey 與重試冪等防護', () => {
    const { app, ownerAuth, vpprAuth, meetingId, getWebhookCallCount } = setupPromoSandbox();

    // 1. 先透過系統 OWNER 寫入 _vault/club-social-channels.enc.json（設定 webhook 通道）
    const cfgChannel = app.dispatch({
      action: 'ssot.mutate',
      auth: ownerAuth,
      payload: {
        zone: '_vault',
        fileName: 'club-social-channels.enc.json',
        data: {
          channels: [
            {
              channelId: 'club-webhook',
              channelType: 'webhook',
              label: '分會官網 Webhook',
              enabled: true,
              endpointUrl: 'https://hooks.example.org/club-social',
            },
          ],
          updatedAt: new Date().toISOString(),
        },
      },
    });
    expect(cfgChannel.ok).toBe(true);

    // 2. 文案含內部 TM-004 編號 -> 被 onBeforeSocialPublish 攔截
    const leakTry = app.dispatch({
      action: 'club.promo.publishSocial',
      auth: vpprAuth,
      payload: {
        meetingId,
        channelType: 'webhook',
        channelId: 'club-webhook',
        text: '歡迎參加例會！講者 TM-004 登場',
        dryRun: true,
      },
    });
    expect(leakTry.ok).toBe(false);
    expect(leakTry.code).toBe('ERR_CLUB_INVALID_PAYLOAD');

    // 3. dryRun=true 預覽：不須 idempotencyKey 且不發送外部 HTTP 請求
    const dryRes = app.dispatch({
      action: 'club.promo.publishSocial',
      auth: vpprAuth,
      payload: {
        meetingId,
        channelType: 'webhook',
        channelId: 'club-webhook',
        text: '歡迎參加 11/11 雙十一演講之夜！',
        dryRun: true,
      },
    });
    expect(dryRes.ok).toBe(true);
    expect((dryRes.data as { dryRun: boolean }).dryRun).toBe(true);
    expect(getWebhookCallCount()).toBe(0);

    // 4. 正式發佈（dryRun=false）缺 idempotencyKey 必遭中介層攔截
    const noKeyRes = app.dispatch({
      action: 'club.promo.publishSocial',
      auth: vpprAuth,
      payload: {
        meetingId,
        channelType: 'webhook',
        channelId: 'club-webhook',
        text: '歡迎參加 11/11 雙十一演講之夜！',
        dryRun: false,
      },
    });
    expect(noKeyRes.ok).toBe(false);
    expect(noKeyRes.code).toBe('ERR_CLUB_INVALID_PAYLOAD');
    expect(getWebhookCallCount()).toBe(0);

    // 5. 攜帶 idempotencyKey 正式發佈 -> 呼叫外部 Webhook 1 次並寫入 publishLogs[]；重播相同 key 不重複呼叫！
    const firstPub = app.dispatch({
      action: 'club.promo.publishSocial',
      idempotencyKey: 'social-pub-20261111-01',
      auth: vpprAuth,
      payload: {
        meetingId,
        channelType: 'webhook',
        channelId: 'club-webhook',
        text: '歡迎參加 11/11 雙十一演講之夜！',
        dryRun: false,
      },
    });
    expect(firstPub.ok).toBe(true);
    expect(getWebhookCallCount()).toBe(1);

    const replayPub = app.dispatch({
      action: 'club.promo.publishSocial',
      idempotencyKey: 'social-pub-20261111-01',
      auth: vpprAuth,
      payload: {
        meetingId,
        channelType: 'webhook',
        channelId: 'club-webhook',
        text: '歡迎參加 11/11 雙十一演講之夜！',
        dryRun: false,
      },
    });
    expect(replayPub.ok).toBe(true);
    expect(getWebhookCallCount()).toBe(1); // 冪等命中，絕對不會重複發文！

    const mtgAfter = app.dispatch({ action: 'club.meeting.get', auth: vpprAuth, payload: { meetingId } });
    const logs = (mtgAfter.data as { meeting: ClubMeetingRecord }).meeting.promotion.publishLogs;
    expect(logs.length).toBe(1);
    expect(logs[0].status).toBe('SUCCESS');
    expect(logs[0].externalPostId).toBe('ext-post-1');
    expect((firstPub.data as { logPersisted: boolean }).logPersisted).toBe(true);
  });

  it('Code Review 回歸：非法 year 遭拒、自訂 ClubMeetingHooks 不覆寫防外洩守衛、外部發文遇鎖衝突不觸發重試重複發文', () => {
    const customStatusEvents: string[] = [];
    const { app, ownerAuth, vpeAuth, vpmAuth, vpprAuth, meetingId, getWebhookCallCount } = setupPromoSandbox({
      onMeetingStatusChanged: (_ctx, mtg, fromS, toS) => {
        customStatusEvents.push(`${mtg.meetingId}:${fromS}->${toS}`);
      },
    });

    // 1. club.guest.list / upsert 非法 year 必遭 ERR_CLUB_INVALID_PAYLOAD 攔截
    const badYearList = app.dispatch({
      action: 'club.guest.list',
      auth: vpmAuth,
      payload: { year: '2026/../evil' },
    });
    expect(badYearList.ok).toBe(false);
    expect(badYearList.code).toBe('ERR_CLUB_INVALID_PAYLOAD');

    const badYearUpsert = app.dispatch({
      action: 'club.guest.upsert',
      auth: vpmAuth,
      payload: { year: 1800, guest: { meetingId, publicLabel: '來賓 X' } },
    });
    expect(badYearUpsert.ok).toBe(false);
    expect(badYearUpsert.code).toBe('ERR_CLUB_INVALID_PAYLOAD');

    // 2. 注入自訂 onMeetingStatusChanged 時，預設 CLUB_MEETING_STATUS_CHANGE WAL 稽核與 onBeforeSocialPublish 仍必執行
    expect(customStatusEvents.length).toBeGreaterThanOrEqual(1);
    const audits = app.dispatch({ action: 'audit.list', auth: ownerAuth, payload: { limit: 50 } });
    expect((audits.data as Array<{ action: string }>).some((e) => e.action === 'CLUB_MEETING_STATUS_CHANGE')).toBe(
      true
    );

    app.dispatch({
      action: 'ssot.mutate',
      auth: ownerAuth,
      payload: {
        zone: '_vault',
        fileName: 'club-social-channels.enc.json',
        data: {
          channels: [
            {
              channelId: 'club-webhook',
              channelType: 'webhook',
              label: '分會官網 Webhook',
              enabled: true,
              endpointUrl: 'https://hooks.example.org/club-social',
            },
          ],
          updatedAt: new Date().toISOString(),
        },
      },
    });

    const leakBlocked = app.dispatch({
      action: 'club.promo.publishSocial',
      auth: vpprAuth,
      payload: {
        meetingId,
        channelType: 'webhook',
        channelId: 'club-webhook',
        text: '測試外洩 GST-2026-001 不可通過',
        dryRun: true,
      },
    });
    expect(leakBlocked.ok).toBe(false);
    expect(leakBlocked.code).toBe('ERR_CLUB_INVALID_PAYLOAD');

    // 3. 模擬 VPE 正持有 2026 年檔 90 秒編輯鎖時，VPPR 正式發佈社群：
    //    外部 Webhook 僅送出 1 次，回傳 ok=true + logPersisted=false（不拋錯使冪等快取失效），重播相同 key 絕不重複發文！
    const lockRes = app.dispatch({
      action: 'lock.acquire',
      auth: vpeAuth,
      payload: { resourceKey: 'data/club-meetings-2026.json' },
    });
    expect(lockRes.ok).toBe(true);

    const pubUnderLock = app.dispatch({
      action: 'club.promo.publishSocial',
      idempotencyKey: 'social-lock-safe-01',
      auth: vpprAuth,
      payload: {
        meetingId,
        channelType: 'webhook',
        channelId: 'club-webhook',
        text: '鎖衝突下的安全單次發文測試',
        dryRun: false,
      },
    });
    expect(pubUnderLock.ok).toBe(true);
    expect((pubUnderLock.data as { logPersisted: boolean }).logPersisted).toBe(false);
    expect(getWebhookCallCount()).toBe(1);

    const replayUnderLock = app.dispatch({
      action: 'club.promo.publishSocial',
      idempotencyKey: 'social-lock-safe-01',
      auth: vpprAuth,
      payload: {
        meetingId,
        channelType: 'webhook',
        channelId: 'club-webhook',
        text: '鎖衝突下的安全單次發文測試',
        dryRun: false,
      },
    });
    expect(replayUnderLock.ok).toBe(true);
    expect(getWebhookCallCount()).toBe(1);
  });
});
