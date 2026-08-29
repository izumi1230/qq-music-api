const mockUCommon = jest.fn();

jest.mock('../src/services', () => ({
  __esModule: true,
  default: {
    UCommon: (...args: unknown[]) => mockUCommon(...args),
  },
}));

import request from 'supertest';
import app from '../src/app';
import { qqLoginSessionStore } from '../src/services/qqLogin/QQLoginSessionStore';

describe('QQ session playback credentials', () => {
  beforeEach(async () => {
    await qqLoginSessionStore.clear();
    mockUCommon.mockReset();
    mockUCommon.mockResolvedValue({
      data: {
        req_0: {
          data: {
            sip: ['https://stream.example.test/'],
            midurlinfo: [{ songmid: 'song-mid', purl: 'audio.mp3' }],
          },
        },
      },
    });
  });

  afterAll(async () => qqLoginSessionStore.clear());

  it('uses the session UIN for playback without replacing the default configuration', async () => {
    const pending = await qqLoginSessionStore.create({ qrsig: 'fixture', ptqrtoken: 42 });
    await qqLoginSessionStore.confirm(
      pending.sessionId,
      { qqUin: '987654', cookie: 'uin=o987654; qm_keyst=fixture-secret' },
      { userId: '987654' },
    );

    const response = await request(app.callback()).get(
      `/getMusicPlay?songmid=song-mid&sessionId=${pending.sessionId}`,
    );

    expect(response.status).toBe(200);
    expect(response.body.data.playUrl['song-mid'].url).toBe(
      'https://stream.example.test/audio.mp3',
    );
    const payload = JSON.parse(mockUCommon.mock.calls[0][0].params.data);
    expect(payload.req_0.param.uin).toBe('987654');
    expect(payload.loginUin).toBe('987654');
    expect(response.text).not.toContain('fixture-secret');
  });
});
