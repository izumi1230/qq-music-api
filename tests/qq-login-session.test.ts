import {
  InMemoryQQLoginSessionBackend,
  QQLoginSessionStore,
} from '../src/services/qqLogin/QQLoginSessionStore';
import { summarizeValue } from '../src/util/observability';

describe('QQLoginSessionStore', () => {
  let now = 1_000;
  let store: QQLoginSessionStore;

  beforeEach(() => {
    now = 1_000;
    store = new QQLoginSessionStore(() => now, 100, 1_000);
  });

  it('creates an unpredictable opaque session without exposing QR secrets', async () => {
    const first = await store.create({ qrsig: 'qr-secret', ptqrtoken: 123 });
    const second = await store.create({ qrsig: 'other-secret', ptqrtoken: 456 });

    expect(first.sessionId).not.toBe(second.sessionId);
    expect(first.sessionId).toHaveLength(43);
    expect(first).toEqual(
      expect.objectContaining({
        provider: 'qq',
        status: 'waiting',
        createdAt: 1_000,
        expiresAt: 1_100,
      }),
    );
    expect(JSON.stringify(first)).not.toContain('qr-secret');
    expect(JSON.stringify(first)).not.toContain('ptqrtoken');
  });

  it('stores credentials only in the private record and extends a confirmed session', async () => {
    const pending = await store.create({ qrsig: 'qr-secret', ptqrtoken: 123 });
    await store.confirm(
      pending.sessionId,
      { qqUin: '123456', cookie: 'uin=o123456; qm_keyst=secret' },
      { userId: '123456', nickname: 'Tester' },
    );

    const publicSession = await store.getPublic(pending.sessionId);
    expect(publicSession).toEqual(
      expect.objectContaining({
        status: 'confirmed',
        qqUin: '123456',
        expiresAt: 2_000,
      }),
    );
    expect(JSON.stringify(publicSession)).not.toContain('qm_keyst');
    expect((await store.getCredentials(pending.sessionId))?.cookie).toContain('qm_keyst=secret');
  });

  it('expires and wipes sensitive credentials', async () => {
    const pending = await store.create({ qrsig: 'qr-secret', ptqrtoken: 123 });
    now = 1_101;

    expect((await store.getPublic(pending.sessionId))?.status).toBe('expired');
    expect(await store.getCredentials(pending.sessionId)).toBeNull();
  });

  it('deletes all sensitive state on logout', async () => {
    const pending = await store.create({ qrsig: 'qr-secret', ptqrtoken: 123 });
    await store.confirm(
      pending.sessionId,
      { qqUin: '123456', cookie: 'uin=o123456; qm_keyst=secret' },
      { userId: '123456' },
    );

    expect(await store.delete(pending.sessionId)).toBe(true);
    expect(await store.get(pending.sessionId)).toBeNull();
  });

  it('shares create and update state across store instances', async () => {
    const backend = new InMemoryQQLoginSessionBackend();
    const firstStore = new QQLoginSessionStore(() => now, 100, 1_000, backend);
    const secondStore = new QQLoginSessionStore(() => now, 100, 1_000, backend);
    const pending = await firstStore.create({ qrsig: 'qr-secret', ptqrtoken: 123 });

    expect(await secondStore.getPublic(pending.sessionId)).toEqual(
      expect.objectContaining({ status: 'waiting' }),
    );
    await secondStore.updateStatus(pending.sessionId, 'scanned');

    expect(await firstStore.getPublic(pending.sessionId)).toEqual(
      expect.objectContaining({ status: 'scanned' }),
    );
  });

  it('redacts login material from structured logs', () => {
    const summary = summarizeValue({
      sessionId: 'session-secret',
      qrCode: 'data:image/png;base64,qr-secret',
      cookie: 'uin=o123456; qm_keyst=cookie-secret',
      profile: { userId: '123456' },
    });

    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain('session-secret');
    expect(serialized).not.toContain('qr-secret');
    expect(serialized).not.toContain('cookie-secret');
  });
});
