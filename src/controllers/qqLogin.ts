import type { Context } from 'koa';
import { readQQSessionId } from '../middlewares/qqSessionCredentials';
import { qqAccountService } from '../services/qqLogin/QQAccountService';
import { QQLoginSessionError, qqLoginService } from '../services/qqLogin/QQLoginService';

export async function createQQLoginQr(ctx: Context): Promise<void> {
  try {
    ctx.body = await qqLoginService.createQRCode();
  } catch {
    ctx.status = 502;
    ctx.body = { status: 'failed', message: 'Failed to create QQ login QR code' };
  }
}

export async function checkQQLoginQr(ctx: Context): Promise<void> {
  try {
    const sessionId = readQQSessionId(ctx);
    const session = await qqLoginService.checkQRCode(sessionId);
    const failureCode =
      session.status === 'failed' ? await qqLoginService.getFailureCode(sessionId) : undefined;
    ctx.body = {
      status: session.status,
      ...(session.profile ? { profile: session.profile } : {}),
      ...(failureCode ? { failureCode } : {}),
      expiresAt: session.expiresAt,
    };
  } catch (error) {
    writeLoginError(ctx, error);
  }
}

export async function logoutQQ(ctx: Context): Promise<void> {
  try {
    await qqLoginService.logout(readQQSessionId(ctx));
    ctx.body = { status: 'logged_out' };
  } catch (error) {
    writeLoginError(ctx, error);
  }
}

export async function getQQAccount(ctx: Context): Promise<void> {
  const sessionId = readQQSessionId(ctx);
  try {
    await qqLoginService.requireSession(sessionId);
    const profile = await qqAccountService.getAccount(sessionId);
    if (!profile) throw new QQLoginSessionError('QQ login session is not confirmed');
    ctx.body = { provider: 'qq', status: 'confirmed', profile };
  } catch (error) {
    writeLoginError(ctx, error);
  }
}

function writeLoginError(ctx: Context, error: unknown): void {
  ctx.status = error instanceof QQLoginSessionError ? error.statusCode : 500;
  ctx.body = {
    error: error instanceof QQLoginSessionError ? error.message : 'QQ login operation failed',
  };
}
