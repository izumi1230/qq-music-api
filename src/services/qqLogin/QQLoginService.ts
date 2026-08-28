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
    const session = this.store.create(result.qrState);
    return {
      sessionId: session.sessionId,
      qrCode: result.qrCode,
      status: 'waiting',
      expiresAt: session.expiresAt,
    };
  }

  async checkQRCode(sessionId: string): Promise<QQLoginSession> {
    const session = this.requireSession(sessionId);
    if (['confirmed', 'expired', 'failed'].includes(session.status)) {
      return this.requirePublicSession(sessionId);
    }
    if (!session.qrState) {
      this.store.updateStatus(sessionId, 'failed', 'QR login state is missing');
      return this.requirePublicSession(sessionId);
    }

    try {
      const result = await this.protocol.checkQRCode(session.qrState);
      if (result.status !== 'confirmed') {
        this.store.updateStatus(sessionId, result.status, result.message);
        return this.requirePublicSession(sessionId);
      }
      const profile = await this.accounts.resolveProfile(result.credentials);
      const confirmed = this.store.confirm(sessionId, result.credentials, profile);
      if (!confirmed) {
        throw new QQLoginSessionError('QQ login session expired', 401);
      }
      return this.requirePublicSession(sessionId);
    } catch (error) {
      if (error instanceof QQLoginSessionError) throw error;
      this.store.updateStatus(sessionId, 'failed', 'QQ login failed');
      return this.requirePublicSession(sessionId);
    }
  }

  logout(sessionId: string): void {
    this.requireSession(sessionId);
    this.store.delete(sessionId);
  }

  requireSession(sessionId: string) {
    if (!sessionId) throw new QQLoginSessionError('QQ login session is required');
    const session = this.store.get(sessionId);
    if (!session) throw new QQLoginSessionError('QQ login session is invalid');
    return session;
  }

  private requirePublicSession(sessionId: string): QQLoginSession {
    const session = this.store.getPublic(sessionId);
    if (!session) throw new QQLoginSessionError('QQ login session is invalid');
    return session;
  }
}

export const qqLoginService = new QQLoginService();
