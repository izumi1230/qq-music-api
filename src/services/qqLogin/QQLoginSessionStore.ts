import { randomBytes } from 'node:crypto';
import { Redis } from '@upstash/redis';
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

export interface QQLoginSessionBackend {
  get(key: string): Promise<QQLoginSessionRecord | null>;
  set(key: string, value: QQLoginSessionRecord, ttlMs: number): Promise<void>;
  delete(key: string): Promise<boolean>;
  clear?(): Promise<void>;
}

export class InMemoryQQLoginSessionBackend implements QQLoginSessionBackend {
  private readonly records = new Map<string, QQLoginSessionRecord>();

  async get(key: string): Promise<QQLoginSessionRecord | null> {
    return this.records.get(key) || null;
  }

  async set(key: string, value: QQLoginSessionRecord): Promise<void> {
    this.records.set(key, structuredClone(value));
  }

  async delete(key: string): Promise<boolean> {
    return this.records.delete(key);
  }

  async clear(): Promise<void> {
    this.records.clear();
  }
}

class UpstashQQLoginSessionBackend implements QQLoginSessionBackend {
  constructor(private readonly redis: Redis) {}

  async get(key: string): Promise<QQLoginSessionRecord | null> {
    return this.redis.get<QQLoginSessionRecord>(key);
  }

  async set(key: string, value: QQLoginSessionRecord, ttlMs: number): Promise<void> {
    await this.redis.set(key, value, { ex: Math.max(1, Math.ceil(ttlMs / 1_000)) });
  }

  async delete(key: string): Promise<boolean> {
    return (await this.redis.del(key)) > 0;
  }
}

function createDefaultBackend(): QQLoginSessionBackend {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) return new UpstashQQLoginSessionBackend(new Redis({ url, token }));

  if (process.env.NODE_ENV === 'production' || process.env.VERCEL === '1') {
    throw new Error(
      'UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are required in production',
    );
  }

  return new InMemoryQQLoginSessionBackend();
}

export class QQLoginSessionStore {
  constructor(
    private readonly now: () => number = Date.now,
    private readonly ttlMs = DEFAULT_QQ_LOGIN_SESSION_TTL_MS,
    private readonly accountTtlMs = DEFAULT_QQ_ACCOUNT_SESSION_TTL_MS,
    private readonly backend: QQLoginSessionBackend = createDefaultBackend(),
  ) {}

  async create(qrState: QQLoginQrState): Promise<QQLoginSession> {
    const createdAt = this.now();
    const record: QQLoginSessionRecord = {
      sessionId: randomBytes(32).toString('base64url'),
      status: 'waiting',
      createdAt,
      expiresAt: createdAt + this.ttlMs,
      provider: 'qq',
      qrState,
    };
    await this.save(record);
    return this.toPublicSession(record);
  }

  async get(sessionId: string): Promise<QQLoginSessionRecord | null> {
    const record = await this.backend.get(this.key(sessionId));
    if (!record) return null;
    if (record.expiresAt <= this.now() && record.status !== 'expired') {
      return this.updateStatus(sessionId, 'expired');
    }
    return record;
  }

  async getPublic(sessionId: string): Promise<QQLoginSession | null> {
    const record = await this.get(sessionId);
    return record ? this.toPublicSession(record) : null;
  }

  async updateStatus(
    sessionId: string,
    status: Exclude<QQLoginStatus, 'confirmed'>,
    failureReason?: string,
  ): Promise<QQLoginSessionRecord | null> {
    const record = await this.backend.get(this.key(sessionId));
    if (!record) return null;
    record.status = status;
    record.failureReason = failureReason;
    if (status === 'expired' || status === 'failed') {
      record.qrState = undefined;
      record.credentials = undefined;
    }
    await this.save(record);
    return record;
  }

  async confirm(
    sessionId: string,
    credentials: QQSessionCredentials,
    profile: QQAccountProfile,
  ): Promise<QQLoginSessionRecord | null> {
    const record = await this.backend.get(this.key(sessionId));
    if (!record || record.expiresAt <= this.now()) return null;
    record.status = 'confirmed';
    record.qqUin = credentials.qqUin;
    record.profile = profile;
    record.credentials = credentials;
    record.qrState = undefined;
    record.expiresAt = this.now() + this.accountTtlMs;
    await this.save(record);
    return record;
  }

  async getCredentials(sessionId: string): Promise<QQSessionCredentials | null> {
    const record = await this.get(sessionId);
    if (record?.status !== 'confirmed' || !record.credentials) return null;
    return record.credentials;
  }

  async delete(sessionId: string): Promise<boolean> {
    return this.backend.delete(this.key(sessionId));
  }

  async clear(): Promise<void> {
    await this.backend.clear?.();
  }

  private key(sessionId: string): string {
    return `qq-login-session:${sessionId}`;
  }

  private async save(record: QQLoginSessionRecord): Promise<void> {
    await this.backend.set(this.key(record.sessionId), record, record.expiresAt - this.now());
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
