import { runWithQQCredentials } from '../../util/qqCredentials';
import request from '../../util/request';
import { profileParams } from '../qqLogin/QQAccountService';
import { QQLoginSessionError } from '../qqLogin/QQLoginService';
import { type QQLoginSessionStore, qqLoginSessionStore } from '../qqLogin/QQLoginSessionStore';
import songListDetail from '../songLists/songListDetail';

export interface QQPrivatePlaylist {
  id: string;
  source: 'qq';
  sourceId: string;
  ownerId: string;
  name: string;
  coverUrl?: string;
  description?: string;
  trackIds: string[];
}

export class QQPlaylistService {
  constructor(private readonly store: QQLoginSessionStore = qqLoginSessionStore) {}

  async getUserPlaylists(sessionId: string): Promise<QQPrivatePlaylist[]> {
    const { credentials, ownerId } = await this.requireCredentials(sessionId);
    return runWithQQCredentials(credentials, async () => {
      try {
        const response = await request<Record<string, unknown>>(
          'https://c6.y.qq.com/rsc/fcgi-bin/fcg_get_profile_homepage.fcg',
          'get',
          {
            params: profileParams(ownerId),
            headers: {
              Referer: `https://y.qq.com/portal/profile.html?uin=${ownerId}`,
            },
          },
          'u',
        );
        return extractPlaylistItems(response.data).map((item) => normalizePlaylist(item, ownerId));
      } catch {
        throw new Error('Failed to fetch QQ Music private playlists');
      }
    });
  }

  async getPlaylistDetail(sessionId: string, sourceId: string): Promise<QQPrivatePlaylist> {
    const { credentials, ownerId } = await this.requireCredentials(sessionId);
    if (!sourceId.trim()) throw new Error('QQ Music playlist id is required');

    return runWithQQCredentials(credentials, async () => {
      const result = await songListDetail({
        method: 'get',
        params: { disstid: sourceId },
      });
      if (result.status !== 200 || !('response' in result.body) || !result.body.response) {
        throw new Error('Failed to fetch QQ Music private playlist');
      }
      const payload = result.body.response as Record<string, unknown>;
      const detail = extractPlaylistDetail(payload);
      if (!detail) throw new Error('QQ Music playlist was not found');
      return normalizePlaylist(detail, ownerId, sourceId);
    });
  }

  private async requireCredentials(sessionId: string) {
    const session = await this.store.get(sessionId);
    const credentials = await this.store.getCredentials(sessionId);
    if (!session || session.status !== 'confirmed' || !credentials) {
      throw new QQLoginSessionError('QQ login session is invalid');
    }
    return { credentials, ownerId: session.qqUin || credentials.qqUin };
  }
}

type UnknownRecord = Record<string, unknown>;

function extractPlaylistItems(payload: UnknownRecord): UnknownRecord[] {
  const data = asRecord(payload.data);
  const candidates = [
    asRecord(data?.mydiss)?.list,
    data?.mymusic,
    data?.createdDissList,
    data?.createdList,
    asRecord(data?.creator)?.playlist,
    asRecord(data?.creator)?.playlists,
    data?.playlist,
    data?.playlists,
    asRecord(payload.mydiss)?.list,
    payload.mymusic,
    payload.createdDissList,
    payload.createdList,
    asRecord(payload.creator)?.playlist,
    asRecord(payload.creator)?.playlists,
    payload.playlist,
    payload.playlists,
  ];
  const matched = candidates.find(Array.isArray);
  if (!matched) throw new Error('QQ Music user playlist response is invalid');
  return matched.filter(isRecord);
}

function extractPlaylistDetail(payload: UnknownRecord): UnknownRecord | null {
  const cdlist = payload.cdlist;
  if (Array.isArray(cdlist) && isRecord(cdlist[0])) return cdlist[0];
  const data = asRecord(payload.data);
  const nestedCdlist = data?.cdlist;
  if (Array.isArray(nestedCdlist) && isRecord(nestedCdlist[0])) return nestedCdlist[0];
  return isRecord(data) ? data : null;
}

function normalizePlaylist(
  item: UnknownRecord,
  fallbackOwnerId: string,
  fallbackSourceId = '',
): QQPrivatePlaylist {
  const creator = asRecord(item.creator);
  const sourceId = stringValue(
    item.dissid ?? item.disstid ?? item.tid ?? item.dirid ?? item.id ?? fallbackSourceId,
  );
  if (!sourceId) throw new Error('QQ Music playlist response did not include an id');
  const ownerId =
    stringValue(creator?.uin ?? item.uin ?? item.ownerid ?? item.ownerId) || fallbackOwnerId;
  const tracks = arrayValue(item.songlist ?? item.songList ?? item.tracks);
  const trackIds = tracks
    .map((track) => {
      const record = asRecord(track);
      const sourceTrackId = stringValue(record?.songmid ?? record?.mid ?? record?.songMid);
      return sourceTrackId ? `qq:${sourceTrackId}` : '';
    })
    .filter(Boolean);

  return {
    id: `qq:${sourceId}`,
    source: 'qq',
    sourceId,
    ownerId,
    name: stringValue(item.dissname ?? item.title ?? item.name) || '未命名 QQ 音乐歌单',
    ...(optionalString(item.logo ?? item.picurl ?? item.imgurl ?? item.coverUrl)
      ? { coverUrl: optionalString(item.logo ?? item.picurl ?? item.imgurl ?? item.coverUrl) }
      : {}),
    ...(optionalString(item.desc ?? item.description ?? item.introduction)
      ? { description: optionalString(item.desc ?? item.description ?? item.introduction) }
      : {}),
    trackIds,
  };
}

function isRecord(value: unknown): value is UnknownRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asRecord(value: unknown): UnknownRecord | undefined {
  return isRecord(value) ? value : undefined;
}

function arrayValue(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function stringValue(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function optionalString(value: unknown): string | undefined {
  const result = stringValue(value).trim();
  return result || undefined;
}

export const qqPlaylistService = new QQPlaylistService();
