/**
 * @layer app
 * @responsibility 演講會純函式海報 HTML 與社群文案渲染器（支援 2 種海報版面策略與會員個人上傳頭像安全渲染）
 * @sideEffects 無（純函式）
 * @invariants 嚴禁呼叫 GAS I/O；圖片 Data URL 嚴格限白名單 png/jpeg/webp 防 XSS；輸出零 TM-/GST- 代號
 */

import type {
  ClubPosterLayoutTemplate,
  ClubProfileRecord,
  ClubPublicEventView,
} from '../types';
import { clubAddMinutesToTime } from './club-utils';
import { clubBuildAvatarSvg, clubEscapeHtml } from './html-renderers';

const SAFE_AVATAR_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

/** 安全渲染講者頭像：優先使用會員個人上傳的安全 Data URL，否則回退至插畫風 SVG */
function buildSpeakerAvatarMarkup(avatarUrl: string | undefined, gender: 'm' | 'f' | undefined, idx: number): string {
  if (avatarUrl && SAFE_AVATAR_DATA_URL_RE.test(avatarUrl)) {
    return `<img src="${avatarUrl}" alt="Speaker Avatar" class="avatar-img" />`;
  }
  return clubBuildAvatarSvg(gender, idx);
}

/** 渲染 4:5 比例例會宣傳海報 HTML（支援 classic-split 經典雙色與 theme-hero 主題焦點版面策略） */
export function clubBuildPromoHtml(
  view: ClubPublicEventView,
  profile: ClubProfileRecord,
  layout?: ClubPosterLayoutTemplate
): string {
  const clubNameEn = profile['clubName--en'] || profile.clubName || 'Speaking Club';
  const clubNameZh = profile.clubName || clubNameEn;
  const themeStyle = layout?.themeStyle || 'classic-split';
  const showAvatar = layout ? layout.showAvatar : true;
  const showEvaluator = layout ? layout.showEvaluator : true;
  const showHighlights = layout ? layout.showHighlights : true;
  const showRolesFooter = layout ? layout.showRolesFooter : true;
  const badgeText = layout?.badgeText || 'SPEAKING CLUB';
  const ctaText = layout?.ctaText || profile.guestFeeNote || 'All Guests Welcome! • RSVP via Online Form';

  const speeches = view.agendaTimeline.filter((item) => Boolean(item.speechInfo));
  const specials = view.agendaTimeline.filter((item) => item.isSpecial);
  const roleByCode: Record<string, string> = {};
  (view.rolesSummary || []).forEach((r) => {
    roleByCode[r.code] = r.memberName;
  });

  const speakerCardsHtml = speeches
    .map((sp, idx) => {
      const info = sp.speechInfo!;
      const avatarBlock = showAvatar
        ? `<div class="avatar-frame">${buildSpeakerAvatarMarkup(info.speakerAvatarUrl, info.speakerGender, idx)}</div>`
        : '';
      const evalBlock = showEvaluator
        ? `<div class="meta-k">Evaluator:</div><div class="meta-ev">${clubEscapeHtml(info.evaluatorName || 'TBA')}</div>`
        : '';
      return (
        `<div class="speaker-card">${avatarBlock}<div class="speaker-info">` +
        `<div class="meta-k">Speaker:</div><div class="meta-v">${clubEscapeHtml(sp.leadNames.join(', ') || 'TBA')}</div>` +
        `<div class="meta-k">Speech Title:</div><div class="meta-title">${clubEscapeHtml(sp.isSharing ? `Sharing: ${info.speechTitle}` : `“${info.speechTitle}”`)}</div>` +
        `${evalBlock}</div></div>`
      );
    })
    .join('');

  const highlightsHtml =
    specials.length > 0
      ? specials
          .map((h) => {
            const sub =
              h.listItems.length > 0
                ? `<div class="hl-sub">${h.listItems.map(clubEscapeHtml).join(' • ')}</div>`
                : '';
            return `<li><strong>${clubEscapeHtml(h.title)}</strong>${sub}</li>`;
          })
          .join('')
      : '<li><strong>Prepared Speeches &amp; Constructive Evaluations</strong></li><li><strong>Impromptu Table Topics &amp; Networking</strong></li>';

  const cols = themeStyle === 'theme-hero' ? 1 : Math.min(Math.max(speeches.length, 1), 2);
  const preStart = view.preStartTime || clubAddMinutesToTime(view.startTime, -30);
  const preLabel = view.preLabel || 'Reception & Social';
  const isHero = themeStyle === 'theme-hero';
  const bgStyle = isHero
    ? 'background:linear-gradient(160deg,#1a1033 0%,#3b173a 48%,#772432 100%);'
    : 'background:linear-gradient(180deg,var(--navy) 0%,var(--navy) 52%,var(--crim) 52%,#4a1219 100%);';

  const highlightsSection = showHighlights
    ? `<div class="sec-divider">SPECIAL HIGHLIGHTS</div><div class="highlights-box"><ul>${highlightsHtml}</ul></div>`
    : '<div style="flex:1;"></div>';

  const rolesFooterSection = showRolesFooter
    ? `<div class="bottom-roles"><div><div><span>Toastmaster (TM):</span> ${clubEscapeHtml(roleByCode.tm || '-')}</div>` +
      `<div><span>General Evaluator (GE):</span> ${clubEscapeHtml(roleByCode.ge || '-')}</div></div>` +
      `<div><div><span>Timer:</span> ${clubEscapeHtml(roleByCode.ti || '-')}</div>` +
      `<div><span>Grammarian:</span> ${clubEscapeHtml(roleByCode.ga || '-')}</div></div></div>`
    : '';

  const heroHookHtml =
    isHero && view.promoHook
      ? `<div style="margin:0 36px 14px;text-align:center;font-size:14.5px;color:#f8e7b2;font-weight:600;">${clubEscapeHtml(view.promoHook)}</div>`
      : '';

  return (
    `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="UTF-8"/><title>${clubEscapeHtml(`${clubNameEn} Promo - ${view.date}`)}</title><style>` +
    ':root{--navy:#0a3556;--navy-d:#06233a;--crim:#772432;--gold:#f1d479;--gold-b:#cfa849;}' +
    '*{box-sizing:border-box;margin:0;padding:0;}body{background:#1e293b;display:flex;flex-direction:column;align-items:center;padding:24px;font-family:"Segoe UI","PingFang TC","Microsoft JhengHei",sans-serif;}' +
    `.poster{width:720px;min-height:900px;${bgStyle}color:#fff;display:flex;flex-direction:column;box-shadow:0 20px 50px rgba(0,0,0,.5);}` +
    '.top-header{padding:26px 36px 14px;display:flex;align-items:center;gap:18px;}.badge-globe{width:72px;height:72px;border-radius:50%;background:radial-gradient(circle at 30% 30%,#1d6fa5,#004165);border:2.5px solid var(--gold);display:flex;align-items:center;justify-content:center;text-align:center;font-size:9px;font-weight:800;padding:4px;}' +
    '.club-titles .en{font-size:15px;font-weight:700;color:#e2e8f0;}.club-titles .zh{font-size:26px;font-weight:800;margin:2px 0;}.club-titles .sub{font-size:12px;color:#cbd5e1;}' +
    `.theme-banner{margin:6px 36px 14px;background:${isHero ? 'linear-gradient(135deg,rgba(241,212,121,.22),rgba(125,31,40,.75))' : 'linear-gradient(135deg,#7d1f28,#4d1117)'};border:2px solid var(--gold-b);border-radius:14px;padding:${isHero ? '24px 28px' : '18px 24px'};text-align:center;}` +
    `.meeting-no{font-size:${isHero ? '18px' : '22px'};font-weight:800;color:var(--gold);}.theme-name{font-size:${isHero ? '38px' : '32px'};font-weight:900;color:var(--gold);margin-top:4px;}` +
    '.info-row{margin:0 36px 10px;display:flex;gap:10px;}.pill-main{flex:1;border:1.5px solid var(--gold-b);background:rgba(6,35,58,.75);border-radius:999px;padding:9px 18px;font-size:15px;font-weight:700;}' +
    '.pill-side{background:var(--gold);color:var(--navy-d);border-radius:999px;padding:7px 18px;text-align:center;font-weight:800;font-size:13px;}.pill-side span{display:block;font-size:10px;font-weight:600;}' +
    '.venue-pill{margin:0 36px 18px;border:1.5px solid var(--gold-b);background:rgba(6,35,58,.75);border-radius:999px;padding:8px 20px;font-size:14px;}' +
    '.sec-divider{display:flex;align-items:center;gap:14px;margin:4px 36px 14px;color:var(--gold);font-weight:800;font-size:15px;}.sec-divider::before,.sec-divider::after{content:"";flex:1;height:1.5px;background:rgba(241,212,121,.45);}' +
    `.speakers-grid{margin:0 36px 16px;display:grid;grid-template-columns:repeat(${cols},1fr);gap:14px;}` +
    `.speaker-card{background:${isHero ? 'rgba(15,23,42,.55)' : 'linear-gradient(145deg,#0b3d63,#072842)'};border:2px solid var(--gold-b);border-radius:16px;padding:14px;display:flex;gap:14px;align-items:center;}` +
    `.avatar-frame{width:${isHero ? '78px' : '96px'};height:${isHero ? '78px' : '116px'};border-radius:${isHero ? '50%' : '12px'};overflow:hidden;border:2px solid rgba(241,212,121,.75);flex-shrink:0;}.avatar-svg,.avatar-img{width:100%;height:100%;display:block;object-fit:cover;}` +
    '.meta-k{font-size:10.5px;color:var(--gold);font-weight:700;margin-top:4px;}.meta-v{font-size:16px;font-weight:800;}.meta-title{font-size:13px;font-weight:700;color:#f8fafc;}.meta-ev{font-size:12.5px;color:#e2e8f0;}' +
    '.highlights-box{margin:0 54px 16px;flex:1;}.highlights-box ul{list-style:none;}.highlights-box li{margin-bottom:8px;font-size:14px;}.hl-sub{font-size:12px;color:#e2e8f0;margin-top:2px;}' +
    '.bottom-roles{background:var(--navy-d);border-top:2px solid var(--gold-b);padding:12px 36px;display:grid;grid-template-columns:1.2fr 1fr;gap:10px;font-size:12px;}.bottom-roles span{color:var(--gold);font-weight:700;}' +
    '.cta-bar{background:#8b1e29;padding:10px 24px;text-align:center;font-size:13px;font-weight:800;}' +
    `</style></head><body><div class="poster" data-layout="${clubEscapeHtml(layout?.layoutId || 'poster-classic')}">` +
    `<div class="top-header"><div class="badge-globe">${clubEscapeHtml(badgeText)}</div>` +
    `<div class="club-titles"><div class="en">${clubEscapeHtml(clubNameEn.toUpperCase())}</div>` +
    `<div class="zh">${clubEscapeHtml(clubNameZh)}</div>` +
    `<div class="sub">${clubEscapeHtml(profile.clubMeta || profile.meetingSchedule)}</div></div></div>` +
    `<div class="theme-banner"><div class="meeting-no">MEETING #${clubEscapeHtml(view.meetingNo)}</div>` +
    `<div class="theme-name">${clubEscapeHtml((view.themeEn || view.theme || view.title).toUpperCase())}</div></div>` +
    heroHookHtml +
    `<div class="info-row"><div class="pill-main">📅 ${clubEscapeHtml(`${view.date} | ${view.startTime} - ${view.endTime}`)}</div>` +
    `<div class="pill-side">${clubEscapeHtml(preStart)}<span>${clubEscapeHtml(preLabel)}</span></div></div>` +
    `<div class="venue-pill">📍 ${clubEscapeHtml(view.venue ? `${view.venue.name} — ${view.venue.address}` : 'TBA')}</div>` +
    `<div class="sec-divider">PREPARED SPEECHES</div><div class="speakers-grid">${speakerCardsHtml}</div>` +
    highlightsSection +
    rolesFooterSection +
    `<div class="cta-bar">${clubEscapeHtml(ctaText)}</div></div></body></html>`
  );
}

/** 產生可直接複製貼上 FB / LINE 的去識別化中英宣傳文案 */
export function clubBuildSocialPostText(view: ClubPublicEventView, profile: ClubProfileRecord): string {
  const roleByCode: Record<string, string> = {};
  (view.rolesSummary || []).forEach((r) => {
    roleByCode[r.code] = r.memberName;
  });

  const spLines = view.agendaTimeline
    .filter((item) => Boolean(item.speechInfo))
    .map((sp, idx) => {
      const info = sp.speechInfo!;
      return `🎤 Speaker ${idx + 1}: ${sp.leadNames.join(', ') || 'TBA'} — "${info.speechTitle}" (Evaluator: ${info.evaluatorName || 'TBA'})`;
    });

  const preNote = view.preStartTime ? `（${view.preStartTime} 開放入場交流）` : '';
  const lines = [
    `🎉 【${profile.clubName}】${view.theme || view.title}`,
    `📅 時間：${view.date} ${view.startTime} ~ ${view.endTime}${preNote}`,
    `📍 地點：${view.venue ? `${view.venue.name}（${view.venue.address}）` : '待定'}`,
    '',
    `🎙️ 總主持人 (TM)：${roleByCode.tm || '-'}`,
    `🧐 總講評 (GE)：${roleByCode.ge || '-'}`,
    '',
    ...spLines,
  ];

  if (view.promoHook) {
    lines.push('', view.promoHook);
  }
  lines.push(
    '',
    `✨ 歡迎來賓報名體驗！${view.signupUrl ? `報名連結：${view.signupUrl}` : '私訊或留言 +1 保留席位！'}`
  );
  return lines.join('\n');
}
