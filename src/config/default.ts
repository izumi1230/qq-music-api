import { AppConfig } from './schema';

export const QQ_MUSIC_COOKIE_ENV = 'QQ_MUSIC_COOKIE';
export const QQ_MUSIC_LOGIN_UIN_ENV = 'QQ_MUSIC_LOGIN_UIN';

export function createUserConfig(cookie = '', loginUin = ''): AppConfig['user'] {
  const cookieList = cookie
    ? cookie
        .split(';')
        .map((item) => item.trim())
        .filter(Boolean)
    : [];
  const cookieObject: Record<string, string> = {};

  for (const item of cookieList) {
    const separatorIndex = item.indexOf('=');
    if (separatorIndex <= 0) {
      continue;
    }
    cookieObject[item.slice(0, separatorIndex)] = item.slice(separatorIndex + 1);
  }

  const parsedUin = cookieObject.uin || '';
  const uin = loginUin || parsedUin;

  return {
    loginUin,
    cookie,
    uin,
    cookieList,
    cookieObject,
  };
}

export function readUserConfigFromRuntime(
  overrides: Partial<AppConfig['user']> = {},
): AppConfig['user'] {
  return createUserConfig(
    overrides.cookie ?? process.env[QQ_MUSIC_COOKIE_ENV] ?? '',
    overrides.loginUin ?? process.env[QQ_MUSIC_LOGIN_UIN_ENV] ?? '',
  );
}

const user = readUserConfigFromRuntime();

export const defaultConfig: Partial<AppConfig> = {
  server: {
    port: parseInt(process.env.PORT || '3200', 10),
    cors: {
      exposeHeaders: ['WWW-Authenticate', 'Server-Authorization'],
      maxAge: 5,
      credentials: false,
      allowMethods: ['GET', 'POST', 'DELETE'],
      allowHeaders: ['Content-Type', 'Authorization', 'Accept'],
    },
  },
  request: {
    timeout: 10000,
    withCredentials: true,
    contentType: 'application/x-www-form-urlencoded;charset=UTF-8;text/plain;',
    responseType: 'json',
    baseURL: {
      y: 'https://y.qq.com',
      c: 'https://c.y.qq.com',
      u: 'https://u.y.qq.com/cgi-bin/musicu.fcg',
      pic: 'https://y.gtimg.cn/music/photo_new/',
    },
    referer: {
      y: 'https://y.qq.com/',
      c: 'https://c.y.qq.com/',
      u: 'https://y.qq.com/portal/player.html',
    },
  },
  api: {
    commonParams: {
      g_tk: 1124214810,
      get loginUin() {
        return user.uin || '0';
      },
      hostUin: 0,
      inCharset: 'utf8',
      outCharset: 'utf-8',
      notice: 0,
      platform: 'yqq.json',
      needNewCode: 0,
    },
    _guid: (Math.round(2147483647 * Math.random()) * new Date().getUTCMilliseconds()) % 1e10,
    options: {
      param: 'jsonpCallback',
      prefix: 'tan',
    },
    optionsPrefix: {
      param: 'jsonpCallback',
      prefix: 'playlistinfoCallback',
    },
  },
  user,
};
