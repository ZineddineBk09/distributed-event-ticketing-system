import { Injectable, ConflictException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { SeatEventsService } from '../events/seat-events.service';
import { InitInventoryInput } from '@ticketing/shared';
import { SeatStatus } from '@ticketing/shared';

@Injectable()
export class InventoryService {
  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
    private seatEvents: SeatEventsService,
    private config: ConfigService,
  ) {}

  async initInventory(input: InitInventoryInput) {
    const existing = await this.prisma.seatInventory.count({
      where: { eventId: input.eventId },
    });
    if (existing > 0) {
      return { message: 'Inventory already initialized', count: existing };
    }

    const seats = input.seatMap.sections.flatMap((section) =>
      section.rows.flatMap((row) =>
        row.seats.map((seat) => ({
          eventId: input.eventId,
          seatId: seat.id,
          label: `${section.name} ${row.label}${seat.label}`,
          price: seat.price,
          status: 'available' as const,
        })),
      ),
    );

    await this.prisma.seatInventory.createMany({ data: seats });
    return { message: 'Inventory initialized', count: seats.length };
  }

  async getEventSeats(eventId: string) {
    return this.prisma.seatInventory.findMany({
      where: { eventId },
      orderBy: { label: 'asc' },
    });
  }

  async holdSeat(eventId: string, seatId: string, userId: string) {
    const seat = await this.prisma.seatInventory.findUnique({
      where: { eventId_seatId: { eventId, seatId } },
    });
    if (!seat) throw new NotFoundException('Seat not found');
    if (seat.status === 'sold' || seat.status === 'reserved') {
      throw new ConflictException(`Seat already ${seat.status}`);
    }

    const ttl = this.config.get<number>('SEAT_HOLD_TTL', 600);
    const key = this.redis.seatKey(eventId, seatId);
    const heldUntil = new Date(Date.now() + ttl * 1000);

    const acquired = await this.redis.client.set(key, userId, 'EX', ttl, 'NX');
    if (!acquired) {
      const holder = await this.redis.client.get(key);
      if (holder === userId) {
        await this.redis.client.expire(key, ttl);
      } else {
        throw new ConflictException('Seat is held by another user');
      }
    }

    if (seat.status === 'held' && seat.heldBy !== userId) {
      await this.redis.client.del(key);
      throw new ConflictException('Seat is held by another user');
    }

    const updated = await this.prisma.seatInventory.update({
      where: { eventId_seatId: { eventId, seatId } },
      data: {
        status: 'held',
        heldBy: userId,
        heldUntil,
        version: { increment: 1 },
      },
    });

    await this.seatEvents.publishSeatUpdate({
      eventId,
      seatId,
      status: SeatStatus.HELD,
      heldBy: userId,
      heldUntil: heldUntil.toISOString(),
    });

    return updated;
  }

  async releaseSeat(eventId: string, seatId: string, userId: string) {
    const seat = await this.prisma.seatInventory.findUnique({
      where: { eventId_seatId: { eventId, seatId } },
    });
    if (!seat) throw new NotFoundException('Seat not found');
    if (seat.status === 'sold' || seat.status === 'reserved') {
      throw new ConflictException(`Cannot release ${seat.status} seat`);
    }

    const key = this.redis.seatKey(eventId, seatId);
    const holder = await this.redis.client.get(key);
    if (holder && holder !== userId) {
      throw new ConflictException('Not your hold');
    }

    await this.redis.client.del(key);

    const updated = await this.prisma.seatInventory.update({
      where: { eventId_seatId: { eventId, seatId } },
      data: {
        status: 'available',
        heldBy: null,
        heldUntil: null,
        version: { increment: 1 },
      },
    });

    await this.seatEvents.publishSeatUpdate({
      eventId,
      seatId,
      status: SeatStatus.AVAILABLE,
    });

    return updated;
  }
}
