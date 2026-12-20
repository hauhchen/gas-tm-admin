/**
 * @layer app-utils
 * @responsibility Phase 2 成品渲染策略註冊表（Markdown 議程、A4 列印 HTML、4:5 宣傳海報 HTML、社群推廣文案）
 * @sideEffects 無（嚴格純函式，零 GAS I/O）
 * @invariants 所有渲染器一律只消費 ClubCompiledMeetingView；所有 HTML 輸出必經 escapeHtml 防止 XSS
 */

import type { ClubCompiledMeetingView } from '../types';

export type ClubArtifactFormat = 'markdown' | 'agenda-a4-html' | 'poster-4x5-html' | 'social-copy';

export type ClubArtifactRendererFn = (view: ClubCompiledMeetingView) => string;

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 渲染 Markdown 議程表 */
export function clubRenderAgendaMarkdown(view: ClubCompiledMeetingView): string {
  const lines: string[] = [];
  const tagText = view.specialTags.length > 0 ? ` [${view.specialTags.join(' / ')}]` : '';
  lines.push(`# ${view.clubName} ${view.meetingNo || ''} — ${view.theme}${tagText}`.trim());
  lines.push(`- 日期時間：${view.date} ${view.startTime} ~ ${view.endTime}（共 ${view.totalMinutes} 分鐘）`);
  if (view.venue) {
    const room = view.venue.roomInfo ? ` ${view.venue.roomInfo}` : '';
    const addr = view.venue.address ? `（${view.venue.address}）` : '';
    lines.push(`- 地點：${view.venue.name}${room}${addr}${view.venue.mapUrl ? ` [地圖](${view.venue.mapUrl})` : ''}`);
  }
  if (view.wordOfTheDay) {
    lines.push(`- 每日一字 (WOTD)：${view.wordOfTheDay}`);
  }
  lines.push('');

  if (view.agendaLayout.showRolesSummary && view.rolesSummary.length > 0) {
    lines.push('## 功能團隊');
    lines.push(view.rolesSummary.map((r) => `- ${r.roleName}：${r.displayName}`).join('\n'));
    lines.push('');
  }

  lines.push('## 議程時間軸');
  lines.push('| 時間 | 分鐘 | 環節 | 負責人 | 備註 |');
  lines.push('| :--- | ---: | :--- | :--- | :--- |');
  for (const item of view.timeline) {
    if (item.isPreMeeting && !view.agendaLayout.showPreMeeting) continue;
    const detailParts: string[] = [];
    if (item.speechTitle) detailParts.push(`《${item.speechTitle}》`);
    if (view.agendaLayout.showPathway && item.pathwayName) detailParts.push(item.pathwayName);
    if (item.timingSpec) detailParts.push(`(${item.timingSpec})`);
    lines.push(`| ${item.startTime}-${item.endTime} | ${item.durationMinutes} | ${item.title} | ${item.displayAssignee} | ${detailParts.join(' ')} |`);
  }

  if (view.agendaLayout.showTimerRef && view.timerQuickRef.length > 0) {
    lines.push('');
    lines.push('## 計時員速查表');
    for (const t of view.timerQuickRef) {
      lines.push(`- ${t.person}（${t.label}）：\`${t.timing}\``);
    }
  }

  if (view.awards.length > 0) {
    lines.push('');
    lines.push('## 得獎名單');
    for (const a of view.awards) {
      lines.push(`- ${a.awardLabel}：${a.winnerName}`);
    }
  }

  return lines.join('\n');
}

/** 渲染 A4 列印版 HTML 議程 */
export function clubRenderAgendaA4Html(view: ClubCompiledMeetingView): string {
  const rows = view.timeline
    .filter((i) => !i.isPreMeeting || view.agendaLayout.showPreMeeting)
    .map((item) => {
      const extra = [
        item.speechTitle ? `《${escapeHtml(item.speechTitle)}》` : '',
        view.agendaLayout.showPathway && item.pathwayName ? escapeHtml(item.pathwayName) : '',
        item.timingSpec ? `[${escapeHtml(item.timingSpec)}]` : '',
      ]
        .filter(Boolean)
        .join(' ');
      return `<tr><td>${escapeHtml(item.startTime)}-${escapeHtml(item.endTime)}</td><td>${item.durationMinutes}m</td><td>${escapeHtml(item.title)}</td><td>${escapeHtml(item.displayAssignee)}</td><td>${extra}</td></tr>`;
    })
    .join('');

  return [
    `<!DOCTYPE html><html lang="${view.lang === 'en' ? 'en' : 'zh-Hant'}"><head><meta charset="UTF-8"><title>${escapeHtml(view.theme)}</title></head>`,
    `<body data-layout="${escapeHtml(view.agendaLayout.layoutId)}" data-style="${escapeHtml(view.agendaLayout.themeStyle)}">`,
    `<header><h1>${escapeHtml(view.clubName)} ${escapeHtml(view.meetingNo || '')}</h1><h2>${escapeHtml(view.theme)}</h2>`,
    `<p>${escapeHtml(view.date)} ${escapeHtml(view.startTime)} - ${escapeHtml(view.endTime)}${view.venue ? ` | ${escapeHtml(view.venue.name)}` : ''}</p></header>`,
    `<table><thead><tr><th>時間</th><th>時長</th><th>環節</th><th>負責人</th><th>說明</th></tr></thead><tbody>${rows}</tbody></table>`,
    view.agendaLayout.footerText ? `<footer>${escapeHtml(view.agendaLayout.footerText)}</footer>` : '',
    `</body></html>`,
  ].join('');
}

/** 渲染 4:5 宣傳海報 HTML */
export function clubRenderPoster4x5Html(view: ClubCompiledMeetingView): string {
  const speakers = view.timeline.filter((i) => i.kind === 'prepared-speech');
  const speakerCards = speakers
    .map((sp) => {
      const photoAttr = view.posterLayout.showAvatar && sp.speakerPhotoId ? ` data-photo-id="${escapeHtml(sp.speakerPhotoId)}"` : '';
      const evalHtml =
        view.posterLayout.showEvaluator && sp.evaluatorDisplayName
          ? `<div class="eval">Evaluator: ${escapeHtml(sp.evaluatorDisplayName)}</div>`
          : '';
      return `<article class="speaker"${photoAttr}><h3>${escapeHtml(sp.displayAssignee)}</h3><p>${escapeHtml(sp.speechTitle || sp.title)}</p>${evalHtml}</article>`;
    })
    .join('');

  const tagsHtml = view.specialTags.map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('');
  return [
    `<!DOCTYPE html><html lang="${view.lang === 'en' ? 'en' : 'zh-Hant'}"><head><meta charset="UTF-8"><title>${escapeHtml(view.theme)}</title></head>`,
    `<body data-layout="${escapeHtml(view.posterLayout.layoutId)}" data-style="${escapeHtml(view.posterLayout.themeStyle)}">`,
    `<div class="badge">${escapeHtml(view.posterLayout.badgeText)}</div>`,
    `<h1>${escapeHtml(view.clubName)} ${escapeHtml(view.meetingNo || '')}</h1>`,
    `<h2>${escapeHtml(view.theme)}</h2>`,
    `<div class="tags">${tagsHtml}</div>`,
    `<p class="meta">${escapeHtml(view.date)} ${escapeHtml(view.startTime)}-${escapeHtml(view.endTime)}${view.venue ? ` @ ${escapeHtml(view.venue.name)}` : ''}</p>`,
    `<section class="speakers">${speakerCards}</section>`,
    `<footer class="cta">${escapeHtml(view.posterLayout.ctaText)}</footer>`,
    `</body></html>`,
  ].join('');
}

/** 渲染社群推廣文案 */
export function clubRenderSocialCopy(view: ClubCompiledMeetingView): string {
  const lines: string[] = [];
  const badge = view.specialTags.length > 0 ? `【${view.specialTags.join('・')}】` : `【${view.clubCode} 例會預告】`;
  lines.push(`${badge} ${view.clubName} ${view.meetingNo || ''} — ${view.theme}`.trim());
  lines.push(`📅 ${view.date} ${view.startTime} ~ ${view.endTime}`);
  if (view.venue) {
    const room = view.venue.roomInfo ? ` ${view.venue.roomInfo}` : '';
    lines.push(`📍 ${view.venue.name}${room}${view.venue.address ? `（${view.venue.address}）` : ''}`);
    if (view.venue.mapUrl) {
      lines.push(`🗺️ 地圖：${view.venue.mapUrl}`);
    }
  }
  const speakers = view.timeline.filter((i) => i.kind === 'prepared-speech');
  if (speakers.length > 0) {
    lines.push('');
    lines.push('🎤 精選講者陣容：');
    for (const sp of speakers) {
      lines.push(`• ${sp.displayAssignee}：${sp.speechTitle || sp.title}`);
    }
  }
  if (view.signupUrl) {
    lines.push('');
    lines.push(`👉 報名連結：${view.signupUrl}`);
  }
  lines.push('');
  lines.push(view.posterLayout.ctaText);
  if (view.defaultHashtags.length > 0) {
    lines.push(view.defaultHashtags.join(' '));
  }
  return lines.join('\n');
}

/** 成品渲染器策略註冊表（新增版型／格式只需擴充此表） */
export const CLUB_ARTIFACT_RENDERERS: Readonly<Record<ClubArtifactFormat, ClubArtifactRendererFn>> = Object.freeze({
  markdown: clubRenderAgendaMarkdown,
  'agenda-a4-html': clubRenderAgendaA4Html,
  'poster-4x5-html': clubRenderPoster4x5Html,
  'social-copy': clubRenderSocialCopy,
});
