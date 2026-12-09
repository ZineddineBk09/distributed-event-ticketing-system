import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { SeatEventsService } from '../events/seat-events.service';
import { StripeService } from '../stripe/stripe.service';
import { SeatStatus } from '@ticketing/shared';

export interface CheckoutJobData {
  jobId: string;
  userId: string;
  eventId: string;
  seatIds: string[];
  promoCode?: string;
  stripeCustomerId?: string;
}

@Injectable()
@Processor('checkout')
export class CheckoutProcessor extends WorkerHost {
  private readonly logger = new Logger(CheckoutProcessor.name);

  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
    private seatEvents: SeatEventsService,
    private stripeService: StripeService,
    private config: ConfigService,
  ) {
    super();
  }

  async process(job: Job<CheckoutJobData>) {
    const { jobId, userId, eventId, stripeCustomerId, promoCode } = job.data;
    const uniqueSeatIds = [...new Set(job.data.seatIds)].sort();

    await this.prisma.checkoutJob.update({
      where: { id: jobId },
      data: { status: 'processing' },
    });

    const reservationTtlSeconds = Number(this.config.get('PAYMENT_RESERVATION_TTL', 900)) || 900;
    const serviceFeeBps = Number(this.config.get('SERVICE_FEE_BPS', 500)) || 0;
    const taxRateBps = Number(this.config.get('TAX_RATE_BPS', 0)) || 0;
    let createdOrderId: string | null = null;
    let reservedSeatIds: string[] = [];

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const existingJob = await tx.checkoutJob.findUnique({ where: { id: jobId } });
        if (existingJob?.orderId) {
          const existingOrder = await tx.order.findUnique({
            where: { id: existingJob.orderId },
            include: { items: true },
          });
          if (existingOrder && existingOrder.status === 'awaiting_payment') {
            return {
              order: existingOrder,
              totalCents: Math.round(Number(existingOrder.total) * 100),
              expiresAt: existingOrder.expiresAt ?? new Date(Date.now() + reservationTtlSeconds * 1000),
              newlyReserved: false,
            };
          }
          throw new Error('Order is no longer awaiting payment');
        }

        const seats = await tx.$queryRaw<
          Array<{
            id: string;
            seat_id: string;
            label: string;
            price: unknown;
            status: string;
            held_by: string | null;
            held_until: Date | null;
          }>
        >`
          SELECT id, seat_id, label, price, status, held_by, held_until
          FROM seat_inventory
          WHERE event_id = ${eventId}
            AND seat_id = ANY(${uniqueSeatIds}::text[])
          ORDER BY seat_id ASC
          FOR UPDATE
        `;

        if (seats.length !== uniqueSeatIds.length) {
          throw new Error('One or more seats not found');
        }

        const now = new Date();
        for (const seat of seats) {
          if (seat.status === 'sold' || seat.status === 'reserved') {
            throw new Error(`Seat ${seat.seat_id} is no longer available`);
          }
          if (seat.status !== 'held' || seat.held_by !== userId) {
            throw new Error(`Seat ${seat.seat_id} is not held by you`);
          }
          if (seat.held_until && seat.held_until < now) {
            throw new Error(`Seat ${seat.seat_id} hold expired`);
          }

          const key = this.redis.seatKey(eventId, seat.seat_id);
          const holder = await this.redis.client.get(key);
          if (holder !== userId) {
            throw new Error(`Seat ${seat.seat_id} hold expired`);
          }
        }

        const subtotalCents = seats.reduce((sum, s) => sum + Math.round(Number(s.price) * 100), 0);
        let discountCents = 0;
        let appliedPromoCode: string | null = null;

        if (promoCode) {
          const normalized = promoCode.trim().toUpperCase();
          const promo = await tx.promoCode?.findUnique({ where: { code: normalized } });
          if (!promo) {
            throw new Error(`Promo code ${normalized} is invalid`);
          }
          if (promo.eventId && promo.eventId !== eventId) {
            throw new Error(`Promo code ${normalized} is not valid for this event`);
          }
          if (promo.expiresAt && promo.expiresAt < now) {
            throw new Error(`Promo code ${normalized} has expired`);
          }
          if (promo.maxUses !== null && promo.usedCount >= promo.maxUses) {
            throw new Error(`Promo code ${normalized} usage limit reached`);
          }
          const updated = await tx.promoCode.updateMany({
            where: {
              id: promo.id,
              ...(promo.maxUses !== null ? { usedCount: { lt: promo.maxUses } } : {}),
            },
            data: { usedCount: { increment: 1 } },
          });
          if (updated.count === 0) {
            throw new Error(`Promo code ${normalized} usage limit reached`);
          }
          discountCents = Math.round((subtotalCents * promo.percentOff) / 100);
          appliedPromoCode = normalized;
        }

        const discountedSubtotal = Math.max(0, subtotalCents - discountCents);
        const feeCents = Math.round((discountedSubtotal * serviceFeeBps) / 10_000);
        const taxCents = Math.round(((discountedSubtotal + feeCents) * taxRateBps) / 10_000);
        const totalCents = Math.max(0, discountedSubtotal + feeCents + taxCents);
        const total = totalCents / 100;
        const expiresAt = new Date(Date.now() + reservationTtlSeconds * 1000);

        const order = await tx.order.create({
          data: {
            userId,
            eventId,
            status: 'awaiting_payment',
            subtotalCents,
            discountCents,
            feeCents,
            taxCents,
            promoCode: appliedPromoCode,
            total,
            expiresAt,
            items: {
              create: seats.map((s) => ({
                seatId: s.seat_id,
                label: s.label,
                price: Number(s.price),
              })),
            },
          },
          include: { items: true },
        });

        await tx.seatInventory.updateMany({
          where: { eventId, seatId: { in: uniqueSeatIds } },
          data: {
            status: 'reserved',
            reservedOrderId: order.id,
            heldBy: userId,
            heldUntil: expiresAt,
            version: { increment: 1 },
          },
        });

        await tx.checkoutJob.update({
          where: { id: jobId },
          data: { orderId: order.id },
        });

        return { order, totalCents, expiresAt, newlyReserved: true };
      });

      createdOrderId = result.order.id;
      reservedSeatIds = result.order.items.map((item) => item.seatId);

      if (result.newlyReserved) {
        for (const seatId of reservedSeatIds) {
          await this.redis.client.del(this.redis.seatKey(eventId, seatId));
          await this.seatEvents.publishSeatUpdate({
            eventId,
            seatId,
            status: SeatStatus.RESERVED,
            heldBy: userId,
            heldUntil: result.expiresAt.toISOString(),
          });
        }
      }

      const payment = await this.stripeService.createPaymentIntent({
        amount: result.totalCents,
        orderId: result.order.id,
        userId,
        stripeCustomerId,
        idempotencyKey: `pi_order_${result.order.id}`,
      });

      await this.prisma.order.update({
        where: { id: result.order.id },
        data: { stripePaymentIntentId: payment.paymentIntentId },
      });

      await this.prisma.checkoutJob.update({
        where: { id: jobId },
        data: {
          status: 'completed',
          orderId: result.order.id,
          clientSecret: payment.clientSecret,
        },
      });

      return { orderId: result.order.id, clientSecret: payment.clientSecret };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Checkout failed';
      const maxAttempts = job.opts.attempts ?? 1;
      const isFinalAttempt = job.attemptsMade + 1 >= maxAttempts;

      if (!isFinalAttempt) {
        this.logger.warn(
          `Checkout job ${jobId} attempt ${job.attemptsMade + 1}/${maxAttempts} failed: ${message}`,
        );
        throw error;
      }

      this.logger.error(`Checkout job ${jobId} permanently failed: ${message}`);

      if (createdOrderId) {
        await this.compensateFailedCheckout(createdOrderId, eventId, reservedSeatIds);
      }

      await this.prisma.checkoutJob.update({
        where: { id: jobId },
        data: { status: 'failed', errorMessage: message },
      });
      throw error;
    }
  }

  private async compensateFailedCheckout(orderId: string, eventId: string, seatIds: string[]) {
    const released = await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order || order.status !== 'awaiting_payment') return [];

      await tx.order.update({
        where: { id: orderId },
        data: { status: 'failed' },
      });

      await tx.seatInventory.updateMany({
        where: {
          eventId,
          seatId: { in: seatIds },
          reservedOrderId: orderId,
          status: 'reserved',
        },
        data: {
          status: 'available',
          heldBy: null,
          heldUntil: null,
          reservedOrderId: null,
          version: { increment: 1 },
        },
      });

      return seatIds;
    });

    for (const seatId of released) {
      await this.seatEvents.publishSeatUpdate({
        eventId,
        seatId,
        status: SeatStatus.AVAILABLE,
      });
    }
  }
}
