import { createHash } from 'node:crypto';
import { logger } from '../../util/logger';
import { type QQAccountService, qqAccountService } from './QQAccountService';
import { type QQLoginProtocolService, qqLoginProtocolService } from './QQLoginProtocolService';
import { type QQLoginSessionStore, qqLoginSessionStore } from './QQLoginSessionStore';
import type { QQLoginSession } from './types';

export class QQLoginSessionError extends Error {
  constructor(
    message: string,
    readonly statusCode = 401,
  ) {
    super(message);
    this.name = 'QQLoginSessionError';
  }
}

export interface CreateQQLoginResult {
  sessionId: string;
  qrCode: string;
  status: 'waiting';
  expiresAt: number;
}

export class QQLoginService {
  constructor(
    private readonly protocol: QQLoginProtocolService = qqLoginProtocolService,
    private readonly store: QQLoginSessionStore = qqLoginSessionStore,
    private readonly accounts: QQAccountService = qqAccountService,
  ) {}

  async createQRCode(): Promise<CreateQQLoginResult> {
    const result = await this.protocol.createQRCode();
    const session = await this.store.create(result.qrState);
    return {
      sessionId: session.sessionId,
      qrCode: result.qrCode,
      status: 'waiting',
      expiresAt: session.expiresAt,
    };
  }

  async checkQRCode(sessionId: string): Promise<QQLoginSession> {
    const session = await this.requireSession(sessionId);
    const sessionRef = hashSessionId(sessionId);
    const polledAt = new Date().toISOString();
    logger.info('[QQ QR DEBUG] polling session:', {
      sessionRef,
      sessionStatus: session.status,
      polledAt,
    });
    if (['confirmed', 'expired', 'failed'].includes(session.status)) {
      return this.requirePublicSession(sessionId);
    }
    if (!session.qrState) {
      await this.store.updateStatus(sessionId, 'failed', 'missing_qr_state');
      return this.requirePublicSession(sessionId);
    }

    try {
      const result = await this.protocol.checkQRCode(session.qrState);
      if (result.status !== 'confirmed') {
        const failureCode = result.status === 'failed' ? 'qq_rejected' : undefined;
        const updated = await this.store.updateStatus(sessionId, result.status, failureCode);
        logger.info('[QQ QR DEBUG] polling session updated:', {
          sessionRef,
          sessionStatus: updated?.status || result.status,
          polledAt,
        });
        return this.requirePublicSession(sessionId);
      }
      const profile = await this.accounts.resolveProfile(result.credentials);
      const confirmed = await this.store.confirm(sessionId, result.credentials, profile);
      if (!confirmed) {
        throw new QQLoginSessionError('QQ login session expired', 401);
      }
      logger.info('[QQ QR DEBUG] polling session updated:', {
        sessionRef,
        sessionStatus: confirmed.status,
        polledAt,
      });
      return this.requirePublicSession(sessionId);
    } catch (error) {
      if (error instanceof QQLoginSessionError) throw error;
      const failureCode = getLoginFailureCode(error);
      const failed = await this.store.updateStatus(sessionId, 'failed', failureCode);
      logger.info('[QQ QR DEBUG] polling session updated:', {
        sessionRef,
        sessionStatus: failed?.status || 'failed',
        failureCode,
        polledAt,
      });
      return this.requirePublicSession(sessionId);
    }
  }

  async logout(sessionId: string): Promise<void> {
    await this.requireSession(sessionId);
    await this.store.delete(sessionId);
  }

  async requireSession(sessionId: string) {
    if (!sessionId) throw new QQLoginSessionError('QQ login session is required');
    const session = await this.store.get(sessionId);
    if (!session) throw new QQLoginSessionError('QQ login session is invalid');
    return session;
  }

  async getFailureCode(sessionId: string): Promise<string | undefined> {
    const session = await this.store.get(sessionId);
    return session?.status === 'failed' ? session.failureReason : undefined;
  }

  private async requirePublicSession(sessionId: string): Promise<QQLoginSession> {
    const session = await this.store.getPublic(sessionId);
    if (!session) throw new QQLoginSessionError('QQ login session is invalid');
    return session;
  }
}

function hashSessionId(sessionId: string): string {
  return createHash('sha256').update(sessionId).digest('hex').slice(0, 12);
}

function getLoginFailureCode(error: unknown): string {
  if (!(error instanceof Error)) return 'login_exchange_failed';
  if (error.message === 'QQ login signature response was incomplete') return 'missing_p_skey';
  if (error.message === 'QQ login authorization response was incomplete')
    return 'missing_authorization_code';
  if (error.message === 'QQ login did not return a user identity') return 'missing_user_identity';
  if (error.message === 'QQ login redirect chain exceeded the allowed limit')
    return 'redirect_chain_limit';
  return 'login_exchange_failed';
}

export const qqLoginService = new QQLoginService();
