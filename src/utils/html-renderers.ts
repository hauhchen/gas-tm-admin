/**
 * @layer app
 * @responsibility 演講會純函式 A4 議程 HTML 渲染器、HTML XSS 跳脫與預設插畫風 SVG 頭像（支援議程版面策略切換）
 * @sideEffects 無（純函式）
 * @invariants 嚴禁呼叫 GAS I/O；所有輸出必經 clubEscapeHtml 防 XSS，且 100% 去識別化不含 TM-/GST- 代號
 */

import type {
  ClubAgendaLayoutTemplate,
  ClubGender,
  ClubProfileRecord,
  ClubPublicEventView,
} from '../types';

export { clubBuildPromoHtml, clubBuildSocialPostText } from './poster-renderer';

/** 安全跳脫 HTML 特殊字元（防 XSS） */
export function clubEscapeHtml(raw: unknown): string {
  return String(raw === null || raw === undefined ? '' : raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 產生去識別化插畫風 SVG 講者頭像（依性別切換西裝／套裝造型） */
export function clubBuildAvatarSvg(gender: ClubGender | undefined, index: number): string {
  if (gender === 'f') {
    return (
      '<svg viewBox="0 0 120 120" class="avatar-svg" xmlns="http://www.w3.org/2000/svg">' +
      `<defs><linearGradient id="bgF${index}" x1="0" y1="0" x2="0" y2="1">` +
      '<stop offset="0%" stop-color="#f3e7d3"/><stop offset="100%" stop-color="#e5d0b1"/></linearGradient></defs>' +
      `<rect width="120" height="120" rx="14" fill="url(#bgF${index})"/>` +
      '<path d="M28 54 C26 24, 94 24, 92 54 L96 98 L24 98 Z" fill="#3a2318"/>' +
      '<path d="M20 120 C24 94, 44 88, 60 88 C76 88, 96 94, 100 120 Z" fill="#c8b299"/>' +
      '<path d="M44 89 L60 118 L76 89 Z" fill="#ffffff"/>' +
      '<rect x="52" y="72" width="16" height="20" rx="6" fill="#f7cbb2"/>' +
      '<ellipse cx="60" cy="54" rx="21" ry="25" fill="#fbd7c2"/>' +
      '<path d="M38 48 C40 26, 80 26, 82 48 C76 36, 56 34, 44 44 Z" fill="#3a2318"/>' +
      '<circle cx="51" cy="53" r="2.3" fill="#2b1b12"/><circle cx="69" cy="53" r="2.3" fill="#2b1b12"/>' +
      '<path d="M53 64 Q60 70 67 64" stroke="#b94a48" stroke-width="2.2" fill="none" stroke-linecap="round"/>' +
      '</svg>'
    );
  }
  return (
    '<svg viewBox="0 0 120 120" class="avatar-svg" xmlns="http://www.w3.org/2000/svg">' +
    `<defs><linearGradient id="bgM${index}" x1="0" y1="0" x2="0" y2="1">` +
    '<stop offset="0%" stop-color="#f3e7d3"/><stop offset="100%" stop-color="#e5d0b1"/></linearGradient></defs>' +
    `<rect width="120" height="120" rx="14" fill="url(#bgM${index})"/>` +
    '<path d="M16 120 C20 92, 42 86, 60 86 C78 86, 100 92, 104 120 Z" fill="#495a6b"/>' +
    '<path d="M45 87 L60 116 L75 87 Z" fill="#ffffff"/>' +
    '<path d="M57 92 L63 92 L61 116 L59 116 Z" fill="#772432"/>' +
    '<rect x="51" y="72" width="18" height="18" rx="6" fill="#f3c1a5"/>' +
    '<ellipse cx="60" cy="53" rx="22" ry="25" fill="#f8ccb4"/>' +
    '<path d="M37 48 C36 24, 84 22, 83 48 C81 36, 72 32, 60 33 C48 32, 40 36, 37 48 Z" fill="#231f20"/>' +
    '<circle cx="51" cy="52" r="2.4" fill="#1e1e1e"/><circle cx="69" cy="52" r="2.4" fill="#1e1e1e"/>' +
    '<path d="M52 64 Q60 70 68 64" stroke="#8c4a3c" stroke-width="2.2" fill="none" stroke-linecap="round"/>' +
    '</svg>'
  );
}

/** 渲染可直接列印／另存 A4 PDF 的議程 HTML（支援 classic 教育版與 theme-focus 主題強化版面策略） */
export function clubBuildAgendaHtml(
  view: ClubPublicEventView,
  profile: ClubProfileRecord,
  layout?: ClubAgendaLayoutTemplate
): string {
  const clubNameEn = profile['clubName--en'] || profile.clubName || 'Speaking Club';
  const clubNameZh = profile.clubName || clubNameEn;
  const themeStyle = layout?.themeStyle || 'classic';
  const showPathway = layout ? layout.showPathway : true;
  const showPurpose = layout ? layout.showPurpose : true;
  const showThemeHighlight = layout ? layout.showThemeHighlight : true;
  const showRolesSummary = layout ? layout.showRolesSummary : true;
  const showTimerRef = layout ? layout.showTimerRef : true;
  const showPreMeeting = layout ? layout.showPreMeeting : true;
  const spGroupLabel = layout?.speechGroupLabel || 'Prepared Speech';
  const evGroupLabel = layout?.evalGroupLabel || 'General Evaluation Session';
  const footerText = layout?.footerText || `${clubNameEn} • Auto-generated from SSOT`;

  const roleByCode: Record<string, string> = {};
  (view.rolesSummary || []).forEach((r) => {
    roleByCode[r.code] = r.memberName;
  });

  const rowsHtmlParts: string[] = [];
  let insertedSpGroup = false;
  let insertedEvGroup = false;

  view.agendaTimeline.forEach((item) => {
    if (!showPreMeeting && item.isPreMeeting) {
      return;
    }
    if (!insertedSpGroup && item.sectionType === 'sp') {
      insertedSpGroup = true;
      rowsHtmlParts.push(
        `<tr class="group-row"><td colspan="4">${clubEscapeHtml(spGroupLabel)}</td><td class="group-host">${clubEscapeHtml(roleByCode.tm || '-')}</td></tr>`
      );
    }
    if (
      !insertedEvGroup &&
      (item.sectionType === 'ge-briefing' || item.sectionType === 'ev' || item.sectionType === 'tte-report')
    ) {
      insertedEvGroup = true;
      rowsHtmlParts.push(
        `<tr class="group-row"><td colspan="4">${clubEscapeHtml(evGroupLabel)}</td><td class="group-host">${clubEscapeHtml(roleByCode.ge || '-')}</td></tr>`
      );
    }

    const rowClasses = ['item-row'];
    if (item.isPreMeeting) rowClasses.push('pre-meeting');
    if (item.isSpecial) rowClasses.push('special-row');
    if (item.sectionType === 'intermission') rowClasses.push('break-row');

    const badge =
      item.sectionType === 'sp'
        ? `<span class="badge badge-sp">${item.isSharing ? 'SHARING' : 'SPEECH'}</span>`
        : item.sectionType === 'ev'
          ? '<span class="badge badge-ev">EVAL</span>'
          : item.isSpecial
            ? '<span class="badge badge-special">SPECIAL</span>'
            : '';

    const subParts: string[] = [];
    if (item.speechInfo) {
      if (showPathway && item.speechInfo.pathwayCode) {
        subParts.push(`${item.speechInfo.pathwayCode} ${item.speechInfo.level} ${item.speechInfo.projectName}`);
      }
      if (showPurpose && item.speechInfo.purpose) {
        subParts.push(item.speechInfo.purpose);
      }
    }
    const subDetail =
      subParts.length > 0 ? `<div class="prog-sub">${clubEscapeHtml(subParts.join(' — '))}</div>` : '';

    rowsHtmlParts.push(
      `<tr class="${rowClasses.join(' ')}">` +
        `<td class="col-time">${clubEscapeHtml(item.startTime)}</td>` +
        `<td class="col-min">${clubEscapeHtml(item.durationMin)}</td>` +
        `<td class="col-prog">${badge}<span class="prog-main">${clubEscapeHtml(item.title)}</span>${subDetail}</td>` +
        `<td class="col-spec">${item.spec ? `<span class="spec-pill">${clubEscapeHtml(item.spec)}</span>` : ''}</td>` +
        `<td class="col-host">${clubEscapeHtml(item.leadNames.join(', ') || '-')}</td></tr>`
    );

    if (item.sectionType === 'tm-briefing') {
      const asstHtml =
        `<strong>Timer:</strong> ${clubEscapeHtml(roleByCode.ti || '-')} ｜ ` +
        `<strong>Ah Counter:</strong> ${clubEscapeHtml(roleByCode.ah || '-')} ｜ ` +
        `<strong>Grammarian:</strong> ${clubEscapeHtml(roleByCode.ga || '-')}`;
      rowsHtmlParts.push(`<tr class="sub-row"><td></td><td></td><td colspan="3">${asstHtml}</td></tr>`);
    }

    if (item.listItems && item.listItems.length > 0) {
      const itemsHtml = item.listItems.map((it) => `• ${clubEscapeHtml(it)}`).join('<br>');
      rowsHtmlParts.push(`<tr class="sub-row"><td></td><td></td><td colspan="3">${itemsHtml}</td></tr>`);
    }
  });

  rowsHtmlParts.push(
    `<tr class="adjourn-row"><td class="col-time">${clubEscapeHtml(view.endTime)}</td><td></td>` +
      `<td>Meeting Adjournment</td><td></td><td class="col-host">${clubEscapeHtml(view.officerPresName || '-')}</td></tr>`
  );

  const rolesHtml = (view.rolesSummary || [])
    .map(
      (r) =>
        `<div class="role-chip"><span class="role-label">${clubEscapeHtml(r.roleName)}</span>` +
        `<span class="role-member">${clubEscapeHtml(r.memberName)}</span></div>`
    )
    .join('');

  const timerHtml = (view.timerQuickRef || [])
    .map((t) => {
      const p = t.timing.split('-').map((x) => x.trim());
      return (
        `<tr><td><strong>${clubEscapeHtml(t.person)}</strong></td><td>${clubEscapeHtml(t.label)}</td>` +
        `<td class="light-cell"><span class="dot dot-g"></span>${clubEscapeHtml(p[0] || '-')}'</td>` +
        `<td class="light-cell"><span class="dot dot-y"></span>${clubEscapeHtml(p[1] || '-')}'</td>` +
        `<td class="light-cell"><span class="dot dot-r"></span>${clubEscapeHtml(p[2] || '-')}'</td></tr>`
      );
    })
    .join('');

  const isThemeFocus = themeStyle === 'theme-focus';
  const themeSpotlightHtml =
    isThemeFocus && showThemeHighlight
      ? `<div class="spotlight-strip"><div><strong>THEME:</strong> ${clubEscapeHtml(view.theme || view.title)}${view.themeEn ? ` · ${clubEscapeHtml(view.themeEn)}` : ''}</div>` +
        `${view.wotd ? `<div><strong>WOTD:</strong> ${clubEscapeHtml(view.wotd)}${view.wotdZh ? `（${clubEscapeHtml(view.wotdZh)}）` : ''}</div>` : ''}</div>`
      : '';

  const bottomPanels: string[] = [];
  if (showRolesSummary) {
    bottomPanels.push(`<div class="panel"><div class="panel-title">Meeting Functionaries &amp; Roles</div><div class="roles-wrap">${rolesHtml}</div></div>`);
  }
  if (showTimerRef) {
    bottomPanels.push(
      `<div class="panel"><div class="panel-title">Timer Signal Quick Reference</div><table class="timer"><thead><tr><th>Speaker / Evaluator</th><th>Segment</th><th>Green</th><th>Yellow</th><th>Red</th></tr></thead><tbody>${timerHtml}</tbody></table></div>`
    );
  }
  const bottomGridHtml =
    bottomPanels.length > 0
      ? `<div class="bottom-grid" style="grid-template-columns:${bottomPanels.length === 1 ? '1fr' : '1fr 1.15fr'};">${bottomPanels.join('')}</div>`
      : '';

  return (
    '<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>' +
    `<title>${clubEscapeHtml(`${clubNameEn} Agenda - ${view.date}`)}</title><style>` +
    `:root{--navy:${isThemeFocus ? '#5a1b2c' : '#004165'};--navy-d:${isThemeFocus ? '#360d18' : '#002b44'};--burg:#772432;--gold:#F2DF74;--bg:#f6f8fa;--bd:#dce3ea;}` +
    '*{box-sizing:border-box;margin:0;padding:0;}body{font-family:"Segoe UI","PingFang TC","Microsoft JhengHei",sans-serif;background:#e9eef3;color:#1e293b;padding:20px;line-height:1.4;}' +
    '.page{max-width:210mm;min-height:297mm;margin:0 auto;background:#fff;box-shadow:0 10px 30px rgba(0,0,0,.12);border-radius:6px;overflow:hidden;display:flex;flex-direction:column;}' +
    '.header{background:linear-gradient(135deg,var(--navy-d),var(--navy) 70%,var(--burg));color:#fff;padding:18px 26px;border-bottom:4px solid var(--gold);display:flex;justify-content:space-between;align-items:center;gap:16px;}' +
    '.header h1{font-size:19px;}.zh-title{font-size:13.5px;color:var(--gold);font-weight:600;}.club-meta{font-size:10.5px;opacity:.85;margin-top:4px;}' +
    '.theme-box{background:rgba(255,255,255,.12);border:1px solid rgba(242,223,116,.55);border-radius:6px;padding:8px 14px;text-align:right;min-width:180px;}' +
    '.theme-label{font-size:9.5px;text-transform:uppercase;color:var(--gold);}.theme-value{font-size:14.5px;font-weight:700;margin-top:2px;}' +
    '.spotlight-strip{background:#fdf6e7;border-bottom:1.5px solid #e6cb7a;padding:10px 26px;display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;font-size:12px;color:#5a1b2c;}' +
    '.meta-bar{background:var(--bg);padding:9px 26px;border-bottom:1px solid var(--bd);display:flex;flex-wrap:wrap;justify-content:space-between;font-size:11px;gap:8px 16px;}' +
    '.content{padding:14px 26px 18px;flex:1;}table.agenda{width:100%;border-collapse:collapse;font-size:11.2px;}' +
    'table.agenda th{background:var(--navy);color:#fff;text-align:left;padding:7px 8px;font-size:10.5px;}table.agenda td{padding:5.5px 8px;border-bottom:1px solid var(--bd);}' +
    '.col-time{width:54px;font-weight:600;color:var(--navy);}.col-min{width:38px;text-align:center;color:#64748b;}.col-spec{width:66px;text-align:center;}.col-host{width:130px;font-weight:500;}' +
    '.pre-meeting{background:#f8fafc;color:#64748b;}.break-row{background:#fefce8;}.special-row{background:#fdf2f4;}' +
    '.group-row td{background:#eef4f8;border-top:1.5px solid var(--navy);border-bottom:1.5px solid var(--navy);font-weight:700;color:var(--navy-d);}' +
    '.group-host{color:var(--burg);font-weight:700;}.sub-row td{background:#f8fafc;font-size:10.2px;color:#475569;}.prog-sub{font-size:9.8px;color:#64748b;margin-top:2px;}' +
    '.adjourn-row td{background:var(--navy-d);color:#fff;font-weight:600;}.adjourn-row .col-time,.adjourn-row .col-host{color:var(--gold);}' +
    '.badge{display:inline-block;font-size:9px;font-weight:700;padding:1px 5px;border-radius:3px;margin-right:4px;}.badge-sp{background:var(--navy);color:#fff;}.badge-ev{background:var(--burg);color:#fff;}.badge-special{background:var(--gold);color:var(--navy-d);}' +
    '.spec-pill{display:inline-block;background:#eef2f6;color:var(--navy);font-weight:600;font-size:10px;padding:1px 6px;border-radius:10px;}' +
    '.bottom-grid{display:grid;gap:14px;margin-top:14px;}.panel{border:1px solid var(--bd);border-radius:5px;padding:9px 12px;background:var(--bg);}' +
    '.panel-title{font-size:10.5px;font-weight:700;color:var(--burg);border-bottom:1px solid var(--bd);padding-bottom:4px;margin-bottom:7px;}' +
    '.roles-wrap{display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;font-size:10.2px;}.role-chip{display:flex;justify-content:space-between;border-bottom:1px dashed #e2e8f0;padding-bottom:2px;}' +
    'table.timer{width:100%;border-collapse:collapse;font-size:10.2px;}table.timer th{text-align:left;color:#64748b;padding-bottom:3px;border-bottom:1px solid var(--bd);}table.timer td{padding:3px 2px;border-bottom:1px dashed #e2e8f0;}' +
    '.dot{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:3px;}.dot-g{background:#16a34a;}.dot-y{background:#eab308;}.dot-r{background:#dc2626;}' +
    '.footer{text-align:center;font-size:9.8px;color:#64748b;padding:8px 26px 12px;border-top:1px solid var(--bd);}' +
    '.print-btn{position:fixed;right:22px;bottom:22px;background:var(--burg);color:#fff;border:none;padding:10px 18px;border-radius:30px;font-weight:600;cursor:pointer;}' +
    '@media print{body{background:#fff;padding:0;}.page{box-shadow:none;max-width:100%;min-height:auto;}.print-btn{display:none;}@page{size:A4 portrait;margin:8mm;}}' +
    `</style></head><body><button class="print-btn" onclick="window.print()">🖨️ 列印 / 另存 PDF</button><div class="page" data-layout="${clubEscapeHtml(layout?.layoutId || 'agenda-edu')}">` +
    `<div class="header"><div><h1>${clubEscapeHtml(clubNameEn)}</h1>` +
    `<div class="zh-title">${clubEscapeHtml(clubNameZh)}</div>` +
    `<div class="club-meta">${clubEscapeHtml([profile.clubMeta, profile.clubSocial].filter(Boolean).join(' • '))}</div></div>` +
    `${showThemeHighlight ? `<div class="theme-box"><div class="theme-label">Meeting Theme</div><div class="theme-value">${clubEscapeHtml(view.theme || view.title)}</div></div>` : ''}</div>` +
    themeSpotlightHtml +
    `<div class="meta-bar"><div><strong>Date:</strong> ${clubEscapeHtml(view.date)}</div>` +
    `<div><strong>Time:</strong> ${clubEscapeHtml(`${view.startTime} ~ ${view.endTime}`)}</div>` +
    `<div><strong>Venue:</strong> ${clubEscapeHtml(view.venue ? `${view.venue.name}（${view.venue.address}）` : 'TBA')}</div>` +
    `<div><strong>President:</strong> ${clubEscapeHtml(view.officerPresName || '-')} ｜ <strong>VPE:</strong> ${clubEscapeHtml(view.officerVpeName || '-')}</div></div>` +
    '<div class="content"><table class="agenda"><thead><tr><th>Time</th><th>Min</th><th>Program</th><th>Spec</th><th>Host</th></tr></thead><tbody>' +
    rowsHtmlParts.join('') +
    `</tbody></table>${bottomGridHtml}</div>` +
    `<div class="footer">${clubEscapeHtml(footerText)}</div></div></body></html>`
  );
}
