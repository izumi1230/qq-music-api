import { randomBytes } from 'node:crypto';
import type {
  QQAccountProfile,
  QQLoginQrState,
  QQLoginSession,
  QQLoginSessionRecord,
  QQLoginStatus,
  QQSessionCredentials,
} from './types';

export const DEFAULT_QQ_LOGIN_SESSION_TTL_MS = 5 * 60_000;
export const DEFAULT_QQ_ACCOUNT_SESSION_TTL_MS = 24 * 60 * 60_000;

export class QQLoginSessionStore {
  private readonly sessions = new Map<string, QQLoginSessionRecord>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly ttlMs = DEFAULT_QQ_LOGIN_SESSION_TTL_MS,
    private readonly accountTtlMs = DEFAULT_QQ_ACCOUNT_SESSION_TTL_MS,
  ) {}

  create(qrState: QQLoginQrState): QQLoginSession {
    const createdAt = this.now();
    const record: QQLoginSessionRecord = {
      sessionId: randomBytes(32).toString('base64url'),
      status: 'waiting',
      createdAt,
      expiresAt: createdAt + this.ttlMs,
      provider: 'qq',
      qrState,
    };
    this.sessions.set(record.sessionId, record);
    return this.toPublicSession(record);
  }

  get(sessionId: string): QQLoginSessionRecord | null {
    const record = this.sessions.get(sessionId);
    if (!record) return null;
    if (record.expiresAt <= this.now() && record.status !== 'expired') {
      return this.updateStatus(sessionId, 'expired');
    }
    return record;
  }

  getPublic(sessionId: string): QQLoginSession | null {
    const record = this.get(sessionId);
    return record ? this.toPublicSession(record) : null;
  }

  updateStatus(
    sessionId: string,
    status: Exclude<QQLoginStatus, 'confirmed'>,
    failureReason?: string,
  ): QQLoginSessionRecord | null {
    const record = this.sessions.get(sessionId);
    if (!record) return null;
    record.status = status;
    record.failureReason = failureReason;
    if (status === 'expired' || status === 'failed') {
      record.qrState = undefined;
      record.credentials = undefined;
    }
    return record;
  }

  confirm(
    sessionId: string,
    credentials: QQSessionCredentials,
    profile: QQAccountProfile,
  ): QQLoginSessionRecord | null {
    const record = this.sessions.get(sessionId);
    if (!record || record.expiresAt <= this.now()) return null;
    record.status = 'confirmed';
    record.qqUin = credentials.qqUin;
    record.profile = profile;
    record.credentials = credentials;
    record.qrState = undefined;
    record.expiresAt = this.now() + this.accountTtlMs;
    return record;
  }

  getCredentials(sessionId: string): QQSessionCredentials | null {
    const record = this.get(sessionId);
    if (record?.status !== 'confirmed' || !record.credentials) return null;
    return record.credentials;
  }

  delete(sessionId: string): boolean {
    const record = this.sessions.get(sessionId);
    if (record) {
      record.credentials = undefined;
      record.qrState = undefined;
      record.profile = undefined;
    }
    return this.sessions.delete(sessionId);
  }

  clear(): void {
    for (const sessionId of this.sessions.keys()) this.delete(sessionId);
  }

  private toPublicSession(record: QQLoginSessionRecord): QQLoginSession {
    return {
      sessionId: record.sessionId,
      status: record.status,
      ...(record.qqUin ? { qqUin: record.qqUin } : {}),
      ...(record.profile ? { profile: { ...record.profile } } : {}),
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
      provider: 'qq',
    };
  }
}

export const qqLoginSessionStore = new QQLoginSessionStore();
