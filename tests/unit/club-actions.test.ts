import { describe, expect, it } from 'vitest';
import { clubCreateApp } from '../../src/app';
import type {
  ClubMarkdownPageRecord,
  ClubMemberPortalView,
  ClubPublicEventView,
  ClubPublicInfoView,
  ClubRenderedArtifactsResult,
  ClubRosterDoc,
} from '../../src/types';
import { installGasMockEnv } from 'gas-core/testing';

const TEST_CLIENT_ID = 'club-test-client-id.apps.googleusercontent.com';

function createClubTestEnv() {
  const env = installGasMockEnv();
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  env.setEffectiveUserEmail('owner@club.local');
  env.props['GBASE:SYS:GOOGLE_CLIENT_ID'] = TEST_CLIENT_ID;
  env.props['GBASE:SYS:BACKUP_EMAIL'] = 'backup@club.local';

  const tokenClaims: Record<string, Record<string, unknown>> = {
    'tok-owner': {
      iss: 'https://accounts.google.com',
      aud: TEST_CLIENT_ID,
      sub: 'sub-owner',
      email: 'owner@club.local',
      email_verified: true,
      exp: futureExp,
    },
    'tok-editor': {
      iss: 'https://accounts.google.com',
      aud: TEST_CLIENT_ID,
      sub: 'sub-editor',
      email: 'editor@club.local',
      email_verified: true,
      exp: futureExp,
    },
    'tok-member': {
      iss: 'https://accounts.google.com',
      aud: TEST_CLIENT_ID,
      sub: 'sub-member',
      email: 'member@club.local',
      email_verified: true,
      exp: futureExp,
    },
  };

  env.setFetchHandler((url) => {
    const match = url.match(/id_token=([^&]+)/);
    const token = match ? decodeURIComponent(match[1]) : '';
    const claims = tokenClaims[token];
    if (!claims) {
      return { code: 400, text: JSON.stringify({ error: 'invalid_token' }) };
    }
    return { code: 200, text: JSON.stringify(claims) };
  });

  const app = clubCreateApp();
  app.initOrVerifySystem();

  const recoveryLog = env.logs.find((l) => l.includes('離線緊急救援碼 (僅顯示這一次): '));
  expect(recoveryLog).toBeTruthy();
  const recoveryCode = recoveryLog!.split(': ').pop()!.trim();

  const unlock = app.dispatch({
    action: 'auth.unlockRecovery',
    auth: { idToken: 'tok-owner', deviceId: 'dev-owner' },
    payload: { recoveryCode, stableFingerprintHash: 'fp-owner' },
  });
  expect(unlock.ok).toBe(true);
  const unlockData = unlock.data as { deviceId: string; deviceToken: string };
  const ownerAuth = {
    idToken: 'tok-owner',
    deviceId: unlockData.deviceId,
    deviceToken: unlockData.deviceToken,
    stableFingerprintHash: 'fp-owner',
  };

  app.dispatch({
    action: 'authz.whitelist.upsert',
    auth: ownerAuth,
    payload: { email: 'editor@club.local', role: 'EDITOR', status: 'ACTIVE' },
  });
  const edReg = app.dispatch({
    action: 'auth.approveDevice',
    auth: ownerAuth,
    payload: { targetEmail: 'editor@club.local', deviceId: 'dev-ed', stableFingerprintHash: 'fp-ed' },
  });
  expect(edReg.ok).toBe(true);
  const edData = edReg.data as { deviceId: string; deviceToken: string };
  const editorAuth = {
    idToken: 'tok-editor',
    deviceId: edData.deviceId,
    deviceToken: edData.deviceToken,
    stableFingerprintHash: 'fp-ed',
  };

  app.dispatch({
    action: 'authz.whitelist.upsert',
    auth: ownerAuth,
    payload: { email: 'member@club.local', role: 'MEMBER', status: 'ACTIVE' },
  });
  const memberAuth = { idToken: 'tok-member' };

  const seedRes = app.dispatch({ action: 'club.demo.seed', auth: ownerAuth, payload: {} });
  expect(seedRes.ok).toBe(true);

  return { env, app, ownerAuth, editorAuth, memberAuth };
}

describe('club actions & lifecycle hooks (AC-CLUB-01 ~ AC-CLUB-09)', () => {
  it('AC-CLUB-01 ~ AC-CLUB-04：種子資料自動投影、公開脫敏零外洩、草稿場次隔離與會員視圖', () => {
    const { app, editorAuth, memberAuth } = createClubTestEnv();

    // 1. GUEST 讀取公開總覽（含英文語系投影驗證）
    const pubZh = app.dispatch({ action: 'club.public.overview', lang: 'zh-TW' });
    expect(pubZh.ok).toBe(true);
    const pubZhData = pubZh.data as { info: ClubPublicInfoView; events: ClubPublicEventView[] };
    expect(pubZhData.info.profile.clubName).toBe('演講會展示分會');
    expect(pubZhData.events.some((e) => e.eventId === '2027-01-05_M143')).toBe(false);
    expect(pubZhData.events[0].eventId).toBe('2026-12-15_M142');
    expect(pubZhData.events[0].awards.bestTableTopics).toBe('來賓 Sam');
    expect(pubZhData.info.pastOfficerTerms.length).toBeGreaterThanOrEqual(1);
    expect(pubZhData.info.pastOfficerTerms[0].termId).toBe('2025-07');

    // 確認整個公開輸出 JSON 不含任何內部編號 (TM- / GST-) 或來賓追蹤備註
    const pubSerialized = JSON.stringify(pubZhData);
    expect(/TM-\d+|GST-\d+/.test(pubSerialized)).toBe(false);
    expect(pubSerialized).not.toContain('體驗群');
    expect(pubSerialized).not.toContain('外部報名表單');

    const pubEn = app.dispatch({ action: 'club.public.overview', lang: 'en' });
    const pubEnData = pubEn.data as { info: ClubPublicInfoView; events: ClubPublicEventView[] };
    expect(pubEnData.info.profile.clubName).toBe('Demo Speaking Club');

    // 2. 草稿場次隔離：GUEST 查 M143 應被拒，EDITOR 可預覽
    const guestDraft = app.dispatch({
      action: 'club.event.getAgenda',
      payload: { eventId: '2027-01-05_M143' },
    });
    expect(guestDraft.ok).toBe(false);
    expect(guestDraft.code).toBe('ERR_CORE_AUTHZ_FORBIDDEN');

    const editorDraft = app.dispatch({
      action: 'club.event.getAgenda',
      auth: editorAuth,
      payload: { eventId: '2027-01-05_M143' },
    });
    expect(editorDraft.ok).toBe(true);
    expect((editorDraft.data as ClubPublicEventView).venue?.venueId).toBe('LOC-02');

    // 3. 會員登入可讀取 member/club-member-view.json（含空缺排班清單）
    const memberPortal = app.dispatch({
      action: 'view.member',
      auth: memberAuth,
      payload: { fileName: 'club-member-view.json' },
    });
    expect(memberPortal.ok).toBe(true);
    const portalData = memberPortal.data as ClubMemberPortalView;
    expect(portalData.activeMembers).toHaveLength(6);
    const draftSchedule = portalData.upcomingSchedules.find((s) => s.eventId === '2027-01-05_M143');
    expect(draftSchedule?.openRoles).toContain('總主持人開場');
  });

  it('AC-CLUB-05：來賓追蹤紀錄含手機、身分證或 Email 時應強制攔截並回傳 ERR_CLUB_PII_FORBIDDEN', () => {
    const { app, ownerAuth } = createClubTestEnv();

    const badPhone = app.dispatch({
      action: 'club.guest.upsert',
      auth: ownerAuth,
      payload: {
        guest: {
          guestId: 'GST-03',
          eventId: '2026-12-15_M142',
          internalLabel: '示範來賓 C',
          publicName: '來賓 Chris',
          tags: ['#first-time'],
          source: '社群貼文',
          contactRef: '手機 0912-345-678',
        },
      },
    });
    expect(badPhone.ok).toBe(false);
    expect(badPhone.code).toBe('ERR_CLUB_PII_FORBIDDEN');

    const badEmail = app.dispatch({
      action: 'club.guest.upsert',
      auth: ownerAuth,
      payload: {
        guest: {
          guestId: 'GST-03',
          eventId: '2026-12-15_M142',
          internalLabel: '示範來賓 C',
          publicName: '來賓 Chris',
          tags: ['#first-time'],
          source: '社群貼文',
          followUp: '寄信至 test.user@example.com',
        },
      },
    });
    expect(badEmail.ok).toBe(false);
    expect(badEmail.code).toBe('ERR_CLUB_PII_FORBIDDEN');
  });

  it('AC-CLUB-06：非 #active 會員排入正式角色與 #speech 缺有效專案皆應被攔截', () => {
    const { app, editorAuth } = createClubTestEnv();

    // TM-005 在展示種子中為 #inactive，排入主持人應觸發 ERR_CLUB_MEMBER_INACTIVE
    const inactiveAssign = app.dispatch({
      action: 'club.event.upsert',
      auth: editorAuth,
      payload: {
        event: {
          eventId: '2027-02-01_M144',
          type: 'meeting',
          meetingNo: 144,
          title: '測試例會',
          'title--en': 'Test Meeting',
          date: '2027-02-01',
          startTime: '19:00',
          tags: [],
          status: 'draft',
          blocks: [{ blockId: 'x1', title: '開場', durationMin: 10, tags: [], leadIds: ['TM-005'] }],
        },
      },
    });
    expect(inactiveAssign.ok).toBe(false);
    expect(inactiveAssign.code).toBe('ERR_CLUB_MEMBER_INACTIVE');

    // #speech 缺少 pathway 或指定無效 level 應觸發 ERR_CLUB_INVALID_SPEECH_PROJECT
    const badSpeech = app.dispatch({
      action: 'club.event.upsert',
      auth: editorAuth,
      payload: {
        event: {
          eventId: '2027-02-01_M144',
          type: 'meeting',
          meetingNo: 144,
          title: '測試例會',
          'title--en': 'Test Meeting',
          date: '2027-02-01',
          startTime: '19:00',
          tags: [],
          status: 'draft',
          blocks: [
            {
              blockId: 'x2',
              title: '備稿演講',
              durationMin: 7,
              tags: ['#speech'],
              leadIds: ['TM-001'],
              pathway: 'UNKNOWN',
              level: 'L9-9',
            },
          ],
        },
      },
    });
    expect(badSpeech.ok).toBe(false);
    expect(badSpeech.code).toBe('ERR_CLUB_INVALID_SPEECH_PROJECT');
  });

  it('AC-CLUB-07：禁止刪除永久會員編號且幹部職位須符合 8 主職白名單', () => {
    const { app, ownerAuth } = createClubTestEnv();

    // 嘗試透過 ssot.mutate 覆寫 club-roster.json 並刪掉 TM-001
    const rosterRes = app.dispatch({ action: 'club.roster.get', auth: ownerAuth });
    const rosterData = (rosterRes.data as { data: ClubRosterDoc }).data;
    const deletedRoster = JSON.parse(JSON.stringify(rosterData)) as ClubRosterDoc;
    deletedRoster.membersIndex = deletedRoster.membersIndex.filter((m) => m.memberId !== 'TM-001');

    const delAttempt = app.dispatch({
      action: 'ssot.mutate',
      auth: ownerAuth,
      payload: { zone: 'data', fileName: 'club-roster.json', data: deletedRoster },
    });
    expect(delAttempt.ok).toBe(false);
    expect(delAttempt.code).toBe('ERR_CLUB_MEMBER_DELETE_FORBIDDEN');

    // 嘗試指派不存在的幹部職稱 key
    const badOfficer = app.dispatch({
      action: 'club.officer.upsert',
      auth: ownerAuth,
      payload: {
        term: {
          termId: '2027-07',
          termStart: '2027-07-01',
          termEnd: '2028-06-30',
          status: 'upcoming',
          officers: [{ roleKey: 'ceo', memberId: 'TM-001', titleZh: '無效職位', titleEn: 'Invalid', tags: [] }],
        },
      },
    });
    expect(badOfficer.ok).toBe(false);
    expect(badOfficer.code).toBe('ERR_CLUB_INVALID_OFFICER_ROLE');
  });

  it('AC-CLUB-08 & AC-CLUB-09：重複錨點、無效講評目標、講者自我講評防呆與去識別化成品渲染', () => {
    const { app, editorAuth } = createClubTestEnv();

    // 1. 重複演講錨點 sp-1 應回傳 ERR_CLUB_DUPLICATE_ANCHOR
    const dupAnchor = app.dispatch({
      action: 'club.event.upsert',
      auth: editorAuth,
      payload: {
        event: {
          eventId: '2027-03-01_M145',
          type: 'meeting',
          meetingNo: 145,
          title: '錨點測試',
          'title--en': 'Anchor Test',
          date: '2027-03-01',
          startTime: '19:00',
          tags: [],
          status: 'draft',
          blocks: [
            { blockId: 'a1', sectionType: 'sp', anchor: 'sp-1', title: 'S1', durationMin: 7, tags: ['#sharing'], leadIds: ['TM-001'] },
            { blockId: 'a2', sectionType: 'sp', anchor: 'sp-1', title: 'S2', durationMin: 7, tags: ['#sharing'], leadIds: ['TM-002'] },
          ],
        },
      },
    });
    expect(dupAnchor.ok).toBe(false);
    expect(dupAnchor.code).toBe('ERR_CLUB_DUPLICATE_ANCHOR');

    // 2. ev-1 指向不存在的 sp-9 應回傳 ERR_CLUB_INVALID_EVAL_TARGET
    const badTarget = app.dispatch({
      action: 'club.event.upsert',
      auth: editorAuth,
      payload: {
        event: {
          eventId: '2027-03-01_M145',
          type: 'meeting',
          meetingNo: 145,
          title: '目標測試',
          'title--en': 'Target Test',
          date: '2027-03-01',
          startTime: '19:00',
          tags: [],
          status: 'draft',
          blocks: [
            { blockId: 'e1', sectionType: 'ev', anchor: 'ev-1', targetAnchor: 'sp-9', title: '', durationMin: 4, tags: ['#ev'], leadIds: ['TM-002'] },
          ],
        },
      },
    });
    expect(badTarget.ok).toBe(false);
    expect(badTarget.code).toBe('ERR_CLUB_INVALID_EVAL_TARGET');

    // 3. 講者 TM-001 擔任自己 sp-1 的個人講評員應回傳 ERR_CLUB_SELF_EVAL_FORBIDDEN
    const selfEval = app.dispatch({
      action: 'club.event.upsert',
      auth: editorAuth,
      payload: {
        event: {
          eventId: '2027-03-01_M145',
          type: 'meeting',
          meetingNo: 145,
          title: '自評測試',
          'title--en': 'Self Eval Test',
          date: '2027-03-01',
          startTime: '19:00',
          tags: [],
          status: 'draft',
          blocks: [
            { blockId: 's1', sectionType: 'sp', anchor: 'sp-1', title: 'S1', durationMin: 7, tags: ['#sharing'], leadIds: ['TM-001'] },
            { blockId: 'e1', sectionType: 'ev', anchor: 'ev-1', targetAnchor: 'sp-1', title: '', durationMin: 4, tags: ['#ev'], leadIds: ['TM-001'] },
          ],
        },
      },
    });
    expect(selfEval.ok).toBe(false);
    expect(selfEval.code).toBe('ERR_CLUB_SELF_EVAL_FORBIDDEN');

    // 4. GUEST 呼叫 club.event.renderArtifacts 取得已發布場次四大成品（完全去識別化）
    const artifacts = app.dispatch({
      action: 'club.event.renderArtifacts',
      payload: { eventId: '2026-12-15_M142' },
    });
    expect(artifacts.ok).toBe(true);
    const data = artifacts.data as ClubRenderedArtifactsResult;
    expect(data.agendaHtml).toContain('Meeting Adjournment');
    expect(data.promoHtml).toContain('YEAR-END REVIEW');
    expect(data.socialPostText).toContain('Speaker 1: Chloe');
    expect(/TM-\d+|GST-\d+/.test(JSON.stringify(data))).toBe(false);
  });

  it('AC-CLUB-10：JSON 驅動 uiConfig、Pathways 投影與 EDITOR 可編輯分會資訊 Markdown（MEMBER 不可寫入）', () => {
    const { app, editorAuth, memberAuth } = createClubTestEnv();

    // 1. 檢查 uiConfig（標題／選單）、Pathways 與 4 塊分會資訊 Markdown 已投影至 club.public.overview
    const ovZh = app.dispatch({ action: 'club.public.overview', lang: 'zh-TW' });
    expect(ovZh.ok).toBe(true);
    const ovData = ovZh.data as {
      info: ClubPublicInfoView;
      events: ClubPublicEventView[];
      pages: ClubMarkdownPageRecord[];
    };
    expect(ovData.info.uiConfig.siteTitle).toContain('演講會展示分會');
    expect(ovData.info.uiConfig.menuItems.map((m) => m.id)).toEqual([
      'home',
      'club-info',
      'members-group',
      'events-group',
      'layouts',
      'personal-settings',
      'system-settings',
    ]);
    const clubInfoMenu = ovData.info.uiConfig.menuItems.find((m) => m.id === 'club-info');
    expect(clubInfoMenu?.children?.map((c) => c.id)).toEqual(['club-about', 'club-location', 'club-contact']);
    expect(ovData.info.pathways).toHaveLength(11);
    expect(ovData.info.projects.length).toBeGreaterThanOrEqual(7);
    expect(ovData.pages.map((p) => p.slug)).toEqual([
      'club-about',
      'club-location',
      'club-contact',
      'club-transport',
    ]);

    // 2. MEMBER 嘗試編輯 Markdown 頁面應被拒（ERR_CORE_AUTHZ_FORBIDDEN）
    const memberEdit = app.dispatch({
      action: 'club.page.upsert',
      auth: memberAuth,
      payload: { page: { slug: 'club-about', title: '分會介紹', contentMd: '未授權修改' } },
    });
    expect(memberEdit.ok).toBe(false);
    expect(memberEdit.code).toBe('ERR_CORE_AUTHZ_FORBIDDEN');

    // 3. EDITOR 可編輯分會介紹雙語 Markdown，並立即投影至公開視圖
    const editorEdit = app.dispatch({
      action: 'club.page.upsert',
      auth: editorAuth,
      payload: {
        page: {
          slug: 'club-about',
          title: '分會介紹（更新）',
          'title--en': 'About the Club (Updated)',
          contentMd: '### 全新雙語介紹\n\n歡迎每位對演講有興趣的夥伴！',
          'contentMd--en': '### Updated Intro\n\nWelcome to our bilingual club!',
        },
      },
    });
    expect(editorEdit.ok).toBe(true);

    const ovEn = app.dispatch({ action: 'club.public.overview', lang: 'en' });
    const enPages = (ovEn.data as { pages: ClubMarkdownPageRecord[] }).pages;
    const aboutEn = enPages.find((p) => p.slug === 'club-about');
    expect(aboutEn?.title).toBe('About the Club (Updated)');
    expect(aboutEn?.contentMd).toContain('Updated Intro');
  });

  it('AC-CLUB-11：預設 2 組議程／海報版面切換、版面更新與會員個人頭像／名稱／請假同步至海報', () => {
    const { app, editorAuth, memberAuth } = createClubTestEnv();

    // 1. 檢查預設 2 組議程版面與 2 組海報版面已投影至公開視圖
    const ov = app.dispatch({ action: 'club.public.overview' });
    const info = (ov.data as { info: ClubPublicInfoView }).info;
    expect(info.layouts.agendaLayouts).toHaveLength(2);
    expect(info.layouts.posterLayouts).toHaveLength(2);

    // 2. 切換主題強化議程版面與主題焦點海報版面渲染 M142
    const themeArt = app.dispatch({
      action: 'club.event.renderArtifacts',
      payload: { eventId: '2026-12-15_M142', agendaLayoutId: 'agenda-theme', posterLayoutId: 'poster-theme' },
    });
    expect(themeArt.ok).toBe(true);
    const themeData = themeArt.data as ClubRenderedArtifactsResult;
    expect(themeData.agendaHtml).toContain('主題演講與分享');
    expect(themeData.agendaHtml).toContain('data-layout="agenda-theme"');
    expect(themeData.promoHtml).toContain('THEME NIGHT');
    expect(themeData.promoHtml).toContain('data-layout="poster-theme"');

    // 3. EDITOR 可透過 club.layout.upsert 自訂版面
    const upsertLayout = app.dispatch({
      action: 'club.layout.upsert',
      auth: editorAuth,
      payload: {
        kind: 'poster',
        layout: {
          layoutId: 'poster-theme',
          name: '主題焦點海報（自訂）',
          description: '自訂 CTA 字樣測試',
          themeStyle: 'theme-hero',
          showAvatar: true,
          showEvaluator: false,
          showHighlights: true,
          showRolesFooter: true,
          badgeText: 'SPECIAL NIGHT',
          ctaText: '立即報名搶先卡位！',
        },
      },
    });
    expect(upsertLayout.ok).toBe(true);

    // 4. MEMBER 嘗試上傳不安全 SVG Data URL 應被攔截（防 XSS）
    const badAvatar = app.dispatch({
      action: 'club.profile.updateSelf',
      auth: memberAuth,
      payload: { avatarDataUrl: 'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0Lz48L3N2Zz4=' },
    });
    expect(badAvatar.ok).toBe(false);
    expect(badAvatar.code).toBe('ERR_CLUB_INVALID_PAYLOAD');

    // 5. MEMBER 上傳合法 PNG Base64 頭像、改顯示名並設定請假 -> 立即同步至 M142 海報與會員視圖，且零 loginEmail 外洩
    const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
    const selfUpd = app.dispatch({
      action: 'club.profile.updateSelf',
      auth: memberAuth,
      payload: {
        displayName: 'Chloe Lin',
        avatarDataUrl: tinyPng,
        onLeave: true,
        leaveEventIds: ['2027-01-05_M143'],
        leaveNote: '出差請假',
      },
    });
    expect(selfUpd.ok).toBe(true);

    const updatedArt = app.dispatch({
      action: 'club.event.renderArtifacts',
      payload: { eventId: '2026-12-15_M142', posterLayoutId: 'poster-theme' },
    });
    expect(updatedArt.ok).toBe(true);
    const updatedData = updatedArt.data as ClubRenderedArtifactsResult;
    expect(updatedData.promoHtml).toContain(tinyPng);
    expect(updatedData.promoHtml).toContain('Chloe Lin');
    expect(updatedData.promoHtml).toContain('立即報名搶先卡位！');
    expect(updatedData.promoHtml).not.toContain('member@demo.local');
    expect(/TM-\d+|GST-\d+/.test(updatedData.promoHtml)).toBe(false);

    const mView = app.dispatch({
      action: 'view.member',
      auth: memberAuth,
      payload: { fileName: 'club-member-view.json' },
    });
    const chloeView = (mView.data as ClubMemberPortalView).activeMembers.find((m) => m.displayName === 'Chloe Lin');
    expect(chloeView?.onLeave).toBe(true);
    expect(chloeView?.leaveEventIds).toContain('2027-01-05_M143');
    expect(JSON.stringify(mView.data)).not.toContain('member@demo.local');
  });

  it('gas-core v1.1.0 整合：externalRef 綁定 club.profile.getSelf、authz.whitelist.list、auth.listDevices 與 idempotencyKey', () => {
    const { env, app, ownerAuth, memberAuth } = createClubTestEnv();

    // 1. 新增非 .local 信箱且 roster 未設定 loginEmail，純靠 gas-core v1.1.0 externalRef='TM-002' 綁定會員
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    const origHandler = (url: string) => {
      if (url.includes('id_token=tok-bella')) {
        return {
          code: 200,
          text: JSON.stringify({
            iss: 'https://accounts.google.com',
            aud: TEST_CLIENT_ID,
            sub: 'sub-bella',
            email: 'bella@example.org',
            email_verified: true,
            exp: futureExp,
          }),
        };
      }
      return { code: 400, text: JSON.stringify({ error: 'invalid_token' }) };
    };

    const upsertRes = app.dispatch({
      action: 'authz.whitelist.upsert',
      auth: ownerAuth,
      payload: {
        email: 'bella@example.org',
        name: 'Bella External',
        role: 'MEMBER',
        status: 'ACTIVE',
        externalRef: 'TM-002',
      },
    });
    expect(upsertRes.ok).toBe(true);

    // 2. authz.whitelist.list 與 auth.listDevices 可正常運作
    const listRes = app.dispatch({ action: 'authz.whitelist.list', auth: ownerAuth });
    expect(listRes.ok).toBe(true);
    const listData = listRes.data as { users: Array<{ email: string; externalRef?: string }> };
    expect(listData.users.some((u) => u.email === 'bella@example.org' && u.externalRef === 'TM-002')).toBe(true);

    const devicesRes = app.dispatch({ action: 'auth.listDevices', auth: ownerAuth });
    expect(devicesRes.ok).toBe(true);
    expect((devicesRes.data as { devices: unknown[] }).devices.length).toBeGreaterThanOrEqual(1);

    // 3. 驗證透過 externalRef 解析 auth.status 與 club.profile.getSelf
    env.setFetchHandler(origHandler);
    const bellaAuth = { idToken: 'tok-bella' };
    const stRes = app.dispatch({ action: 'auth.status', auth: bellaAuth });
    expect(stRes.ok).toBe(true);
    expect((stRes.data as { externalRef?: string }).externalRef).toBe('TM-002');

    const selfRes = app.dispatch({ action: 'club.profile.getSelf', auth: bellaAuth });
    expect(selfRes.ok).toBe(true);
    expect((selfRes.data as { memberId: string }).memberId).toBe('TM-002');

    // 4. 驗證 idempotencyKey 重送保護（同鍵重送不得再次執行寫入，必回傳首次快取結果）
    const idemKey = 'club-idem-profile-001';
    const first = app.dispatch({
      action: 'club.profile.updateSelf',
      auth: bellaAuth,
      idempotencyKey: idemKey,
      payload: { leaveNote: '冪等測試備註' },
    });
    expect(first.ok).toBe(true);
    const replay = app.dispatch({
      action: 'club.profile.updateSelf',
      auth: bellaAuth,
      idempotencyKey: idemKey,
      payload: { leaveNote: '不應覆寫的重複請求' },
    });
    expect(replay.ok).toBe(true);
    expect((replay.data as { leaveNote?: string }).leaveNote).toBe('冪等測試備註');
    const afterReplay = app.dispatch({ action: 'club.profile.getSelf', auth: bellaAuth });
    expect((afterReplay.data as { leaveNote?: string }).leaveNote).toBe('冪等測試備註');
    expect(memberAuth.idToken).toBe('tok-member');
  });
});
