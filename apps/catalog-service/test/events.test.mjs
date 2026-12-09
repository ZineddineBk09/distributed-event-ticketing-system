import test from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { EventsController } from '../dist/events/events.controller.js';

test('EventsController enforces organizer or admin role on all organizer routes', () => {
  const mockService = {
    findByOrganizer: async () => [],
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
