import test from 'node:test';
import assert from 'node:assert/strict';
import { throwError } from 'rxjs';
import { BadRequestException, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { EventsController } from '../dist/events/events.controller.js';
import { EventsService } from '../dist/events/events.service.js';

test('EventsController enforces organizer or admin role on all organizer routes', () => {
  const mockService = {
    findByOrganizer: async () => [],
    findById: async () => ({}),
    create: async () => ({}),
    update: async () => ({}),
    updateSeatMap: async () => ({}),
    publish: async () => ({}),
    archive: async () => ({}),
  };

  const controller = new EventsController(mockService);

  assert.throws(
    () => controller.findOrganizerEvents({}),
    UnauthorizedException,
  );
  assert.throws(
    () => controller.findOrganizerEvents({ 'x-user-id': 'u1', 'x-user-role': 'buyer' }),
    ForbiddenException,
  );
  assert.throws(
    () =>
      controller.create(
        { 'x-user-id': 'u1', 'x-user-role': 'buyer' },
        { title: 'A', description: 'B', venue: 'V', datetime: new Date().toISOString(), images: [] },
      ),
    ForbiddenException,
  );
  assert.throws(
    () => controller.publish({ 'x-user-id': 'u1', 'x-user-role': 'buyer' }, 'evt-1'),
    ForbiddenException,
  );
});

test('EventsService.findById hides draft events from public callers and validates ObjectId', async () => {
  const validId = '507f1f77bcf86cd799439011';
  const mockModel = {
    findById: () => ({
      lean: async () => ({ _id: validId, status: 'draft', organizerId: 'org-1' }),
    }),
  };
  const service = new EventsService(mockModel, {}, {});

  await assert.rejects(() => service.findById('not-an-objectid'), BadRequestException);
  await assert.rejects(() => service.findById(validId), NotFoundException);
  await assert.rejects(
    () => service.findById(validId, { userId: 'other-user', role: 'buyer' }),
    NotFoundException,
  );

  const allowed = await service.findById(validId, { userId: 'org-1', role: 'organizer' });
  assert.equal(allowed._id, validId);
});

test('EventsService.publish rolls back publishing -> draft when inventory init fails', async () => {
  const validId = '507f1f77bcf86cd799439011';
  const updates = [];
  const doc = {
    _id: { toString: () => validId },
    status: 'draft',
    organizerId: 'org-1',
    seatMap: { sections: [{ id: 's1', name: 'Main', rows: [] }] },
    toObject: () => ({ _id: validId, status: doc.status }),
  };

  const mockModel = {
    findById: async () => doc,
    findOneAndUpdate: async () => doc,
    updateOne: async (_filter, update) => {
      updates.push(update);
    },
  };
  const mockHttp = {
    post: () => throwError(() => new Error('Order service unreachable')),
  };
  const mockConfig = { get: (_k, d) => d };

  const service = new EventsService(mockModel, mockHttp, mockConfig);
  await assert.rejects(() => service.publish(validId, 'org-1', 'organizer'), /Order service unreachable/);
  assert.equal(updates[0].$set.status, 'draft');
});
