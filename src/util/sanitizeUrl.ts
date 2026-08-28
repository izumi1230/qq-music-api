const SENSITIVE_QUERY_KEYS = [
  'sessionId',
  'qrsig',
  'ptqrtoken',
  'cookie',
  'qm_keyst',
  'login_key',
  'access_token',
  'qqrefresh_token',
];

export function sanitizeRequestUrl(input: string): string {
  try {
    const url = new URL(input, 'http://localhost');
    for (const key of SENSITIVE_QUERY_KEYS) {
      if (url.searchParams.has(key)) url.searchParams.set(key, '[REDACTED]');
    }
    return `${url.pathname}${url.search}`;
  } catch {
    return input.replace(/[\r\n]/g, '');
  }
}
