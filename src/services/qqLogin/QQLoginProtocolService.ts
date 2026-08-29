import type { AxiosResponse } from 'axios';
import { logger } from '../../util/logger';
import { normalizeQQUin } from '../../util/qqCredentials';
import request from '../../util/request';
import type { QQLoginQrState, QQLoginStatus, QQSessionCredentials } from './types';

const QQ_CONNECT_APP_ID = '100497308';
const QQ_LOGIN_APP_ID = '716027609';
const QQ_LOGIN_DAID = '383';

export interface QQLoginQrResult {
  qrCode: string;
  qrState: QQLoginQrState;
}

export type QQLoginPollResult =
  | { status: Exclude<QQLoginStatus, 'confirmed'>; message?: string }
  | { status: 'confirmed'; credentials: QQSessionCredentials };

export class QQLoginProtocolService {
  async createQRCode(): Promise<QQLoginQrResult> {
    const url =
      `https://ssl.ptlogin2.qq.com/ptqrshow?appid=${QQ_LOGIN_APP_ID}` +
      `&e=2&l=M&s=3&d=72&v=4&t=${Math.random()}` +
      `&daid=${QQ_LOGIN_DAID}&pt_3rd_aid=${QQ_CONNECT_APP_ID}` +
      '&u1=https%3A%2F%2Fgraph.qq.com%2Foauth2.0%2Flogin_jump';
    const response = await this.sensitiveRequest<ArrayBuffer>(url, 'get', {
      responseType: 'arraybuffer',
    });
    const qrsig = readSetCookies(response)
      .map(cookiePair)
      .find((cookie) => cookie.startsWith('qrsig='))
      ?.slice('qrsig='.length);
    if (!qrsig) throw new Error('QQ login QR response did not include qrsig');

    return {
      qrCode: `data:image/png;base64,${Buffer.from(response.data).toString('base64')}`,
      qrState: { qrsig, ptqrtoken: hash33(qrsig) },
    };
  }

  async checkQRCode(qrState: QQLoginQrState): Promise<QQLoginPollResult> {
    const loginUrl =
      'https://ssl.ptlogin2.qq.com/ptqrlogin' +
      '?u1=https%3A%2F%2Fgraph.qq.com%2Foauth2.0%2Flogin_jump' +
      `&ptqrtoken=${qrState.ptqrtoken}&ptredirect=0&h=1&t=1&g=1&from_ui=1` +
      `&ptlang=2052&action=0-0-${Date.now()}&js_ver=23111510&js_type=1` +
      `&pt_uistyle=40&aid=${QQ_LOGIN_APP_ID}&daid=${QQ_LOGIN_DAID}` +
      `&pt_3rd_aid=${QQ_CONNECT_APP_ID}`;
    const response = await this.sensitiveRequest<string>(loginUrl, 'get', {
      responseType: 'text',
      headers: { Cookie: `qrsig=${qrState.qrsig}` },
    });
    const callback = parsePtuiCallback(response.data);
    const code = callback.code || 'other';
    const hasRedirect = Boolean(callback.redirectUrl);
    logger.info(`[QQ QR DEBUG] ptqrlogin result: code=${code} hasRedirect=${hasRedirect}`, {
      httpStatus: response.status,
      code,
      callbackParsed: callback.parsed,
      hasRedirect,
      setCookieNames: readSetCookies(response).map(cookieName).filter(Boolean),
      polledAt: new Date().toISOString(),
    });

    if (callback.code === '66') return { status: 'waiting' };
    if (callback.code === '67') return { status: 'scanned' };
    if (callback.code === '65') return { status: 'expired' };
    if (callback.code !== '0' || !callback.redirectUrl) {
      return { status: 'failed', message: 'QQ login was rejected' };
    }

    const jar = new CookieJar();
    jar.addHeaders(readSetCookies(response));
    const credentials = await this.exchangeLogin(callback.redirectUrl, jar);
    return { status: 'confirmed', credentials };
  }

  private async exchangeLogin(
    checkSignatureUrl: string,
    jar: CookieJar,
  ): Promise<QQSessionCredentials> {
    await this.followLoginRedirects(checkSignatureUrl, jar);
    const pSkey = jar.get('p_skey');
    if (!pSkey) throw new Error('QQ login signature response was incomplete');

    const authorizeData = new URLSearchParams({
      response_type: 'code',
      client_id: QQ_CONNECT_APP_ID,
      redirect_uri: 'https://y.qq.com/portal/wx_redirect.html?login_type=1&surl=https://y.qq.com/',
      scope: 'get_user_info,get_app_friends',
      state: 'state',
      switch: '',
      from_ptlogin: '1',
      src: '1',
      update_auth: '1',
      openapi: '1010_1030',
      g_tk: String(hashGtk(pSkey)),
      auth_time: new Date().toString(),
      ui: randomGuid(),
    });
    const authorizeResponse = await this.sensitiveRequest<string>(
      'https://graph.qq.com/oauth2.0/authorize',
      'post',
      {
        data: authorizeData.toString(),
        responseType: 'text',
        maxRedirects: 0,
        validateStatus: (status) => status >= 200 && status < 400,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Cookie: jar.header(),
        },
      },
    );
    jar.addHeaders(readSetCookies(authorizeResponse));
    const location = String(authorizeResponse.headers.location || '');
    const code = new URL(location).searchParams.get('code');
    if (!code) throw new Error('QQ login authorization response was incomplete');

    const loginPayload = JSON.stringify({
      comm: { g_tk: hashGtk(pSkey), platform: 'yqq', ct: 24, cv: 0 },
      req: {
        module: 'QQConnectLogin.LoginServer',
        method: 'QQLogin',
        param: { code },
      },
    });
    const loginResponse = await this.sensitiveRequest<string>(
      'https://u.y.qq.com/cgi-bin/musicu.fcg',
      'post',
      {
        data: loginPayload,
        responseType: 'text',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Cookie: jar.header(),
        },
      },
    );
    jar.addHeaders(readSetCookies(loginResponse));

    const rawUin = jar.get('uin');
    const qqUin = normalizeQQUin(rawUin || '');
    if (!qqUin) throw new Error('QQ login did not return a user identity');
    return { cookie: jar.header(), qqUin };
  }

  /**
   * QQ's successful QR-login callback redirects through multiple domains.
   * Axios cannot retain this session's private cookie jar across those hops,
   * so follow them explicitly and capture every Set-Cookie header.
   */
  private async followLoginRedirects(initialUrl: string, jar: CookieJar): Promise<void> {
    let nextUrl = initialUrl;
    for (let hop = 0; hop < 5; hop += 1) {
      const response = await this.sensitiveRequest<string>(nextUrl, 'get', {
        responseType: 'text',
        maxRedirects: 0,
        validateStatus: (status) => status >= 200 && status < 400,
        headers: { Cookie: jar.header() },
      });
      jar.addHeaders(readSetCookies(response));

      const location =
        typeof response.headers.location === 'string' ? response.headers.location : '';
      if (!location) return;
      nextUrl = new URL(location, nextUrl).toString();
    }
    throw new Error('QQ login redirect chain exceeded the allowed limit');
  }

  private sensitiveRequest<T>(
    url: string,
    method: string,
    options: Parameters<typeof request>[2],
  ): Promise<AxiosResponse<T>> {
    return request<T>(url, method, options, 'u', {
      credentials: 'omit',
      sensitive: true,
    });
  }
}

class CookieJar {
  private readonly values = new Map<string, string>();

  addHeaders(headers: string[]): void {
    for (const header of headers) {
      const pair = cookiePair(header);
      const separator = pair.indexOf('=');
      if (separator <= 0) continue;
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      if (value) this.values.set(name, value);
      else this.values.delete(name);
    }
  }

  get(name: string): string | undefined {
    return this.values.get(name);
  }

  header(): string {
    return [...this.values].map(([name, value]) => `${name}=${value}`).join('; ');
  }
}

function readSetCookies(response: AxiosResponse<unknown>): string[] {
  const value = response.headers['set-cookie'];
  if (Array.isArray(value)) return value;
  return typeof value === 'string' ? splitCombinedSetCookie(value) : [];
}

function splitCombinedSetCookie(value: string): string[] {
  return value.split(/,(?=\s*[a-zA-Z_][a-zA-Z0-9_]*=)/);
}

function cookiePair(value: string): string {
  return value.split(';', 1)[0].trim();
}

function cookieName(value: string): string {
  const pair = cookiePair(value);
  const separator = pair.indexOf('=');
  return separator > 0 ? pair.slice(0, separator) : '';
}

function hash33(value: string): number {
  let result = 0;
  for (const character of value) result += (result << 5) + character.charCodeAt(0);
  return result & 0x7fffffff;
}

function hashGtk(value: string): number {
  let result = 5381;
  for (const character of value) result += (result << 5) + character.charCodeAt(0);
  return result & 0x7fffffff;
}

function randomGuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'
    .replace(/[xy]/g, (character) => {
      const random = Math.floor(Math.random() * 16);
      const value = character === 'x' ? random : (random & 0x3) | 0x8;
      return value.toString(16);
    })
    .toUpperCase();
}

function parsePtuiCallback(value: string): { code: string; parsed: boolean; redirectUrl?: string } {
  const match = value.match(/ptuiCB\((.*)\)/);
  if (!match) return { code: '', parsed: false };
  const fields = [...match[1].matchAll(/'([^']*)'/g)].map((item) => item[1]);
  return {
    code: fields[0] || '',
    parsed: fields.length > 0,
    ...(fields[2] ? { redirectUrl: fields[2] } : {}),
  };
}

export const qqLoginProtocolService = new QQLoginProtocolService();
