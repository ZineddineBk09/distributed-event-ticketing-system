import {
  BadRequestException,
  Controller,
  Headers,
  Logger,
  Post,
  RawBodyRequest,
  Req,
} from '@nestjs/common';
import { Request } from 'express';
import Stripe from 'stripe';
import { SeatStatus } from '@ticketing/shared';
import { PrismaService } from '../prisma/prisma.service';
import { StripeService } from './stripe.service';
import { SeatEventsService } from '../events/seat-events.service';
import { TicketsService } from '../tickets/tickets.service';
import { NotificationService } from '../notifications/notification.service';
import { SkipInternalAuth } from '../auth/internal-auth.guard';

@Controller('stripe')
export class StripeWebhookController {
  private readonly logger = new Logger(StripeWebhookController.name);

  constructor(
    private stripeService: StripeService,
    private prisma: PrismaService,
    private seatEvents: SeatEventsService,
    private ticketsService?: TicketsService,
    private notifications?: NotificationService,
  ) {}

  @SkipInternalAuth()
  @Post('webhook')
  async handleWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature: string,
  ) {
    const rawBody = req.rawBody;
    if (!rawBody) {
      throw new BadRequestException('Missing raw webhook body');
    }

    const event = this.stripeService.constructWebhookEvent(rawBody, signature);

    const outcome = await this.prisma.$transaction(async (tx) => {
      const alreadyProcessed = await tx.processedStripeEvent.findUnique({
        where: { id: event.id },
      });
      if (alreadyProcessed) {
        return { deduplicated: true, broadcasts: [] as Array<{ eventId: string; seatId: string; status: SeatStatus }> };
      }

      let broadcasts: Array<{ eventId: string; seatId: string; status: SeatStatus }> = [];

      if (event.type === 'payment_intent.succeeded') {
        const intent = event.data.object as Stripe.PaymentIntent;
        const orderId = intent.metadata?.orderId;
        if (orderId) {
          broadcasts = await this.confirmOrderAndSoldSeats(tx, orderId, intent);
        }
      } else if (
        event.type === 'payment_intent.payment_failed' ||
        event.type === 'payment_intent.canceled'
      ) {
        const intent = event.data.object as Stripe.PaymentIntent;
        const orderId = intent.metadata?.orderId;
        if (orderId) {
          broadcasts = await this.failOrderAndReleaseSeats(tx, orderId);
        }
      } else if (event.type === 'charge.refunded') {
        const charge = event.data.object as Stripe.Charge;
        const paymentIntentId =
          typeof charge.payment_intent === 'string'
            ? charge.payment_intent
            : charge.payment_intent?.id;
        if (paymentIntentId) {
          broadcasts = await this.refundOrderByPaymentIntent(tx, paymentIntentId);
        }
      }

      await tx.processedStripeEvent.create({
        data: { id: event.id, type: event.type },
      });

      return { deduplicated: false, broadcasts };
    });

    for (const seat of outcome.broadcasts) {
      await this.seatEvents.publishSeatUpdate({
        eventId: seat.eventId,
        seatId: seat.seatId,
        status: seat.status,
      });
    }

    return { received: true, ...(outcome.deduplicated ? { deduplicated: true } : {}) };
  }

  private async confirmOrderAndSoldSeats(
    tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
    orderId: string,
    intent: Stripe.PaymentIntent,
  ) {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });
    if (!order || order.status !== 'awaiting_payment') {
      return [];
    }

    const expectedCents = Math.round(Number(order.total) * 100);
    if (intent.currency !== 'usd' || intent.amount_received < expectedCents) {
      this.logger.error(
        `Payment mismatch for order ${orderId}: expected ${expectedCents} usd, got ${intent.amount_received} ${intent.currency}`,
      );
      throw new BadRequestException('Payment amount or currency mismatch');
    }

    await tx.order.update({
      where: { id: orderId },
      data: { status: 'confirmed' },
    });

    await tx.checkoutJob?.updateMany({
      where: { orderId },
      data: { clientSecret: null },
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

    if (this.ticketsService) {
      await this.ticketsService.issueTicketsForOrder(tx, {
        id: order.id,
        eventId: order.eventId,
        userId: order.userId,
        items: order.items,
      });
    }

    if (this.notifications) {
      await this.notifications.send({
        type: 'order.confirmed',
        recipientUserId: order.userId,
        data: { orderId: order.id, eventId: order.eventId, seatCount: seatIds.length },
      });
    }

    return seatIds.map((seatId) => ({
      eventId: order.eventId,
      seatId,
      status: SeatStatus.SOLD,
    }));
  }

  private async failOrderAndReleaseSeats(
    tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
    orderId: string,
  ) {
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

    await tx.checkoutJob?.updateMany({
      where: { orderId },
      data: { clientSecret: null },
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

    return seatIds.map((seatId) => ({
      eventId: order.eventId,
      seatId,
      status: SeatStatus.AVAILABLE,
    }));
  }

  private async refundOrderByPaymentIntent(
    tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
    paymentIntentId: string,
  ) {
    const order = await tx.order.findFirst({
      where: { stripePaymentIntentId: paymentIntentId },
      include: { items: true },
    });
    if (!order || order.status === 'cancelled') {
      return [];
    }

    await tx.order.update({
      where: { id: order.id },
      data: { status: 'cancelled' },
    });

    const seatIds = order.items.map((item) => item.seatId);
    await tx.seatInventory.updateMany({
      where: {
        eventId: order.eventId,
        seatId: { in: seatIds },
      },
      data: {
        status: 'available',
        heldBy: null,
        heldUntil: null,
        reservedOrderId: null,
        version: { increment: 1 },
      },
    });

    return seatIds.map((seatId) => ({
      eventId: order.eventId,
      seatId,
      status: SeatStatus.AVAILABLE,
    }));
  }
}
