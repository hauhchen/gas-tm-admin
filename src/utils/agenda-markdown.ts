/**
 * @layer app
 * @responsibility 演講會純函式 Markdown 議程表生成器（支援議程版面策略：欄位開關與自訂群組字樣）
 * @sideEffects 無（純函式）
 * @invariants 嚴禁呼叫任何 GAS I/O；輸入必為已脫敏之公開例會視圖，輸出零內部 TM-/GST- 代號
 */

import type { ClubAgendaLayoutTemplate, ClubProfileRecord, ClubPublicEventView } from '../types';

/** 依據已脫敏之公開例會視圖與指定版面設定，產出標準 Markdown 議程表 */
export function clubBuildAgendaMarkdown(
  view: Omit<ClubPublicEventView, 'agendaMarkdown'>,
  profile?: ClubProfileRecord,
  layout?: ClubAgendaLayoutTemplate
): string {
  const showPathway = layout ? layout.showPathway : true;
  const showPurpose = layout ? layout.showPurpose : true;
  const showRolesSummary = layout ? layout.showRolesSummary : true;
  const showTimerRef = layout ? layout.showTimerRef : true;
  const showPreMeeting = layout ? layout.showPreMeeting : true;
  const spGroupLabel = layout?.speechGroupLabel || 'Prepared Speech（備稿演講環節）';
  const evGroupLabel = layout?.evalGroupLabel || 'General Evaluation Session（總講評環節）';

  const clubEn = profile ? profile['clubName--en'] || profile.clubName : '';
  const clubTitle = profile ? `${clubEn} (${profile.clubName})` : view.title;
  const lines: string[] = [
    '<!-- AUTO-GENERATED FROM SSOT — 請透過管理後台修改例會主檔 -->',
    '',
    `# ${clubTitle}`,
  ];

  if (profile && (profile.clubMeta || profile.clubSocial)) {
    lines.push(`> ${[profile.clubMeta, profile.clubSocial].filter(Boolean).join(' | ')}`);
  }

  lines.push(
    '',
    `## ${view.title}${view['title--en'] ? ` / ${view['title--en']}` : ''}`,
    `- **日期 (Date)**：${view.date}`,
    `- **時間 (Time)**：${view.startTime} - ${view.endTime}（總計 ${view.totalMinutes} 分鐘）`,
    `- **地點 (Venue)**：${view.venue ? `${view.venue.name}（${view.venue.address}）` : '待定'}`,
    `- **會長 (President)**：${view.officerPresName || '-'} ｜ **教育副會長 (VPE)**：${view.officerVpeName || '-'}`
  );
  if (view.theme) {
    lines.push(`- **當日主題 (Theme)**：${view.theme}${view.themeEn ? ` / ${view.themeEn}` : ''}`);
  }
  if (view.wotd) {
    lines.push(`- **每日一字 (WOTD)**：${view.wotd}${view.wotdZh ? `（${view.wotdZh}）` : ''}`);
  }
  lines.push(
    '',
    '| 時間 | 時長 | 議程項目 | 規格 | 負責人員 | 備註／演講目的 |',
    '| :--- | :---: | :--- | :---: | :--- | :--- |'
  );

  const roleByCode: Record<string, string> = {};
  (view.rolesSummary || []).forEach((r) => {
    roleByCode[r.code] = r.memberName;
  });

  let insertedSpGroup = false;
  let insertedEvGroup = false;
  view.agendaTimeline.forEach((item) => {
    if (!showPreMeeting && item.isPreMeeting) {
      return;
    }
    if (!insertedSpGroup && item.sectionType === 'sp') {
      insertedSpGroup = true;
      lines.push(`| | | **${spGroupLabel}** | | **${roleByCode.tm || '-'}** | |`);
    }
    if (
      !insertedEvGroup &&
      (item.sectionType === 'ge-briefing' || item.sectionType === 'ev' || item.sectionType === 'tte-report')
    ) {
      insertedEvGroup = true;
      lines.push(`| | | **${evGroupLabel}** | | **${roleByCode.ge || '-'}** | |`);
    }

    const tagText = item.tags.length > 0 ? ` ${item.tags.map((t) => `\`${t}\``).join(' ')}` : '';
    const leads = item.leadNames.length > 0 ? item.leadNames.join(', ') : '-';
    let detailCell = item.detailSummary;

    if (item.speechInfo) {
      const sp = item.speechInfo;
      const titleLine = sp.speechTitleEn
        ? `**${sp.speechTitle}** / *${sp.speechTitleEn}*`
        : `**${sp.speechTitle}**`;
      const parts = [titleLine];
      if (showPathway && sp.pathwayCode) {
        parts.push(`📌 ${sp.pathwayCode} ${sp.level} ${sp.projectName}（計時：\`${sp.timing}\`）`);
      } else {
        parts.push(`⏱️ 計時：\`${sp.timing}\``);
      }
      if (showPurpose && sp.purpose) {
        parts.push(`🎯 *專案目的：${sp.purpose}*`);
      }
      detailCell = parts.join('<br>');
    }

    lines.push(
      `| **${item.startTime} - ${item.endTime}** | ${item.durationMin}m | ${item.title}${tagText} | ${item.spec || '-'} | ${leads} | ${detailCell} |`
    );

    if (item.sectionType === 'tm-briefing') {
      lines.push(
        `| | | **Timer**: ${roleByCode.ti || '-'} ｜ **Ah Counter**: ${roleByCode.ah || '-'} ｜ **Grammarian**: ${roleByCode.ga || '-'} | | | |`
      );
    }
    if (item.listItems && item.listItems.length > 0) {
      lines.push(`| | | ${item.listItems.map((it) => `• ${it}`).join('<br>')} | | | |`);
    }
  });

  lines.push(`| **${view.endTime}** | | Meeting Adjournment（散會） | | ${view.officerPresName || '-'} | |`);

  if (showRolesSummary && view.rolesSummary && view.rolesSummary.length > 0) {
    lines.push('', '## Meeting Roles（本場功能角色）', '', '| Role | 中文 | Member |', '| :--- | :--- | :--- |');
    view.rolesSummary.forEach((r) => {
      lines.push(`| ${r.roleName} | ${r.roleNameZh} | ${r.memberName} |`);
    });
  }
  if (showTimerRef && view.timerQuickRef && view.timerQuickRef.length > 0) {
    lines.push('', '## ⏱️ Timer Quick Reference（計時員速查表）', '');
    view.timerQuickRef.forEach((t) => {
      lines.push(`- **${t.person}**（${t.label}）：\`${t.timing}\` 分鐘`);
    });
  }

  return lines.join('\n');
}
