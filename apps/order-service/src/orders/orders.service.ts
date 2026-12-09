import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { SeatStatus } from '@ticketing/shared';
import { PrismaService } from '../prisma/prisma.service';
import { StripeService } from '../stripe/stripe.service';
import { SeatEventsService } from '../events/seat-events.service';
import { NotificationService } from '../notifications/notification.service';

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stripeService: StripeService,
    private readonly seatEvents: SeatEventsService,
    private readonly notifications: NotificationService,
  ) {}

  findUserOrders(userId: string) {
    return this.prisma.order.findMany({
      where: { userId },
      include: { items: true, tickets: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async cancelOrRefundOrder(orderId: string, userId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true, tickets: true },
    });
    if (!order || order.userId !== userId) {
      throw new NotFoundException('Order not found');
    }
    if (order.status === 'cancelled' || order.status === 'failed') {
      return order;
    }
    if (order.tickets.some((t) => t.checkedInAt !== null)) {
      throw new ConflictException('Cannot refund order after a ticket has been checked in');
    }

    if (order.stripePaymentIntentId) {
      if (order.status === 'confirmed') {
        await this.stripeService.refundPaymentIntent(
          order.stripePaymentIntentId,
          `refund_${order.id}`,
        );
      } else if (order.status === 'awaiting_payment') {
        await this.stripeService.cancelPaymentIntent(order.stripePaymentIntentId);
      }
    }

    const seatIds = order.items.map((item) => item.seatId);

    const updated = await this.prisma.$transaction(async (tx) => {
      const cancelledOrder = await tx.order.update({
        where: { id: orderId },
        data: { status: 'cancelled' },
        include: { items: true },
      });

      await tx.ticket.deleteMany({ where: { orderId } });

      await tx.seatInventory.updateMany({
        where: { eventId: order.eventId, seatId: { in: seatIds } },
        data: {
          status: 'available',
          heldBy: null,
          heldUntil: null,
          reservedOrderId: null,
          version: { increment: 1 },
        },
      });

      return cancelledOrder;
    });

    for (const seatId of seatIds) {
      await this.seatEvents.publishSeatUpdate({
        eventId: order.eventId,
        seatId,
        status: SeatStatus.AVAILABLE,
      });
    }

    await this.notifications.send({
      type: 'order.refunded',
      recipientUserId: userId,
      data: { orderId: order.id, eventId: order.eventId, seatCount: seatIds.length },
    });

    await this.notifyNextWaitlistBatch(order.eventId);

    return updated;
  }

  async joinWaitlist(eventId: string, userId: string, email: string) {
    return this.prisma.waitlistEntry.upsert({
      where: { eventId_userId: { eventId, userId } },
      update: { email },
      create: { eventId, userId, email },
    });
  }

  async notifyNextWaitlistBatch(eventId: string, limit = 5) {
    const entries = await this.prisma.waitlistEntry.findMany({
      where: { eventId, notifiedAt: null },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    if (entries.length === 0) return;

    const now = new Date();
    await this.prisma.waitlistEntry.updateMany({
      where: { id: { in: entries.map((e) => e.id) } },
      data: { notifiedAt: now },
    });

    for (const entry of entries) {
      await this.notifications.send({
        type: 'waitlist.available',
        recipientUserId: entry.userId,
        recipientEmail: entry.email,
        data: { eventId },
      });
    }
  }

  async getEventAnalytics(eventId: string) {
    const [seats, orders, checkedInTickets] = await Promise.all([
      this.prisma.seatInventory.groupBy({
        by: ['status'],
        where: { eventId },
        _count: { _all: true },
      }),
      this.prisma.order.findMany({
        where: { eventId, status: 'confirmed' },
        select: { total: true, subtotalCents: true, feeCents: true, discountCents: true },
      }),
      this.prisma.ticket.count({
        where: { eventId, checkedInAt: { not: null } },
      }),
    ]);

    const counts: Record<string, number> = { available: 0, held: 0, reserved: 0, sold: 0 };
    for (const group of seats) {
      counts[group.status] = group._count._all;
    }
    const totalSeats = Object.values(counts).reduce((sum, n) => sum + n, 0);
    const grossRevenueCents = orders.reduce(
      (sum, o) => sum + Math.round(Number(o.total) * 100),
      0,
    );

    return {
      eventId,
      totalSeats,
      ...counts,
      confirmedOrders: orders.length,
      grossRevenueCents,
      checkedInTickets,
    };
  }

  async getAttendeesCsv(eventId: string): Promise<string> {
    const tickets = await this.prisma.ticket.findMany({
      where: { eventId, order: { status: 'confirmed' } },
      orderBy: { label: 'asc' },
    });
    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const rows = [
      'ticketId,seatId,label,orderId,userId,checkedInAt',
      ...tickets.map((t) =>
        [
          escape(t.id),
          escape(t.seatId),
          escape(t.label),
          escape(t.orderId),
          escape(t.userId),
          escape(t.checkedInAt ? t.checkedInAt.toISOString() : ''),
        ].join(','),
      ),
    ];
    return rows.join('\n');
  }
}
