/**
 * @layer app-hooks
 * @responsibility Phase 2 公開例會視圖投影（public/club-public-meetings.json，僅投影 PUBLISHED / COMPLETED 場次）
 * @sideEffects 透過 gas-core baseReadJson / baseWriteJson 讀取年檔並寫入公開視圖
 * @invariants 絕不投影 DRAFT 或 CANCELLED 例會；所有內容一律經 clubCompileMeetingView(..., 'public') 脫敏
 */

import { CORE_DEFAULTS, GasAppError, baseReadJson, baseWriteJson, type CoreRequestContext } from 'gas-core';
import { CLUB_FILES, CLUB_LIMITS, clubBuildDefaultSettingsDoc, clubBuildMeetingsYearFileName } from '../config';
import type {
  ClubMeetingConfigDoc,
  ClubMeetingsIndexDoc,
  ClubMeetingsYearDoc,
  ClubMembersDoc,
  ClubOfficersDoc,
  ClubPublicMeetingsView,
  ClubSettingsDoc,
  ClubVenuesDoc,
} from '../types';
import { clubCompileMeetingView } from '../utils/agenda-utils';
import { clubBuildDefaultMeetingConfigDoc, clubBuildDefaultVenuesDoc } from '../utils/meeting-defaults';

/** 重建公開例會投影視圖（public/club-public-meetings.json） */
export function clubRebuildMeetingProjections(ctx: CoreRequestContext): void {
  const actor = ctx.identity ? ctx.identity.email : 'system-projection';
  const nowIso = new Date().toISOString();

  const indexRes = baseReadJson<ClubMeetingsIndexDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.MEETINGS_INDEX
  );
  // 先依日期降序截斷至最近 PUBLIC_MEETINGS_MAX_COUNT 場再分年載入，兼顧 50KB 公開快取上限與 RPC 配額
  const publicEntries = (indexRes.ok && indexRes.data ? indexRes.data.entries : [])
    .filter((e) => e.status === 'PUBLISHED' || e.status === 'COMPLETED')
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, CLUB_LIMITS.PUBLIC_MEETINGS_MAX_COUNT);

  const settingsRes = baseReadJson<ClubSettingsDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.SETTINGS
  );
  const configRes = baseReadJson<ClubMeetingConfigDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.MEETING_CONFIG
  );
  const membersRes = baseReadJson<ClubMembersDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.MEMBERS
  );
  const officersRes = baseReadJson<ClubOfficersDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.OFFICERS
  );

  const venuesRes = baseReadJson<ClubVenuesDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.VENUES
  );

  const settings = settingsRes.ok && settingsRes.data ? settingsRes.data : clubBuildDefaultSettingsDoc();
  const config = configRes.ok && configRes.data ? configRes.data : clubBuildDefaultMeetingConfigDoc();
  const venuesDoc = venuesRes.ok && venuesRes.data ? venuesRes.data : clubBuildDefaultVenuesDoc();
  const membersDoc: ClubMembersDoc =
    membersRes.ok && membersRes.data ? membersRes.data : { periods: [], members: [], updatedAt: nowIso };
  const officersDoc: ClubOfficersDoc =
    officersRes.ok && officersRes.data ? officersRes.data : { terms: [], updatedAt: nowIso };

  // 依年度分組載入（每年度只讀 1 次 JSON，零 N+1 RPC）
  const yearSet = new Set<number>();
  for (const e of publicEntries) {
    yearSet.add(e.year);
  }
  const yearDocMap: Record<number, ClubMeetingsYearDoc> = {};
  for (const y of Array.from(yearSet)) {
    const yRes = baseReadJson<ClubMeetingsYearDoc>(
      CORE_DEFAULTS.ORG_NAMESPACE,
      ctx.sitePath,
      'data',
      clubBuildMeetingsYearFileName(y)
    );
    if (yRes.ok && yRes.data) {
      yearDocMap[y] = yRes.data;
    }
  }

  const compiledList = publicEntries
    .map((entry) => {
      const yDoc = yearDocMap[entry.year];
      const rec = yDoc ? (yDoc.meetings || []).find((m) => m.meetingId === entry.meetingId) : undefined;
      if (!rec || (rec.status !== 'PUBLISHED' && rec.status !== 'COMPLETED')) {
        return null;
      }
      return clubCompileMeetingView(
        rec,
        config,
        venuesDoc,
        settings,
        membersDoc,
        officersDoc,
        'public',
        settings.defaultLang
      );
    })
    .filter((v): v is NonNullable<typeof v> => v !== null)
    .sort((a, b) => b.date.localeCompare(a.date));

  const view: ClubPublicMeetingsView = {
    meetings: compiledList,
    projectedAt: nowIso,
  };

  const wRes = baseWriteJson(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'public',
    CLUB_FILES.PUBLIC_MEETINGS,
    view,
    null,
    actor
  );
  if (!wRes.ok) {
    throw new GasAppError(wRes.code, `公開例會投影寫入失敗：${wRes.message}`);
  }
}
