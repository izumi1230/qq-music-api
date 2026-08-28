import path from 'node:path';
import dotenv from 'dotenv';
import { userInfo } from '../src/config';
import { defaultConfig } from '../src/config/default';
import { ConfigManager } from '../src/config/manager';

describe('ConfigManager', () => {
  let manager: ConfigManager;
  const originalCookie = process.env.QQ_MUSIC_COOKIE;
  const originalLoginUin = process.env.QQ_MUSIC_LOGIN_UIN;

  beforeEach(() => {
    delete process.env.QQ_MUSIC_COOKIE;
    delete process.env.QQ_MUSIC_LOGIN_UIN;
    manager = ConfigManager.getInstance();
    (manager as any).isLoaded = false;
    (manager as any).config = defaultConfig;
    (manager as any).version = 1;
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

  it('should load default configuration successfully', () => {
    manager.loadConfig();
    const config = manager.getConfig();
    expect(config).toBeDefined();
    expect(config.server.port).toBe(defaultConfig.server?.port);
    expect(config.request.timeout).toBe(10000);
    expect(config.user).toMatchObject({
      cookie: '',
      loginUin: '',
      uin: '',
      cookieList: [],
      cookieObject: {},
    });
  });

  it('should load and parse QQ Music Cookie from the runtime environment', () => {
    process.env.QQ_MUSIC_COOKIE = 'uin=123456; p_skey=value=with-equals';
    manager.loadConfig();

    expect(manager.getConfig().user).toEqual({
      cookie: 'uin=123456; p_skey=value=with-equals',
      loginUin: '',
      uin: '123456',
      cookieList: ['uin=123456', 'p_skey=value=with-equals'],
      cookieObject: {
        uin: '123456',
        p_skey: 'value=with-equals',
      },
    });
    expect(userInfo.cookie).toBe('uin=123456; p_skey=value=with-equals');
  });

  it('should load QQ Music credentials from a dotenv file before ConfigManager reads them', () => {
    const result = dotenv.config({
      path: path.join(__dirname, 'fixtures', 'qq-music.env.fixture'),
      override: true,
      quiet: true,
    });

    expect(result.error).toBeUndefined();
    manager.loadConfig();

    expect(manager.getConfig().user).toMatchObject({
      cookie: 'uin=246810; p_skey=fixture-value',
      loginUin: '135791',
      uin: '135791',
      cookieObject: {
        uin: '246810',
        p_skey: 'fixture-value',
      },
    });
  });

  it('should let QQ_MUSIC_LOGIN_UIN override the UIN parsed from Cookie', () => {
    process.env.QQ_MUSIC_COOKIE = 'uin=123456; p_skey=value';
    process.env.QQ_MUSIC_LOGIN_UIN = '654321';
    manager.loadConfig();

    expect(manager.getConfig().user).toMatchObject({
      loginUin: '654321',
      uin: '654321',
    });
  });

  it('should freeze the returned configuration object', () => {
    manager.loadConfig();
    const config = manager.getConfig();
    expect(Object.isFrozen(config)).toBe(true);
    expect(() => {
      (config as any).server = {};
    }).toThrow();
  });

  it('should update config and trigger audit log', () => {
    manager.loadConfig();
    const initialVersion = (manager as any).version;
    manager.updateConfig(
      {
        server: {
          ...manager.getConfig().server,
          port: 9090,
        },
      },
      'test-source',
    );

    const newConfig = manager.getConfig();
    expect(newConfig.server.port).toBe(9090);
    expect((manager as any).version).toBe(initialVersion + 1);
  });

  it('should mask sensitive data in getSafeConfig', () => {
    manager.loadConfig({
      user: {
        loginUin: '123456',
        cookie: 'uin=123456; p_skey=secret_cookie_value',
        uin: '123456',
        cookieList: ['uin=123456', 'p_skey=secret_cookie_value'],
        cookieObject: { uin: '123456', p_skey: 'secret_cookie_value' },
      },
    } as any);

    const safeConfig = manager.getSafeConfig();
    const user = safeConfig.user as {
      cookie?: string;
      cookieList?: string[];
      cookieObject?: Record<string, string>;
      loginUin?: string;
    };
    expect(user.cookie).toBe('*** MASKED ***');
    expect(user.cookieList).toContain('*** MASKED ***');
    expect(user.cookieObject).toHaveProperty('***', 'MASKED');
    expect(user.loginUin).toBe('123456'); // Non-sensitive fields should remain intact
    expect(JSON.stringify(safeConfig)).not.toContain('secret_cookie_value');
    expect(JSON.stringify(safeConfig)).not.toContain('"p_skey":"secret_cookie_value"');
  });
});
