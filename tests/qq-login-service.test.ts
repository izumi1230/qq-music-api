import type { QQAccountService } from '../src/services/qqLogin/QQAccountService';
import type { QQLoginProtocolService } from '../src/services/qqLogin/QQLoginProtocolService';
import { QQLoginService, QQLoginSessionError } from '../src/services/qqLogin/QQLoginService';
import { QQLoginSessionStore } from '../src/services/qqLogin/QQLoginSessionStore';

describe('QQLoginService', () => {
  let now = 1_000;
  let store: QQLoginSessionStore;
  let protocol: {
    createQRCode: jest.Mock;
    checkQRCode: jest.Mock;
  };
  let accounts: { resolveProfile: jest.Mock };
  let service: QQLoginService;

  beforeEach(() => {
    now = 1_000;
    store = new QQLoginSessionStore(() => now, 100, 1_000);
    protocol = {
      createQRCode: jest.fn().mockResolvedValue({
        qrCode: 'data:image/png;base64,fixture',
        qrState: { qrsig: 'fixture-qrsig', ptqrtoken: 42 },
      }),
      checkQRCode: jest.fn(),
    };
    accounts = {
      resolveProfile: jest.fn().mockResolvedValue({
        userId: '123456',
        nickname: 'QQ User',
      }),
    };
    service = new QQLoginService(
      protocol as unknown as QQLoginProtocolService,
      store,
      accounts as unknown as QQAccountService,
    );
  });

  it('creates a QR login session without returning QR credentials', async () => {
    const result = await service.createQRCode();

    expect(result).toEqual(
      expect.objectContaining({
        qrCode: 'data:image/png;base64,fixture',
        status: 'waiting',
        expiresAt: 1_100,
      }),
    );
    expect(result.sessionId).toHaveLength(43);
    expect(JSON.stringify(result)).not.toContain('fixture-qrsig');
  });

  it.each(['waiting', 'scanned'] as const)('polls %s status', async (status) => {
    const created = await service.createQRCode();
    protocol.checkQRCode.mockResolvedValue({ status });

    await expect(service.checkQRCode(created.sessionId)).resolves.toEqual(
      expect.objectContaining({ status }),
    );
  });

  it('confirms login, resolves profile, and keeps credentials server-side', async () => {
    const created = await service.createQRCode();
    protocol.checkQRCode.mockResolvedValue({
      status: 'confirmed',
      credentials: {
        qqUin: '123456',
        cookie: 'uin=o123456; qm_keyst=fixture-secret',
      },
    });

    const result = await service.checkQRCode(created.sessionId);

    expect(result).toEqual(
      expect.objectContaining({
        status: 'confirmed',
        qqUin: '123456',
        profile: { userId: '123456', nickname: 'QQ User' },
      }),
    );
    expect(JSON.stringify(result)).not.toContain('fixture-secret');
    expect(JSON.stringify(result)).not.toContain('qm_keyst');
  });

  it('records upstream login failure without leaking its error', async () => {
    const created = await service.createQRCode();
    protocol.checkQRCode.mockRejectedValue(new Error('cookie=secret; qm_keyst=also-secret'));

    const result = await service.checkQRCode(created.sessionId);

    expect(result.status).toBe('failed');
    await expect(service.getFailureCode(created.sessionId)).resolves.toBe('login_exchange_failed');
    expect(JSON.stringify(result)).not.toContain('secret');
  });

  it('returns expired without polling upstream', async () => {
    const created = await service.createQRCode();
    now = 1_101;

    await expect(service.checkQRCode(created.sessionId)).resolves.toEqual(
      expect.objectContaining({ status: 'expired' }),
    );
    expect(protocol.checkQRCode).not.toHaveBeenCalled();
  });

  it('rejects invalid sessions with 401 semantics', async () => {
    await expect(service.checkQRCode('invalid')).rejects.toEqual(
      expect.objectContaining<Partial<QQLoginSessionError>>({ statusCode: 401 }),
    );
  });
});
