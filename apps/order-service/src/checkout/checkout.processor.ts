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
    const { jobId, userId, eventId, seatIds, stripeCustomerId } = job.data;

    await this.prisma.checkoutJob.update({
      where: { id: jobId },
      data: { status: 'processing' },
    });

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const seats = await tx.$queryRaw<
          Array<{
            id: string;
            seat_id: string;
            label: string;
            price: unknown;
            status: string;
            held_by: string | null;
          }>
        >`
          SELECT id, seat_id, label, price, status, held_by
          FROM seat_inventory
          WHERE event_id = ${eventId}
            AND seat_id = ANY(${seatIds}::text[])
          FOR UPDATE
        `;

        if (seats.length !== seatIds.length) {
          throw new Error('One or more seats not found');
        }

        for (const seat of seats) {
          if (seat.status === 'sold') {
            throw new Error(`Seat ${seat.seat_id} is already sold`);
          }
          if (seat.status !== 'held' || seat.held_by !== userId) {
            throw new Error(`Seat ${seat.seat_id} is not held by you`);
          }

          const key = this.redis.seatKey(eventId, seat.seat_id);
          const holder = await this.redis.client.get(key);
          if (holder !== userId) {
            throw new Error(`Seat ${seat.seat_id} hold expired`);
          }
        }

        const total = seats.reduce((sum, s) => sum + Number(s.price), 0);

        const order = await tx.order.create({
          data: {
            userId,
            eventId,
            status: 'awaiting_payment',
            total,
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
          where: { eventId, seatId: { in: seatIds } },
          data: { status: 'sold', heldBy: null, heldUntil: null },
        });

        return { order, total, seats };
      });

      for (const seatId of seatIds) {
        await this.redis.client.del(this.redis.seatKey(eventId, seatId));
        await this.seatEvents.publishSeatUpdate({
          eventId,
          seatId,
          status: SeatStatus.SOLD,
        });
      }

      const payment = await this.stripeService.createPaymentIntent({
        amount: Math.round(Number(result.total) * 100),
        orderId: result.order.id,
        userId,
        stripeCustomerId,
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
      this.logger.error(`Checkout job ${jobId} failed: ${message}`);
      await this.prisma.checkoutJob.update({
        where: { id: jobId },
        data: { status: 'failed', errorMessage: message },
      });
      throw error;
    }
  }
}
