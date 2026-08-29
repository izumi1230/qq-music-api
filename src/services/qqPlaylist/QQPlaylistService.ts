import { runWithQQCredentials } from '../../util/qqCredentials';
import request from '../../util/request';
import { profileParams } from '../qqLogin/QQAccountService';
import { QQLoginSessionError } from '../qqLogin/QQLoginService';
import { type QQLoginSessionStore, qqLoginSessionStore } from '../qqLogin/QQLoginSessionStore';
import songListDetail from '../songLists/songListDetail';

const QQ_PLAYLIST_DEBUG_ENABLED = process.env.QQ_PLAYLIST_DEBUG === '1';

export interface QQPrivatePlaylist {
  id: string;
  source: 'qq';
  sourceId: string;
  ownerId: string;
  name: string;
  coverUrl?: string;
  description?: string;
  trackIds: string[];
  trackCount: number;
}

export interface QQPrivatePlaylistTrack {
  id: string;
  source: 'qq';
  sourceId: string;
  title: string;
  artist: string;
  artists: string[];
  album?: string;
  albumId?: string;
  coverUrl?: string;
  duration?: number;
}

export interface QQPrivatePlaylistTracks {
  playlist: QQPrivatePlaylist;
  tracks: QQPrivatePlaylistTrack[];
  failedTrackIds: string[];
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
        logUserPlaylistsUpstreamResponse(response.data);
        const summaries = extractPlaylistItems(response.data).map((item) =>
          normalizePlaylistSummary(item, ownerId),
        );
        return Promise.all(
          summaries.map(async (summary) => {
            const { playlist } = await this.fetchPlaylist(sessionId, summary.sourceId);
            return { ...summary, trackCount: playlist.trackCount };
          }),
        );
      } catch (error) {
        throw error instanceof Error
          ? error
          : new Error('Failed to fetch QQ Music private playlists');
      }
    });
  }

  async getPlaylistDetail(sessionId: string, sourceId: string): Promise<QQPrivatePlaylist> {
    const { playlist } = await this.fetchPlaylist(sessionId, sourceId);
    return playlist;
  }

  async getPlaylistTracks(sessionId: string, sourceId: string): Promise<QQPrivatePlaylistTracks> {
    const { detail, playlist } = await this.fetchPlaylist(sessionId, sourceId);
    const tracks = requiredArray(detail.songlist, 'songlist');
    const failedTrackIds: string[] = [];
    const normalizedTracks = tracks.flatMap((track) => {
      const normalized = normalizeTrack(asRecord(track));
      if (normalized) return [normalized];
      const candidateId = optionalString(asRecord(track)?.mid);
      if (candidateId) failedTrackIds.push(candidateId);
      return [];
    });
    return { playlist, tracks: normalizedTracks, failedTrackIds };
  }

  private async fetchPlaylist(sessionId: string, sourceId: string) {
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
      const payload = result.body.response;
      logPlaylistUpstreamResponse(payload);
      if (!isRecord(payload)) {
        throw new Error('QQ Music playlist upstream returned a non-object response');
      }
      const code = numberValue(payload.code);
      const subcode = numberValue(payload.subcode);
      if (code !== 0 || (subcode !== undefined && subcode !== 0)) {
        throw new Error(
          `QQ Music playlist upstream rejected the request (code=${code ?? 'missing'}, subcode=${subcode ?? 'missing'})`,
        );
      }
      const detail = extractPlaylistDetail(payload);
      if (!detail) throw new Error('QQ Music playlist was not found');
      return { detail, playlist: normalizePlaylist(detail, ownerId, sourceId) };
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
  const list = asRecord(data?.mydiss)?.list;
  if (!Array.isArray(list))
    throw new Error('QQ Music user playlist response is missing data.mydiss.list');
  return list.filter(isRecord);
}

function extractPlaylistDetail(payload: UnknownRecord): UnknownRecord | null {
  const cdlist = payload.cdlist;
  if (Array.isArray(cdlist) && isRecord(cdlist[0])) return cdlist[0];
  return null;
}

function normalizePlaylistSummary(item: UnknownRecord, ownerId: string): QQPrivatePlaylist {
  const sourceId = optionalString(item.dissid);
  const name = optionalString(item.title);
  if (!sourceId || !name) {
    throw new Error('QQ Music playlist summary is missing dissid or title');
  }
  return {
    id: `qq:${sourceId}`,
    source: 'qq',
    sourceId,
    ownerId,
    name,
    ...(optionalString(item.picurl) ? { coverUrl: optionalString(item.picurl) } : {}),
    trackIds: [],
    trackCount: 0,
  };
}

function normalizePlaylist(
  item: UnknownRecord,
  fallbackOwnerId: string,
  fallbackSourceId = '',
): QQPrivatePlaylist {
  const sourceId = optionalString(item.disstid);
  const name = optionalString(item.dissname);
  if (!sourceId || !name) {
    throw new Error('QQ Music playlist response is missing disstid or dissname');
  }
  if (fallbackSourceId && sourceId !== fallbackSourceId) {
    throw new Error(
      `QQ Music playlist id mismatch (requested=${fallbackSourceId}, received=${sourceId})`,
    );
  }
  // The profile endpoint returns playlist summaries without songlist; the
  // detail endpoint is responsible for providing this exact field.
  const tracks = arrayValue(item.songlist);
  const trackIds = tracks
    .map((track) => {
      const record = asRecord(track);
      const sourceTrackId = optionalString(record?.mid);
      return sourceTrackId ? `qq:${sourceTrackId}` : '';
    })
    .filter(Boolean);

  return {
    id: `qq:${sourceId}`,
    source: 'qq',
    sourceId,
    ownerId: fallbackOwnerId,
    name,
    ...(optionalString(item.logo) ? { coverUrl: optionalString(item.logo) } : {}),
    ...(optionalString(item.desc) ? { description: optionalString(item.desc) } : {}),
    trackIds,
    trackCount: trackIds.length,
  };
}

function normalizeTrack(item: UnknownRecord | undefined): QQPrivatePlaylistTrack | null {
  if (!item) return null;
  const sourceId = optionalString(item.mid);
  const title = optionalString(item.name);
  if (!sourceId || !title) return null;
  if (!Array.isArray(item.singer)) return null;
  const singers = item.singer
    .map((singer) => optionalString(asRecord(singer)?.name))
    .filter((name): name is string => Boolean(name));
  const album = asRecord(item.album);
  const duration = numberValue(item.interval);
  return {
    id: `qq:${sourceId}`,
    source: 'qq',
    sourceId,
    title,
    artist: singers.join(' / ') || '未知艺术家',
    artists: singers,
    ...(optionalString(album?.name) ? { album: optionalString(album?.name) } : {}),
    ...(optionalString(album?.mid) ? { albumId: optionalString(album?.mid) } : {}),
    ...(duration !== undefined ? { duration } : {}),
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

function requiredArray(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`QQ Music playlist response is missing ${field}`);
  return value;
}

function optionalString(value: unknown): string | undefined {
  const result = (
    typeof value === 'string' || typeof value === 'number' ? String(value) : ''
  ).trim();
  return result || undefined;
}

function numberValue(value: unknown): number | undefined {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function logPlaylistUpstreamResponse(payload: unknown): void {
  if (!QQ_PLAYLIST_DEBUG_ENABLED) return;

  const record = asRecord(payload);
  const detail = Array.isArray(record?.cdlist) ? asRecord(record.cdlist[0]) : undefined;
  const songs = Array.isArray(detail?.songlist) ? detail.songlist : undefined;
  const song = songs ? asRecord(songs[0]) : undefined;
  const album = asRecord(song?.album);

  // Deliberately logs only response shape and public music metadata; never
  // session IDs, cookies, authorization headers, or other login credentials.
  console.info('[QQ PLAYLIST DEBUG] upstream runtime response', {
    responseType: payload === null ? 'null' : Array.isArray(payload) ? 'array' : typeof payload,
    topLevelFields: record ? Object.keys(record) : [],
    code: record?.code,
    subcode: record?.subcode,
    message: record?.message,
    playlistField: detail ? 'cdlist[0]' : undefined,
    playlistFields: detail ? Object.keys(detail) : [],
    songListField: songs ? 'cdlist[0].songlist' : undefined,
    songCount: songs?.length,
    songFields: song ? Object.keys(song) : [],
    song: song
      ? {
          id: song.mid,
          title: song.name,
          artist: Array.isArray(song.singer)
            ? song.singer.map((singer) => asRecord(singer)?.name)
            : undefined,
          album: album?.name,
          albumId: album?.mid,
          duration: song.interval,
          cover: undefined,
        }
      : undefined,
  });
}

function logUserPlaylistsUpstreamResponse(payload: unknown): void {
  if (!QQ_PLAYLIST_DEBUG_ENABLED) return;

  const record = asRecord(payload);
  const data = asRecord(record?.data);
  const mydiss = asRecord(data?.mydiss);
  const candidates = {
    mydissList: arrayValue(mydiss?.list),
    mymusic: arrayValue(data?.mymusic),
  };
  console.info('[QQ PLAYLIST DEBUG] user playlists upstream response', {
    responseType: payload === null ? 'null' : Array.isArray(payload) ? 'array' : typeof payload,
    topLevelFields: record ? Object.keys(record) : [],
    dataFields: data ? Object.keys(data) : [],
    mydissFields: mydiss ? Object.keys(mydiss) : [],
    candidateArrayShapes: Object.fromEntries(
      Object.entries(candidates).map(([key, value]) => [
        key,
        { length: value.length, firstItemFields: Object.keys(asRecord(value[0]) || {}) },
      ]),
    ),
  });
  console.info(
    '[QQ PLAYLIST DEBUG] user playlist candidate first-item fields',
    JSON.stringify(
      Object.fromEntries(
        Object.entries(candidates).map(([key, value]) => [
          key,
          Object.keys(asRecord(value[0]) || {}),
        ]),
      ),
    ),
  );
}

export const qqPlaylistService = new QQPlaylistService();
