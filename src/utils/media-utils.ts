/**
 * @layer app-utils
 * @responsibility Avatar 與多張海報大頭照之 Base64 清理、魔術數字（Magic Bytes）格式檢核、容量上限與預設照不變量純函式
 * @sideEffects 無（嚴格純函式，零 GAS I/O）
 * @invariants 嚴格僅允許 WebP / JPEG / PNG，阻擋 SVG 與偽造副檔名；posterPhotos 非空時必有且僅有 1 張 isDefault=true
 */

import { GasAppError } from 'gas-core';
import { CLUB_ERRORS, CLUB_LIMITS } from '../config';
import type { ClubAllowedPhotoMime, ClubMemberPhotoMeta, ClubPhotoKind } from '../types';

const ALLOWED_MIMES: ReadonlyArray<ClubAllowedPhotoMime> = Object.freeze([
  'image/webp',
  'image/jpeg',
  'image/png',
]);

const BASE64_BODY_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/** 去除可選 data:image/...;base64, 前綴並驗證 Base64 字元集與非 SVG */
export function clubNormalizePhotoBase64(rawInput: string): string {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '圖片內容不可為空');
  }
  const dataUrlMatch = trimmed.match(/^data:([^;]+);base64,(.+)$/i);
  if (dataUrlMatch) {
    const embeddedMime = dataUrlMatch[1].toLowerCase().trim();
    if (ALLOWED_MIMES.indexOf(embeddedMime as ClubAllowedPhotoMime) === -1) {
      throw new GasAppError(
        CLUB_ERRORS.ERR_CLUB_UNSAFE_MEDIA_TYPE,
        `不支援或不安全的圖片格式 (${embeddedMime})，僅允許 WebP / JPEG / PNG`
      );
    }
    const body = dataUrlMatch[2].replace(/\s+/g, '');
    if (!BASE64_BODY_RE.test(body)) {
      throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '圖片 Base64 編碼格式無效');
    }
    return body;
  }

  const compact = trimmed.replace(/\s+/g, '');
  if (!BASE64_BODY_RE.test(compact)) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_PAYLOAD, '圖片 Base64 編碼格式無效');
  }
  return compact;
}

/** 依有號位元組陣列（GAS Utilities.base64Decode 格式）偵測真實圖片魔術數字 */
export function clubDetectImageMimeFromSignedBytes(signedBytes: number[]): ClubAllowedPhotoMime | null {
  if (!Array.isArray(signedBytes) || signedBytes.length < 12) {
    return null;
  }
  const u = (idx: number): number => (signedBytes[idx] + 256) % 256;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (u(0) === 0x89 && u(1) === 0x50 && u(2) === 0x4e && u(3) === 0x47) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (u(0) === 0xff && u(1) === 0xd8 && u(2) === 0xff) {
    return 'image/jpeg';
  }
  // WebP: RIFF .... WEBP
  if (
    u(0) === 0x52 &&
    u(1) === 0x49 &&
    u(2) === 0x46 &&
    u(3) === 0x46 &&
    u(8) === 0x57 &&
    u(9) === 0x45 &&
    u(10) === 0x42 &&
    u(11) === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

/** 完整檢核上傳圖片之宣告格式、真實魔術數字、大小與張數上限 */
export function clubValidatePhotoUploadBytes(
  kind: ClubPhotoKind,
  declaredMime: string,
  signedBytes: number[],
  currentPosterCount: number
): { mimeType: ClubAllowedPhotoMime; sizeBytes: number } {
  const cleanMime = String(declaredMime || '').toLowerCase().trim();
  if (ALLOWED_MIMES.indexOf(cleanMime as ClubAllowedPhotoMime) === -1) {
    throw new GasAppError(
      CLUB_ERRORS.ERR_CLUB_UNSAFE_MEDIA_TYPE,
      `不支援或不安全的圖片格式 (${cleanMime})，僅允許 WebP / JPEG / PNG`
    );
  }

  const detectedMime = clubDetectImageMimeFromSignedBytes(signedBytes);
  if (!detectedMime || detectedMime !== cleanMime) {
    throw new GasAppError(
      CLUB_ERRORS.ERR_CLUB_UNSAFE_MEDIA_TYPE,
      `圖片實際檔案標頭與宣告格式不符（宣告 ${cleanMime}，偵測 ${detectedMime || '未知'}）`
    );
  }

  const sizeBytes = signedBytes.length;
  const maxBytes = kind === 'avatar' ? CLUB_LIMITS.AVATAR_MAX_BYTES : CLUB_LIMITS.POSTER_PHOTO_MAX_BYTES;
  if (sizeBytes > maxBytes) {
    throw new GasAppError(
      CLUB_ERRORS.ERR_CLUB_MEDIA_TOO_LARGE,
      `${kind === 'avatar' ? '頭像' : '海報大頭照'}超過容量上限（${sizeBytes} > ${maxBytes} bytes）`
    );
  }

  if (kind === 'poster' && currentPosterCount >= CLUB_LIMITS.POSTER_PHOTO_MAX_COUNT) {
    throw new GasAppError(
      CLUB_ERRORS.ERR_CLUB_MEDIA_LIMIT_EXCEEDED,
      `海報大頭照已達每人上限（最多 ${CLUB_LIMITS.POSTER_PHOTO_MAX_COUNT} 張）`
    );
  }

  return { mimeType: detectedMime, sizeBytes };
}

/** 確保海報大頭照清單非空時必有且僅有 1 張 isDefault=true */
export function clubNormalizePosterDefaultFlag(
  photos: ClubMemberPhotoMeta[],
  preferredPhotoId?: string
): ClubMemberPhotoMeta[] {
  if (photos.length === 0) {
    return [];
  }
  const hasPreferred = preferredPhotoId ? photos.some((p) => p.photoId === preferredPhotoId) : false;
  let defaultId = hasPreferred
    ? preferredPhotoId!
    : (photos.find((p) => p.isDefault) || photos[0]).photoId;

  return photos.map((p) => ({
    ...p,
    isDefault: p.photoId === defaultId,
  }));
}
