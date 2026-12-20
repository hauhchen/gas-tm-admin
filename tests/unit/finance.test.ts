import { installGasMockEnv } from 'gas-core/testing';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import type {
  ClubFinanceEntryRecord,
  ClubFinanceLedgerDoc,
  ClubFinanceSummaryView,
  ClubMemberFinanceSummaryView,
} from '../../src/types';

const TEST_CLIENT_ID = 'club-finance-client.apps.googleusercontent.com';

function setupFinanceSandbox() {
  const env = installGasMockEnv({ effectiveUserEmail: 'owner@club.local' });
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  env.props['GBASE:SYS:GOOGLE_CLIENT_ID'] = TEST_CLIENT_ID;
  env.props['GBASE:SYS:BACKUP_EMAIL'] = 'backup@club.local';

  const users = {
    owner: { token: 'tok-owner', email: 'owner@club.local', sub: 'sub-owner' },
    pres: { token: 'tok-pres', email: 'pres@club.local', sub: 'sub-pres' },
    treas: { token: 'tok-treas', email: 'treas@club.local', sub: 'sub-treas' },
    vpe: { token: 'tok-vpe', email: 'vpe@club.local', sub: 'sub-vpe' },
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
    { memberId: 'TM-001', nameZh: '王會長', nameEn: 'Alex Wang', nickname: 'Alex', email: users.pres.email },
    { memberId: 'TM-002', nameZh: '林財長', nameEn: 'Bella Lin', nickname: 'Bella', email: users.treas.email },
    { memberId: 'TM-003', nameZh: '陳教副', nameEn: 'Chloe Chen', nickname: 'Chloe', email: users.vpe.email },
    { memberId: 'TM-004', nameZh: '張會員', nameEn: 'David Chang', nickname: 'David', email: users.member.email },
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
  const treasAuth = bindDevice(users.treas.email, users.treas.token, 'treas');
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
          { officerRole: 'pres', memberId: 'TM-001' },
          { officerRole: 'treas', memberId: 'TM-002' },
          { officerRole: 'vpe', memberId: 'TM-003' },
        ],
      },
    },
  });
  expect(term.ok).toBe(true);

  return { app, ownerAuth, presAuth, treasAuth, vpeAuth, memberAuth };
}

describe('財務收支、衍生餘額、多維度報表與彈性交接結算 (AC-FINANCE-01 ~ AC-FINANCE-05)', () => {
  it('AC-FINANCE-01：財務長專責記帳，非財務幹部僅唯讀監督，會長緊急代理須必填 proxyReason 並留稽核', () => {
    const { app, ownerAuth, presAuth, treasAuth, vpeAuth } = setupFinanceSandbox();

    // 1. VPE 嘗試新增財務分錄 -> 遭 ERR_CLUB_SCOPE_FORBIDDEN 攔截
    const vpeWrite = app.dispatch({
      action: 'club.finance.entry.upsert',
      auth: vpeAuth,
      payload: {
        termId: '2026-2027',
        entry: {
          date: '2026-07-10',
          type: 'INCOME',
          amount: 2000,
          accountId: 'ACC-CASH',
          categoryId: 'cat-dues',
          title: 'VPE 越權記帳',
        },
      },
    });
    expect(vpeWrite.ok).toBe(false);
    expect(vpeWrite.code).toBe('ERR_CLUB_SCOPE_FORBIDDEN');

    // 2. 會長未帶 proxyReason -> 遭 ERR_CLUB_PROXY_REASON_REQUIRED 攔截
    const presNoReason = app.dispatch({
      action: 'club.finance.entry.upsert',
      auth: presAuth,
      payload: {
        termId: '2026-2027',
        entry: {
          date: '2026-07-10',
          type: 'INCOME',
          amount: 2000,
          accountId: 'ACC-CASH',
          categoryId: 'cat-dues',
          title: '會長代理記帳',
        },
      },
    });
    expect(presNoReason.ok).toBe(false);
    expect(presNoReason.code).toBe('ERR_CLUB_PROXY_REASON_REQUIRED');

    // 3. 會長補帶 proxyReason -> 成功並寫入 CLUB_FINANCE_PROXY_EDIT WAL 稽核
    const presProxy = app.dispatch({
      action: 'club.finance.entry.upsert',
      auth: presAuth,
      payload: {
        termId: '2026-2027',
        proxyReason: '財務長出國期間由會長緊急代登會費入帳',
        entry: {
          date: '2026-07-10',
          type: 'INCOME',
          amount: 2000,
          accountId: 'ACC-CASH',
          categoryId: 'cat-dues',
          title: '會長代理登錄會費',
        },
      },
    });
    expect(presProxy.ok).toBe(true);

    const audits = app.dispatch({ action: 'audit.list', auth: ownerAuth, payload: { limit: 30 } });
    expect((audits.data as Array<{ action: string }>).some((e) => e.action === 'CLUB_FINANCE_PROXY_EDIT')).toBe(true);

    // 4. 財務長直接記帳無需 proxyReason，且 VPE 可唯讀查帳
    const treasWrite = app.dispatch({
      action: 'club.finance.entry.upsert',
      auth: treasAuth,
      payload: {
        termId: '2026-2027',
        entry: {
          date: '2026-07-15',
          type: 'EXPENSE',
          amount: 500,
          accountId: 'ACC-CASH',
          categoryId: 'cat-supplies',
          title: '例會茶水',
        },
      },
    });
    expect(treasWrite.ok).toBe(true);

    const vpeRead = app.dispatch({
      action: 'club.finance.ledger.get',
      auth: vpeAuth,
      payload: { termId: '2026-2027' },
    });
    expect(vpeRead.ok).toBe(true);
    expect((vpeRead.data as { summary: ClubFinanceSummaryView }).summary.totalClosingBalance).toBe(1500);
  });

  it('AC-FINANCE-02：衍生餘額精準計算（含期初、INCOME/EXPENSE/TRANSFER 互轉與 VOID 作廢保留軌跡），防浮點與非法轉帳', () => {
    const { app, treasAuth } = setupFinanceSandbox();

    // 防呆：小數金額與同帳戶互轉必遭攔截
    const badFloat = app.dispatch({
      action: 'club.finance.entry.upsert',
      auth: treasAuth,
      payload: {
        termId: '2026-2027',
        entry: { date: '2026-07-05', type: 'INCOME', amount: 100.5, accountId: 'ACC-CASH', categoryId: 'cat-dues', title: '小數測試' },
      },
    });
    expect(badFloat.ok).toBe(false);
    expect(badFloat.code).toBe('ERR_CLUB_FINANCE_INVALID_ENTRY');

    const badTransfer = app.dispatch({
      action: 'club.finance.entry.upsert',
      auth: treasAuth,
      payload: {
        termId: '2026-2027',
        entry: { date: '2026-07-05', type: 'TRANSFER', amount: 500, accountId: 'ACC-CASH', toAccountId: 'ACC-CASH', title: '自轉測試' },
      },
    });
    expect(badTransfer.ok).toBe(false);
    expect(badTransfer.code).toBe('ERR_CLUB_FINANCE_INVALID_ENTRY');

    // 1. 期初現金 5,000 + 銀行 20,000，並入帳會費 12,000（現金）
    const e1 = app.dispatch({
      action: 'club.finance.entry.upsert',
      auth: treasAuth,
      payload: {
        termId: '2026-2027',
        label: '第 12 屆財務帳本',
        startDate: '2026-07-01',
        openingBalances: { 'ACC-CASH': 5000, 'ACC-BANK': 20000 },
        entry: {
          date: '2026-07-12',
          type: 'INCOME',
          amount: 12000,
          accountId: 'ACC-CASH',
          categoryId: 'cat-dues',
          title: '2026-OCT 會員會費一批',
          tags: ['會費', '#2026-OCT'],
        },
      },
    });
    expect(e1.ok).toBe(true);

    // 2. 支出場地租金 2,400（現金）
    const e2 = app.dispatch({
      action: 'club.finance.entry.upsert',
      auth: treasAuth,
      payload: {
        termId: '2026-2027',
        entry: {
          date: '2026-07-15',
          type: 'EXPENSE',
          amount: 2400,
          accountId: 'ACC-CASH',
          categoryId: 'cat-venue',
          title: '7 月例會場地費',
          tags: ['#場地費'],
        },
      },
    });
    expect(e2.ok).toBe(true);

    // 3. 帳戶互轉 10,000（現金存入銀行 -> 不虛增總收入/總支出）
    const e3 = app.dispatch({
      action: 'club.finance.entry.upsert',
      auth: treasAuth,
      payload: {
        termId: '2026-2027',
        entry: {
          date: '2026-07-16',
          type: 'TRANSFER',
          amount: 10000,
          accountId: 'ACC-CASH',
          toAccountId: 'ACC-BANK',
          title: '會費現金存入郵局專戶',
        },
      },
    });
    expect(e3.ok).toBe(true);

    // 4. 誤記一筆支出 1,000 並作廢（必填 voidReason，作廢後不可再編輯）
    const e4 = app.dispatch({
      action: 'club.finance.entry.upsert',
      auth: treasAuth,
      payload: {
        termId: '2026-2027',
        entry: {
          date: '2026-07-18',
          type: 'EXPENSE',
          amount: 1000,
          accountId: 'ACC-CASH',
          categoryId: 'cat-misc',
          title: '重複誤登雜支',
        },
      },
    });
    const wrongEntryId = (e4.data as { entry: ClubFinanceEntryRecord }).entry.entryId;

    const voidRes = app.dispatch({
      action: 'club.finance.entry.void',
      auth: treasAuth,
      payload: { termId: '2026-2027', entryId: wrongEntryId, voidReason: '重複入帳作廢' },
    });
    expect(voidRes.ok).toBe(true);

    const summary = (voidRes.data as { summary: ClubFinanceSummaryView }).summary;
    expect(summary.totalOpeningBalance).toBe(25000);
    expect(summary.totalIncome).toBe(12000);
    expect(summary.totalExpense).toBe(2400);
    expect(summary.netChange).toBe(9600);
    expect(summary.totalClosingBalance).toBe(34600);
    expect(summary.voidedCount).toBe(1);

    const cash = summary.byAccount.find((a) => a.accountId === 'ACC-CASH');
    const bank = summary.byAccount.find((a) => a.accountId === 'ACC-BANK');
    expect(cash?.closingBalance).toBe(4600); // 5000 + 12000 - 2400 - 10000
    expect(bank?.closingBalance).toBe(30000); // 20000 + 10000

    // 已作廢分錄不可再編輯
    const editVoided = app.dispatch({
      action: 'club.finance.entry.upsert',
      auth: treasAuth,
      payload: {
        termId: '2026-2027',
        entry: { entryId: wrongEntryId, title: '竄改作廢分錄' },
      },
    });
    expect(editVoided.ok).toBe(false);
    expect(editVoided.code).toBe('ERR_CLUB_FINANCE_INVALID_ENTRY');
  });

  it('AC-FINANCE-03：細項備註、複數 Tag 統計與三格式報表（Markdown / 防 XSS A4 HTML / 防公式注入 CSV）', () => {
    const { app, treasAuth } = setupFinanceSandbox();

    // 非 https 收據連結必遭攔截
    const badReceipt = app.dispatch({
      action: 'club.finance.entry.upsert',
      auth: treasAuth,
      payload: {
        termId: '2026-2027',
        entry: {
          date: '2026-08-10',
          type: 'EXPENSE',
          amount: 1200,
          accountId: 'ACC-CASH',
          categoryId: 'cat-event',
          title: '會內賽獎盃',
          receiptUrl: 'http://drive.insecure/r1',
        },
      },
    });
    expect(badReceipt.ok).toBe(false);
    expect(badReceipt.code).toBe('ERR_CLUB_INVALID_EXTERNAL_URL');

    // 寫入含備註、複數 Tag、潛在 XSS 與 CSV 公式注入字串之分錄
    const okEntry = app.dispatch({
      action: 'club.finance.entry.upsert',
      auth: treasAuth,
      payload: {
        termId: '2026-2027',
        entry: {
          date: '2026-08-12',
          type: 'EXPENSE',
          amount: 3200,
          accountId: 'ACC-BANK',
          categoryId: 'cat-event',
          title: '=SUM(A1:A5) <script>alert(1)</script> 會內賽場地與獎盃',
          note: '廠商統編 12345678，已收發票',
          tags: ['會內賽', '#場地費', '會內賽'],
          receiptNo: 'AB-12345678',
          receiptUrl: 'https://drive.google.com/file/d/receipt01/view',
        },
      },
    });
    expect(okEntry.ok).toBe(true);
    expect((okEntry.data as { entry: ClubFinanceEntryRecord }).entry.tags).toEqual(['#會內賽', '#場地費']);

    const rep = app.dispatch({
      action: 'club.finance.report.generate',
      auth: treasAuth,
      payload: {
        termId: '2026-2027',
        outgoingTreasurerName: '林財長',
        incomingTreasurerName: '新財長',
        presidentName: '王會長',
        handoverNote: '<script>alert(1)</script> 現金與存摺已點清',
      },
    });
    expect(rep.ok).toBe(true);
    const data = rep.data as { summary: ClubFinanceSummaryView; markdown: string; handoverHtml: string; csv: string };

    expect(data.summary.byTag.some((t) => t.label === '#會內賽' && t.expense === 3200)).toBe(true);
    expect(data.summary.byCategory.some((c) => c.key === 'cat-event' && c.expense === 3200)).toBe(true);
    expect(data.markdown).toContain('#會內賽');
    // A4 HTML 必含簽核欄且跳脫 <script>
    expect(data.handoverHtml).toContain('林財長');
    expect(data.handoverHtml).toContain('新財長');
    expect(data.handoverHtml).not.toContain('<script>');
    expect(data.handoverHtml).toContain('&lt;script&gt;');
    // CSV 必含 UTF-8 BOM 且對 =SUM(...) 加前綴單引號防公式注入
    expect(data.csv.startsWith('\uFEFF')).toBe(true);
    expect(data.csv).toContain(`"'=SUM(A1:A5)`);
  });

  it('AC-FINANCE-04：原會長或財務長於提早／延後交接日手動設定結算，鎖定舊屆帳本並 1 元不差結轉下屆期初', () => {
    const { app, ownerAuth, presAuth, treasAuth, vpeAuth } = setupFinanceSandbox();

    app.dispatch({
      action: 'club.finance.entry.upsert',
      auth: treasAuth,
      payload: {
        termId: '2026-2027',
        startDate: '2026-07-01',
        openingBalances: { 'ACC-CASH': 5000, 'ACC-BANK': 20000 },
        entry: {
          date: '2027-06-15',
          type: 'INCOME',
          amount: 4000,
          accountId: 'ACC-BANK',
          categoryId: 'cat-dues',
          title: '新會員入會費',
        },
      },
    });

    // 1. 非會長／財務長（VPE）不可執行交接結算
    const vpeClose = app.dispatch({
      action: 'club.finance.term.close',
      auth: vpeAuth,
      payload: { termId: '2026-2027', settlementDate: '2027-06-20', nextTermId: '2027-2028' },
    });
    expect(vpeClose.ok).toBe(false);
    expect(vpeClose.code).toBe('ERR_CLUB_SCOPE_FORBIDDEN');

    // 2. 原會長於提早交接日 2027-06-20 直接執行結算並結轉至 2027-2028
    const closeRes = app.dispatch({
      action: 'club.finance.term.close',
      auth: presAuth,
      payload: {
        termId: '2026-2027',
        settlementDate: '2027-06-20',
        nextTermId: '2027-2028',
        incomingTreasurerName: '下任小周',
        handoverNote: '提前於 6/20 交接典禮完成點交現金 5,000 與存摺 24,000',
      },
    });
    expect(closeRes.ok).toBe(true);
    expect((closeRes.data as { carriedToNextTermId: string }).carriedToNextTermId).toBe('2027-2028');

    // 3. 驗證 2027-2028 期初餘額與上屆期末分毫不差且起始日自動設為 2027-06-21
    const nextLedgerRes = app.dispatch({
      action: 'club.finance.ledger.get',
      auth: treasAuth,
      payload: { termId: '2027-2028' },
    });
    expect(nextLedgerRes.ok).toBe(true);
    const nextLedger = (nextLedgerRes.data as { ledger: ClubFinanceLedgerDoc }).ledger;
    expect(nextLedger.startDate).toBe('2027-06-21');
    expect(nextLedger.openingBalances['ACC-CASH']).toBe(5000);
    expect(nextLedger.openingBalances['ACC-BANK']).toBe(24000);

    // 4. 已結算之 2026-2027 未帶 unlockReason 不可補記帳，帶 unlockReason 可補修正並留稽核
    const blockedEdit = app.dispatch({
      action: 'club.finance.entry.upsert',
      auth: treasAuth,
      payload: {
        termId: '2026-2027',
        entry: { date: '2027-06-19', type: 'EXPENSE', amount: 100, accountId: 'ACC-CASH', categoryId: 'cat-misc', title: '漏記停車費' },
      },
    });
    expect(blockedEdit.ok).toBe(false);
    expect(blockedEdit.code).toBe('ERR_CLUB_FINANCE_TERM_CLOSED');

    const unlockedEdit = app.dispatch({
      action: 'club.finance.entry.upsert',
      auth: treasAuth,
      payload: {
        termId: '2026-2027',
        unlockReason: '補登 6/19 交接前漏報之停車費收據',
        entry: { date: '2027-06-19', type: 'EXPENSE', amount: 100, accountId: 'ACC-CASH', categoryId: 'cat-misc', title: '漏記停車費' },
      },
    });
    expect(unlockedEdit.ok).toBe(true);

    // 5. 任期索引列出 2 屆，WAL 留存 CLUB_FINANCE_TERM_CLOSE 與 CLUB_FINANCE_UNLOCK_EDIT
    const termList = app.dispatch({ action: 'club.finance.term.list', auth: treasAuth });
    expect((termList.data as { total: number }).total).toBe(2);

    const audits = app.dispatch({ action: 'audit.list', auth: ownerAuth, payload: { limit: 40 } });
    const actions = (audits.data as Array<{ action: string }>).map((a) => a.action);
    expect(actions).toContain('CLUB_FINANCE_TERM_CLOSE');
    expect(actions).toContain('CLUB_FINANCE_UNLOCK_EDIT');
  });

  it('AC-FINANCE-05：一般會員不可看帳本明細，僅見去識別化彙總（零 TM-XXX / 備註 / 帳號末碼），public/ 零外洩', () => {
    const { app, treasAuth, memberAuth } = setupFinanceSandbox();

    // 設定銀行帳號提示（敏感資訊）並入帳含 TM-004 與匯款後五碼備註之分錄
    app.dispatch({
      action: 'club.finance.config.update',
      auth: treasAuth,
      payload: {
        patch: {
          accounts: [
            { accountId: 'ACC-CASH', name: '現金盒', accountType: 'CASH', active: true },
            { accountId: 'ACC-BANK', name: '郵局專戶', accountType: 'BANK', accountHint: '帳號末五碼 77889', active: true },
          ],
        },
      },
    });

    app.dispatch({
      action: 'club.finance.entry.upsert',
      auth: treasAuth,
      payload: {
        termId: '2026-2027',
        entry: {
          date: '2026-09-01',
          type: 'INCOME',
          amount: 2800,
          accountId: 'ACC-BANK',
          categoryId: 'cat-dues',
          title: '會員會費入帳',
          note: '張會員匯款後五碼 54321',
          tags: ['#會費'],
          receiptNo: 'REC-SECRET-99',
          relatedMemberId: 'TM-004',
        },
      },
    });

    // 1. 一般會員呼叫 club.finance.ledger.get -> 必遭 ERR_CORE_AUTHZ_FORBIDDEN 攔截
    const memberLedger = app.dispatch({
      action: 'club.finance.ledger.get',
      auth: memberAuth,
      payload: { termId: '2026-2027' },
    });
    expect(memberLedger.ok).toBe(false);
    expect(memberLedger.code).toBe('ERR_CORE_AUTHZ_FORBIDDEN');

    // 2. 一般會員呼叫 club.finance.summary.get 僅見去識別化總收支、餘額與分類／Tag 統計
    const memberSummaryRes = app.dispatch({ action: 'club.finance.summary.get', auth: memberAuth });
    expect(memberSummaryRes.ok).toBe(true);
    const summaryView = memberSummaryRes.data as ClubMemberFinanceSummaryView;
    expect(summaryView.visible).toBe(true);
    expect(summaryView.summary?.totalIncome).toBe(2800);
    expect(summaryView.summary?.byTag[0].label).toBe('#會費');

    const summaryJson = JSON.stringify(summaryView);
    expect(summaryJson).not.toContain('TM-004');
    expect(summaryJson).not.toContain('54321');
    expect(summaryJson).not.toContain('77889');
    expect(summaryJson).not.toContain('REC-SECRET-99');

    // 3. 驗證 public/ 絕無財務投影檔
    const tryPublic = app.dispatch({
      action: 'view.public',
      httpMethod: 'GET',
      payload: { fileName: 'club-member-finance-summary.json' },
    });
    expect(tryPublic.ok).toBe(false);
  });

  it('Code Review 回歸：本人持鎖可寫入、CLOSED 解鎖補修正同步刷新 closingSnapshot、分類方向防呆、無帳本回 null 與日期格式檢核', () => {
    const { app, presAuth, treasAuth, memberAuth } = setupFinanceSandbox();

    // 1. 財務長先取得 90 秒編輯鎖，自己寫入同檔不得被自己的鎖誤擋
    const ownLock = app.dispatch({
      action: 'lock.acquire',
      auth: treasAuth,
      payload: { resourceKey: '_vault/club-finance-ledger-2026-2027.enc.json' },
    });
    expect(ownLock.ok).toBe(true);

    // 2. 分類方向防呆：INCOME 誤用僅限支出分類 cat-venue -> 遭 ERR_CLUB_FINANCE_INVALID_ENTRY 攔截
    const wrongFlow = app.dispatch({
      action: 'club.finance.entry.upsert',
      auth: treasAuth,
      payload: {
        termId: '2026-2027',
        entry: {
          date: '2026-07-10',
          type: 'INCOME',
          amount: 1000,
          accountId: 'ACC-CASH',
          categoryId: 'cat-venue',
          title: '方向錯配測試',
        },
      },
    });
    expect(wrongFlow.ok).toBe(false);
    expect(wrongFlow.code).toBe('ERR_CLUB_FINANCE_INVALID_ENTRY');

    // 本人持鎖下合法寫入成功
    const okUnderOwnLock = app.dispatch({
      action: 'club.finance.entry.upsert',
      auth: treasAuth,
      payload: {
        termId: '2026-2027',
        entry: {
          date: '2026-07-10',
          type: 'INCOME',
          amount: 5000,
          accountId: 'ACC-CASH',
          categoryId: 'cat-dues',
          title: '本人持鎖入帳',
        },
      },
    });
    expect(okUnderOwnLock.ok).toBe(true);
    app.dispatch({
      action: 'lock.release',
      auth: treasAuth,
      payload: { resourceKey: '_vault/club-finance-ledger-2026-2027.enc.json' },
    });

    // 3. 結算後再以 unlockReason 補登支出 500 -> closingSnapshot 必同步刷新為 4500
    app.dispatch({
      action: 'club.finance.term.close',
      auth: presAuth,
      payload: { termId: '2026-2027', settlementDate: '2027-06-25' },
    });
    const amendClosed = app.dispatch({
      action: 'club.finance.entry.upsert',
      auth: treasAuth,
      payload: {
        termId: '2026-2027',
        unlockReason: '補登結算前場地押金扣款',
        entry: {
          date: '2027-06-24',
          type: 'EXPENSE',
          amount: 500,
          accountId: 'ACC-CASH',
          categoryId: 'cat-venue',
          title: '補登扣款',
        },
      },
    });
    expect(amendClosed.ok).toBe(true);
    const reloaded = app.dispatch({
      action: 'club.finance.ledger.get',
      auth: treasAuth,
      payload: { termId: '2026-2027' },
    });
    const ledger = (reloaded.data as { ledger: ClubFinanceLedgerDoc }).ledger;
    expect(ledger.closingSnapshot?.totalClosingBalance).toBe(4500);
    expect(ledger.closingSnapshot?.closingBalancesByAccount['ACC-CASH']).toBe(4500);

    // 4. summary.get 查不存在之任期應回 summary: null
    const missingTerm = app.dispatch({
      action: 'club.finance.summary.get',
      auth: memberAuth,
      payload: { termId: '2099-2100' },
    });
    expect(missingTerm.ok).toBe(true);
    expect((missingTerm.data as ClubMemberFinanceSummaryView).summary).toBeNull();

    // 5. report.generate 非法 fromDate 格式遭 ERR_CLUB_INVALID_PAYLOAD 攔截
    const badDateReport = app.dispatch({
      action: 'club.finance.report.generate',
      auth: treasAuth,
      payload: { termId: '2026-2027', fromDate: '2026/07/01' },
    });
    expect(badDateReport.ok).toBe(false);
    expect(badDateReport.code).toBe('ERR_CLUB_INVALID_PAYLOAD');
  });
});
