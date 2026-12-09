import * as crypto from 'crypto';

const DEV_FALLBACK_SECRET = 'dev-internal-service-secret-change-in-production';

export function getInternalServiceSecret(): string {
  const secret = process.env.INTERNAL_SERVICE_SECRET;
  if (process.env.NODE_ENV === 'production') {
    if (!secret || secret.length < 32 || secret.includes('change-me')) {
      throw new Error('INTERNAL_SERVICE_SECRET must be at least 32 characters in production');
    }
    return secret;
  }
  return secret && secret.length > 0 ? secret : DEV_FALLBACK_SECRET;
}

export interface InternalSignParams {
  method: string;
  path: string;
  userId?: string;
  userRole?: string;
  stripeCustomerId?: string | null;
  timestamp?: number;
}

export function signInternalHeaders(params: InternalSignParams): Record<string, string> {
  const ts = String(params.timestamp ?? Date.now());
  const userId = params.userId ?? '';
  const userRole = params.userRole ?? '';
  const stripeCustomerId = params.stripeCustomerId ?? '';
  const canonical = `${ts}:${params.method.toUpperCase()}:${params.path}:${userId}:${userRole}:${stripeCustomerId}`;
  const sig = crypto
    .createHmac('sha256', getInternalServiceSecret())
    .update(canonical)
    .digest('hex');

  const headers: Record<string, string> = {
    'x-internal-ts': ts,
    'x-internal-sig': sig,
  };
  if (userId) headers['x-user-id'] = userId;
  if (userRole) headers['x-user-role'] = userRole;
  if (stripeCustomerId) headers['x-stripe-customer-id'] = stripeCustomerId;

  return headers;
}

function getHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string {
  const val = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(val)) return val[0] ?? '';
  return val ?? '';
}

export function verifyInternalRequest(
  req: {
    method?: string;
    originalUrl?: string;
    url?: string;
    headers: Record<string, string | string[] | undefined>;
  },
  maxSkewMs = 60_000,
): { ok: boolean; reason?: string } {
  const ts = getHeader(req.headers, 'x-internal-ts');
  const sig = getHeader(req.headers, 'x-internal-sig');
  if (!ts || !sig) {
    return { ok: false, reason: 'Missing internal signature headers' };
  }

  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() - tsNum) > maxSkewMs) {
    return { ok: false, reason: 'Expired internal signature timestamp' };
  }

  const method = (req.method ?? 'GET').toUpperCase();
  const path = req.originalUrl ?? req.url ?? '/';
  const userId = getHeader(req.headers, 'x-user-id');
  const userRole = getHeader(req.headers, 'x-user-role');
  const stripeCustomerId = getHeader(req.headers, 'x-stripe-customer-id');

  const canonical = `${ts}:${method}:${path}:${userId}:${userRole}:${stripeCustomerId}`;
  const expected = crypto
    .createHmac('sha256', getInternalServiceSecret())
    .update(canonical)
    .digest('hex');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { ok: false, reason: 'Invalid internal signature' };
  }

  return { ok: true };
}
