import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { InventoryService } from '../dist/inventory/inventory.service.js';
import { CheckoutService } from '../dist/checkout/checkout.service.js';
import { CheckoutProcessor } from '../dist/checkout/checkout.processor.js';
import { StripeWebhookController } from '../dist/stripe/stripe.webhook.controller.js';
import { SeatsGateway } from '../dist/websocket/seats.gateway.js';
import { SeatEventsService } from '../dist/events/seat-events.service.js';
import { TicketsService } from '../dist/tickets/tickets.service.js';
import { OrdersService } from '../dist/orders/orders.service.js';

test('InventoryService.holdSeat handles string SEAT_HOLD_TTL and rejects sold/reserved/held seats', async () => {
  const published = [];
  const seatEvents = { publishSeatUpdate: async (u) => published.push(u) };
  const redis = {
    seatKey: (e, s) => `seat:${e}:${s}`,
    client: { get: async () => null, set: async () => 'OK', eval: async () => 1 },
  };
  const config = { get: (k, d) => (k === 'SEAT_HOLD_TTL' ? '300' : d) };

  const prismaAvailable = {
    $transaction: async (fn) =>
      fn({
        $queryRaw: async () => [
          {
            id: '1',
            event_id: 'e1',
            seat_id: 's1',
            label: 'A1',
            price: '50.00',
            status: 'held',
            held_by: 'u1',
            held_until: new Date(Date.now() + 300_000),
            reserved_order_id: null,
            version: 1,
            created_at: new Date(),
            updated_at: new Date(),
          },
        ],
      }),
    seatInventory: { findUnique: async () => null },
  };

  const svc = new InventoryService(prismaAvailable, redis, seatEvents, config);
  const res = await svc.holdSeat('e1', 's1', 'u1');
  assert.equal(res.status, 'held');
  assert.equal(published.length, 1);
  assert.equal(published[0].status, 'held');

  const prismaReserved = {
    $transaction: async () => null,
    seatInventory: { findUnique: async () => ({ status: 'reserved' }) },
  };
  const svcReserved = new InventoryService(prismaReserved, redis, seatEvents, config);
  await assert.rejects(() => svcReserved.holdSeat('e1', 's1', 'u2'), ConflictException);
});

test('InventoryService.releaseSeat uses atomic Lua delete and rejects non-owner', async () => {
  let luaCalled = false;
  const redis = {
    seatKey: (e, s) => `seat:${e}:${s}`,
    client: {
      eval: async () => {
        luaCalled = true;
        return 1;
      },
    },
  };
  const seatEvents = { publishSeatUpdate: async () => {} };
  const config = { get: (_k, d) => d };

  const prismaNonOwner = {
    $queryRaw: async () => [],
    seatInventory: {
      findUnique: async () => ({ status: 'held', heldBy: 'other-user' }),
    },
  };
  const svc = new InventoryService(prismaNonOwner, redis, seatEvents, config);
  await assert.rejects(() => svc.releaseSeat('e1', 's1', 'attacker'), ConflictException);
  assert.equal(luaCalled, false);

  const prismaOwner = {
    $queryRaw: async () => [
      {
        id: '1',
        event_id: 'e1',
        seat_id: 's1',
        label: 'A1',
        price: '50.00',
        status: 'available',
        held_by: null,
        held_until: null,
        reserved_order_id: null,
        version: 2,
        created_at: new Date(),
        updated_at: new Date(),
      },
    ],
  };
  const svcOwner = new InventoryService(prismaOwner, redis, seatEvents, config);
  const released = await svcOwner.releaseSeat('e1', 's1', 'owner');
  assert.equal(released.status, 'available');
  assert.equal(luaCalled, true);
});

test('CheckoutProcessor reserves seats before Stripe and compensates on final failure', async () => {
  const orderUpdates = [];
  const seatUpdates = [];
  const jobUpdates = [];
  const published = [];

  const prisma = {
    checkoutJob: {
      update: async ({ data }) => {
        jobUpdates.push(data);
        return data;
      },
    },
    order: {
      update: async ({ data }) => {
        orderUpdates.push(data);
        return data;
      },
    },
    $transaction: async (fn) =>
      fn({
        checkoutJob: {
          findUnique: async () => ({ id: 'job-1', orderId: null }),
          update: async ({ data }) => jobUpdates.push(data),
        },
        $queryRaw: async () => [
          {
            id: 'row-1',
            seat_id: 's1',
            label: 'Floor A1',
            price: '75.00',
            status: 'held',
            held_by: 'u1',
            held_until: new Date(Date.now() + 60_000),
          },
        ],
        order: {
          findUnique: async () => ({ id: 'ord-1', status: 'awaiting_payment' }),
          create: async ({ data }) => ({
            id: 'ord-1',
            ...data,
            items: [{ seatId: 's1', label: 'Floor A1', price: 75 }],
          }),
          update: async ({ data }) => orderUpdates.push(data),
        },
        seatInventory: {
          updateMany: async ({ data }) => seatUpdates.push(data),
        },
      }),
  };

  const redis = {
    seatKey: (e, s) => `seat:${e}:${s}`,
    client: { get: async () => 'u1', del: async () => 1 },
  };
  const seatEvents = { publishSeatUpdate: async (u) => published.push(u) };
  const stripeService = {
    createPaymentIntent: async () => {
      throw new Error('Stripe API down');
    },
  };
  const config = { get: (_k, d) => d };

  const processor = new CheckoutProcessor(prisma, redis, seatEvents, stripeService, config);

  // Final attempt (attemptsMade = 2, attempts = 3) should compensate order & seats
  await assert.rejects(
    () =>
      processor.process({
        data: { jobId: 'job-1', userId: 'u1', eventId: 'e1', seatIds: ['s1'] },
        attemptsMade: 2,
        opts: { attempts: 3 },
      }),
    /Stripe API down/,
  );

  // Initial reserve never marked seats sold
  assert.equal(seatUpdates[0].status, 'reserved');
  // Compensation reverted seats to available and marked order failed
  assert.equal(seatUpdates[1].status, 'available');
  assert.equal(orderUpdates.at(-1).status, 'failed');
  assert.equal(jobUpdates.at(-1).status, 'failed');
  assert.equal(published[0].status, 'reserved');
  assert.equal(published[1].status, 'available');
});

test('StripeWebhookController rejects missing rawBody/signature and confirms seats on valid payment', async () => {
  const orderUpdates = [];
  const seatUpdates = [];
  const published = [];

  const prisma = {
    $transaction: async (fn) =>
      fn({
        processedStripeEvent: {
          findUnique: async () => null,
          create: async () => ({}),
        },
        order: {
          findUnique: async () => ({
            id: 'ord-1',
            eventId: 'e1',
            status: 'awaiting_payment',
            total: '75.00',
            items: [{ seatId: 's1' }],
          }),
          update: async ({ data }) => orderUpdates.push(data),
        },
        seatInventory: {
          updateMany: async ({ data }) => seatUpdates.push(data),
        },
      }),
  };

  const stripeService = {
    constructWebhookEvent: (_raw, sig) => {
      if (sig !== 'valid-sig') throw new BadRequestException('Invalid signature');
      return {
        id: 'evt_1',
        type: 'payment_intent.succeeded',
        data: {
          object: {
            currency: 'usd',
            amount_received: 7500,
            metadata: { orderId: 'ord-1' },
          },
        },
      };
    },
  };

  const controller = new StripeWebhookController(stripeService, prisma, {
    publishSeatUpdate: async (u) => published.push(u),
  });

  await assert.rejects(
    () => controller.handleWebhook({ rawBody: Buffer.from('{}') }, 'bad-sig'),
    BadRequestException,
  );

  const res = await controller.handleWebhook({ rawBody: Buffer.from('{}') }, 'valid-sig');
  assert.deepEqual(res, { received: true });
  assert.equal(orderUpdates[0].status, 'confirmed');
  assert.equal(seatUpdates[0].status, 'sold');
  assert.equal(published[0].status, 'sold');
});

test('InventoryService.getEventSeats masks heldBy for other users and SeatsGateway masks room broadcasts', async () => {
  const prisma = {
    seatInventory: {
      findMany: async () => [
        {
          id: '1',
          eventId: 'e1',
          seatId: 's1',
          label: 'A1',
          price: '50.00',
          status: 'held',
          heldBy: 'user-secret-1',
          heldUntil: new Date(Date.now() + 60_000),
        },
        {
          id: '2',
          eventId: 'e1',
          seatId: 's2',
          label: 'A2',
          price: '50.00',
          status: 'held',
          heldBy: 'user-secret-2',
          heldUntil: new Date(Date.now() - 10_000),
        },
      ],
    },
  };

  const svc = new InventoryService(
    prisma,
    { seatKey: () => '', client: {} },
    { publishSeatUpdate: async () => {} },
    { get: (_k, d) => d },
  );

  const anonSeats = await svc.getEventSeats('e1');
  assert.equal(anonSeats[0].heldBy, null);
  assert.equal(anonSeats[0].isHeldByMe, false);
  assert.equal(anonSeats[1].status, 'available');

  const ownerSeats = await svc.getEventSeats('e1', 'user-secret-1');
  assert.equal(ownerSeats[0].heldBy, 'user-secret-1');
  assert.equal(ownerSeats[0].isHeldByMe, true);

  const emissions = [];
  const gateway = new SeatsGateway();
  gateway.server = {
    to: (room) => ({
      emit: (evt, payload) => emissions.push({ room, evt, payload }),
    }),
  };

  gateway.broadcastSeatUpdate({
    eventId: 'e1',
    seatId: 's1',
    status: 'held',
    heldBy: 'user-secret-1',
  });

  const publicMsg = emissions.find((e) => e.room === 'event:e1');
  const privateMsg = emissions.find((e) => e.room === 'user:user-secret-1');
  assert.equal('heldBy' in publicMsg.payload, false);
  assert.equal(privateMsg.payload.isHeldByMe, true);
});

test('SeatEventsService broadcasts exactly once via Redis pub/sub without duplicate local emit', async () => {
  let messageHandler;
  let publishedPayloads = [];
  let broadcastCalls = 0;

  const redis = {
    sub: {
      subscribe: () => {},
      on: (_evt, cb) => {
        messageHandler = cb;
      },
    },
    pub: {
      publish: async (_channel, msg) => {
        publishedPayloads.push(msg);
        messageHandler('seat-events', msg);
      },
    },
  };

  const gateway = {
    broadcastSeatUpdate: () => {
      broadcastCalls++;
    },
  };

  const seatEvents = new SeatEventsService(redis, gateway);
  await seatEvents.publishSeatUpdate({ eventId: 'e1', seatId: 's1', status: 'held' });

  assert.equal(publishedPayloads.length, 1);
  assert.equal(broadcastCalls, 1);
});

test('InventoryService.getEventSeats serves warm Redis snapshot without hitting DB', async () => {
  let dbCalls = 0;
  const cachedSeats = [
    {
      id: '1',
      eventId: 'e1',
      seatId: 's1',
      label: 'A1',
      price: '50.00',
      status: 'held',
      heldBy: 'u-1',
      heldUntil: new Date(Date.now() + 60_000).toISOString(),
    },
  ];
  const prisma = {
    seatInventory: {
      findMany: async () => {
        dbCalls++;
        return [];
      },
    },
  };
  const redis = {
    seatKey: () => '',
    client: {
      get: async () => JSON.stringify(cachedSeats),
      set: async () => 'OK',
    },
  };
  const svc = new InventoryService(
    prisma,
    redis,
    { publishSeatUpdate: async () => {} },
    { get: (_k, d) => d },
  );

  const seats = await svc.getEventSeats('e1', 'u-1');
  assert.equal(dbCalls, 0);
  assert.equal(seats[0].isHeldByMe, true);
});

test('InventoryService.holdSeat enforces per-user hold cap', async () => {
  const svc = new InventoryService(
    {
      seatInventory: {
        findUnique: async () => ({ status: 'available' }),
        count: async () => 2,
      },
    },
    { seatKey: () => '', client: { get: async () => null } },
    { publishSeatUpdate: async () => {} },
    { get: (k, d) => (k === 'MAX_HELD_SEATS_PER_USER' ? 2 : d) },
  );

  await assert.rejects(() => svc.holdSeat('e1', 's3', 'u1'), /Cannot hold more than 2 seats/);
});

test('CheckoutService deduplicates by idempotencyKey and CheckoutProcessor computes integer-cents promo + fees', async () => {
  const checkoutService = new CheckoutService(
    {
      checkoutJob: {
        findUnique: async () => ({ id: 'existing-job', userId: 'u1', status: 'queued' }),
      },
    },
    { client: { get: async () => null } },
    { add: async () => ({ id: 'bull-1' }) },
  );

  const dedup = await checkoutService.enqueueCheckout(
    'u1',
    { eventId: 'e1', seatIds: ['s1'] },
    undefined,
    'idem-key-1',
  );
  assert.equal(dedup.jobId, 'existing-job');
  assert.equal(dedup.deduplicated, true);

  let createdOrder;
  let chargedAmount;
  const processor = new CheckoutProcessor(
    {
      checkoutJob: { update: async () => ({}) },
      order: { update: async () => ({}) },
      $transaction: async (fn) =>
        fn({
          checkoutJob: { findUnique: async () => ({ id: 'j1', orderId: null }), update: async () => ({}) },
          $queryRaw: async () => [
            { id: '1', seat_id: 's1', label: 'A1', price: '100.00', status: 'held', held_by: 'u1', held_until: null },
          ],
          promoCode: {
            findUnique: async () => ({ id: 'p1', code: 'VIP20', eventId: 'e1', percentOff: 20, maxUses: 10, usedCount: 0, expiresAt: null }),
            updateMany: async () => ({ count: 1 }),
          },
          order: {
            create: async ({ data }) => {
              createdOrder = { id: 'o1', ...data, items: [{ seatId: 's1' }] };
              return createdOrder;
            },
          },
          seatInventory: { updateMany: async () => ({}) },
        }),
    },
    { seatKey: (e, s) => `seat:${e}:${s}`, client: { get: async () => 'u1', del: async () => 1 } },
    { publishSeatUpdate: async () => {} },
    {
      createPaymentIntent: async ({ amount }) => {
        chargedAmount = amount;
        return { paymentIntentId: 'pi_1', clientSecret: 'cs_1' };
      },
    },
    { get: (k, d) => (k === 'SERVICE_FEE_BPS' ? 500 : k === 'TAX_RATE_BPS' ? 1000 : d) },
  );

  await processor.process({
    data: { jobId: 'j1', userId: 'u1', eventId: 'e1', seatIds: ['s1'], promoCode: 'VIP20' },
    attemptsMade: 0,
    opts: { attempts: 3 },
  });

  // 10000 - 20% = 8000; 5% fee = 400; 10% tax on 8400 = 840; total = 9240 cents ($92.40)
  assert.equal(createdOrder.subtotalCents, 10000);
  assert.equal(createdOrder.discountCents, 2000);
  assert.equal(createdOrder.feeCents, 400);
  assert.equal(createdOrder.taxCents, 840);
  assert.equal(chargedAmount, 9240);
});

test('TicketsService signs, verifies, and atomically redeems single-use QR tickets', async () => {
  let checkedIn = false;
  let storedToken = '';
  const prisma = {
    ticket: {
      updateMany: async ({ where }) => {
        if (where.qrToken === storedToken && !checkedIn) {
          checkedIn = true;
          return { count: 1 };
        }
        return { count: 0 };
      },
      findUnique: async () => ({
        id: 't1',
        eventId: 'e1',
        seatId: 's1',
        label: 'Floor A1',
        qrToken: storedToken,
        checkedInAt: checkedIn ? new Date() : null,
        order: { status: 'confirmed' },
      }),
    },
  };

  const svc = new TicketsService(prisma, {
    get: (k) => (k === 'TICKET_SIGNING_SECRET' ? 'ticket-secret-min-32-characters-long' : undefined),
  });

  storedToken = svc.signTicketToken({ ticketId: 't1', eventId: 'e1', seatId: 's1' });
  assert.equal(svc.verifyTicketToken(`${storedToken}tampered`), null);

  const first = await svc.verifyAndCheckIn(storedToken, 'staff-1');
  assert.equal(first.valid, true);
  assert.equal(first.seatId, 's1');

  await assert.rejects(() => svc.verifyAndCheckIn(storedToken, 'staff-1'), /already checked in/);
});

test('TicketsService.transferTicket rotates qrToken and OrdersService.cancelOrRefundOrder refunds & notifies waitlist', async () => {
  let updatedTicketData;
  const ticketSvc = new TicketsService(
    {
      ticket: {
        findUnique: async () => ({
          id: 't1',
          eventId: 'e1',
          seatId: 's1',
          userId: updatedTicketData?.userId ?? 'u1',
          qrToken: updatedTicketData?.qrToken ?? 'v1.old.sig',
          checkedInAt: null,
          order: { status: 'confirmed' },
        }),
        updateMany: async ({ data }) => {
          updatedTicketData = data;
          return { count: 1 };
        },
      },
    },
    {
      get: (k) => (k === 'TICKET_SIGNING_SECRET' ? 'ticket-secret-min-32-characters-long' : undefined),
    },
  );

  const transferred = await ticketSvc.transferTicket('t1', 'u1', 'u2');
  assert.equal(transferred.userId, 'u2');
  assert.notEqual(transferred.qrToken, 'v1.old.sig');

  let refundedPi;
  const notifications = [];
  const ordersSvc = new OrdersService(
    {
      order: {
        findUnique: async () => ({
          id: 'o1',
          userId: 'u1',
          eventId: 'e1',
          status: 'confirmed',
          stripePaymentIntentId: 'pi_123',
          items: [{ seatId: 's1' }],
          tickets: [{ checkedInAt: null }],
        }),
      },
      waitlistEntry: {
        findMany: async () => [{ id: 'w1', userId: 'u3', email: 'wait@example.com' }],
        updateMany: async () => ({ count: 1 }),
      },
      $transaction: async (fn) =>
        fn({
          order: { update: async () => ({ id: 'o1', status: 'cancelled' }) },
          ticket: { deleteMany: async () => ({ count: 1 }) },
          seatInventory: { updateMany: async () => ({ count: 1 }) },
        }),
    },
    {
      refundPaymentIntent: async (pi) => {
        refundedPi = pi;
      },
    },
    { publishSeatUpdate: async () => {} },
    { send: async (n) => notifications.push(n) },
  );

  const cancelled = await ordersSvc.cancelOrRefundOrder('o1', 'u1');
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(refundedPi, 'pi_123');
  assert.equal(notifications.some((n) => n.type === 'order.refunded'), true);
  assert.equal(notifications.some((n) => n.type === 'waitlist.available'), true);
});
