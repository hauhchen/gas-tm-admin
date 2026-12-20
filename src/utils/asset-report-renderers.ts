/**
 * @layer app-utils
 * @responsibility 資產交接盤點三格式報表策略渲染器（Markdown / A4 簽核點交 HTML / 防公式注入 CSV，Zero GAS I/O）
 * @sideEffects 無（嚴格純函式）
 * @invariants HTML 必經 escapeHtml 防 XSS；CSV 必防公式注入；清楚區分「分會自有公產」與「個人／外部借用」
 */

import type { ClubAssetRecord, ClubAssetReportContext } from '../types';

export type ClubAssetReportFormat = 'markdown' | 'handover-a4-html' | 'csv';

export type ClubAssetReportRendererFn = (ctx: ClubAssetReportContext) => string;

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeCsvCell(raw: unknown): string {
  let str = String(raw ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

function resolveOwnerLabel(a: ClubAssetRecord, memberNameById: Record<string, string>): string {
  if (a.ownershipType === 'CLUB_OWNED') return '分會自有';
  if (a.ownershipType === 'MEMBER_LOANED') {
    const name = a.ownerMemberId ? memberNameById[a.ownerMemberId] || a.ownerMemberId : '未指定會員';
    return `會員借用 (${name})`;
  }
  return `外部借用 (${a.ownerExternalName || '未填'})`;
}

function resolveCustodianLabel(a: ClubAssetRecord, memberNameById: Record<string, string>): string {
  if (a.custodianMemberId && memberNameById[a.custodianMemberId]) {
    return memberNameById[a.custodianMemberId];
  }
  return a.custodianLabel || a.custodianMemberId || '未指派';
}

/** 渲染 Markdown 資產盤點與例會攜帶清單 */
export function clubRenderAssetMarkdown(ctx: ClubAssetReportContext): string {
  const s = ctx.summary;
  const lines: string[] = [];
  lines.push(`# ${ctx.clubName} 分會設備資產與借用清冊`);
  lines.push(
    `- 現役設備總數：**${s.totalActiveCount}** 件（分會自有 ${s.clubOwnedActiveCount} 件｜借用 ${s.loanedActiveCount} 件｜待修 ${s.needsRepairCount} 件）`
  );
  lines.push(`- 例會必帶裝備：${s.regularMeetingKitCount} 件｜已歸還：${s.returnedCount}｜已報廢：${s.retiredCount}`);
  lines.push('');

  if (s.inactiveMemberAlerts.length > 0) {
    lines.push('## ⚠️ 非正式會員未點交／未歸還提醒');
    for (const al of s.inactiveMemberAlerts) {
      const roleText = al.relation === 'CUSTODIAN' ? '仍保管中' : '出借物尚未歸還';
      lines.push(`- ${al.assetId} ${al.assetName}：${al.memberDisplayName}（${al.memberId}，${roleText}）`);
    }
    lines.push('');
  }

  lines.push('## 一、分會自有公產');
  lines.push('| 編號 | 名稱 | 分類 | 狀態 | 目前保管人 | 存放位置 | 例會必帶 |');
  lines.push('| :--- | :--- | :--- | :--- | :--- | :--- | :---: |');
  for (const a of ctx.activeClubOwned) {
    lines.push(
      `| ${a.assetId} | ${a.name} | ${a.category} | ${a.status} | ${resolveCustodianLabel(a, ctx.memberNameById)} | ${a.storageLocation || '-'} | ${a.bringToRegularMeeting ? '✓' : ''} |`
    );
  }

  lines.push('');
  lines.push('## 二、會員／外部借用設備');
  lines.push('| 編號 | 名稱 | 所有權人 | 狀態 | 目前保管人 | 借用約定 |');
  lines.push('| :--- | :--- | :--- | :--- | :--- | :--- |');
  for (const a of ctx.activeLoaned) {
    lines.push(
      `| ${a.assetId} | ${a.name} | ${resolveOwnerLabel(a, ctx.memberNameById)} | ${a.status} | ${resolveCustodianLabel(a, ctx.memberNameById)} | ${a.loanTermsNote || '-'} |`
    );
  }

  return lines.join('\n');
}

/** 渲染 A4 交接盤點簽核 HTML（防 XSS） */
export function clubRenderAssetHandoverHtml(ctx: ClubAssetReportContext): string {
  const s = ctx.summary;
  const renderRows = (list: ClubAssetRecord[]) =>
    list
      .map(
        (a) =>
          `<tr><td>${escapeHtml(a.assetId)}</td><td>${escapeHtml(a.name)}</td><td>${escapeHtml(resolveOwnerLabel(a, ctx.memberNameById))}</td><td>${escapeHtml(a.status)}</td><td>${escapeHtml(resolveCustodianLabel(a, ctx.memberNameById))}</td><td>${escapeHtml(a.storageLocation || '')}</td><td>${escapeHtml(a.conditionNote || '')}</td></tr>`
      )
      .join('');

  const alertHtml =
    s.inactiveMemberAlerts.length > 0
      ? `<section class="alerts"><h2>非正式會員待點交提醒</h2><ul>${s.inactiveMemberAlerts
          .map(
            (al) =>
              `<li>${escapeHtml(al.assetId)} ${escapeHtml(al.assetName)} — ${escapeHtml(al.memberDisplayName)} (${escapeHtml(al.relation)})</li>`
          )
          .join('')}</ul></section>`
      : '';

  return [
    `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="UTF-8"><title>${escapeHtml(ctx.clubName)} 設備資產點交清冊</title></head>`,
    `<body>`,
    `<header><h1>${escapeHtml(ctx.clubName)} 分會設備資產與借用點交清冊</h1>`,
    `<p>現役總計：${s.totalActiveCount} 件（自有 ${s.clubOwnedActiveCount}｜借用 ${s.loanedActiveCount}｜待修 ${s.needsRepairCount}｜例會必帶 ${s.regularMeetingKitCount}）</p></header>`,
    alertHtml,
    `<h2>一、分會自有公產</h2><table><thead><tr><th>編號</th><th>名稱</th><th>所有權</th><th>狀態</th><th>目前保管人</th><th>位置</th><th>備註</th></tr></thead><tbody>${renderRows(ctx.activeClubOwned)}</tbody></table>`,
    `<h2>二、會員／外部借用設備</h2><table><thead><tr><th>編號</th><th>名稱</th><th>所有權</th><th>狀態</th><th>目前保管人</th><th>位置</th><th>備註</th></tr></thead><tbody>${renderRows(ctx.activeLoaned)}</tbody></table>`,
    `<footer class="signatures"><p>移交人：${escapeHtml(ctx.outgoingCustodianName || '________________')} ｜ 接任 SAA：${escapeHtml(ctx.incomingSaaName || '________________')} ｜ 會長監交：${escapeHtml(ctx.presidentName || '________________')}</p><p>產表時間：${escapeHtml(ctx.generatedAt)}</p></footer>`,
    `</body></html>`,
  ].join('');
}

/** 渲染防公式注入之 UTF-8 BOM CSV 資產清冊 */
export function clubRenderAssetCsv(ctx: ClubAssetReportContext): string {
  const header = [
    '編號',
    '名稱',
    '分類',
    '所有權類型',
    '所有權人',
    '狀態',
    '目前保管人',
    '存放位置',
    '例會必帶',
    '廠牌型號',
    '序號',
    '購入金額',
    '關聯財務單號',
    '現況備註',
  ];
  const rows = [header.map(escapeCsvCell).join(',')];
  for (const a of ctx.allAssets) {
    rows.push(
      [
        a.assetId,
        a.name,
        a.category,
        a.ownershipType,
        resolveOwnerLabel(a, ctx.memberNameById),
        a.status,
        resolveCustodianLabel(a, ctx.memberNameById),
        a.storageLocation || '',
        a.bringToRegularMeeting ? 'YES' : 'NO',
        a.brandModel || '',
        a.serialNo || '',
        a.purchaseAmount ?? '',
        a.relatedFinanceEntryId || '',
        a.conditionNote || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return `\uFEFF${rows.join('\n')}`;
}

export const CLUB_ASSET_REPORT_RENDERERS: Readonly<Record<ClubAssetReportFormat, ClubAssetReportRendererFn>> =
  Object.freeze({
    markdown: clubRenderAssetMarkdown,
    'handover-a4-html': clubRenderAssetHandoverHtml,
    csv: clubRenderAssetCsv,
  });
