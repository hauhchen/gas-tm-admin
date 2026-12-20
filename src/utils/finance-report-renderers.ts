/**
 * @layer app-utils
 * @responsibility 財務交接與統計報表三格式策略渲染器（Markdown / A4 交接 HTML / 防公式注入 CSV，Zero GAS I/O）
 * @sideEffects 無（嚴格純函式）
 * @invariants HTML 必經 escapeHtml 防 XSS；CSV 必防公式注入（= + - @ 儲存格前綴跳脫）
 */

import type { ClubFinanceReportContext } from '../types';

export type ClubFinanceReportFormat = 'markdown' | 'handover-a4-html' | 'csv';

export type ClubFinanceReportRendererFn = (ctx: ClubFinanceReportContext) => string;

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** CSV 儲存格安全跳脫：防 Excel / Google Sheets 公式注入（= + - @ \t \r）並包裹雙引號 */
function escapeCsvCell(raw: unknown): string {
  let str = String(raw ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

function fmtAmount(n: number, currency: string): string {
  return `${currency} ${n.toLocaleString('en-US')}`;
}

/** 渲染 Markdown 財務統計與交接摘要 */
export function clubRenderFinanceMarkdown(ctx: ClubFinanceReportContext): string {
  const s = ctx.summary;
  const lines: string[] = [];
  lines.push(`# ${ctx.clubName} 財務收支與交接報表（${s.termId}${s.label ? ` ${s.label}` : ''}）`);
  lines.push(`- 帳本狀態：${s.status}${s.settlementDate ? `（交接結算日：${s.settlementDate}）` : ''}`);
  lines.push(`- 期間起始：${s.startDate}｜幣別：${s.currency}｜有效筆數：${s.postedCount}（作廢：${s.voidedCount}）`);
  lines.push(`- 期初總餘額：**${fmtAmount(s.totalOpeningBalance, s.currency)}**`);
  lines.push(`- 本期總收入：**+${fmtAmount(s.totalIncome, s.currency)}**`);
  lines.push(`- 本期總支出：**-${fmtAmount(s.totalExpense, s.currency)}**`);
  lines.push(`- 本期淨收支：**${s.netChange >= 0 ? '+' : ''}${fmtAmount(s.netChange, s.currency)}**`);
  lines.push(`- 期末總餘額：**${fmtAmount(s.totalClosingBalance, s.currency)}**`);
  lines.push('');

  lines.push('## 各資金帳戶餘額對帳');
  lines.push('| 帳戶 | 期初 | 收入 | 支出 | 轉入 | 轉出 | 期末餘額 |');
  lines.push('| :--- | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const a of s.byAccount) {
    lines.push(
      `| ${a.accountName} | ${a.openingBalance} | ${a.income} | ${a.expense} | ${a.transferIn} | ${a.transferOut} | **${a.closingBalance}** |`
    );
  }

  if (s.byCategory.length > 0) {
    lines.push('');
    lines.push('## 分類統計');
    lines.push('| 分類 | 筆數 | 收入 | 支出 | 淨額 |');
    lines.push('| :--- | ---: | ---: | ---: | ---: |');
    for (const c of s.byCategory) {
      lines.push(`| ${c.label} | ${c.count} | ${c.income} | ${c.expense} | ${c.net} |`);
    }
  }

  if (s.byTag.length > 0) {
    lines.push('');
    lines.push('## 標籤（Tag）統計');
    lines.push('| 標籤 | 筆數 | 收入 | 支出 | 淨額 |');
    lines.push('| :--- | ---: | ---: | ---: | ---: |');
    for (const t of s.byTag) {
      lines.push(`| ${t.label} | ${t.count} | ${t.income} | ${t.expense} | ${t.net} |`);
    }
  }

  if (ctx.handoverNote) {
    lines.push('');
    lines.push(`## 交接備註\n${ctx.handoverNote}`);
  }
  return lines.join('\n');
}

/** 渲染 A4 列印版財務交接報表 HTML（含三方簽核欄與 XSS 防護） */
export function clubRenderFinanceHandoverHtml(ctx: ClubFinanceReportContext): string {
  const s = ctx.summary;
  const accountRows = s.byAccount
    .map(
      (a) =>
        `<tr><td>${escapeHtml(a.accountName)}</td><td>${a.openingBalance}</td><td>${a.income}</td><td>${a.expense}</td><td>${a.transferIn}</td><td>${a.transferOut}</td><td><strong>${a.closingBalance}</strong></td></tr>`
    )
    .join('');
  const categoryRows = s.byCategory
    .map(
      (c) =>
        `<tr><td>${escapeHtml(c.label)}</td><td>${c.count}</td><td>${c.income}</td><td>${c.expense}</td><td>${c.net}</td></tr>`
    )
    .join('');
  const tagRows = s.byTag
    .map(
      (t) =>
        `<tr><td>${escapeHtml(t.label)}</td><td>${t.count}</td><td>${t.income}</td><td>${t.expense}</td><td>${t.net}</td></tr>`
    )
    .join('');

  return [
    `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="UTF-8"><title>${escapeHtml(ctx.clubName)} 財務交接報表 (${escapeHtml(s.termId)})</title></head>`,
    `<body>`,
    `<header><h1>${escapeHtml(ctx.clubName)} 財務收支交接報表</h1>`,
    `<p>任期：${escapeHtml(s.termId)}${s.label ? ` (${escapeHtml(s.label)})` : ''}｜起始日：${escapeHtml(s.startDate)}${s.settlementDate ? `｜交接結算日：${escapeHtml(s.settlementDate)}` : ''}｜狀態：${escapeHtml(s.status)}</p></header>`,
    `<section class="summary"><p>期初總餘額：${escapeHtml(fmtAmount(s.totalOpeningBalance, s.currency))} ｜ 總收入：+${escapeHtml(fmtAmount(s.totalIncome, s.currency))} ｜ 總支出：-${escapeHtml(fmtAmount(s.totalExpense, s.currency))} ｜ 期末總餘額：<strong>${escapeHtml(fmtAmount(s.totalClosingBalance, s.currency))}</strong></p></section>`,
    `<h2>各資金帳戶餘額</h2><table><thead><tr><th>帳戶</th><th>期初</th><th>收入</th><th>支出</th><th>轉入</th><th>轉出</th><th>期末</th></tr></thead><tbody>${accountRows}</tbody></table>`,
    `<h2>分類統計</h2><table><thead><tr><th>分類</th><th>筆數</th><th>收入</th><th>支出</th><th>淨額</th></tr></thead><tbody>${categoryRows}</tbody></table>`,
    `<h2>標籤統計</h2><table><thead><tr><th>標籤</th><th>筆數</th><th>收入</th><th>支出</th><th>淨額</th></tr></thead><tbody>${tagRows}</tbody></table>`,
    ctx.handoverNote ? `<section class="note"><h2>交接備註</h2><p>${escapeHtml(ctx.handoverNote)}</p></section>` : '',
    `<footer class="signatures"><p>卸任財務長：${escapeHtml(ctx.outgoingTreasurerName || '________________')} ｜ 接任財務長：${escapeHtml(ctx.incomingTreasurerName || '________________')} ｜ 會長監交：${escapeHtml(ctx.presidentName || '________________')}</p><p>產表時間：${escapeHtml(ctx.generatedAt)}</p></footer>`,
    `</body></html>`,
  ].join('');
}

/** 渲染防公式注入之 UTF-8 BOM CSV 明細表 */
export function clubRenderFinanceCsv(ctx: ClubFinanceReportContext): string {
  const header = [
    '編號',
    '日期',
    '狀態',
    '類型',
    '金額',
    '出/入帳帳戶',
    '轉入帳戶',
    '分類',
    '摘要',
    '標籤',
    '備註',
    '收據編號',
    '關聯例會',
    '作廢原因',
  ];
  const rows = [header.map(escapeCsvCell).join(',')];
  for (const e of ctx.entries) {
    rows.push(
      [
        e.entryId,
        e.date,
        e.status,
        e.type,
        e.amount,
        ctx.accountNameById[e.accountId] || e.accountId,
        e.toAccountId ? ctx.accountNameById[e.toAccountId] || e.toAccountId : '',
        e.categoryId ? ctx.categoryLabelById[e.categoryId] || e.categoryId : '',
        e.title,
        (e.tags || []).join(' '),
        e.note || '',
        e.receiptNo || '',
        e.relatedMeetingId || '',
        e.voidReason || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return `\uFEFF${rows.join('\n')}`;
}

/** 財務報表渲染策略註冊表 */
export const CLUB_FINANCE_REPORT_RENDERERS: Readonly<Record<ClubFinanceReportFormat, ClubFinanceReportRendererFn>> =
  Object.freeze({
    markdown: clubRenderFinanceMarkdown,
    'handover-a4-html': clubRenderFinanceHandoverHtml,
    csv: clubRenderFinanceCsv,
  });
