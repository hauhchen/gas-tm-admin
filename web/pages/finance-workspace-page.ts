/**
 * @layer admin-pages
 * @responsibility 財務收支、多帳戶餘額統計、彈性交接結算與三格式報表下載工作台（tm.financeWorkspace）
 * @sideEffects 透過注入之 ApiClient 呼叫 club.finance.* Actions
 * @invariants 一般會員僅見去識別化彙總；幹部可看明細與下載報表；財務長專責入帳／作廢，原會長或財務長可彈性結算
 */

import type { CustomPageRenderContext } from 'gas-core/admin-web';
import {
  type ClubWebDeps,
  createButton,
  createCard,
  createInputField,
  createSelectField,
  createSimpleTable,
  createStatusPre,
  downloadTextFile,
  isStaffRole,
} from '../dom-helpers';

export function createFinanceWorkspaceRenderer(deps: ClubWebDeps) {
  return (container: HTMLElement, ctx: CustomPageRenderContext): { destroy: () => void } => {
    const root = document.createElement('div');
    const isStaff = isStaffRole(deps.getRole());
    const dicts = deps.getDictionaries();

    // 一般會員模式：僅顯示去識別化彙總卡片（零逐筆明細、備註與帳號末碼）
    if (!isStaff) {
      const sumPayload = ctx.rows[0] as
        | {
            visible?: boolean;
            summary?: {
              termId: string;
              currency: string;
              totalOpeningBalance: number;
              totalIncome: number;
              totalExpense: number;
              totalClosingBalance: number;
              byCategory: Array<{ label: string; income: number; expense: number; net: number }>;
              byTag: Array<{ label: string; income: number; expense: number; net: number }>;
            } | null;
          }
        | undefined;
      const s = sumPayload?.summary;
      const { card, body } = createCard('分會財務去識別化彙總（會員唯讀）', s ? s.termId : '尚無資料');
      if (!s) {
        body.append(createStatusPre('目前尚無公開給會員查閱之財務彙總資料。'));
      } else {
        body.append(
          createStatusPre(
            `幣別：${s.currency}\n期初總餘額：${s.totalOpeningBalance}\n本期總收入：+${s.totalIncome}\n本期總支出：-${s.totalExpense}\n目前總餘額：${s.totalClosingBalance}`
          ),
          createSimpleTable(
            ['分類', '收入', '支出', '淨額'],
            s.byCategory.map((c) => [c.label, String(c.income), String(c.expense), String(c.net)])
          )
        );
      }
      root.append(card);
      container.replaceChildren(root);
      return { destroy: () => container.replaceChildren() };
    }

    // 幹部完整財務工作台
    const defaultTermId = String(ctx.rows[0]?.termId || '2026-2027');
    const outputPre = createStatusPre('點選「載入帳本明細」或新增收支分錄以檢視各帳戶即時餘額與統計。');

    const { card: termCard, body: termBody } = createCard('任期帳本與交接報表', `共 ${ctx.rows.length} 屆`);
    const termGrid = document.createElement('div');
    termGrid.setAttribute('data-role', 'form-grid');
    const termIdF = createInputField('任期代碼 (如 2026-2027)', 'termId', { value: defaultTermId });
    const settleDateF = createInputField('交接結算日 (彈性設定)', 'settlementDate', {
      type: 'date',
      value: new Date().toISOString().slice(0, 10),
    });
    const nextTermF = createInputField('結轉下屆任期代碼 (選填)', 'nextTermId', { placeholder: '如 2027-2028' });
    termGrid.append(termIdF.wrap, settleDateF.wrap, nextTermF.wrap);

    const termBtns = document.createElement('div');
    termBtns.setAttribute('data-role', 'action-buttons');
    const loadLedger = () => {
      void deps.apiClient
        .invoke({ action: 'club.finance.ledger.get', payload: { termId: termIdF.input.value.trim(), includeVoided: true } })
        .then((res) => {
          outputPre.textContent = res.ok
            ? JSON.stringify(res.data, null, 2)
            : `讀取失敗：${res.error?.message}`;
        });
    };
    const exportReport = (fmt: 'markdown' | 'handoverHtml' | 'csv', ext: string, mime: string) => {
      const tId = termIdF.input.value.trim();
      void deps.apiClient.invoke({ action: 'club.finance.report.generate', payload: { termId: tId } }).then((res) => {
        if (!res.ok || !res.data) {
          outputPre.textContent = `產表失敗：${res.error?.message}`;
          return;
        }
        const d = res.data as Record<string, string>;
        downloadTextFile(`finance-${tId}.${ext}`, d[fmt], mime);
        outputPre.textContent = `已下載 ${tId} 報表 (${ext})！`;
      });
    };

    termBtns.append(
      createButton('載入帳本與即時餘額', 'btn-primary', loadLedger),
      createButton('下載 Markdown', 'btn-secondary', () => exportReport('markdown', 'md', 'text/markdown;charset=utf-8')),
      createButton('下載 A4 交接 HTML', 'btn-secondary', () =>
        exportReport('handoverHtml', 'html', 'text/html;charset=utf-8')
      ),
      createButton('下載 CSV', 'btn-secondary', () => exportReport('csv', 'csv', 'text/csv;charset=utf-8')),
      createButton(
        '設定交接結算並結轉下屆',
        'btn-danger',
        () => {
          void deps.apiClient
            .invoke({
              action: 'club.finance.term.close',
              payload: {
                termId: termIdF.input.value.trim(),
                settlementDate: settleDateF.input.value.trim(),
                ...(nextTermF.input.value.trim() ? { nextTermId: nextTermF.input.value.trim() } : {}),
              },
            })
            .then((res) => {
              outputPre.textContent = res.ok
                ? `結算完成並封存快照：${JSON.stringify(res.data, null, 2)}`
                : `結算失敗 (${res.error?.rawCode || res.error?.code}): ${res.error?.message}`;
              if (res.ok) deps.reloadPage();
            });
        },
        ctx.readOnlyMode
      )
    );
    termBody.append(termGrid, termBtns);
    root.append(termCard);

    // 快速收支／帳戶互轉記帳表單
    if (!ctx.readOnlyMode) {
      const { card: entryCard, body: entryBody } = createCard('新增收支／帳戶互轉分錄（財務長專責／會長代理必填原因）');
      const eGrid = document.createElement('div');
      eGrid.setAttribute('data-role', 'form-grid');
      const eDate = createInputField('日期', 'date', { type: 'date', value: new Date().toISOString().slice(0, 10) });
      const eType = createSelectField('類型', 'type', [
        { value: 'INCOME', label: '收入 (INCOME)' },
        { value: 'EXPENSE', label: '支出 (EXPENSE)' },
        { value: 'TRANSFER', label: '帳戶互轉 (TRANSFER)' },
      ]);
      const eAmount = createInputField('金額 (正整數)', 'amount', { type: 'number', value: '1000' });
      const accOpts = dicts.financeAccounts || [
        { value: 'ACC-CASH', label: '現金零用金' },
        { value: 'ACC-BANK', label: '銀行／郵局專戶' },
      ];
      const eAcc = createSelectField('主帳戶（入帳／出帳）', 'accountId', accOpts);
      const eToAcc = createSelectField('轉入帳戶（僅互轉填寫）', 'toAccountId', [
        { value: '', label: '（非互轉免選）' },
        ...accOpts,
      ]);
      const eCat = createSelectField(
        '主分類',
        'categoryId',
        dicts.financeCategories || [
          { value: 'cat-dues', label: '會員會費收入' },
          { value: 'cat-venue', label: '例會場地租金' },
          { value: 'cat-supplies', label: '茶點與例會耗材' },
          { value: 'cat-misc', label: '其他雜項' },
        ]
      );
      const eTitle = createInputField('摘要', 'title', { placeholder: '例：10 月例會場地租金' });
      const eTags = createInputField('統計標籤 (逗號分隔)', 'tags', { placeholder: '#場地費, #2026-OCT' });
      const eNote = createInputField('細項備註', 'note');
      const eProxy = createInputField('會長緊急代理原因 (非財務長必填)', 'proxyReason');
      eGrid.append(
        eDate.wrap,
        eType.wrap,
        eAmount.wrap,
        eAcc.wrap,
        eToAcc.wrap,
        eCat.wrap,
        eTitle.wrap,
        eTags.wrap,
        eNote.wrap,
        eProxy.wrap
      );

      const eBar = document.createElement('div');
      eBar.setAttribute('data-role', 'action-buttons');
      eBar.append(
        createButton('寫入加密帳本', 'btn-primary', () => {
          const tags = eTags.input.value
            .split(/[,，\s]+/)
            .map((s) => s.trim())
            .filter(Boolean);
          void deps.apiClient
            .invoke({
              action: 'club.finance.entry.upsert',
              idempotencyKey: `fin-${Date.now()}`,
              payload: {
                termId: termIdF.input.value.trim(),
                ...(eProxy.input.value.trim() ? { proxyReason: eProxy.input.value.trim() } : {}),
                entry: {
                  date: eDate.input.value.trim(),
                  type: eType.select.value,
                  amount: Number(eAmount.input.value),
                  accountId: eAcc.select.value,
                  ...(eType.select.value === 'TRANSFER' ? { toAccountId: eToAcc.select.value } : { categoryId: eCat.select.value }),
                  title: eTitle.input.value.trim(),
                  note: eNote.input.value.trim(),
                  tags,
                },
              },
            })
            .then((res) => {
              outputPre.textContent = res.ok
                ? `入帳成功！即時彙總：${JSON.stringify((res.data as { summary: unknown }).summary, null, 2)}`
                : `入帳失敗 (${res.error?.rawCode || res.error?.code}): ${res.error?.message}`;
              if (res.ok) deps.reloadPage();
            });
        })
      );
      entryBody.append(eGrid, eBar);
      root.append(entryCard);
    }

    const { card: outCard, body: outBody } = createCard('帳本與執行結果');
    outBody.append(outputPre);
    root.append(outCard);

    container.replaceChildren(root);
    return { destroy: () => container.replaceChildren() };
  };
}
