import { installGasMockEnv } from 'gas-core/testing';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import type {
  ClubCompiledMeetingView,
  ClubMeetingRecord,
  ClubPublicInfoView,
  ClubPublicMeetingsView,
  ClubVenueRecord,
} from '../../src/types';

const TEST_CLIENT_ID = 'club-venues-client.apps.googleusercontent.com';

function setupVenuesSandbox() {
  const env = installGasMockEnv({ effectiveUserEmail: 'owner@club.local' });
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  env.props['GBASE:SYS:GOOGLE_CLIENT_ID'] = TEST_CLIENT_ID;
  env.props['GBASE:SYS:BACKUP_EMAIL'] = 'backup@club.local';

  const users = {
    owner: { token: 'tok-owner', email: 'owner@club.local', sub: 'sub-owner' },
    vpe: { token: 'tok-vpe', email: 'vpe@club.local', sub: 'sub-vpe' },
    saa: { token: 'tok-saa', email: 'saa@club.local', sub: 'sub-saa' },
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

  const seedMembers = [
    { memberId: 'TM-001', nameZh: '林教副', nameEn: 'Bella Lin', nickname: 'Bella', email: users.vpe.email },
    { memberId: 'TM-002', nameZh: '陳糾察', nameEn: 'Chris Chen', nickname: 'Chris', email: users.saa.email },
    { memberId: 'TM-003', nameZh: '王會員', nameEn: 'David Wang', nickname: 'David', email: users.member.email },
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

  const vpeAuth = bindDevice(users.vpe.email, users.vpe.token, 'vpe');
  const saaAuth = bindDevice(users.saa.email, users.saa.token, 'saa');
  const memberAuth = { idToken: users.member.token };

  const term = app.dispatch({
    action: 'club.officer.upsertTerm',
    auth: ownerAuth,
    payload: {
      term: {
        termId: '2026-2027',
        label: '第 12 屆',
        status: 'CURRENT',
        assignments: [
          { officerRole: 'vpe', memberId: 'TM-001' },
          { officerRole: 'saa', memberId: 'TM-002' },
        ],
      },
    },
  });
  expect(term.ok).toBe(true);

  return { app, ownerAuth, vpeAuth, saaAuth, memberAuth };
}

describe('租用場地清單管理（data/club-venues.json, AC-VENUE-01 ~ AC-VENUE-03）', () => {
  it('AC-VENUE-01：任一當屆幹部（如 SAA）可維護租用場地並自動配號，但切換常駐預設場地限 VPE／會長／OWNER', () => {
    const { app, vpeAuth, saaAuth } = setupVenuesSandbox();

    // 1. SAA（糾察員，無 agenda.write）可新增租用場地（未填 venueId 自動產生 LOC-02）
    const addBySaa = app.dispatch({
      action: 'club.venue.upsert',
      auth: saaAuth,
      payload: {
        venue: {
          name: '台北共學空間 A 室',
          'name--en': 'Taipei Co-Learning Room A',
          venueType: 'HYBRID',
          status: 'ACTIVE',
          address: '台北市中正區忠孝西路 100 號',
          roomInfo: '5F 502 教室',
          mapUrl: 'https://maps.google.com/?q=taipei-room-a',
          transportHint: '台北車站 M6 出口步行 3 分鐘',
          capacity: 35,
          equipment: '投影機、無線麥克風 2 支、白板',
          onlineMeetingUrl: 'https://zoom.us/j/555666777',
          onlineUrlMemberOnly: true,
          rentalInfo: {
            feeSummary: '$2,400 / 2.5 小時',
            contactName: '林經理',
            contactInfo: '0988-111-222 / room-a@venue.tw',
            bookingUrl: 'https://booking.venue.tw/room-a',
            accessNotes: '18:15 找 1F 櫃檯領磁扣，結束需歸還 HDMI 轉接頭',
          },
        },
      },
    });
    expect(addBySaa.ok).toBe(true);
    const createdVenue = (addBySaa.data as { venue: ClubVenueRecord }).venue;
    expect(createdVenue.venueId).toBe('LOC-02');

    // 2. SAA 嘗試切換常駐預設場地 -> 遭 ERR_CLUB_SCOPE_FORBIDDEN 攔截
    const saaSetDefault = app.dispatch({
      action: 'club.venue.setDefault',
      auth: saaAuth,
      payload: { venueId: 'LOC-02' },
    });
    expect(saaSetDefault.ok).toBe(false);
    expect(saaSetDefault.code).toBe('ERR_CLUB_SCOPE_FORBIDDEN');

    // 3. VPE 切換常駐預設場地 -> 成功並立即投影至 public/club-public-info.json
    const vpeSetDefault = app.dispatch({
      action: 'club.venue.setDefault',
      auth: vpeAuth,
      payload: { venueId: 'LOC-02' },
    });
    expect(vpeSetDefault.ok).toBe(true);

    const pubInfoRes = app.dispatch({
      action: 'view.public',
      httpMethod: 'GET',
      payload: { fileName: 'club-public-info.json' },
    });
    expect(pubInfoRes.ok).toBe(true);
    const pubInfo = pubInfoRes.data as ClubPublicInfoView;
    expect(pubInfo.defaultVenue?.venueId).toBe('LOC-02');
    expect(pubInfo.defaultVenue?.name).toBe('台北共學空間 A 室');
    expect(pubInfo.defaultVenue?.roomInfo).toBe('5F 502 教室');
    expect(pubInfo.defaultVenue?.mapUrl).toBe('https://maps.google.com/?q=taipei-room-a');
  });

  it('AC-VENUE-02：rentalInfo 僅幹部可見，一般會員清單、公開資訊、公開例會與渲染成品嚴格零外洩', () => {
    const { app, vpeAuth, saaAuth, memberAuth } = setupVenuesSandbox();

    const addVenue = app.dispatch({
      action: 'club.venue.upsert',
      auth: saaAuth,
      payload: {
        venue: {
          venueId: 'LOC-RENT',
          name: '信義展演教室',
          venueType: 'HYBRID',
          status: 'ACTIVE',
          address: '台北市信義區松仁路 88 號',
          mapUrl: 'https://maps.google.com/?q=xinyi-88',
          onlineMeetingUrl: 'https://zoom.us/j/secret999',
          onlineUrlMemberOnly: true,
          rentalInfo: {
            feeSummary: '$3,000 / 場（含清潔費）',
            contactName: '張專員',
            contactInfo: '0911-999-888',
            bookingUrl: 'https://booking.example.tw/xinyi',
            accessNotes: '大門密碼 8842#',
          },
        },
      },
    });
    expect(addVenue.ok).toBe(true);

    // 1. 幹部（SAA）呼叫 club.venue.list 可看到完整 rentalInfo
    const staffList = app.dispatch({ action: 'club.venue.list', auth: saaAuth });
    expect(staffList.ok).toBe(true);
    const staffVenue = (staffList.data as { venues: ClubVenueRecord[] }).venues.find((v) => v.venueId === 'LOC-RENT');
    expect(staffVenue?.rentalInfo?.contactInfo).toBe('0911-999-888');
    expect(staffVenue?.rentalInfo?.accessNotes).toContain('8842#');

    // 2. 一般會員呼叫 club.venue.list 嚴格剝離 rentalInfo 與建立者 Email
    const memberList = app.dispatch({ action: 'club.venue.list', auth: memberAuth });
    expect(memberList.ok).toBe(true);
    const memberJson = JSON.stringify(memberList.data);
    expect(memberJson).toContain('信義展演教室');
    expect(memberJson).not.toContain('0911-999-888');
    expect(memberJson).not.toContain('8842#');
    expect(memberJson).not.toContain('3,000');
    expect(memberJson).not.toContain('saa@club.local');

    // 3. 設為預設場地並建立發佈例會 -> public/club-public-info.json、public/club-public-meetings.json、renderArtifacts 皆零外洩
    app.dispatch({ action: 'club.venue.setDefault', auth: vpeAuth, payload: { venueId: 'LOC-RENT' } });
    const created = app.dispatch({
      action: 'club.meeting.createFromTemplate',
      auth: vpeAuth,
      payload: { date: '2026-09-16', meetingNo: 'No.201', theme: '新場地首場例會' },
    });
    expect(created.ok).toBe(true);
    const meeting = (created.data as { meeting: ClubMeetingRecord }).meeting;
    expect(meeting.venueId).toBe('LOC-RENT');

    app.dispatch({
      action: 'club.meeting.setStatus',
      auth: vpeAuth,
      payload: { meetingId: meeting.meetingId, status: 'PUBLISHED' },
    });

    const pubInfo = app.dispatch({
      action: 'view.public',
      httpMethod: 'GET',
      payload: { fileName: 'club-public-info.json' },
    }).data as ClubPublicInfoView;
    const pubMeetings = app.dispatch({
      action: 'view.public',
      httpMethod: 'GET',
      payload: { fileName: 'club-public-meetings.json' },
    }).data as ClubPublicMeetingsView;
    const artifacts = app.dispatch({
      action: 'club.promo.renderArtifacts',
      auth: memberAuth,
      payload: { meetingId: meeting.meetingId },
    }).data as { agendaMarkdown: string; socialCopyText: string };

    const allPublicText = JSON.stringify({ pubInfo, pubMeetings, artifacts });
    expect(allPublicText).toContain('信義展演教室');
    expect(allPublicText).toContain('https://maps.google.com/?q=xinyi-88');
    expect(allPublicText).not.toContain('0911-999-888');
    expect(allPublicText).not.toContain('8842#');
    expect(allPublicText).not.toContain('https://zoom.us/j/secret999');
  });

  it('AC-VENUE-03：禁止停用現任預設場地；例會可臨時切換備用場地，且備用場地日後停用不影響歷史例會顯示', () => {
    const { app, vpeAuth, saaAuth } = setupVenuesSandbox();

    // 1. 嘗試將現任預設場地 LOC-01 改為 ARCHIVED -> 遭攔截
    const archiveDefault = app.dispatch({
      action: 'club.venue.upsert',
      auth: saaAuth,
      payload: { venue: { venueId: 'LOC-01', status: 'ARCHIVED' } },
    });
    expect(archiveDefault.ok).toBe(false);
    expect(archiveDefault.code).toBe('ERR_CLUB_INVALID_PAYLOAD');

    // 2. 新增備用租用場地 LOC-BACKUP（含非法 bookingUrl 先驗失敗，再驗成功）
    const badBooking = app.dispatch({
      action: 'club.venue.upsert',
      auth: saaAuth,
      payload: {
        venue: {
          venueId: 'LOC-BACKUP',
          name: '大安備用咖啡包廂',
          status: 'BACKUP',
          rentalInfo: { bookingUrl: 'http://insecure.tw/book' },
        },
      },
    });
    expect(badBooking.ok).toBe(false);
    expect(badBooking.code).toBe('ERR_CLUB_INVALID_EXTERNAL_URL');

    const okBackup = app.dispatch({
      action: 'club.venue.upsert',
      auth: saaAuth,
      payload: {
        venue: {
          venueId: 'LOC-BACKUP',
          name: '大安備用咖啡包廂',
          address: '台北市大安區仁愛路 50 號',
          mapUrl: 'https://maps.google.com/?q=daan-50',
          status: 'BACKUP',
        },
      },
    });
    expect(okBackup.ok).toBe(true);

    // 3. 建立例會（預設 LOC-01）後臨時改換至備用場地 LOC-BACKUP
    const created = app.dispatch({
      action: 'club.meeting.createFromTemplate',
      auth: vpeAuth,
      payload: { date: '2026-10-07', meetingNo: 'No.202', theme: '臨時換場地例會' },
    });
    const mtg = (created.data as { meeting: ClubMeetingRecord }).meeting;
    expect(mtg.venueId).toBe('LOC-01');

    const switchVenue = app.dispatch({
      action: 'club.meeting.updateAgenda',
      auth: vpeAuth,
      payload: { meetingId: mtg.meetingId, patch: { venueId: 'LOC-BACKUP' } },
    });
    expect(switchVenue.ok).toBe(true);

    // 4. 日後將 LOC-BACKUP 改為 ARCHIVED -> 下拉預設清單隱藏，但歷史例會仍完整顯示地點與地圖
    const archiveBackup = app.dispatch({
      action: 'club.venue.upsert',
      auth: saaAuth,
      payload: { venue: { venueId: 'LOC-BACKUP', status: 'ARCHIVED' } },
    });
    expect(archiveBackup.ok).toBe(true);

    const activeDropdown = app.dispatch({ action: 'club.venue.list', auth: vpeAuth });
    expect(
      (activeDropdown.data as { venues: ClubVenueRecord[] }).venues.some((v) => v.venueId === 'LOC-BACKUP')
    ).toBe(false);

    const withArchived = app.dispatch({
      action: 'club.venue.list',
      auth: vpeAuth,
      payload: { includeArchived: true },
    });
    expect(
      (withArchived.data as { venues: ClubVenueRecord[] }).venues.some((v) => v.venueId === 'LOC-BACKUP')
    ).toBe(true);

    const historyMeeting = app.dispatch({
      action: 'club.meeting.get',
      auth: vpeAuth,
      payload: { meetingId: mtg.meetingId },
    });
    expect(historyMeeting.ok).toBe(true);
    const compiled = (historyMeeting.data as { compiled: ClubCompiledMeetingView }).compiled;
    expect(compiled.venue?.name).toBe('大安備用咖啡包廂');
    expect(compiled.venue?.mapUrl).toBe('https://maps.google.com/?q=daan-50');

    // 5. 審查回歸：不可將已停用 (ARCHIVED) 場地指派給新建例會；不可建立大小寫撞名 loc-01；capacity 傳空字串可清空
    const createWithArchived = app.dispatch({
      action: 'club.meeting.createFromTemplate',
      auth: vpeAuth,
      payload: { date: '2026-10-21', meetingNo: 'No.203', venueId: 'LOC-BACKUP', theme: '誤選停用場地' },
    });
    expect(createWithArchived.ok).toBe(false);
    expect(createWithArchived.code).toBe('ERR_CLUB_INVALID_PAYLOAD');

    const caseCollision = app.dispatch({
      action: 'club.venue.upsert',
      auth: saaAuth,
      payload: { venue: { venueId: 'loc-01', name: '撞名測試' } },
    });
    expect(caseCollision.ok).toBe(false);
    expect(caseCollision.code).toBe('ERR_CLUB_INVALID_PAYLOAD');

    const clearCap = app.dispatch({
      action: 'club.venue.upsert',
      auth: saaAuth,
      payload: { venue: { venueId: 'LOC-01', capacity: '' } },
    });
    expect(clearCap.ok).toBe(true);
    expect((clearCap.data as { venue: ClubVenueRecord }).venue.capacity).toBeUndefined();
  });
});
