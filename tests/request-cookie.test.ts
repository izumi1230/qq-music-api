jest.mock('axios', () => {
  const axios: any = jest.fn();
  axios.defaults = {
    withCredentials: false,
    timeout: 0,
    headers: { post: {} },
    responseType: 'json',
  };

  return {
    __esModule: true,
    default: axios,
  };
});

import axios from 'axios';
import { defaultConfig } from '../src/config/default';
import { ConfigManager } from '../src/config/manager';
import { logger } from '../src/util/logger';
import { runWithQQCredentials } from '../src/util/qqCredentials';
import request from '../src/util/request';

const mockedAxios = axios as unknown as jest.Mock;

describe('outbound QQ Music Cookie', () => {
  const manager = ConfigManager.getInstance();
  const originalCookie = process.env.QQ_MUSIC_COOKIE;
  const originalLoginUin = process.env.QQ_MUSIC_LOGIN_UIN;

  beforeEach(() => {
    process.env.QQ_MUSIC_COOKIE = 'uin=123456; p_skey=secret-value';
    delete process.env.QQ_MUSIC_LOGIN_UIN;
    (manager as any).isLoaded = false;
    (manager as any).config = defaultConfig;
    mockedAxios.mockReset();
    mockedAxios.mockResolvedValue({ status: 200, data: {} });
  });

  afterAll(() => {
    if (originalCookie === undefined) {
      delete process.env.QQ_MUSIC_COOKIE;
    } else {
      process.env.QQ_MUSIC_COOKIE = originalCookie;
    }
    if (originalLoginUin === undefined) {
      delete process.env.QQ_MUSIC_LOGIN_UIN;
    } else {
      process.env.QQ_MUSIC_LOGIN_UIN = originalLoginUin;
    }
  });

  it('adds the server-side Cookie to Axios headers without logging it', async () => {
    const debug = jest.spyOn(logger, 'debug').mockImplementation();

    await request('/test', 'get', { params: { q: 'test' } });

    expect(mockedAxios).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: expect.objectContaining({
          Cookie: 'uin=123456; p_skey=secret-value',
        }),
      }),
    );
    expect(JSON.stringify(debug.mock.calls)).not.toContain('secret-value');
    debug.mockRestore();
  });

  it('prefers a QR login session Cookie without changing the configured Cookie', async () => {
    await runWithQQCredentials(
      {
        qqUin: '987654',
        cookie: 'uin=o987654; qm_keyst=session-secret',
      },
      () => request('/test', 'get'),
    );

    expect(mockedAxios).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: expect.objectContaining({
          Cookie: 'uin=o987654; qm_keyst=session-secret',
        }),
      }),
    );

    mockedAxios.mockClear();
    await request('/test', 'get');
    expect(mockedAxios).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: expect.objectContaining({
          Cookie: 'uin=123456; p_skey=secret-value',
        }),
      }),
    );
  });
});
