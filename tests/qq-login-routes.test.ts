import request from 'supertest';
import app from '../src/app';
import { qqLoginSessionStore } from '../src/services/qqLogin/QQLoginSessionStore';

const server = app.callback();

describe('QQ login session routes', () => {
  beforeEach(async () => qqLoginSessionStore.clear());
  afterAll(async () => qqLoginSessionStore.clear());

  it.each([
    '/qq/login/check?sessionId=invalid',
    '/qq/account?sessionId=invalid',
    '/qq/playlists?sessionId=invalid',
    '/qq/playlist/123?sessionId=invalid',
    '/qq/playlist/123/tracks?sessionId=invalid',
  ])('returns 401 for an invalid session: %s', async (path) => {
    const response = await request(server).get(path);
    expect(response.status).toBe(401);
    expect(response.text).not.toContain('cookie');
    expect(response.text).not.toContain('qm_keyst');
  });

  it('returns only a public account profile for a confirmed session', async () => {
    const pending = await qqLoginSessionStore.create({
      qrsig: 'fixture-qrsig',
      ptqrtoken: 42,
    });
    await qqLoginSessionStore.confirm(
      pending.sessionId,
      {
        qqUin: '123456',
        cookie: 'uin=o123456; qm_keyst=fixture-secret; psrf_qqunionid=private',
      },
      {
        userId: '123456',
        nickname: 'QQ User',
        avatarUrl: 'https://example.test/avatar.jpg',
      },
    );

    const status = await request(server).get(`/qq/login/check?sessionId=${pending.sessionId}`);
    const account = await request(server).get(`/qq/account?sessionId=${pending.sessionId}`);

    expect(account.status).toBe(200);
    expect(account.body).toEqual({
      provider: 'qq',
      status: 'confirmed',
      profile: {
        userId: '123456',
        nickname: 'QQ User',
        avatarUrl: 'https://example.test/avatar.jpg',
      },
    });
    expect(status.body).toEqual(
      expect.objectContaining({
        status: 'confirmed',
        profile: expect.objectContaining({ userId: '123456' }),
      }),
    );
    for (const response of [account, status]) {
      expect(response.text).not.toContain('fixture-secret');
      expect(response.text).not.toContain('qm_keyst');
      expect(response.text).not.toContain('psrf_');
      expect(response.text).not.toContain('cookie');
    }
  });

  it('logs out and removes the server-side session', async () => {
    const pending = await qqLoginSessionStore.create({
      qrsig: 'fixture-qrsig',
      ptqrtoken: 42,
    });
    await qqLoginSessionStore.confirm(
      pending.sessionId,
      { qqUin: '123456', cookie: 'uin=o123456; qm_keyst=fixture-secret' },
      { userId: '123456' },
    );

    const logout = await request(server).post('/qq/logout').send({ sessionId: pending.sessionId });
    const account = await request(server).get(`/qq/account?sessionId=${pending.sessionId}`);

    expect(logout.status).toBe(200);
    expect(logout.body).toEqual({ status: 'logged_out' });
    expect(account.status).toBe(401);
    expect(await qqLoginSessionStore.get(pending.sessionId)).toBeNull();
  });
});
