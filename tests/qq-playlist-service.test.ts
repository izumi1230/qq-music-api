jest.mock('../src/util/request', () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock('../src/services/songLists/songListDetail', () => ({
  __esModule: true,
  default: jest.fn(),
}));

import { QQLoginSessionStore } from '../src/services/qqLogin/QQLoginSessionStore';
import { QQPlaylistService } from '../src/services/qqPlaylist/QQPlaylistService';
import songListDetail from '../src/services/songLists/songListDetail';
import request from '../src/util/request';

const mockedRequest = request as jest.MockedFunction<typeof request>;
const mockedSongListDetail = songListDetail as jest.MockedFunction<typeof songListDetail>;

describe('QQPlaylistService', () => {
  let store: QQLoginSessionStore;
  let service: QQPlaylistService;
  let sessionId: string;

  beforeEach(async () => {
    store = new QQLoginSessionStore();
    const pending = await store.create({ qrsig: 'fixture', ptqrtoken: 42 });
    await store.confirm(
      pending.sessionId,
      { qqUin: '123456', cookie: 'uin=o123456; qm_keyst=fixture-secret' },
      { userId: '123456', nickname: 'QQ User' },
    );
    sessionId = pending.sessionId;
    service = new QQPlaylistService(store);
    mockedRequest.mockReset();
    mockedSongListDetail.mockReset();
  });

  afterEach(async () => store.clear());

  it('normalizes private QQ playlists with provider-qualified identities', async () => {
    mockedRequest.mockResolvedValueOnce({
      data: {
        data: {
          mydiss: {
            list: [
              {
                dissid: '789',
                dissname: 'My Playlist',
                logo: 'https://example.test/cover.jpg',
                creator: { uin: '123456' },
              },
            ],
          },
        },
      },
    } as any);

    await expect(service.getUserPlaylists(sessionId)).resolves.toEqual([
      {
        id: 'qq:789',
        source: 'qq',
        sourceId: '789',
        ownerId: '123456',
        name: 'My Playlist',
        coverUrl: 'https://example.test/cover.jpg',
        trackIds: [],
      },
    ]);
  });

  it('normalizes private playlist detail and QQ track identities', async () => {
    mockedSongListDetail.mockResolvedValueOnce({
      status: 200,
      body: {
        response: {
          cdlist: [
            {
              disstid: '789',
              dissname: 'My Playlist',
              desc: 'Description',
              songlist: [{ songmid: 'song-a' }, { mid: 'song-b' }],
            },
          ],
        },
      },
    });

    await expect(service.getPlaylistDetail(sessionId, '789')).resolves.toEqual(
      expect.objectContaining({
        id: 'qq:789',
        source: 'qq',
        sourceId: '789',
        ownerId: '123456',
        trackIds: ['qq:song-a', 'qq:song-b'],
      }),
    );
  });

  it('rejects an invalid session before calling QQ Music', async () => {
    await expect(service.getUserPlaylists('invalid')).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(mockedRequest).not.toHaveBeenCalled();
  });
});
