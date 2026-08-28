export type QQLoginStatus = 'waiting' | 'scanned' | 'confirmed' | 'expired' | 'failed';

export interface QQAccountProfile {
  userId: string;
  nickname?: string;
  avatarUrl?: string;
}

export interface QQSessionCredentials {
  cookie: string;
  qqUin: string;
}

export interface QQLoginQrState {
  qrsig: string;
  ptqrtoken: number;
}

export interface QQLoginSession {
  sessionId: string;
  status: QQLoginStatus;
  qqUin?: string;
  profile?: QQAccountProfile;
  createdAt: number;
  expiresAt: number;
  provider: 'qq';
}

export interface QQLoginSessionRecord extends QQLoginSession {
  qrState?: QQLoginQrState;
  credentials?: QQSessionCredentials;
  failureReason?: string;
}
