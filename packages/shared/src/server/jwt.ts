import * as crypto from 'crypto';

export interface VerifiedJwtPayload {
  sub: string;
  email?: string;
  name?: string;
  role?: string;
  stripeCustomerId?: string | null;
  jti?: string;
  exp?: number;
  iat?: number;
  [key: string]: unknown;
}

export function verifyJwtToken(
  token: string,
  options: { secret?: string; publicKey?: string },
): VerifiedJwtPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = parts;
  try {
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
      alg?: string;
    };
    const signingInput = `${headerB64}.${payloadB64}`;

    if (header.alg === 'RS256') {
      if (!options.publicKey) return null;
      const valid = crypto.verify(
        'RSA-SHA256',
        Buffer.from(signingInput, 'utf8'),
        options.publicKey,
        Buffer.from(sigB64, 'base64url'),
      );
      if (!valid) return null;
    } else if (header.alg === 'HS256') {
      if (!options.secret) return null;
      const expectedSig = crypto
        .createHmac('sha256', options.secret)
        .update(signingInput)
        .digest('base64url');
      const sigBuf = Buffer.from(sigB64, 'utf8');
      const expBuf = Buffer.from(expectedSig, 'utf8');
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return null;
      }
    } else {
      return null;
    }

    const payload = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8'),
    ) as VerifiedJwtPayload;

    if (typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()) {
      return null;
    }
    if (!payload.sub) return null;
    return payload;
  } catch {
    return null;
  }
}

export function verifyJwtHs256(token: string, secret: string): VerifiedJwtPayload | null {
  return verifyJwtToken(token, { secret });
}
