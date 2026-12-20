/**
 * @layer app-utils
 * @responsibility Phase 2 可插拔社群發佈器策略表（webhook / line / facebook）與外部 https:// 網址安全驗證純函式
 * @sideEffects 無（純請求建構與回應解析；實際 UrlFetchApp 呼叫集中於 actions/promo.ts）
 * @invariants 嚴禁非 https:// 外部網址；所有發佈器實作統一介面方便未來擴充 Threads / IG
 */

import { GasAppError } from 'gas-core';
import { CLUB_ERRORS } from '../config';
import type {
  ClubSocialChannelConfig,
  ClubSocialChannelType,
  ClubSocialPublishPayload,
} from '../types';

export interface ClubSocialHttpRequestSpec {
  url: string;
  headers: Record<string, string>;
  bodyJson: Record<string, unknown>;
}

export interface ClubSocialPublisherStrategy {
  channelType: ClubSocialChannelType;
  buildRequest: (channel: ClubSocialChannelConfig, payload: ClubSocialPublishPayload) => ClubSocialHttpRequestSpec;
  extractExternalPostId: (responseText: string) => string | undefined;
}

/** 驗證外部相簿、影片或 Webhook 連結僅接受 https:// 安全網址 */
export function clubAssertSafeHttpsUrl(rawUrl: string, label = '連結'): string {
  const clean = String(rawUrl || '').trim();
  if (!/^https:\/\/[^\s]+$/i.test(clean)) {
    throw new GasAppError(CLUB_ERRORS.ERR_CLUB_INVALID_EXTERNAL_URL, `${label}必須為合法之 https:// 安全網址`);
  }
  return clean;
}

/** 可插拔社群發佈器策略註冊表（webhook / line / facebook） */
export const CLUB_SOCIAL_PUBLISHERS: Readonly<Record<ClubSocialChannelType, ClubSocialPublisherStrategy>> = Object.freeze({
  webhook: {
    channelType: 'webhook',
    buildRequest: (channel, payload) => {
      if (!channel.endpointUrl) {
        throw new GasAppError(CLUB_ERRORS.ERR_CLUB_SOCIAL_CHANNEL_NOT_CONFIGURED, 'Webhook 通道缺少 endpointUrl');
      }
      return {
        url: clubAssertSafeHttpsUrl(channel.endpointUrl, 'Webhook endpointUrl'),
        headers: {
          ...(channel.accessToken ? { Authorization: `Bearer ${channel.accessToken}` } : {}),
        },
        bodyJson: {
          meetingId: payload.meetingId,
          channelId: channel.channelId,
          text: payload.text,
          ...(payload.imagePhotoId ? { imagePhotoId: payload.imagePhotoId } : {}),
        },
      };
    },
    extractExternalPostId: (text) => {
      try {
        const parsed = JSON.parse(text) as { id?: string; postId?: string };
        return parsed.id || parsed.postId;
      } catch {
        return undefined;
      }
    },
  },

  line: {
    channelType: 'line',
    buildRequest: (channel, payload) => {
      if (!channel.accessToken || !channel.targetId) {
        throw new GasAppError(
          CLUB_ERRORS.ERR_CLUB_SOCIAL_CHANNEL_NOT_CONFIGURED,
          'LINE 通道缺少 accessToken 或 targetId'
        );
      }
      return {
        url: 'https://api.line.me/v2/bot/message/push',
        headers: { Authorization: `Bearer ${channel.accessToken}` },
        bodyJson: {
          to: channel.targetId,
          messages: [{ type: 'text', text: payload.text }],
        },
      };
    },
    extractExternalPostId: (text) => {
      try {
        const parsed = JSON.parse(text) as { sentMessages?: Array<{ id?: string }> };
        return parsed.sentMessages?.[0]?.id;
      } catch {
        return undefined;
      }
    },
  },

  facebook: {
    channelType: 'facebook',
    buildRequest: (channel, payload) => {
      if (!channel.accessToken || !channel.pageId) {
        throw new GasAppError(
          CLUB_ERRORS.ERR_CLUB_SOCIAL_CHANNEL_NOT_CONFIGURED,
          'Facebook 粉專通道缺少 accessToken 或 pageId'
        );
      }
      return {
        url: `https://graph.facebook.com/v20.0/${encodeURIComponent(channel.pageId)}/feed`,
        headers: { Authorization: `Bearer ${channel.accessToken}` },
        bodyJson: { message: payload.text },
      };
    },
    extractExternalPostId: (text) => {
      try {
        const parsed = JSON.parse(text) as { id?: string };
        return parsed.id;
      } catch {
        return undefined;
      }
    },
  },
});
