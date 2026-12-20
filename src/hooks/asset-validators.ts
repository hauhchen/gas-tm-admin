/**
 * @layer app-hooks
 * @responsibility 分會資產與借用設備清冊寫前驗證器（所有權欄位、歸還／報廢合法性、會員存在性與 https 連結檢核）
 * @sideEffects 僅於驗證階段讀取 data/club-members.json 檢核會員編號存在性
 * @invariants MEMBER_LOANED 必綁有效會員；RETURNED 限借用物；RETIRED 限公產且必填 retiredReason；photoUrl 限 https://
 */

import { CORE_DEFAULTS, GasAppError, baseReadJson, type CoreRequestContext } from 'gas-core';
import { CLUB_ERRORS, CLUB_FILES, CLUB_LIMITS } from '../config';
import type { ClubAssetsDoc, ClubMembersDoc } from '../types';
import { clubAssertSafeHttpsUrl } from '../utils/social-publishers';

const SAFE_ASSET_ID_RE = /^[A-Za-z0-9._-]{1,24}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_CATEGORIES = Object.freeze(['LAPTOP', 'PROJECTOR', 'TIMER', 'AUDIO', 'MEETING_KIT', 'ACCESSORY', 'OTHER']);
const VALID_OWNERSHIP = Object.freeze(['CLUB_OWNED', 'MEMBER_LOANED', 'EXTERNAL_LOANED']);
const VALID_STATUS = Object.freeze(['IN_USE', 'NEEDS_REPAIR', 'RETURNED', 'RETIRED']);

/** 驗證分會資產清冊主檔（data/club-assets.json） */
export function clubValidateAssetsDoc(ctx: CoreRequestContext, doc: ClubAssetsDoc): void {
  if (!doc || !Array.isArray(doc.assets)) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '資產清冊主檔結構無效');
  }

  const membersRes = baseReadJson<ClubMembersDoc>(
    CORE_DEFAULTS.ORG_NAMESPACE,
    ctx.sitePath,
    'data',
    CLUB_FILES.MEMBERS
  );
  const memberIds = new Set(
    (membersRes.ok && membersRes.data && Array.isArray(membersRes.data.members) ? membersRes.data.members : []).map(
      (m) => m.memberId
    )
  );

  const seenUpper = new Set<string>();
  for (const a of doc.assets) {
    const id = String(a.assetId || '').trim();
    const upper = id.toUpperCase();
    if (!id || !SAFE_ASSET_ID_RE.test(id) || seenUpper.has(upper)) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `重複或無效之資產編號 (${id})`);
    }
    seenUpper.add(upper);

    if (!String(a.name || '').trim()) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `資產 (${id}) 名稱為必填`);
    }
    if (VALID_CATEGORIES.indexOf(a.category) === -1) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `無效之資產分類 (${String(a.category)})`);
    }
    if (VALID_OWNERSHIP.indexOf(a.ownershipType) === -1) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `無效之所有權類型 (${String(a.ownershipType)})`);
    }
    if (VALID_STATUS.indexOf(a.status) === -1) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `無效之資產狀態 (${String(a.status)})`);
    }

    if (a.ownershipType === 'MEMBER_LOANED') {
      if (!a.ownerMemberId || !memberIds.has(a.ownerMemberId)) {
        throw new GasAppError(
          CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
          `會員借用設備 (${id}) 必須指定存在於名冊的 ownerMemberId`
        );
      }
    } else if (a.ownershipType === 'EXTERNAL_LOANED') {
      if (!String(a.ownerExternalName || '').trim()) {
        throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `外部借用設備 (${id}) 必須填寫 ownerExternalName`);
      }
    }

    if (a.custodianMemberId && !memberIds.has(a.custodianMemberId)) {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
        `資產 (${id}) 指向不存在的保管會員 (${a.custodianMemberId})`
      );
    }

    if (a.acquiredDate && !ISO_DATE_RE.test(a.acquiredDate)) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `資產 (${id}) 取得日期格式須為 YYYY-MM-DD`);
    }
    if (a.purchaseAmount !== undefined && (!Number.isSafeInteger(a.purchaseAmount) || a.purchaseAmount < 0)) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `資產 (${id}) 購入金額必須為非負整數`);
    }
    if (a.photoUrl) {
      clubAssertSafeHttpsUrl(a.photoUrl, '資產照片／保固連結');
    }

    if (a.status === 'RETURNED') {
      if (a.ownershipType === 'CLUB_OWNED') {
        throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, `分會自有公產 (${id}) 不可標記為已歸還 RETURNED`);
      }
      if (String(a.returnNote || '').trim().length < CLUB_LIMITS.CHANGE_REASON_MIN_CHARS) {
        throw new GasAppError(
          CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
          `歸還借用設備 (${id}) 必須填寫至少 ${CLUB_LIMITS.CHANGE_REASON_MIN_CHARS} 字之 returnNote`
        );
      }
    }
    if (a.status === 'RETIRED') {
      if (a.ownershipType !== 'CLUB_OWNED') {
        throw new GasAppError(
          CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
          `借用設備 (${id}) 不可標記為報廢 RETIRED，請改用歸還 RETURNED`
        );
      }
      if (String(a.retiredReason || '').trim().length < CLUB_LIMITS.CHANGE_REASON_MIN_CHARS) {
        throw new GasAppError(
          CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD,
          `報廢公產 (${id}) 必須填寫至少 ${CLUB_LIMITS.CHANGE_REASON_MIN_CHARS} 字之 retiredReason`
        );
      }
    }
  }
}
