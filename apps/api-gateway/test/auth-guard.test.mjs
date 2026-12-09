import test from 'node:test';
import assert from 'node:assert/strict';
import * as crypto from 'crypto';
import { UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '../dist/auth/auth.guard.js';

function signHs256(payload, secret) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

test('AuthGuard verifies JWTs locally without calling auth-service', () => {
  const secret = 'test-gateway-jwt-secret-min-32-chars';
  const guard = new AuthGuard(
    { getAllAndOverride: () => false },
    { get: (k) => (k === 'JWT_SECRET' ? secret : undefined) },
  );

  const token = signHs256(
    { sub: 'user-1', email: 'u@example.com', role: 'organizer', exp: Math.floor(Date.now() / 1000) + 60 },
    secret,
  );
  const req = { headers: { authorization: `Bearer ${token}` } };
  const ctx = {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => req }),
  };

  assert.equal(guard.canActivate(ctx), true);
  assert.equal(req.user.id, 'user-1');
  assert.equal(req.user.role, 'organizer');

  const badReq = { headers: { authorization: 'Bearer invalid.jwt.sig' } };
  assert.throws(
    () =>
      guard.canActivate({
        getHandler: () => ({}),
        getClass: () => ({}),
        switchToHttp: () => ({ getRequest: () => badReq }),
      }),
    UnauthorizedException,
  );
});
