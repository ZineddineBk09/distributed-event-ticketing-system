import { Controller, Headers, Post, RawBodyRequest, Req } from '@nestjs/common';
import { Request } from 'express';
import { SeatStatus } from '@ticketing/shared';
import { PrismaService } from '../prisma/prisma.service';
import { StripeService } from './stripe.service';
import { SeatEventsService } from '../events/seat-events.service';

@Controller('stripe')
export class StripeWebhookController {
  constructor(
    private stripeService: StripeService,
    private prisma: PrismaService,
    private seatEvents: SeatEventsService,
  ) {}

  @Post('webhook')
  async handleWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature: string,
  ) {
    const rawBody = req.rawBody;
    if (!rawBody) {
      return { received: false };
    }

    const event = this.stripeService.constructWebhookEvent(rawBody, signature);

    if (!event) {
      const body = req.body as {
        type?: string;
        data?: { object?: { metadata?: { orderId?: string } } };
      };
      const orderId = body?.data?.object?.metadata?.orderId;
      if (orderId && body?.type === 'payment_intent.succeeded') {
        await this.confirmOrderAndSoldSeats(orderId);
      } else if (
        orderId &&
        (body?.type === 'payment_intent.payment_failed' || body?.type === 'payment_intent.canceled')
      ) {
        await this.failOrderAndReleaseSeats(orderId);
      }
      return { received: true, mode: 'mock' };
    }

    if (event.type === 'payment_intent.succeeded') {
      const intent = event.data.object as { metadata?: { orderId?: string } };
      const orderId = intent.metadata?.orderId;
      if (orderId) {
        await this.confirmOrderAndSoldSeats(orderId);
      }
    } else if (
      event.type === 'payment_intent.payment_failed' ||
      event.type === 'payment_intent.canceled'
    ) {
      const intent = event.data.object as { metadata?: { orderId?: string } };
      const orderId = intent.metadata?.orderId;
      if (orderId) {
        await this.failOrderAndReleaseSeats(orderId);
      }
    }

    return { received: true };
  }

  private async confirmOrderAndSoldSeats(orderId: string) {
    const seatsToBroadcast = await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: { items: true },
      });
      if (!order || order.status !== 'awaiting_payment') {
        return [];
      }

      await tx.order.update({
        where: { id: orderId },
        data: { status: 'confirmed' },
      });

      const seatIds = order.items.map((item) => item.seatId);
      await tx.seatInventory.updateMany({
        where: {
          eventId: order.eventId,
          seatId: { in: seatIds },
          reservedOrderId: orderId,
        },
        data: {
          status: 'sold',
          heldBy: null,
          heldUntil: null,
          reservedOrderId: null,
          version: { increment: 1 },
        },
      });

      return seatIds.map((seatId) => ({ eventId: order.eventId, seatId }));
    });

    for (const seat of seatsToBroadcast) {
      await this.seatEvents.publishSeatUpdate({
        eventId: seat.eventId,
        seatId: seat.seatId,
        status: SeatStatus.SOLD,
      });
    }
  }

  private async failOrderAndReleaseSeats(orderId: string) {
    const seatsToBroadcast = await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: { items: true },
      });
      if (!order || order.status !== 'awaiting_payment') {
        return [];
      }

      await tx.order.update({
        where: { id: orderId },
        data: { status: 'failed' },
      });

      const seatIds = order.items.map((item) => item.seatId);
      await tx.seatInventory.updateMany({
        where: {
          eventId: order.eventId,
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

      return seatIds.map((seatId) => ({ eventId: order.eventId, seatId }));
    });

    for (const seat of seatsToBroadcast) {
      await this.seatEvents.publishSeatUpdate({
        eventId: seat.eventId,
        seatId: seat.seatId,
        status: SeatStatus.AVAILABLE,
      });
    }
  }
}
