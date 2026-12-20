import { installGasMockEnv } from 'gas-core/testing';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import type { ClubAssetRecord, ClubAssetSummaryView } from '../../src/types';

const TEST_CLIENT_ID = 'club-assets-client.apps.googleusercontent.com';

function setupAssetsSandbox() {
  const env = installGasMockEnv({ effectiveUserEmail: 'owner@club.local' });
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  env.props['GBASE:SYS:GOOGLE_CLIENT_ID'] = TEST_CLIENT_ID;
  env.props['GBASE:SYS:BACKUP_EMAIL'] = 'backup@club.local';

  const users = {
    owner: { token: 'tok-owner', email: 'owner@club.local', sub: 'sub-owner' },
    saa: { token: 'tok-saa', email: 'saa@club.local', sub: 'sub-saa' },
    vpe: { token: 'tok-vpe', email: 'vpe@club.local', sub: 'sub-vpe' },
    member: { token: 'tok-member', email: 'member@club.local', sub: 'sub-member' },
    alumni: { token: 'tok-alumni', email: 'alumni@club.local', sub: 'sub-alumni' },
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
    { memberId: 'TM-001', nameZh: '陳糾察', nameEn: 'Chris Chen', nickname: 'Chris', email: users.saa.email, status: 'ACTIVE' },
    { memberId: 'TM-002', nameZh: '林教副', nameEn: 'Bella Lin', nickname: 'Bella', email: users.vpe.email, status: 'ACTIVE' },
    { memberId: 'TM-003', nameZh: '王會員', nameEn: 'David Wang', nickname: 'David', email: users.member.email, status: 'ACTIVE' },
    { memberId: 'TM-004', nameZh: '許學長', nameEn: 'Eric Hsu', nickname: 'Eric', email: users.alumni.email, status: 'INACTIVE' },
  ];
  for (const m of seedMembers) {
    const res = app.dispatch({
      action: 'club.member.upsert',
      auth: ownerAuth,
      payload: {
        member: {
          memberId: m.memberId,
          nameZh: m.nameZh,
          nameEn: m.nameEn,
          nickname: m.nickname,
          membershipStatus: m.status,
          ...(m.status === 'INACTIVE' ? { inactiveReason: 'ALUMNI' } : {}),
        },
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

  const saaAuth = bindDevice(users.saa.email, users.saa.token, 'saa');
  const vpeAuth = bindDevice(users.vpe.email, users.vpe.token, 'vpe');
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
          { officerRole: 'saa', memberId: 'TM-001' },
          { officerRole: 'vpe', memberId: 'TM-002' },
        ],
      },
    },
  });
  expect(term.ok).toBe(true);

  return { app, ownerAuth, saaAuth, vpeAuth, memberAuth };
}

describe('分會資產與借用設備管理（data/club-assets.json, AC-ASSET-01 ~ AC-ASSET-04）', () => {
  it('AC-ASSET-01：SAA 主責管理無額外警告稽核；其他幹部（如 VPE）變更成功但強制寫入 CLUB_ASSET_NON_SAA_CHANGE WAL 稽核', () => {
    const { app, ownerAuth, saaAuth, vpeAuth } = setupAssetsSandbox();

    // 1. SAA 新增分會自有投影機 -> 自動配號 AST-001，不產生非 SAA 稽核
    const addBySaa = app.dispatch({
      action: 'club.asset.upsert',
      auth: saaAuth,
      payload: {
        asset: {
          name: 'Epson 便攜投影機',
          category: 'PROJECTOR',
          brandModel: 'Epson CO-FH02',
          serialNo: 'SN-EPSON-9988',
          ownershipType: 'CLUB_OWNED',
          acquiredDate: '2026-07-15',
          purchaseAmount: 18500,
          relatedFinanceEntryId: 'FIN-2026-2027-0005',
          custodianMemberId: 'TM-001',
          storageLocation: 'SAA 家中',
          bringToRegularMeeting: true,
        },
      },
    });
    expect(addBySaa.ok).toBe(true);
    expect((addBySaa.data as { asset: ClubAssetRecord }).asset.assetId).toBe('AST-001');

    const auditsAfterSaa = app.dispatch({ action: 'audit.list', auth: ownerAuth, payload: { limit: 30 } });
    expect(
      (auditsAfterSaa.data as Array<{ action: string }>).some((e) => e.action === 'CLUB_ASSET_NON_SAA_CHANGE')
    ).toBe(false);

    // 2. VPE（非 SAA）新增會員借用筆電 -> 自動配號 AST-002，並強制留存 CLUB_ASSET_NON_SAA_CHANGE 稽核
    const addByVpe = app.dispatch({
      action: 'club.asset.upsert',
      auth: vpeAuth,
      payload: {
        changeNote: '代登記許學長長期出借的公用簡報筆電',
        asset: {
          name: 'ThinkPad 簡報筆電',
          category: 'LAPTOP',
          ownershipType: 'MEMBER_LOANED',
          ownerMemberId: 'TM-004',
          loanTermsNote: '無償借給分會例會投影與計時用，離會或需要時歸還',
          custodianMemberId: 'TM-002',
          bringToRegularMeeting: true,
        },
      },
    });
    expect(addByVpe.ok).toBe(true);
    expect((addByVpe.data as { asset: ClubAssetRecord }).asset.assetId).toBe('AST-002');

    const auditsAfterVpe = app.dispatch({ action: 'audit.list', auth: ownerAuth, payload: { limit: 30 } });
    const nonSaaLog = (auditsAfterVpe.data as Array<{ action: string; actor: string }>).find(
      (e) => e.action === 'CLUB_ASSET_NON_SAA_CHANGE'
    );
    expect(nonSaaLog).toBeDefined();
    expect(nonSaaLog?.actor).toBe('vpe@club.local');
  });

  it('AC-ASSET-02：所有權防呆、批次保管人移交（transferCustody）與報廢／歸還分權控制', () => {
    const { app, ownerAuth, saaAuth, vpeAuth } = setupAssetsSandbox();

    // 所有權防呆：MEMBER_LOANED 缺 ownerMemberId 遭拒
    const badLoan = app.dispatch({
      action: 'club.asset.upsert',
      auth: saaAuth,
      payload: { asset: { name: '借用計時燈', category: 'TIMER', ownershipType: 'MEMBER_LOANED' } },
    });
    expect(badLoan.ok).toBe(false);
    expect(badLoan.code).toBe('ERR_CLUB_INVALID_PAYLOAD');

    // 建立 1 件自有計時燈 (AST-001) 與 1 件會員出借筆電 (AST-002)
    app.dispatch({
      action: 'club.asset.upsert',
      auth: saaAuth,
      payload: {
        asset: {
          name: 'LED 紅黃綠計時燈',
          category: 'TIMER',
          ownershipType: 'CLUB_OWNED',
          custodianMemberId: 'TM-001',
          bringToRegularMeeting: true,
        },
      },
    });
    app.dispatch({
      action: 'club.asset.upsert',
      auth: saaAuth,
      payload: {
        asset: {
          name: '會員出借筆電',
          category: 'LAPTOP',
          ownershipType: 'MEMBER_LOANED',
          ownerMemberId: 'TM-003',
          custodianMemberId: 'TM-001',
          bringToRegularMeeting: true,
        },
      },
    });

    // 1. 批次移交 AST-001 與 AST-002 給 TM-002
    const batchTransfer = app.dispatch({
      action: 'club.asset.transferCustody',
      auth: saaAuth,
      payload: {
        assetIds: ['AST-001', 'AST-002'],
        toCustodianMemberId: 'TM-002',
        storageLocation: 'Bella 車上',
        transferDate: '2026-08-20',
        note: '本週例會由 VPE 代帶全部設備',
      },
    });
    expect(batchTransfer.ok).toBe(true);
    expect((batchTransfer.data as { transferredCount: number }).transferredCount).toBe(2);
    const transferred = (batchTransfer.data as { assets: ClubAssetRecord[] }).assets;
    expect(transferred[0].custodyHistory.length).toBe(1);
    expect(transferred[0].custodianMemberId).toBe('TM-002');

    // 2. 非 SAA/財長/會長（VPE）嘗試報廢公產 -> 遭 ERR_CLUB_SCOPE_FORBIDDEN 攔截
    const vpeRetire = app.dispatch({
      action: 'club.asset.returnOrRetire',
      auth: vpeAuth,
      payload: { assetId: 'AST-001', action: 'RETIRE', reason: '燈泡故障報廢' },
    });
    expect(vpeRetire.ok).toBe(false);
    expect(vpeRetire.code).toBe('ERR_CLUB_SCOPE_FORBIDDEN');

    // 3. 公產不可 RETURN、借用物不可 RETIRE、不可透過 upsert 繞過 returnOrRetire
    const bypassRetire = app.dispatch({
      action: 'club.asset.upsert',
      auth: saaAuth,
      payload: { asset: { assetId: 'AST-001', status: 'RETIRED', retiredReason: '嘗試繞過稽核' } },
    });
    expect(bypassRetire.ok).toBe(false);
    expect(bypassRetire.code).toBe('ERR_CLUB_INVALID_PAYLOAD');

    const clubReturnBad = app.dispatch({
      action: 'club.asset.returnOrRetire',
      auth: saaAuth,
      payload: { assetId: 'AST-001', action: 'RETURN', reason: '測試誤歸還公產' },
    });
    expect(clubReturnBad.ok).toBe(false);

    // 4. SAA 報廢自有計時燈 + 歸還會員出借筆電 -> 皆成功且保留於 includeClosed=true 歷史中
    const okRetire = app.dispatch({
      action: 'club.asset.returnOrRetire',
      auth: saaAuth,
      payload: { assetId: 'AST-001', action: 'RETIRE', date: '2026-11-01', reason: '主機板進水無法修復報廢' },
    });
    expect(okRetire.ok).toBe(true);

    // 重複報廢與透過 upsert 竄改已封存資產皆遭攔截
    const dupRetire = app.dispatch({
      action: 'club.asset.returnOrRetire',
      auth: saaAuth,
      payload: { assetId: 'AST-001', action: 'RETIRE', reason: '重複覆寫報廢日期' },
    });
    expect(dupRetire.ok).toBe(false);
    expect(dupRetire.code).toBe('ERR_CLUB_INVALID_PAYLOAD');

    const editArchived = app.dispatch({
      action: 'club.asset.upsert',
      auth: saaAuth,
      payload: { asset: { assetId: 'AST-001', name: '竄改已報廢資產' } },
    });
    expect(editArchived.ok).toBe(false);
    expect(editArchived.code).toBe('ERR_CLUB_INVALID_PAYLOAD');

    const okReturn = app.dispatch({
      action: 'club.asset.returnOrRetire',
      auth: saaAuth,
      payload: { assetId: 'AST-002', action: 'RETURN', date: '2026-11-02', reason: '已於例會點交歸還王會員本人' },
    });
    expect(okReturn.ok).toBe(true);

    const activeList = app.dispatch({ action: 'club.asset.list', auth: saaAuth });
    expect((activeList.data as { total: number }).total).toBe(0);
    const allList = app.dispatch({ action: 'club.asset.list', auth: saaAuth, payload: { includeClosed: true } });
    expect((allList.data as { total: number }).total).toBe(2);

    const audits = app.dispatch({ action: 'audit.list', auth: ownerAuth, payload: { limit: 40 } });
    const actions = (audits.data as Array<{ action: string }>).map((a) => a.action);
    expect(actions).toContain('CLUB_ASSET_CUSTODY_TRANSFER');
    expect(actions).toContain('CLUB_ASSET_RETIRE');
    expect(actions).toContain('CLUB_ASSET_RETURN');
  });

  it('AC-ASSET-03：一般會員可唯讀查閱設備清單，自動遮蔽序號、外部聯絡備註與幹部 Email，且 public/ 零曝光', () => {
    const { app, saaAuth, memberAuth } = setupAssetsSandbox();

    app.dispatch({
      action: 'club.asset.upsert',
      auth: saaAuth,
      payload: {
        asset: {
          name: '友會外借無線麥克風',
          category: 'AUDIO',
          serialNo: 'MIC-SECRET-7788',
          ownershipType: 'EXTERNAL_LOANED',
          ownerExternalName: '台北示範友會',
          ownerContactNote: '聯絡人林小姐 0922-888-777',
          custodianMemberId: 'TM-001',
          bringToRegularMeeting: true,
        },
      },
    });

    // 幹部可見完整序號與聯絡備註
    const staffList = app.dispatch({ action: 'club.asset.list', auth: saaAuth });
    const staffAsset = (staffList.data as { assets: ClubAssetRecord[] }).assets[0];
    expect(staffAsset.serialNo).toBe('MIC-SECRET-7788');
    expect(staffAsset.ownerContactNote).toContain('0922-888-777');

    // 一般會員可查清冊，但嚴格遮蔽敏感欄位
    const memberList = app.dispatch({ action: 'club.asset.list', auth: memberAuth });
    expect(memberList.ok).toBe(true);
    const memberJson = JSON.stringify(memberList.data);
    expect(memberJson).toContain('友會外借無線麥克風');
    expect(memberJson).not.toContain('MIC-SECRET-7788');
    expect(memberJson).not.toContain('0922-888-777');
    expect(memberJson).not.toContain('saa@club.local');

    // public/ 不可讀到資產檔案
    const pubTry = app.dispatch({
      action: 'view.public',
      httpMethod: 'GET',
      payload: { fileName: 'club-assets.json' },
    });
    expect(pubTry.ok).toBe(false);
  });

  it('AC-ASSET-04：交接盤點三格式報表（分區統計、例會攜帶清單、INACTIVE 會員未歸還提醒、防 XSS 與 CSV 注入）', () => {
    const { app, saaAuth } = setupAssetsSandbox();

    // 自有公產（含潛在公式注入與 XSS 測試字串）
    app.dispatch({
      action: 'club.asset.upsert',
      auth: saaAuth,
      payload: {
        asset: {
          name: '=CMD() <script>alert(1)</script> 議事槌與會旗組',
          category: 'MEETING_KIT',
          ownershipType: 'CLUB_OWNED',
          purchaseAmount: 4200,
          custodianMemberId: 'TM-001',
          bringToRegularMeeting: true,
          photoUrl: 'https://drive.google.com/file/d/kit01/view',
        },
      },
    });

    // 非正式會員（TM-004 ALUMNI）出借給分會之筆電 -> 盤點報表應自動發出 inactiveMemberAlerts 提醒！
    app.dispatch({
      action: 'club.asset.upsert',
      auth: saaAuth,
      payload: {
        asset: {
          name: '許學長出借筆電',
          category: 'LAPTOP',
          ownershipType: 'MEMBER_LOANED',
          ownerMemberId: 'TM-004',
          custodianMemberId: 'TM-004',
          status: 'NEEDS_REPAIR',
          conditionNote: '電池老化需插電使用',
          bringToRegularMeeting: false,
        },
      },
    });

    const rep = app.dispatch({
      action: 'club.asset.report.generate',
      auth: saaAuth,
      payload: {
        outgoingCustodianName: '陳糾察',
        incomingSaaName: '新任糾察',
        presidentName: '王會長',
      },
    });
    expect(rep.ok).toBe(true);
    const data = rep.data as {
      summary: ClubAssetSummaryView;
      packingList: ClubAssetRecord[];
      markdown: string;
      handoverHtml: string;
      csv: string;
    };

    expect(data.summary.totalActiveCount).toBe(2);
    expect(data.summary.clubOwnedActiveCount).toBe(1);
    expect(data.summary.loanedActiveCount).toBe(1);
    expect(data.summary.needsRepairCount).toBe(1);
    expect(data.summary.totalClubOwnedPurchaseAmount).toBe(4200);
    expect(data.packingList.length).toBe(1);
    expect(data.summary.inactiveMemberAlerts.length).toBe(2); // CUSTODIAN + LOAN_OWNER 皆提醒！

    expect(data.markdown).toContain('非正式會員未點交');
    expect(data.handoverHtml).toContain('新任糾察');
    expect(data.handoverHtml).not.toContain('<script>');
    expect(data.handoverHtml).toContain('&lt;script&gt;');
    expect(data.csv.startsWith('\uFEFF')).toBe(true);
    expect(data.csv).toContain(`"'=CMD()`);
  });
});
