import type { Context, Next } from 'koa';
import {
  type QQLoginSessionStore,
  qqLoginSessionStore,
} from '../services/qqLogin/QQLoginSessionStore';
import { runWithQQCredentials } from '../util/qqCredentials';

export function readQQSessionId(ctx: Context): string {
  const headerValue = ctx.get('x-qq-session-id');
  const queryValue = ctx.query.sessionId;
  const bodyValue = (ctx.request as { body?: { sessionId?: unknown } }).body?.sessionId;
  const value =
    headerValue || (Array.isArray(queryValue) ? queryValue[0] : queryValue) || bodyValue;
  return typeof value === 'string' ? value.trim() : '';
}

export function createQQSessionCredentialsMiddleware(
  store: QQLoginSessionStore = qqLoginSessionStore,
) {
  return async (ctx: Context, next: Next) => {
    const sessionId = readQQSessionId(ctx);
    const credentials = sessionId ? await store.getCredentials(sessionId) : null;
    if (!credentials) {
      await next();
      return;
    }
    await runWithQQCredentials(credentials, next);
  };
}

export default createQQSessionCredentialsMiddleware();
