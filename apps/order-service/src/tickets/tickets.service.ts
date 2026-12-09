import * as crypto from 'crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';

const DEV_TICKET_SECRET = 'dev-ticket-signing-secret-change-in-production';

@Injectable()
export class TicketsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private getSigningSecret(): string {
    const secret = this.config.get<string>('TICKET_SIGNING_SECRET');
    if (this.config.get<string>('NODE_ENV') === 'production') {
      if (!secret || secret.length < 32) {
        throw new Error('TICKET_SIGNING_SECRET must be at least 32 characters in production');
      }
      return secret;
    }
    return secret && secret.length > 0 ? secret : DEV_TICKET_SECRET;
  }

  signTicketToken(params: { ticketId: string; eventId: string; seatId: string }): string {
    const nonce = crypto.randomBytes(8).toString('hex');
    const payload = Buffer.from(
      JSON.stringify({
        tid: params.ticketId,
        eid: params.eventId,
        sid: params.seatId,
        n: nonce,
      }),
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.getSigningSecret())
      .update(payload)
      .digest('base64url');
    return `v1.${payload}.${sig}`;
  }

  verifyTicketToken(token: string): { ticketId: string; eventId: string; seatId: string } | null {
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] !== 'v1') return null;

    const [, payload, sig] = parts;
    const expected = crypto
      .createHmac('sha256', this.getSigningSecret())
      .update(payload)
      .digest('base64url');

    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    try {
      const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
        tid?: string;
        eid?: string;
        sid?: string;
      };
      if (!parsed.tid || !parsed.eid || !parsed.sid) return null;
      return { ticketId: parsed.tid, eventId: parsed.eid, seatId: parsed.sid };
    } catch {
      return null;
    }
  }

  async issueTicketsForOrder(
    tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
    order: {
      id: string;
      eventId: string;
      userId: string;
      items: Array<{ seatId: string; label: string }>;
    },
  ) {
    const tickets = [];
    for (const item of order.items) {
      const ticketId = crypto.randomUUID();
      const qrToken = this.signTicketToken({
        ticketId,
        eventId: order.eventId,
        seatId: item.seatId,
      });
      const created = await tx.ticket.create({
        data: {
          id: ticketId,
          orderId: order.id,
          eventId: order.eventId,
          userId: order.userId,
          seatId: item.seatId,
          label: item.label,
          qrToken,
        },
      });
      tickets.push(created);
    }
    return tickets;
  }

  async verifyAndCheckIn(qrToken: string, scannerUserId: string) {
    const verified = this.verifyTicketToken(qrToken);
    if (!verified) {
      throw new BadRequestException('Invalid or tampered ticket QR code');
    }

    const now = new Date();
    const updated = await this.prisma.ticket.updateMany({
      where: {
        id: verified.ticketId,
        qrToken,
        checkedInAt: null,
        order: { status: 'confirmed' },
      },
      data: {
        checkedInAt: now,
        checkedInBy: scannerUserId,
      },
    });

    if (updated.count === 0) {
      const existing = await this.prisma.ticket.findUnique({
        where: { id: verified.ticketId },
        include: { order: true },
      });
      if (!existing || existing.qrToken !== qrToken) {
        throw new NotFoundException('Ticket not found');
      }
      if (existing.order?.status !== 'confirmed') {
        throw new ConflictException(`Ticket is invalid (order status: ${existing.order?.status})`);
      }
      if (existing.checkedInAt) {
        throw new ConflictException(
          `Ticket already checked in at ${existing.checkedInAt.toISOString()}`,
        );
      }
      throw new ConflictException('Ticket check-in failed');
    }

    const ticket = await this.prisma.ticket.findUnique({ where: { id: verified.ticketId } });
    return {
      valid: true,
      ticketId: ticket!.id,
      eventId: ticket!.eventId,
      seatId: ticket!.seatId,
      label: ticket!.label,
      checkedInAt: ticket!.checkedInAt,
    };
  }

  async getUserTickets(userId: string) {
    return this.prisma.ticket.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async transferTicket(ticketId: string, currentUserId: string, recipientUserId: string) {
    if (currentUserId === recipientUserId) {
      throw new BadRequestException('Cannot transfer ticket to yourself');
    }

    const existing = await this.prisma.ticket.findUnique({
      where: { id: ticketId },
      include: { order: true },
    });
    if (!existing || existing.userId !== currentUserId) {
      throw new NotFoundException('Ticket not found');
    }
    if (existing.order?.status !== 'confirmed') {
      throw new ConflictException('Only confirmed tickets can be transferred');
    }
    if (existing.checkedInAt) {
      throw new ConflictException('Checked-in tickets cannot be transferred');
    }

    const newQrToken = this.signTicketToken({
      ticketId: existing.id,
      eventId: existing.eventId,
      seatId: existing.seatId,
    });

    const result = await this.prisma.ticket.updateMany({
      where: { id: ticketId, userId: currentUserId, checkedInAt: null },
      data: { userId: recipientUserId, qrToken: newQrToken },
    });
    if (result.count === 0) {
      throw new ConflictException('Ticket transfer failed');
    }

    return this.prisma.ticket.findUnique({ where: { id: ticketId } });
  }
}
