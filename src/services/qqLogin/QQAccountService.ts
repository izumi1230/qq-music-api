import { runWithQQCredentials } from '../../util/qqCredentials';
import request from '../../util/request';
import { type QQLoginSessionStore, qqLoginSessionStore } from './QQLoginSessionStore';
import type { QQAccountProfile, QQSessionCredentials } from './types';

export class QQAccountService {
  constructor(private readonly store: QQLoginSessionStore = qqLoginSessionStore) {}

  async getAccount(sessionId: string): Promise<QQAccountProfile | null> {
    const session = await this.store.get(sessionId);
    return session?.status === 'confirmed' && session.profile ? { ...session.profile } : null;
  }

  async resolveProfile(credentials: QQSessionCredentials): Promise<QQAccountProfile> {
    const fallback = this.fallbackProfile(credentials.qqUin);
    try {
      return await runWithQQCredentials(credentials, async () => {
        const response = await request<Record<string, unknown>>(
          'https://c6.y.qq.com/rsc/fcgi-bin/fcg_get_profile_homepage.fcg',
          'get',
          {
            params: profileParams(credentials.qqUin),
            headers: {
              Referer: `https://y.qq.com/portal/profile.html?uin=${credentials.qqUin}`,
            },
          },
          'u',
        );
        const data = response.data as ProfileHomepageResponse;
        const creator = data.data?.creator;
        return {
          userId: String(creator?.uin || credentials.qqUin),
          ...(creator?.nick ? { nickname: creator.nick } : {}),
          avatarUrl: creator?.headpic || creator?.avatarUrl || fallback.avatarUrl,
        };
      });
    } catch {
      return fallback;
    }
  }

  private fallbackProfile(qqUin: string): QQAccountProfile {
    return {
      userId: qqUin,
      avatarUrl: `https://q.qlogo.cn/headimg_dl?dst_uin=${encodeURIComponent(qqUin)}&spec=140`,
    };
  }
}

interface ProfileHomepageResponse {
  data?: {
    creator?: {
      uin?: string | number;
      nick?: string;
      headpic?: string;
      avatarUrl?: string;
    };
  };
}

export function profileParams(qqUin: string): Record<string, string | number> {
  const numericUin = Number.parseInt(qqUin, 10);
  return {
    _: Date.now(),
    cv: 4747474,
    ct: 24,
    format: 'json',
    inCharset: 'utf-8',
    outCharset: 'utf-8',
    notice: 0,
    platform: 'yqq.json',
    needNewCode: 0,
    uin: numericUin,
    g_tk_new_20200303: 0,
    g_tk: 0,
    cid: 205360838,
    userid: numericUin,
    reqfrom: 1,
    reqtype: 0,
    hostUin: 0,
    loginUin: numericUin,
  };
}

export const qqAccountService = new QQAccountService();
