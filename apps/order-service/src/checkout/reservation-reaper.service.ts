import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import { SeatStatus } from '@ticketing/shared';
import { PrismaService } from '../prisma/prisma.service';
import { SeatEventsService } from '../events/seat-events.service';
import { StripeService } from '../stripe/stripe.service';

@Injectable()
@Processor('reservation-reaper')
export class ReservationReaperService extends WorkerHost implements OnModuleInit {
  private readonly logger = new Logger(ReservationReaperService.name);

  constructor(
    @InjectQueue('reservation-reaper') private readonly reaperQueue: Queue,
    private readonly prisma: PrismaService,
    private readonly seatEvents: SeatEventsService,
    private readonly stripeService: StripeService,
  ) {
    super();
  }

  async onModuleInit() {
    await this.reaperQueue.add(
      'reap-expired-orders',
      {},
      {
        jobId: 'reap-expired-orders-repeat',
        repeat: { every: 30_000 },
        removeOnComplete: true,
        removeOnFail: 10,
      },
    );
  }

  async process(_job: Job) {
    const expiredOrders = await this.prisma.order.findMany({
      where: {
        status: 'awaiting_payment',
        expiresAt: { lt: new Date() },
      },
      include: { items: true },
      take: 50,
    });

    for (const order of expiredOrders) {
      if (order.stripePaymentIntentId) {
        await this.stripeService.cancelPaymentIntent(order.stripePaymentIntentId);
      }

      const releasedSeats = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.order.updateMany({
          where: { id: order.id, status: 'awaiting_payment' },
          data: { status: 'cancelled' },
        });
        if (updated.count === 0) return [];

        await tx.checkoutJob?.updateMany({
          where: { orderId: order.id },
          data: { clientSecret: null },
        });

        const seatIds = order.items.map((item) => item.seatId);
        await tx.seatInventory.updateMany({
          where: {
            eventId: order.eventId,
            seatId: { in: seatIds },
            reservedOrderId: order.id,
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

      for (const seatId of releasedSeats) {
        await this.seatEvents.publishSeatUpdate({
          eventId: order.eventId,
          seatId,
          status: SeatStatus.AVAILABLE,
        });
      }

      if (releasedSeats.length > 0) {
        this.logger.log(
          `Cancelled expired order ${order.id} and released ${releasedSeats.length} reserved seat(s)`,
        );
      }
    }
  }
}
