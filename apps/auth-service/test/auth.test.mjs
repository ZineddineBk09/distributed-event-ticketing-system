import test from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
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

test('AuthService.register always forces buyer role regardless of payload', async () => {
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
    email: 'test@example.com',
    password: 'password123',
    name: 'Test',
    role: 'admin',
  });

  assert.equal(createdData.role, 'buyer');
  assert.equal(res.user.role, 'buyer');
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
