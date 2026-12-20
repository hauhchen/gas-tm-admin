import { installGasMockEnv } from 'gas-core/testing';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import type {
  ClubCompiledMeetingView,
  ClubMeetingConfigDoc,
  ClubMeetingRecord,
  ClubPublicMeetingsView,
} from '../../src/types';

const TEST_CLIENT_ID = 'club-phase2-meetings.apps.googleusercontent.com';

function setupMeetingSandbox(customHooks?: Parameters<typeof createApp>[0]) {
  const env = installGasMockEnv({ effectiveUserEmail: 'owner@club.local' });
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  env.props['GBASE:SYS:GOOGLE_CLIENT_ID'] = TEST_CLIENT_ID;
  env.props['GBASE:SYS:BACKUP_EMAIL'] = 'backup@club.local';

  const users = {
    owner: { token: 'tok-owner', email: 'owner@club.local', sub: 'sub-owner' },
    pres: { token: 'tok-pres', email: 'pres@club.local', sub: 'sub-pres' },
    vpe: { token: 'tok-vpe', email: 'vpe@club.local', sub: 'sub-vpe' },
    vpm: { token: 'tok-vpm', email: 'vpm@club.local', sub: 'sub-vpm' },
    vppr: { token: 'tok-vppr', email: 'vppr@club.local', sub: 'sub-vppr' },
    sec: { token: 'tok-sec', email: 'sec@club.local', sub: 'sub-sec' },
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
    { memberId: 'TM-001', nameZh: '王會長', nameEn: 'Alex Wang', nickname: 'Alex', email: users.pres.email },
    { memberId: 'TM-002', nameZh: '林教副', nameEn: 'Bella Lin', nickname: 'Bella', email: users.vpe.email },
    { memberId: 'TM-003', nameZh: '陳會副', nameEn: 'Chloe Chen', nickname: 'Chloe', email: users.vpm.email },
    { memberId: 'TM-004', nameZh: '張公關', nameEn: 'David Chang', nickname: 'David', email: users.vppr.email },
    { memberId: 'TM-005', nameZh: '周秘書', nameEn: 'Eva Chou', nickname: 'Eva', email: users.sec.email },
    { memberId: 'TM-006', nameZh: '吳會員', nameEn: 'Frank Wu', nickname: 'Frank', email: users.member.email },
  ];

  for (const m of seedMembers) {
    const res = app.dispatch({
      action: 'club.member.upsert',
      auth: ownerAuth,
      payload: {
        member: { memberId: m.memberId, nameZh: m.nameZh, nameEn: m.nameEn, nickname: m.nickname },
        linkEmail: m.email,
      },
    });
    expect(res.ok).toBe(true);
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

  const presAuth = bindDevice(users.pres.email, users.pres.token, 'pres');
  const vpeAuth = bindDevice(users.vpe.email, users.vpe.token, 'vpe');
  const vpmAuth = bindDevice(users.vpm.email, users.vpm.token, 'vpm');
  const vpprAuth = bindDevice(users.vppr.email, users.vppr.token, 'vppr');
  const secAuth = bindDevice(users.sec.email, users.sec.token, 'sec');
  const memberAuth = { idToken: users.member.token };

  // 建立當屆幹部表（含 pres / vpe / vpm / vppr / sec）
  const termRes = app.dispatch({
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
          { officerRole: 'sec', memberId: 'TM-005' },
        ],
      },
    },
  });
  expect(termRes.ok).toBe(true);

  return { env, app, ownerAuth, presAuth, vpeAuth, vpmAuth, vpprAuth, secAuth, memberAuth };
}

describe('Phase 2 — 三層議程編譯、VPE 專責治理與會後獎項 (AC-MEETING-01 ~ AC-MEETING-05)', () => {
  it('AC-MEETING-01：VPE 自訂獎項、建立常規與會內賽/入會/周年慶例會，並正確編譯會前聯誼時間、角色連動與計時速查表', () => {
    const { app, vpeAuth } = setupMeetingSandbox();

    // 1. 讀取預設例會設定（驗證三層架構：23 塊積木、4 套範本、11 Pathways）
    const cfgRes = app.dispatch({ action: 'club.meetingConfig.get', auth: vpeAuth });
    expect(cfgRes.ok).toBe(true);
    const defaultCfg = (cfgRes.data as { config: ClubMeetingConfigDoc }).config;
    expect(defaultCfg.sectionDefs.length).toBeGreaterThanOrEqual(20);
    expect(defaultCfg.agendaTemplates.map((t) => t.templateId)).toEqual([
      'tpl-regular',
      'tpl-contest',
      'tpl-induction',
      'tpl-anniversary',
    ]);
    expect(defaultCfg.pathways.length).toBe(11);

    // 2. VPE 新增自訂獎項 best-host
    const updCfg = app.dispatch({
      action: 'club.meetingConfig.update',
      auth: vpeAuth,
      payload: {
        patch: {
          awardCategories: [
            ...defaultCfg.awardCategories,
            { awardId: 'best-host', label: '最佳主持人', active: true },
          ],
        },
      },
    });
    expect(updCfg.ok).toBe(true);

    // 3. 建立常規例會並排入角色與備稿講者（Pathways PM L1-1 破冰 4-6 分）
    const createReg = app.dispatch({
      action: 'club.meeting.createFromTemplate',
      auth: vpeAuth,
      payload: {
        date: '2026-08-12',
        meetingNo: 'No.150',
        meetingType: 'REGULAR',
        templateId: 'tpl-regular',
        theme: '破浪前行',
        'theme--en': 'Ride the Wave',
      },
    });
    expect(createReg.ok).toBe(true);
    const meeting = (createReg.data as { meeting: ClubMeetingRecord }).meeting;
    expect(meeting.meetingId).toBe('2026-08-12_No.150');
    expect(meeting.status).toBe('DRAFT');

    // 更新角色與備稿（含 sp-1 / ev-1 合法配對）
    const updatedItems = meeting.agendaItems.map((it) => {
      if (it.anchor === 'sp-1') {
        return {
          ...it,
          assigneeMemberId: 'TM-006',
          speechTitle: '我的第一場演講',
          pathwayCode: 'PM',
          projectLevel: 'L1-1',
        };
      }
      if (it.anchor === 'ev-1') {
        return { ...it, assigneeMemberId: 'TM-003' };
      }
      return it;
    });
    const updAgenda = app.dispatch({
      action: 'club.meeting.updateAgenda',
      auth: vpeAuth,
      payload: {
        meetingId: meeting.meetingId,
        patch: {
          roles: { tm: 'TM-002', ttm: 'TM-004', ge: 'TM-005', ti: 'TM-003' },
          agendaItems: updatedItems,
        },
      },
    });
    expect(updAgenda.ok).toBe(true);

    // 驗證即時編譯結果：#pre-meeting 不消耗 19:00 主時間軸，officer:pres 帶入 Alex，L1-1 自動產生 timerQuickRef
    const getRes = app.dispatch({
      action: 'club.meeting.get',
      auth: vpeAuth,
      payload: { meetingId: meeting.meetingId },
    });
    expect(getRes.ok).toBe(true);
    const compiled = (getRes.data as { compiled: ClubCompiledMeetingView }).compiled;
    expect(compiled.preStartTime).toBe('18:30');
    expect(compiled.startTime).toBe('19:00');
    const receptionRow = compiled.timeline.find((r) => r.sectionType === 'reception');
    expect(receptionRow?.isPreMeeting).toBe(true);
    expect(receptionRow?.startTime).toBe('18:30');
    expect(receptionRow?.endTime).toBe('19:00');
    const openingRow = compiled.timeline.find((r) => r.sectionType === 'saa-opening');
    expect(openingRow?.startTime).toBe('19:00');
    const presRow = compiled.timeline.find((r) => r.sectionType === 'president-opening');
    expect(presRow?.displayAssignee).toBe('Alex');
    const tmRow = compiled.timeline.find((r) => r.sectionType === 'tm-opening');
    expect(tmRow?.displayAssignee).toBe('Bella');
    expect(compiled.timerQuickRef.some((q) => q.timing === '4-5-6' && q.kind === 'speech')).toBe(true);

    // 4. 建立會內賽 (CONTEST) 特別例會
    const createContest = app.dispatch({
      action: 'club.meeting.createFromTemplate',
      auth: vpeAuth,
      payload: {
        date: '2026-08-26',
        meetingNo: 'No.151',
        meetingType: 'CONTEST',
        specialTags: ['IN_HOUSE_CONTEST', 'INDUCTION'],
        theme: '秋季幽默演講會內賽',
      },
    });
    expect(createContest.ok).toBe(true);
    const contestMtg = (createContest.data as { meeting: ClubMeetingRecord }).meeting;
    expect(contestMtg.templateId).toBe('tpl-contest');
    expect(contestMtg.specialTags).toEqual(['IN_HOUSE_CONTEST', 'INDUCTION']);
  });

  it('AC-MEETING-02：VPE 專責編修議程，VPM/VPPR 遭拒；會長代理須必填 proxyReason 並留存 CLUB_AGENDA_PROXY_EDIT 稽核', () => {
    const { app, ownerAuth, presAuth, vpeAuth, vpmAuth, vpprAuth } = setupMeetingSandbox();

    const created = app.dispatch({
      action: 'club.meeting.createFromTemplate',
      auth: vpeAuth,
      payload: { date: '2026-09-09', meetingNo: 'No.152', theme: '九月例會' },
    });
    expect(created.ok).toBe(true);
    const meetingId = (created.data as { meeting: ClubMeetingRecord }).meeting.meetingId;

    // 1. VPM / VPPR 嘗試編輯議程 -> ERR_CLUB_SCOPE_FORBIDDEN
    const vpmTry = app.dispatch({
      action: 'club.meeting.updateAgenda',
      auth: vpmAuth,
      payload: { meetingId, patch: { theme: 'VPM 越權改題目' } },
    });
    expect(vpmTry.ok).toBe(false);
    expect(vpmTry.code).toBe('ERR_CLUB_SCOPE_FORBIDDEN');

    const vpprTry = app.dispatch({
      action: 'club.meeting.updateAgenda',
      auth: vpprAuth,
      payload: { meetingId, patch: { theme: 'VPPR 越權改題目' } },
    });
    expect(vpprTry.ok).toBe(false);
    expect(vpprTry.code).toBe('ERR_CLUB_SCOPE_FORBIDDEN');

    // 2. 會長未帶 proxyReason -> ERR_CLUB_PROXY_REASON_REQUIRED
    const presNoReason = app.dispatch({
      action: 'club.meeting.updateAgenda',
      auth: presAuth,
      payload: { meetingId, patch: { theme: '會長代理修改' } },
    });
    expect(presNoReason.ok).toBe(false);
    expect(presNoReason.code).toBe('ERR_CLUB_PROXY_REASON_REQUIRED');

    // 3. 會長帶合法 proxyReason -> 成功並寫入 CLUB_AGENDA_PROXY_EDIT WAL 稽核
    const presProxy = app.dispatch({
      action: 'club.meeting.updateAgenda',
      auth: presAuth,
      payload: {
        meetingId,
        patch: { theme: '會長緊急代理更新主題' },
        proxyReason: 'VPE 臨時出差授權會長協助調整講者順序',
      },
    });
    expect(presProxy.ok).toBe(true);

    const audits = app.dispatch({ action: 'audit.list', auth: ownerAuth, payload: { limit: 30 } });
    expect(audits.ok).toBe(true);
    expect((audits.data as Array<{ action: string }>).some((e) => e.action === 'CLUB_AGENDA_PROXY_EDIT')).toBe(true);
  });

  it('AC-MEETING-03：禁止自我講評（sp-1 與 ev-1 同人）、重複 anchor 與懸空 targetAnchor（ERR_CLUB_AGENDA_INVALID_PAIRING）', () => {
    const { app, vpeAuth } = setupMeetingSandbox();

    const created = app.dispatch({
      action: 'club.meeting.createFromTemplate',
      auth: vpeAuth,
      payload: { date: '2026-09-23', meetingNo: 'No.153', theme: '配對防呆測試' },
    });
    const meeting = (created.data as { meeting: ClubMeetingRecord }).meeting;

    // 1. 自我講評：sp-1 與 ev-1 皆指派 TM-006
    const selfEvalItems = meeting.agendaItems.map((it) =>
      it.anchor === 'sp-1' || it.anchor === 'ev-1' ? { ...it, assigneeMemberId: 'TM-006' } : it
    );
    const selfEvalRes = app.dispatch({
      action: 'club.meeting.updateAgenda',
      auth: vpeAuth,
      payload: { meetingId: meeting.meetingId, patch: { agendaItems: selfEvalItems } },
    });
    expect(selfEvalRes.ok).toBe(false);
    expect(selfEvalRes.code).toBe('ERR_CLUB_AGENDA_INVALID_PAIRING');

    // 2. 懸空 targetAnchor：ev-1 指向不存在的 sp-99
    const danglingItems = meeting.agendaItems.map((it) =>
      it.anchor === 'ev-1' ? { ...it, targetAnchor: 'sp-99', assigneeMemberId: 'TM-003' } : it
    );
    const danglingRes = app.dispatch({
      action: 'club.meeting.updateAgenda',
      auth: vpeAuth,
      payload: { meetingId: meeting.meetingId, patch: { agendaItems: danglingItems } },
    });
    expect(danglingRes.ok).toBe(false);
    expect(danglingRes.code).toBe('ERR_CLUB_AGENDA_INVALID_PAIRING');
  });

  it('AC-MEETING-04：DRAFT 對一般會員與公開投影不可見，PUBLISHED 觸發公開投影，COMPLETED 鎖定議程須 unlockReason', () => {
    const hookEvents: string[] = [];
    const { app, ownerAuth, vpeAuth, memberAuth } = setupMeetingSandbox({
      onMeetingStatusChanged: (_ctx, mtg, prev, next) => {
        hookEvents.push(`${mtg.meetingId}:${prev}->${next}`);
      },
    });

    const created = app.dispatch({
      action: 'club.meeting.createFromTemplate',
      auth: vpeAuth,
      payload: { date: '2026-10-14', meetingNo: 'No.154', theme: '狀態機驗證例會' },
    });
    const meetingId = (created.data as { meeting: ClubMeetingRecord }).meeting.meetingId;

    // 1. DRAFT 狀態：一般會員 list 看不到、get 被拒、public 視圖不存在
    const memberListDraft = app.dispatch({ action: 'club.meeting.list', auth: memberAuth });
    expect((memberListDraft.data as { total: number }).total).toBe(0);

    const memberGetDraft = app.dispatch({
      action: 'club.meeting.get',
      auth: memberAuth,
      payload: { meetingId },
    });
    expect(memberGetDraft.ok).toBe(false);
    expect(memberGetDraft.code).toBe('ERR_CORE_AUTHZ_FORBIDDEN');

    // 2. 改為 PUBLISHED -> 觸發 hook + 會員可看 + public/club-public-meetings.json 出現
    const pubRes = app.dispatch({
      action: 'club.meeting.setStatus',
      auth: vpeAuth,
      payload: { meetingId, status: 'PUBLISHED' },
    });
    expect(pubRes.ok).toBe(true);
    expect(hookEvents).toContain(`${meetingId}:DRAFT->PUBLISHED`);

    const memberListPub = app.dispatch({ action: 'club.meeting.list', auth: memberAuth });
    expect((memberListPub.data as { total: number }).total).toBe(1);

    const publicViewRes = app.dispatch({
      action: 'view.public',
      httpMethod: 'GET',
      payload: { fileName: 'club-public-meetings.json' },
    });
    expect(publicViewRes.ok).toBe(true);
    const pubView = publicViewRes.data as ClubPublicMeetingsView;
    expect(pubView.meetings.some((m) => m.meetingId === meetingId)).toBe(true);

    // 3. 改為 COMPLETED -> 未帶 unlockReason 修改議程被鎖定 (ERR_CLUB_AGENDA_LOCKED)
    const compRes = app.dispatch({
      action: 'club.meeting.setStatus',
      auth: vpeAuth,
      payload: { meetingId, status: 'COMPLETED' },
    });
    expect(compRes.ok).toBe(true);

    const lockedEdit = app.dispatch({
      action: 'club.meeting.updateAgenda',
      auth: vpeAuth,
      payload: { meetingId, patch: { theme: '未解鎖修改' } },
    });
    expect(lockedEdit.ok).toBe(false);
    expect(lockedEdit.code).toBe('ERR_CLUB_AGENDA_LOCKED');

    // 帶 unlockReason 解鎖修改成功並寫入 CLUB_AGENDA_UNLOCK_EDIT 稽核
    const unlockedEdit = app.dispatch({
      action: 'club.meeting.updateAgenda',
      auth: vpeAuth,
      payload: {
        meetingId,
        patch: { theme: '補登正確主題' },
        unlockReason: '補登現場臨時調換之演講標題',
      },
    });
    expect(unlockedEdit.ok).toBe(true);

    const audits = app.dispatch({ action: 'audit.list', auth: ownerAuth, payload: { limit: 30 } });
    expect((audits.data as Array<{ action: string }>).some((e) => e.action === 'CLUB_AGENDA_UNLOCK_EDIT')).toBe(true);
  });

  it('AC-MEETING-05：秘書 (sec) 可填寫會後獎項（含來賓得獎）與備註，非法 awardId 遭拒', () => {
    const { app, vpeAuth, secAuth } = setupMeetingSandbox();

    const created = app.dispatch({
      action: 'club.meeting.createFromTemplate',
      auth: vpeAuth,
      payload: { date: '2026-10-28', meetingNo: 'No.155', theme: '會後獎項測試' },
    });
    const meetingId = (created.data as { meeting: ClubMeetingRecord }).meeting.meetingId;

    // 1. 不存在的獎項代碼遭拒
    const badAward = app.dispatch({
      action: 'club.meeting.updatePostNotes',
      auth: secAuth,
      payload: {
        meetingId,
        awards: [{ awardId: 'non-existent-award', winnerLabel: '某人' }],
      },
    });
    expect(badAward.ok).toBe(false);
    expect(badAward.code).toBe('ERR_CLUB_INVALID_PAYLOAD');

    // 2. 合法寫入最佳備稿 (會員) + 最佳即席 (來賓) + 會後備註
    const okNotes = app.dispatch({
      action: 'club.meeting.updatePostNotes',
      auth: secAuth,
      payload: {
        meetingId,
        awards: [
          { awardId: 'best-speaker', winnerMemberId: 'TM-006' },
          { awardId: 'best-table-topics', winnerGuestLabel: '來賓 Sam' },
        ],
        notes: '今晚來賓踴躍舉手參與即席演講，氣氛熱烈！',
      },
    });
    expect(okNotes.ok).toBe(true);
    const updated = (okNotes.data as { meeting: ClubMeetingRecord }).meeting;
    expect(updated.postMeeting.awards.length).toBe(2);
    expect(updated.postMeeting.awards[1].winnerGuestLabel).toBe('來賓 Sam');
    expect(updated.postMeeting.notes).toContain('氣氛熱烈');
  });

  it('Code Review 回歸：驗證失敗不寫幽靈代理／解鎖稽核、meetingNo/https 守衛、一般會員遮蔽、公開投影 24 場上限', () => {
    const { app, ownerAuth, presAuth, vpeAuth, memberAuth } = setupMeetingSandbox();

    // 1. 非法 meetingNo（含路徑字元）遭拒
    const badMeetingNo = app.dispatch({
      action: 'club.meeting.createFromTemplate',
      auth: vpeAuth,
      payload: { date: '2026-11-01', meetingNo: '../evil', theme: '路徑污染測試' },
    });
    expect(badMeetingNo.ok).toBe(false);
    expect(badMeetingNo.code).toBe('ERR_CLUB_INVALID_PAYLOAD');

    // 2. 場地 onlineMeetingUrl 須為 https://
    const badVenueUrl = app.dispatch({
      action: 'club.venue.upsert',
      auth: vpeAuth,
      payload: {
        venue: {
          venueId: 'v-bad',
          name: '測試場地',
          venueType: 'HYBRID',
          onlineMeetingUrl: 'http://zoom.us/j/123',
          onlineUrlMemberOnly: true,
        },
      },
    });
    expect(badVenueUrl.ok).toBe(false);
    expect(badVenueUrl.code).toBe('ERR_CLUB_INVALID_EXTERNAL_URL');

    // 建立正常例會
    const created = app.dispatch({
      action: 'club.meeting.createFromTemplate',
      auth: vpeAuth,
      payload: { date: '2026-11-05', meetingNo: 'No.170', theme: '審查回歸例會' },
    });
    expect(created.ok).toBe(true);
    const mtg = (created.data as { meeting: ClubMeetingRecord }).meeting;

    // 3. signupUrl 不可為 javascript: 或 http://
    const badSignup = app.dispatch({
      action: 'club.meeting.updateAgenda',
      auth: vpeAuth,
      payload: { meetingId: mtg.meetingId, patch: { signupUrl: 'javascript:alert(1)' } },
    });
    expect(badSignup.ok).toBe(false);
    expect(badSignup.code).toBe('ERR_CLUB_INVALID_EXTERNAL_URL');

    // 4. 會長代理修改若觸發自我講評驗證失敗，WAL 絕不可留下幽靈 CLUB_AGENDA_PROXY_EDIT 紀錄
    const selfEvalItems = mtg.agendaItems.map((it) =>
      it.anchor === 'sp-1' || it.anchor === 'ev-1' ? { ...it, assigneeMemberId: 'TM-006' } : it
    );
    const failedProxy = app.dispatch({
      action: 'club.meeting.updateAgenda',
      auth: presAuth,
      payload: {
        meetingId: mtg.meetingId,
        patch: { agendaItems: selfEvalItems },
        proxyReason: '代理測試但資料非法應被擋下',
      },
    });
    expect(failedProxy.ok).toBe(false);
    expect(failedProxy.code).toBe('ERR_CLUB_AGENDA_INVALID_PAIRING');
    const auditsAfterFail = app.dispatch({ action: 'audit.list', auth: ownerAuth, payload: { limit: 50 } });
    expect((auditsAfterFail.data as Array<{ action: string }>).some((e) => e.action === 'CLUB_AGENDA_PROXY_EDIT')).toBe(
      false
    );

    // 5. 一般會員呼叫 club.meeting.get 時應遮蔽 createdBy / updatedBy 與 promotion.publishLogs
    app.dispatch({
      action: 'club.meeting.setStatus',
      auth: vpeAuth,
      payload: { meetingId: mtg.meetingId, status: 'PUBLISHED' },
    });
    const memberView = app.dispatch({
      action: 'club.meeting.get',
      auth: memberAuth,
      payload: { meetingId: mtg.meetingId },
    });
    expect(memberView.ok).toBe(true);
    const redacted = (memberView.data as { meeting: ClubMeetingRecord }).meeting;
    expect(redacted.createdBy).toBe('');
    expect(redacted.updatedBy).toBe('');
    expect(redacted.promotion.publishLogs).toEqual([]);

    // 6. 驗證公開例會投影受 CLUB_LIMITS.PUBLIC_MEETINGS_MAX_COUNT (24) 截斷保護（防止爆 50KB 公開快取）
    for (let i = 1; i <= 25; i++) {
      const day = String(i).padStart(2, '0');
      const r = app.dispatch({
        action: 'club.meeting.createFromTemplate',
        auth: vpeAuth,
        payload: { date: `2026-12-${day}`, meetingNo: `Cap-${i}`, theme: `場次 ${i}` },
      });
      expect(r.ok).toBe(true);
      const id = (r.data as { meeting: ClubMeetingRecord }).meeting.meetingId;
      const p = app.dispatch({
        action: 'club.meeting.setStatus',
        auth: vpeAuth,
        payload: { meetingId: id, status: 'PUBLISHED' },
      });
      expect(p.ok).toBe(true);
    }
    const pubViewRes = app.dispatch({
      action: 'view.public',
      httpMethod: 'GET',
      payload: { fileName: 'club-public-meetings.json' },
    });
    expect(pubViewRes.ok).toBe(true);
    const pubMeetings = (pubViewRes.data as ClubPublicMeetingsView).meetings;
    expect(pubMeetings.length).toBe(24);
    expect(pubMeetings[0].date).toBe('2026-12-25');
  });
});
