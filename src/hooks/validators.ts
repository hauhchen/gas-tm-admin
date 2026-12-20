/**
 * @layer app-hooks
 * @responsibility 演講會 Phase 1 寫前業務防呆驗證（分會敏感設定、永久會員只增不刪、7 月幹部任期與區塊權限保護）
 * @sideEffects 讀取既有 SSOT 檔案比對不可刪除與在籍條件（零寫入）
 * @invariants 嚴禁刪除既有 memberId；全表至多 1 筆 CURRENT 幹部任期；嚴禁將 settings.write 授權給非會長幹部
 */

import { CORE_DEFAULTS, GasAppError, baseReadJson, type CoreRequestContext } from 'gas-core';
import { CLUB_ALL_SCOPES, CLUB_ERRORS, CLUB_FILES, CLUB_LIMITS, CLUB_OFFICER_ROLES } from '../config';
import type {
  ClubMeetingConfigDoc,
  ClubMeetingsYearDoc,
  ClubMembersDoc,
  ClubOfficersDoc,
  ClubSettingsDoc,
  ClubVenuesDoc,
} from '../types';
import { clubValidateMeetingAgendaItems } from '../utils/agenda-utils';
import { clubParseMembershipPeriodId, clubParseOfficerTermId } from '../utils/member-utils';
import { clubFindCurrentOfficerTerm } from '../utils/rbac-utils';
import { clubAssertSafeHttpsUrl } from '../utils/social-publishers';

const CLUB_CODE_RE = /^[A-Z0-9][A-Z0-9-]{1,19}$/;
const MEMBER_ID_RE = /^[A-Z0-9][A-Z0-9-]{1,23}$/;
const PARTIAL_DATE_RE = /^(\d{4})-(0[1-9]|1[0-2])(?:-(0[1-9]|[12]\d|3[01]))?$/;

/** 驗證分會不可輕易變更之核心設定（clubCode / clubId / clubName / foundedYear & foundedDate 彈性精度） */
export function clubValidateSettingsDoc(doc: ClubSettingsDoc): void {
  if (!doc || typeof doc !== 'object') {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '分會設定格式無效');
  }
  const code = String(doc.clubCode || '').trim();
  if (!CLUB_CODE_RE.test(code)) {
    throw new GasAppError(
      CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
      'clubCode 必須為 2~20 字大寫英數或連字號（例如 TATC）'
    );
  }
  if (!String(doc.clubId || '').trim()) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, 'clubId（分會官方編號）不可為空');
  }
  if (!String(doc.clubName || '').trim() || !String(doc['clubName--en'] || '').trim()) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '分會中英文名稱皆不可為空');
  }

  const maxYear = new Date().getFullYear();
  if (doc.foundedYear !== undefined) {
    if (!Number.isInteger(doc.foundedYear) || doc.foundedYear < CLUB_LIMITS.FOUNDED_YEAR_MIN || doc.foundedYear > maxYear) {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
        `foundedYear 必須為 ${CLUB_LIMITS.FOUNDED_YEAR_MIN}~${maxYear} 之間的西元整數`
      );
    }
  }
  if (doc.foundedDate !== undefined && doc.foundedDate !== '') {
    const m = String(doc.foundedDate).trim().match(PARTIAL_DATE_RE);
    if (!m) {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
        'foundedDate 格式僅接受 YYYY-MM 或 YYYY-MM-DD'
      );
    }
    const dateYear = Number(m[1]);
    if (doc.foundedYear !== undefined && dateYear !== doc.foundedYear) {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
        `foundedDate 年份 (${dateYear}) 必須與 foundedYear (${doc.foundedYear}) 一致`
      );
    }
  }
}

/** 驗證會員名冊與 4/10 月會籍期別（強制永久 memberId 只增不刪、當屆幹部不得為 INACTIVE） */
export function clubValidateMembersDoc(ctx: CoreRequestContext, nextDoc: ClubMembersDoc): void {
  if (!nextDoc || !Array.isArray(nextDoc.members) || !Array.isArray(nextDoc.periods)) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '會員名冊結構無效');
  }

  const prevRes = baseReadJson<ClubMembersDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.MEMBERS
  );
  const prevMembers = prevRes.ok && prevRes.data && Array.isArray(prevRes.data.members) ? prevRes.data.members : [];

  const nextIdSet = new Set<string>();
  for (const m of nextDoc.members) {
    const id = String(m.memberId || '').trim();
    if (!MEMBER_ID_RE.test(id)) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `無效的會員編號 (${id})`);
    }
    if (nextIdSet.has(id)) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `重複的會員編號 (${id})`);
    }
    nextIdSet.add(id);

    if (!String(m.nameZh || '').trim()) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `會員 ${id} 之正式中文姓名不可為空`);
    }
    if (m.membershipStatus !== 'ACTIVE' && m.membershipStatus !== 'INACTIVE') {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `會員 ${id} 之狀態無效`);
    }
    if ((m.posterPhotos || []).length > CLUB_LIMITS.POSTER_PHOTO_MAX_COUNT) {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_MEDIA_LIMIT_EXCEEDED,
        `會員 ${id} 海報大頭照不可超過 ${CLUB_LIMITS.POSTER_PHOTO_MAX_COUNT} 張`
      );
    }
    for (const paidPid of m.paidPeriodIds || []) {
      if (!clubParseMembershipPeriodId(paidPid)) {
        throw new GasAppError(
          CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
          `會員 ${id} 之 paidPeriodIds 含無效期別 (${paidPid})，須為 YYYY-04 或 YYYY-10`
        );
      }
    }
  }

  for (const oldMember of prevMembers) {
    if (!nextIdSet.has(oldMember.memberId)) {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_MEMBER_DELETE_FORBIDDEN,
        `禁止刪除既有永久會員編號 (${oldMember.memberId})，請改設為 INACTIVE`
      );
    }
  }

  // 檢核期別代碼格式與單一 isCurrent
  let currentPeriodCount = 0;
  const periodIdSet = new Set<string>();
  for (const p of nextDoc.periods) {
    if (!clubParseMembershipPeriodId(p.periodId)) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `會籍期別格式必須為 YYYY-04 或 YYYY-10 (${p.periodId})`);
    }
    if (periodIdSet.has(p.periodId)) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `重複的會籍期別 (${p.periodId})`);
    }
    periodIdSet.add(p.periodId);
    if (p.isCurrent) {
      currentPeriodCount += 1;
    }
  }
  if (currentPeriodCount > 1) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '會籍期別全表至多僅允許 1 筆為 isCurrent');
  }

  // 防呆：當屆在任幹部不可設為 INACTIVE
  const officersRes = baseReadJson<ClubOfficersDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.OFFICERS
  );
  const currentTerm =
    officersRes.ok && officersRes.data ? clubFindCurrentOfficerTerm(officersRes.data) : null;
  if (currentTerm) {
    const activeOfficerIds = new Set(currentTerm.assignments.map((a) => a.memberId));
    for (const m of nextDoc.members) {
      if (m.membershipStatus === 'INACTIVE' && activeOfficerIds.has(m.memberId)) {
        throw new GasAppError(
          CLUB_ERRORS.ERR_CLUB_ACTIVE_OFFICER_CONFLICT,
          `會員 ${m.memberId} 目前擔任當屆幹部，無法設為 INACTIVE，請先調整幹部任期表`
        );
      }
    }
  }
}

/** 驗證幹部任期表（7 月年度、8 主職白名單、單一 CURRENT、指派對象須為 ACTIVE、禁下放 settings.write） */
export function clubValidateOfficersDoc(ctx: CoreRequestContext, nextDoc: ClubOfficersDoc): void {
  if (!nextDoc || !Array.isArray(nextDoc.terms)) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_OFFICER_TERM_INVALID, '幹部任期表結構無效');
  }

  const membersRes = baseReadJson<ClubMembersDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.MEMBERS
  );
  const memberById: Record<string, { status: string }> = {};
  if (membersRes.ok && membersRes.data && Array.isArray(membersRes.data.members)) {
    for (const m of membersRes.data.members) {
      memberById[m.memberId] = { status: m.membershipStatus };
    }
  }

  let currentCount = 0;
  const termIds = new Set<string>();
  for (const term of nextDoc.terms) {
    const parsed = clubParseOfficerTermId(term.termId);
    if (!parsed) {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_OFFICER_TERM_INVALID,
        `幹部屆別代碼必須為 7 月年度格式 YYYY-(YYYY+1)（目前：${term.termId}）`
      );
    }
    if (termIds.has(term.termId)) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_OFFICER_TERM_INVALID, `重複的幹部屆別 (${term.termId})`);
    }
    termIds.add(term.termId);

    if (term.startDate !== parsed.startDate || term.endDate !== parsed.endDate) {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_OFFICER_TERM_INVALID,
        `屆別 ${term.termId} 起迄日必須為 ${parsed.startDate} ~ ${parsed.endDate}`
      );
    }

    const expectedCurrent = term.status === 'CURRENT';
    if (Boolean(term.isCurrent) !== expectedCurrent) {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_OFFICER_TERM_INVALID,
        `屆別 ${term.termId} 之 isCurrent 必須與 status==='CURRENT' 一致`
      );
    }
    if (term.isCurrent) {
      currentCount += 1;
    }

    for (const assign of term.assignments || []) {
      if (CLUB_OFFICER_ROLES.indexOf(assign.officerRole) === -1) {
        throw new GasAppError(
          CLUB_ERRORS.ERR_CLUB_OFFICER_TERM_INVALID,
          `不合法的幹部職稱代碼 (${assign.officerRole})`
        );
      }
      const target = memberById[assign.memberId];
      if (!target) {
        throw new GasAppError(
          CLUB_ERRORS.ERR_CLUB_OFFICER_TERM_INVALID,
          `指派幹部對象不存在於會員名冊 (${assign.memberId})`
        );
      }
      if (term.status !== 'ARCHIVED' && target.status !== 'ACTIVE') {
        throw new GasAppError(
          CLUB_ERRORS.ERR_CLUB_OFFICER_TERM_INVALID,
          `僅當前正式會員 (ACTIVE) 可指派為當屆或預備幹部 (${assign.memberId})`
        );
      }
      for (const sc of assign.extraScopes || []) {
        if (CLUB_ALL_SCOPES.indexOf(sc) === -1) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `無效的權限區塊 (${sc})`);
        }
        if (sc === 'settings.write' && assign.officerRole !== 'pres') {
          throw new GasAppError(
            CLUB_ERRORS.ERR_CLUB_SCOPE_FORBIDDEN,
            'settings.write 敏感設定權限嚴禁透過 extraScopes 授予非會長幹部'
          );
        }
      }
      for (const sc of assign.revokedScopes || []) {
        if (CLUB_ALL_SCOPES.indexOf(sc) === -1) {
          throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `無效的撤銷權限區塊 (${sc})`);
        }
      }
    }
  }

  if (currentCount > 1) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_OFFICER_TERM_INVALID, '幹部任期表至多僅允許 1 屆為 CURRENT');
  }
}

/** 驗證分會例會設定檔（子議程積木、範本與獎項字典鍵值唯一性） */
export function clubValidateMeetingConfigDoc(doc: ClubMeetingConfigDoc): void {
  if (!doc || !Array.isArray(doc.sectionDefs) || !Array.isArray(doc.agendaTemplates) || !Array.isArray(doc.awardCategories)) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '例會設定檔結構無效');
  }
  const awardIds = new Set<string>();
  for (const a of doc.awardCategories) {
    const id = String(a.awardId || '').trim();
    if (!id || awardIds.has(id)) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `重複或無效之獎項代碼 (${id})`);
    }
    awardIds.add(id);
  }
  const tplIds = new Set<string>();
  for (const t of doc.agendaTemplates) {
    const id = String(t.templateId || '').trim();
    if (!id || tplIds.has(id)) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `重複或無效之議程範本代碼 (${id})`);
    }
    tplIds.add(id);
  }
}

const SAFE_VENUE_ID_RE = /^[A-Za-z0-9._-]{1,24}$/;

/** 驗證獨立場地清單主檔（venueId 唯一與安全字元、https 連結與預設場地不可為 ARCHIVED） */
export function clubValidateVenuesDoc(doc: ClubVenuesDoc): void {
  if (!doc || !Array.isArray(doc.venues)) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '場地清單主檔結構無效');
  }
  const byId: Record<string, (typeof doc.venues)[number]> = {};
  const seenUpper = new Set<string>();
  for (const v of doc.venues) {
    const id = String(v.venueId || '').trim();
    const idUpper = id.toUpperCase();
    if (!id || !SAFE_VENUE_ID_RE.test(id) || seenUpper.has(idUpper)) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `重複或無效之場地代碼 (${id})`);
    }
    seenUpper.add(idUpper);
    if (!String(v.name || '').trim()) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `場地 (${id}) 名稱為必填`);
    }
    if (v.venueType !== 'PHYSICAL' && v.venueType !== 'ONLINE' && v.venueType !== 'HYBRID') {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `無效之場地類型 (${String(v.venueType)})`);
    }
    if (v.status !== 'ACTIVE' && v.status !== 'BACKUP' && v.status !== 'ARCHIVED') {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `無效之場地狀態 (${String(v.status)})`);
    }
    if (v.capacity !== undefined && (!Number.isInteger(v.capacity) || v.capacity <= 0 || v.capacity > 5000)) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `場地容納人數須為 1~5000 整數`);
    }
    if (v.mapUrl) {
      clubAssertSafeHttpsUrl(v.mapUrl, '場地地圖連結');
    }
    if (v.onlineMeetingUrl) {
      clubAssertSafeHttpsUrl(v.onlineMeetingUrl, '線上會議連結');
    }
    if (v.rentalInfo?.bookingUrl) {
      clubAssertSafeHttpsUrl(v.rentalInfo.bookingUrl, '場地訂場連結');
    }
    byId[id] = v;
  }

  if (doc.defaultVenueId) {
    const def = byId[doc.defaultVenueId];
    if (!def) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_NOT_FOUND, `預設場地不存在 (${doc.defaultVenueId})`);
    }
    if (def.status === 'ARCHIVED') {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
        `已停用 (ARCHIVED) 場地 (${doc.defaultVenueId}) 不可作為常駐預設場地，請先切換預設場地`
      );
    }
  }
}

/** 驗證年度例會主檔（meetingId 唯一性、議程配對防自我講評、獎項代碼與外部 https 連結檢核） */
export function clubValidateMeetingsYearDoc(ctx: CoreRequestContext, doc: ClubMeetingsYearDoc): void {
  if (!doc || !Number.isInteger(doc.year) || !Array.isArray(doc.meetings)) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '年度例會主檔結構無效');
  }
  const membersRes = baseReadJson<ClubMembersDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.MEMBERS
  );
  const membersDoc: ClubMembersDoc =
    membersRes.ok && membersRes.data ? membersRes.data : { periods: [], members: [], updatedAt: '' };

  const seenIds = new Set<string>();
  for (const meeting of doc.meetings) {
    if (!meeting.meetingId || seenIds.has(meeting.meetingId)) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `重複或無效之例會代碼 (${meeting.meetingId})`);
    }
    seenIds.add(meeting.meetingId);
    if (meeting.signupUrl) {
      clubAssertSafeHttpsUrl(meeting.signupUrl, '報名連結');
    }
    clubValidateMeetingAgendaItems(meeting, membersDoc);
    if ((meeting.media?.photos || []).length > CLUB_LIMITS.MEETING_PHOTO_MAX_COUNT) {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_MEDIA_LIMIT_EXCEEDED,
        `單場例會精選照片不可超過 ${CLUB_LIMITS.MEETING_PHOTO_MAX_COUNT} 張`
      );
    }
    for (const lk of meeting.media?.externalLinks || []) {
      clubAssertSafeHttpsUrl(lk.url, lk.kind === 'video' ? '影片連結' : '相簿連結');
    }
  }
}
