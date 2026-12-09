import test from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { AuthService } from '../dist/auth/auth.service.js';
import { AuthController } from '../dist/auth/auth.controller.js';

function createMockConfig(overrides = {}) {
  const values = {
    JWT_SECRET: 'test-jwt-secret-min-32-chars-long',
    JWT_REFRESH_SECRET: 'test-refresh-secret-min-32-chars',
    JWT_ACCESS_EXPIRES: '15m',
    JWT_REFRESH_EXPIRES: '7d',
    ...overrides,
  };
  return { get: (key, fallback) => values[key] ?? fallback };
}

test('AuthService.register normalizes email and always forces buyer role', async () => {
  let createdData;
  const prisma = {
    user: {
      findUnique: async ({ where }) => {
        if (where.email) return null;
        return { id: 'u-1', email: 'test@example.com', name: 'Test', role: 'buyer' };
      },
      create: async ({ data }) => {
        createdData = data;
        return { id: 'u-1', ...data };
      },
    },
    refreshToken: { create: async () => ({}) },
  };
  const jwtService = { sign: () => 'signed-jwt' };

  const service = new AuthService(prisma, jwtService, createMockConfig());
  const res = await service.register({
    email: '  Test@Example.COM ',
    password: 'password123',
    name: 'Test',
    role: 'admin',
  });

  assert.equal(createdData.email, 'test@example.com');
  assert.equal(createdData.role, 'buyer');
  assert.equal(res.user.role, 'buyer');
});

test('AuthService.refresh detects token reuse and revokes token family', async () => {
  let revokedWhere;
  const prisma = {
    refreshToken: {
      findFirst: async () => ({
        id: 'rt-1',
        familyId: 'fam-1',
        userId: 'u-1',
        revokedAt: new Date(),
        expiresAt: new Date(Date.now() + 60_000),
      }),
      updateMany: async ({ where }) => {
        revokedWhere = where;
        return { count: 2 };
      },
    },
  };
  const jwtService = { verify: () => ({ sub: 'u-1', email: 'a@b.com', role: 'buyer' }) };

  const service = new AuthService(prisma, jwtService, createMockConfig());
  await assert.rejects(() => service.refresh('reused-token'), UnauthorizedException);
  assert.equal(revokedWhere.familyId, 'fam-1');
});

test('AuthService.refresh fetches fresh user role from DB and preserves familyId', async () => {
  let issuedArgs;
  const prisma = {
    user: {
      findUnique: async () => ({ id: 'u-1', email: 'a@b.com', name: 'A', role: 'organizer' }),
    },
    refreshToken: {
      findFirst: async () => ({
        id: 'rt-1',
        familyId: 'fam-99',
        userId: 'u-1',
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
      }),
      updateMany: async () => ({ count: 1 }),
      create: async ({ data }) => {
        issuedArgs = data;
        return data;
      },
    },
  };
  const jwtService = {
    verify: () => ({ sub: 'u-1', email: 'a@b.com', role: 'buyer' }),
    sign: (payload) => JSON.stringify(payload),
  };

  const service = new AuthService(prisma, jwtService, createMockConfig());
  const tokens = await service.refresh('valid-token');
  const accessPayload = JSON.parse(tokens.accessToken);
  assert.equal(accessPayload.role, 'organizer');
  assert.equal(issuedArgs.familyId, 'fam-99');
});

test('AuthController.updateUserRole enforces admin role', async () => {
  let updatedRole;
  const mockAuthService = {
    updateUserRole: async (id, role) => {
      updatedRole = { id, role };
      return { id, email: 'u@example.com', name: 'U', role };
    },
  };
  const controller = new AuthController(mockAuthService);

  assert.throws(
    () => controller.updateUserRole('buyer', 'u-1', { role: 'admin' }),
    ForbiddenException,
  );
  assert.throws(
    () => controller.updateUserRole('organizer', 'u-1', { role: 'admin' }),
    ForbiddenException,
  );

  const result = await controller.updateUserRole('admin', 'u-1', { role: 'organizer' });
  assert.deepEqual(updatedRole, { id: 'u-1', role: 'organizer' });
  assert.equal(result.role, 'organizer');
});
