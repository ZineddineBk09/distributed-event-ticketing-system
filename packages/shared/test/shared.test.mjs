import test from 'node:test';
import assert from 'node:assert/strict';
import { ZodError, z } from 'zod';
import { registerSchema, seatMapSchema, UserRole } from '../dist/index.js';
import {
  signInternalHeaders,
  verifyInternalRequest,
  ZodValidationPipe,
  AllExceptionsFilter,
} from '../dist/server/index.js';

test('registerSchema strips or rejects role and validates email & password', () => {
  const parsed = registerSchema.parse({
    email: 'buyer@example.com',
    password: 'password123',
    name: 'Buyer',
    role: UserRole.ADMIN,
  });

  assert.equal('role' in parsed, false);
  assert.throws(() =>
    registerSchema.parse({ email: 'not-an-email', password: 'short', name: '' }),
  );
});

test('internal-auth signs and verifies valid requests and rejects tampering', () => {
  process.env.INTERNAL_SERVICE_SECRET = 'test-secret-at-least-32-characters-long';

  const headers = signInternalHeaders({
    method: 'POST',
    path: '/events/e1/seats/s1/hold',
    userId: 'user-1',
    userRole: 'buyer',
  });

  const valid = verifyInternalRequest({
    method: 'POST',
    originalUrl: '/events/e1/seats/s1/hold',
    headers,
  });
  assert.equal(valid.ok, true);

  const tamperedRole = verifyInternalRequest({
    method: 'POST',
    originalUrl: '/events/e1/seats/s1/hold',
    headers: { ...headers, 'x-user-role': 'admin' },
  });
  assert.equal(tamperedRole.ok, false);

  const tamperedPath = verifyInternalRequest({
    method: 'POST',
    originalUrl: '/admin/users/u1/role',
    headers,
  });
  assert.equal(tamperedPath.ok, false);

  const expiredHeaders = signInternalHeaders({
    method: 'GET',
    path: '/orders',
    userId: 'user-1',
    timestamp: Date.now() - 120_000,
  });
  const expired = verifyInternalRequest({
    method: 'GET',
    originalUrl: '/orders',
    headers: expiredHeaders,
  });
  assert.equal(expired.ok, false);
});

test('ZodValidationPipe returns parsed value and throws BadRequestException on invalid input', () => {
  const pipe = new ZodValidationPipe(z.object({ count: z.number().int().positive() }));
  assert.deepEqual(pipe.transform({ count: 3 }), { count: 3 });

  assert.throws(
    () => pipe.transform({ count: -1 }),
    (err) => err.getStatus?.() === 400,
  );
});

test('AllExceptionsFilter maps ZodError, CastError, Prisma errors, and sanitizes 500s', () => {
  const filter = new AllExceptionsFilter();
  const capture = (exception) => {
    let statusCode;
    let body;
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({
          status: (code) => {
            statusCode = code;
            return { json: (payload) => { body = payload; } };
          },
        }),
        getRequest: () => ({ method: 'GET', originalUrl: '/test' }),
      }),
    };
    filter.catch(exception, host);
    return { statusCode, body };
  };

  try {
    z.object({ email: z.string().email() }).parse({ email: 'bad' });
  } catch (err) {
    assert.ok(err instanceof ZodError);
    const res = capture(err);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Validation failed');
  }

  const castRes = capture({ name: 'CastError', message: 'Cast to ObjectId failed' });
  assert.equal(castRes.statusCode, 400);

  const p2002Res = capture({ code: 'P2002' });
  assert.equal(p2002Res.statusCode, 409);

  const p2025Res = capture({ code: 'P2025' });
  assert.equal(p2025Res.statusCode, 404);

  const unknownRes = capture(new Error('sensitive database connection string leaked'));
  assert.equal(unknownRes.statusCode, 500);
  assert.equal(unknownRes.body.message, 'Internal server error');
});

test('seatMapSchema rejects duplicate seat IDs across rows/sections', () => {
  assert.throws(
    () =>
      seatMapSchema.parse({
        sections: [
          {
            id: 'sec-1',
            name: 'Floor',
            rows: [
              {
                id: 'r1',
                label: 'A',
                seats: [
                  { id: 'dup-1', label: '1', price: 50, x: 0, y: 0 },
                  { id: 'dup-1', label: '2', price: 50, x: 1, y: 0 },
                ],
              },
            ],
          },
        ],
      }),
    /Duplicate seat ID/,
  );
});
