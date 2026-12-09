export function getCorsOrigins(): string[] {
  const raw = process.env.CORS_ORIGINS;
  const isProd = process.env.NODE_ENV === 'production';

  if (!raw || raw.trim().length === 0) {
    if (isProd) {
      throw new Error('CORS_ORIGINS must be explicitly configured in production');
    }
    return ['http://localhost:3100', 'http://127.0.0.1:3100'];
  }

  const origins = raw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (isProd && origins.includes('*')) {
    throw new Error('Wildcard "*" is not allowed in CORS_ORIGINS in production');
  }

  return origins;
}
