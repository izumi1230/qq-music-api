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
      await this.store.updateStatus(sessionId, 'failed', 'QR login state is missing');
      return this.requirePublicSession(sessionId);
    }

    try {
      const result = await this.protocol.checkQRCode(session.qrState);
      if (result.status !== 'confirmed') {
        const updated = await this.store.updateStatus(sessionId, result.status, result.message);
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
      const failed = await this.store.updateStatus(sessionId, 'failed', 'QQ login failed');
      logger.info('[QQ QR DEBUG] polling session updated:', {
        sessionRef,
        sessionStatus: failed?.status || 'failed',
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

  private async requirePublicSession(sessionId: string): Promise<QQLoginSession> {
    const session = await this.store.getPublic(sessionId);
    if (!session) throw new QQLoginSessionError('QQ login session is invalid');
    return session;
  }
}

function hashSessionId(sessionId: string): string {
  return createHash('sha256').update(sessionId).digest('hex').slice(0, 12);
}

export const qqLoginService = new QQLoginService();
