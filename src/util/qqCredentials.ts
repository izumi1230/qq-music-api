import { AsyncLocalStorage } from 'node:async_hooks';
import { configManager } from '../config';
import type { QQSessionCredentials } from '../services/qqLogin/types';

export interface OutboundQQCredentials extends QQSessionCredentials {
  source: 'session' | 'config';
}

const credentialContext = new AsyncLocalStorage<OutboundQQCredentials>();

export function runWithQQCredentials<T>(credentials: QQSessionCredentials, callback: () => T): T {
  return credentialContext.run({ ...credentials, source: 'session' }, callback);
}

export function getOutboundQQCredentials(): OutboundQQCredentials {
  const sessionCredentials = credentialContext.getStore();
  if (sessionCredentials) return sessionCredentials;

  const user = configManager.getConfig().user;
  return {
    cookie: user.cookie?.trim() || '',
    qqUin: normalizeQQUin(user.uin || user.loginUin || ''),
    source: 'config',
  };
}

export function getOutboundCookie(): string {
  return getOutboundQQCredentials().cookie;
}

export function getOutboundQQUin(): string {
  return getOutboundQQCredentials().qqUin;
}

export function normalizeQQUin(value: string): string {
  return value.trim().replace(/^o(?=\d+$)/i, '');
}
