import { describe, expect, it } from 'vitest';
import { clubBuildDemoSeedBundle } from '../../src/config';
import type { ClubMemberIndexRecord } from '../../src/types';
import {
  clubAddMinutesToTime,
  clubBuildOfficerMemberMap,
  clubBuildPublicEventView,
  clubFindSensitivePiiReason,
} from '../../src/utils/club-utils';
import { clubBuildAgendaHtml, clubBuildPromoHtml, clubBuildSocialPostText } from '../../src/utils/html-renderers';

describe('club pure utils & renderers', () => {
  it('clubAddMinutesToTime 應能正確前後推算例會各區塊時間（含負數 #pre-meeting）', () => {
    expect(clubAddMinutesToTime('19:00', -30)).toBe('18:30');
    expect(clubAddMinutesToTime('19:00', 8)).toBe('19:08');
    expect(clubAddMinutesToTime('23:50', 20)).toBe('00:10');
  });

  it('clubFindSensitivePiiReason 應攔截台灣手機、身分證與 Email，放行一般追蹤備註', () => {
    expect(clubFindSensitivePiiReason('請撥 0912-345-678 聯繫')).toBeTruthy();
    expect(clubFindSensitivePiiReason('身分證 A123456789')).toBeTruthy();
    expect(clubFindSensitivePiiReason('聯絡信箱 guest@example.com')).toBeTruthy();
    expect(clubFindSensitivePiiReason('外部報名表單 #01（不存個資）')).toBeNull();
  });

  it('clubBuildPublicEventView 應支援 #pre-meeting、roles/officer 自動帶入、sp/ev 錨點配對與計時速查表', () => {
    const seed = clubBuildDemoSeedBundle();
    const memberById: Record<string, ClubMemberIndexRecord> = {};
    for (const m of seed.roster.membersIndex) {
      memberById[m.memberId] = m;
    }
    const officerMap = clubBuildOfficerMemberMap(seed.roster);
    const guestPublicById = { 'GST-01': '來賓 Sam' };

    const view = clubBuildPublicEventView(
      seed.events.events[0],
      seed.dicts,
      memberById,
      guestPublicById,
      officerMap
    );

    // 驗證 #pre-meeting 往前推算不消耗主時間
    expect(view.preStartTime).toBe('18:30');
    expect(view.startTime).toBe('19:00');
    expect(view.endTime).toBe('20:38');
    expect(view.totalMinutes).toBe(98);
    expect(view.venue?.venueId).toBe('LOC-01');

    // 驗證幹部與全域角色自動帶入（saa-opening -> Kevin, president-opening -> Bella, tm-opening -> Alex）
    const saaBlock = view.agendaTimeline.find((b) => b.sectionType === 'saa-opening');
    const presBlock = view.agendaTimeline.find((b) => b.sectionType === 'president-opening');
    const tmBlock = view.agendaTimeline.find((b) => b.sectionType === 'tm-opening');
    expect(saaBlock?.leadNames[0]).toBe('Kevin');
    expect(presBlock?.leadNames[0]).toBe('Bella');
    expect(tmBlock?.leadNames[0]).toBe('Alex');

    // 驗證 sp-1 / ev-1 自動配對、#sharing 分享標題與計時速查表
    const sp1 = view.agendaTimeline.find((b) => b.anchor === 'sp-1');
    const sp2 = view.agendaTimeline.find((b) => b.anchor === 'sp-2');
    const ev1 = view.agendaTimeline.find((b) => b.anchor === 'ev-1');
    expect(sp1?.speechInfo?.timing).toBe('4-5-6');
    expect(sp1?.speechInfo?.evaluatorName).toBe('Alex');
    expect(sp2?.title.startsWith('Sharing: ')).toBe(true);
    expect(sp2?.spec).toBe("12'~15'");
    expect(ev1?.title).toBe("Individual Evaluation for Chloe's Speech");
    expect(view.timerQuickRef).toHaveLength(4);

    // 驗證 Markdown 與 HTML 成品零內部編號外洩
    expect(/TM-\d+|GST-\d+/.test(view.agendaMarkdown)).toBe(false);
    expect(view.agendaMarkdown).toContain('Prepared Speech');
    expect(view.agendaMarkdown).toContain('Timer Quick Reference');

    const agendaHtml = clubBuildAgendaHtml(view, seed.dicts.profile);
    const promoHtml = clubBuildPromoHtml(view, seed.dicts.profile);
    const socialText = clubBuildSocialPostText(view, seed.dicts.profile);
    expect(agendaHtml).toContain('Demo Speaking Club');
    expect(promoHtml).toContain('PREPARED SPEECHES');
    expect(socialText).toContain('演講會展示分會');
    expect(/TM-\d+|GST-\d+/.test(agendaHtml + promoHtml + socialText)).toBe(false);
  });
});
