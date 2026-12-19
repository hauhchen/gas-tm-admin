/**
 * @layer app-utils
 * @responsibility 演講會會員顯示名解析、4/10 月會籍期別與 7 月幹部年度日期解析、公開／會員視圖純函式投影
 * @sideEffects 無（嚴格純函式，零 GAS I/O）
 * @invariants 公開視圖絕不輸出 memberId（TM-XXX）、Email 或未授權（allowPublicPhoto=false）之照片索引
 */

import type {
  ClubMemberDirectoryView,
  ClubMemberRecord,
  ClubMembersDoc,
  ClubMembershipPeriodHalf,
  ClubOfficersDoc,
  ClubPublicInfoView,
  ClubPublicMembersView,
  ClubSettingsDoc,
} from '../types';
import { clubFindCurrentOfficerTerm, clubGetMemberCurrentOfficerRoles } from './rbac-utils';

/** 解析 4 月／10 月會籍期別代碼（YYYY-04 或 YYYY-10）並推算起迄日期與顯示名稱 */
export function clubParseMembershipPeriodId(periodId: string): {
  periodId: string;
  half: ClubMembershipPeriodHalf;
  startDate: string;
  endDate: string;
  label: string;
} | null {
  const m = String(periodId || '').trim().match(/^(\d{4})-(04|10)$/);
  if (!m) {
    return null;
  }
  const year = Number(m[1]);
  const month = m[2];
  if (month === '04') {
    return {
      periodId: `${year}-04`,
      half: 'APR',
      startDate: `${year}-04-01`,
      endDate: `${year}-09-30`,
      label: `${year} 年 4 月期`,
    };
  }
  return {
    periodId: `${year}-10`,
    half: 'OCT',
    startDate: `${year}-10-01`,
    endDate: `${year + 1}-03-31`,
    label: `${year} 年 10 月期`,
  };
}

/** 驗證 7 月幹部年度代碼（YYYY-(YYYY+1)）並回傳標準 7/1~隔年6/30 日期 */
export function clubParseOfficerTermId(termId: string): {
  termId: string;
  startDate: string;
  endDate: string;
} | null {
  const m = String(termId || '').trim().match(/^(\d{4})-(\d{4})$/);
  if (!m) {
    return null;
  }
  const startYear = Number(m[1]);
  const endYear = Number(m[2]);
  if (endYear !== startYear + 1) {
    return null;
  }
  return {
    termId: `${startYear}-${endYear}`,
    startDate: `${startYear}-07-01`,
    endDate: `${endYear}-06-30`,
  };
}

/** 依會員偏好與語系解析去識別化公開顯示名稱 */
export function clubResolvePublicDisplayName(member: ClubMemberRecord, lang: 'zh-TW' | 'en'): string {
  const nick = (member.nickname || '').trim();
  const zh = (member.nameZh || '').trim();
  const en = (member.nameEn || '').trim();

  if (lang === 'en') {
    if (member.publicDisplayNameMode === 'nickname' && nick) return nick;
    if (member.publicDisplayNameMode === 'nameZh' && zh) return zh;
    return en || nick || zh;
  }

  if (member.publicDisplayNameMode === 'nameZh' && zh) return zh;
  if (member.publicDisplayNameMode === 'nameEn' && en) return en;
  return nick || zh || en;
}

/** 產生去識別化之公開分會與當屆幹部投影（public/club-public-info.json） */
export function clubBuildPublicInfoView(
  settings: ClubSettingsDoc,
  membersDoc: ClubMembersDoc,
  officersDoc: ClubOfficersDoc,
  nowIso: string
): ClubPublicInfoView {
  const memberMap: Record<string, ClubMemberRecord> = {};
  for (const m of membersDoc.members || []) {
    memberMap[m.memberId] = m;
  }

  const currentTerm = clubFindCurrentOfficerTerm(officersDoc);
  const currentOfficers = (currentTerm?.assignments || [])
    .map((assign) => {
      const m = memberMap[assign.memberId];
      if (!m) return null;
      return {
        officerRole: assign.officerRole,
        displayName: clubResolvePublicDisplayName(m, 'zh-TW'),
        'displayName--en': clubResolvePublicDisplayName(m, 'en'),
        ...(m.educationTitle ? { educationTitle: m.educationTitle } : {}),
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return {
    clubCode: settings.clubCode,
    clubId: settings.clubId,
    clubName: settings.clubName,
    'clubName--en': settings['clubName--en'],
    ...(settings.foundedYear !== undefined ? { foundedYear: settings.foundedYear } : {}),
    ...(settings.foundedDate ? { foundedDate: settings.foundedDate } : {}),
    ...(settings.district ? { district: settings.district } : {}),
    ...(currentTerm ? { currentTermLabel: currentTerm.label } : {}),
    currentOfficers,
    projectedAt: nowIso,
  };
}

/** 產生去識別化之公開在籍會員名錄投影（public/club-public-members.json） */
export function clubBuildPublicMembersView(membersDoc: ClubMembersDoc, nowIso: string): ClubPublicMembersView {
  const active = (membersDoc.members || []).filter((m) => m.membershipStatus === 'ACTIVE');
  return {
    activeCount: active.length,
    members: active.map((m) => {
      const defaultPoster = m.allowPublicPhoto
        ? (m.posterPhotos || []).find((p) => p.isDefault) || (m.posterPhotos || [])[0]
        : undefined;
      return {
        displayName: clubResolvePublicDisplayName(m, 'zh-TW'),
        'displayName--en': clubResolvePublicDisplayName(m, 'en'),
        ...(m.educationTitle ? { educationTitle: m.educationTitle } : {}),
        ...(defaultPoster ? { defaultPosterPhotoId: defaultPoster.photoId } : {}),
      };
    }),
    projectedAt: nowIso,
  };
}

/** 產生會員限定通訊錄視圖（member/club-member-directory.json） */
export function clubBuildMemberDirectoryView(
  membersDoc: ClubMembersDoc,
  officersDoc: ClubOfficersDoc,
  nowIso: string
): ClubMemberDirectoryView {
  const currentPeriod = (membersDoc.periods || []).find((p) => p.isCurrent) || null;
  const active = (membersDoc.members || []).filter((m) => m.membershipStatus === 'ACTIVE');
  return {
    currentPeriodId: currentPeriod ? currentPeriod.periodId : null,
    activeMembers: active.map((m) => {
      const defaultPoster = (m.posterPhotos || []).find((p) => p.isDefault) || (m.posterPhotos || [])[0];
      return {
        memberId: m.memberId,
        displayName: clubResolvePublicDisplayName(m, 'zh-TW'),
        'displayName--en': clubResolvePublicDisplayName(m, 'en'),
        nameZh: m.nameZh,
        nameEn: m.nameEn,
        nickname: m.nickname,
        ...(m.educationTitle ? { educationTitle: m.educationTitle } : {}),
        currentOfficerRoles: clubGetMemberCurrentOfficerRoles(officersDoc, m.memberId),
        ...(m.avatar ? { avatarPhotoId: m.avatar.photoId } : {}),
        ...(defaultPoster ? { defaultPosterPhotoId: defaultPoster.photoId } : {}),
        allowPublicPhoto: Boolean(m.allowPublicPhoto),
      };
    }),
    projectedAt: nowIso,
  };
}
