jest.mock('../src/util/request', () => ({
  __esModule: true,
  default: jest.fn(),
}));

import { QQLoginProtocolService } from '../src/services/qqLogin/QQLoginProtocolService';
import request from '../src/util/request';

const mockedRequest = request as jest.MockedFunction<typeof request>;

describe('QQLoginProtocolService', () => {
  const service = new QQLoginProtocolService();

  beforeEach(() => {
    mockedRequest.mockReset();
  });

  it('creates a QR image and keeps qrsig internal', async () => {
    mockedRequest.mockResolvedValueOnce({
      data: Buffer.from('fixture-image'),
      headers: { 'set-cookie': ['qrsig=fixture-signature; Path=/; HttpOnly'] },
    } as any);

    const result = await service.createQRCode();

    expect(result.qrCode).toBe(
      `data:image/png;base64,${Buffer.from('fixture-image').toString('base64')}`,
    );
    expect(result.qrState).toEqual({
      qrsig: 'fixture-signature',
      ptqrtoken: expect.any(Number),
    });
    expect(mockedRequest).toHaveBeenCalledWith(
      expect.stringContaining('ptqrshow'),
      'get',
      expect.objectContaining({ responseType: 'arraybuffer' }),
      'u',
      { credentials: 'omit', sensitive: true },
    );
  });

  it.each([
    ["ptuiCB('66','0','','0','waiting','')", 'waiting'],
    ["ptuiCB('67','0','','0','scanned','')", 'scanned'],
    ["ptuiCB('65','0','','0','expired','')", 'expired'],
    ["ptuiCB('9','0','','0','failed','')", 'failed'],
  ])('maps QQ callback %s to %s', async (callback, expected) => {
    mockedRequest.mockResolvedValueOnce({
      data: callback,
      headers: {},
    } as any);

    await expect(service.checkQRCode({ qrsig: 'fixture', ptqrtoken: 123 })).resolves.toEqual(
      expect.objectContaining({ status: expected }),
    );
  });

  it('follows the QQ login redirect chain while retaining its session cookies', async () => {
    mockedRequest
      .mockResolvedValueOnce({
        data: "ptuiCB('0','0','https://login.example.test/check_sig','0','ok','')",
        headers: {},
      } as any)
      .mockResolvedValueOnce({
        data: '',
        headers: {
          'set-cookie': [
            'p_skey=session-key; Path=/; Domain=web2.qq.com',
            'uin=o123456; Path=/; Domain=qq.com',
            'p_skey=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; Domain=qq.com',
          ],
          location: 'https://graph.qq.com/oauth2.0/login_jump',
        },
      } as any)
      .mockResolvedValueOnce({ data: '', headers: {} } as any)
      .mockResolvedValueOnce({
        data: '',
        headers: { location: 'https://y.qq.com/portal/wx_redirect.html?code=authorization-code' },
      } as any)
      .mockResolvedValueOnce({ data: '', headers: {} } as any);

    await expect(service.checkQRCode({ qrsig: 'fixture', ptqrtoken: 123 })).resolves.toEqual({
      status: 'confirmed',
      credentials: expect.objectContaining({ qqUin: '123456' }),
    });

    expect(mockedRequest.mock.calls[2][2]).toEqual(
      expect.objectContaining({
        headers: expect.objectContaining({ Cookie: 'p_skey=session-key; uin=o123456' }),
      }),
    );
  });
});
