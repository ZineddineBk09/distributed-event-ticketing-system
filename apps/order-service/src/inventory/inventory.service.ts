import { Injectable, ConflictException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { SeatEventsService } from '../events/seat-events.service';
import { InitInventoryInput, SeatStatus } from '@ticketing/shared';

const RELEASE_IF_OWNER_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0
`;

interface RawSeatRow {
  id: string;
  event_id: string;
  seat_id: string;
  label: string;
  price: unknown;
  status: 'available' | 'held' | 'reserved' | 'sold';
  held_by: string | null;
  held_until: Date | null;
  reserved_order_id: string | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

@Injectable()
export class InventoryService {
  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
    private seatEvents: SeatEventsService,
    private config: ConfigService,
  ) {}

  private getHoldTtlSeconds(): number {
    const raw = this.config.get<string | number>('SEAT_HOLD_TTL', 600);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 600;
  }

  private mapRawSeat(row: RawSeatRow) {
    return {
      id: row.id,
      eventId: row.event_id,
      seatId: row.seat_id,
      label: row.label,
      price: row.price,
      status: row.status,
      heldBy: row.held_by,
      heldUntil: row.held_until,
      reservedOrderId: row.reserved_order_id,
      version: row.version,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async initInventory(input: InitInventoryInput) {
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

    const existing = await this.prisma.seatInventory.count({
      where: { eventId: input.eventId },
    });
    if (existing > 0) {
      if (existing !== seats.length) {
        throw new ConflictException(
          `Inventory mismatch for event ${input.eventId}: expected ${seats.length}, found ${existing}`,
        );
      }
      return { message: 'Inventory already initialized', count: existing };
    }

    await this.prisma.seatInventory.createMany({ data: seats, skipDuplicates: true });
    await this.redis.client.del(`event:closed:${input.eventId}`);
    return { message: 'Inventory initialized', count: seats.length };
  }

  async closeEventInventory(eventId: string) {
    await this.redis.client.set(`event:closed:${eventId}`, '1');

    const releasedSeats = await this.prisma.$queryRaw<Array<{ seat_id: string }>>`
      UPDATE seat_inventory
      SET status = 'available',
          held_by = NULL,
          held_until = NULL,
          version = version + 1,
          updated_at = NOW()
      WHERE event_id = ${eventId}
        AND status = 'held'
      RETURNING seat_id
    `;

    for (const seat of releasedSeats) {
      await this.redis.client.del(this.redis.seatKey(eventId, seat.seat_id));
      await this.seatEvents.publishSeatUpdate({
        eventId,
        seatId: seat.seat_id,
        status: SeatStatus.AVAILABLE,
      });
    }

    return { closed: true, releasedHolds: releasedSeats.length };
  }

  async getEventSeats(eventId: string, viewerUserId?: string) {
    const cacheKey = `seatmap:snapshot:${eventId}`;
    let seats: Array<{
      id: string;
      eventId: string;
      seatId: string;
      label: string;
      price: unknown;
      status: 'available' | 'held' | 'reserved' | 'sold';
      heldBy: string | null;
      heldUntil: string | Date | null;
    }> | null = null;

    if (typeof this.redis.client?.get === 'function') {
      const cached = await this.redis.client.get(cacheKey);
      if (cached) {
        try {
          seats = JSON.parse(cached);
        } catch {
          seats = null;
        }
      }
    }

    if (!seats) {
      const dbSeats = await this.prisma.seatInventory.findMany({
        where: { eventId },
        orderBy: { label: 'asc' },
      });
      seats = dbSeats.map((s) => ({
        id: s.id,
        eventId: s.eventId,
        seatId: s.seatId,
        label: s.label,
        price: s.price,
        status: s.status,
        heldBy: s.heldBy,
        heldUntil: s.heldUntil ? s.heldUntil.toISOString() : null,
      }));
      if (typeof this.redis.client?.set === 'function') {
        await this.redis.client.set(cacheKey, JSON.stringify(seats), 'EX', 60);
      }
    }

    const now = Date.now();
    return seats.map((seat) => {
      const heldUntilMs = seat.heldUntil ? new Date(seat.heldUntil).getTime() : null;
      const isExpiredHold = seat.status === 'held' && heldUntilMs !== null && heldUntilMs < now;
      const effectiveStatus = isExpiredHold ? ('available' as const) : seat.status;
      const isHeldByMe = Boolean(
        viewerUserId && !isExpiredHold && seat.heldBy && seat.heldBy === viewerUserId,
      );

      return {
        id: seat.id,
        eventId: seat.eventId,
        seatId: seat.seatId,
        label: seat.label,
        price: seat.price,
        status: effectiveStatus,
        heldBy: isHeldByMe ? seat.heldBy : null,
        isHeldByMe,
        heldUntil: isExpiredHold ? null : seat.heldUntil,
      };
    });
  }

  private getMaxHeldSeatsPerUser(): number {
    const raw = this.config.get<string | number>('MAX_HELD_SEATS_PER_USER', 8);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 8;
  }

  async holdSeat(eventId: string, seatId: string, userId: string) {
    if (await this.redis.client.get(`event:closed:${eventId}`)) {
      throw new ConflictException('Event is closed for ticket sales');
    }

    const maxHolds = this.getMaxHeldSeatsPerUser();
    if (typeof this.prisma.seatInventory?.count === 'function') {
      const existingSeat = await this.prisma.seatInventory.findUnique({
        where: { eventId_seatId: { eventId, seatId } },
      });
      const alreadyHeldByUser =
        existingSeat?.status === 'held' &&
        existingSeat.heldBy === userId &&
        (!existingSeat.heldUntil || existingSeat.heldUntil > new Date());
      if (!alreadyHeldByUser) {
        const activeCount = await this.prisma.seatInventory.count({
          where: {
            eventId,
            status: 'held',
            heldBy: userId,
            heldUntil: { gt: new Date() },
          },
        });
        if (activeCount >= maxHolds) {
          throw new ConflictException(`Cannot hold more than ${maxHolds} seats per event`);
        }
      }
    }

    const ttl = this.getHoldTtlSeconds();
    const heldUntil = new Date(Date.now() + ttl * 1000);
    const key = this.redis.seatKey(eventId, seatId);

    const updated = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<RawSeatRow[]>`
        UPDATE seat_inventory
        SET status = 'held',
            held_by = ${userId},
            held_until = ${heldUntil},
            version = version + 1,
            updated_at = NOW()
        WHERE event_id = ${eventId}
          AND seat_id = ${seatId}
          AND (
            status = 'available'
            OR (status = 'held' AND (held_by = ${userId} OR held_until < NOW()))
          )
        RETURNING id, event_id, seat_id, label, price, status, held_by, held_until, reserved_order_id, version, created_at, updated_at
      `;

      if (rows.length === 0) {
        return null;
      }

      await this.redis.client.set(key, userId, 'EX', ttl);
      return this.mapRawSeat(rows[0]);
    });

    if (!updated) {
      const seat = await this.prisma.seatInventory.findUnique({
        where: { eventId_seatId: { eventId, seatId } },
      });
      if (!seat) {
        throw new NotFoundException('Seat not found');
      }
      if (seat.status === 'sold' || seat.status === 'reserved') {
        throw new ConflictException(`Seat already ${seat.status}`);
      }
      throw new ConflictException('Seat is held by another user');
    }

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
    const key = this.redis.seatKey(eventId, seatId);

    const rows = await this.prisma.$queryRaw<RawSeatRow[]>`
      UPDATE seat_inventory
      SET status = 'available',
          held_by = NULL,
          held_until = NULL,
          version = version + 1,
          updated_at = NOW()
      WHERE event_id = ${eventId}
        AND seat_id = ${seatId}
        AND status = 'held'
        AND held_by = ${userId}
      RETURNING id, event_id, seat_id, label, price, status, held_by, held_until, reserved_order_id, version, created_at, updated_at
    `;

    if (rows.length === 0) {
      const seat = await this.prisma.seatInventory.findUnique({
        where: { eventId_seatId: { eventId, seatId } },
      });
      if (!seat) {
        throw new NotFoundException('Seat not found');
      }
      if (seat.status === 'sold' || seat.status === 'reserved') {
        throw new ConflictException(`Cannot release ${seat.status} seat`);
      }
      if (seat.status === 'held' && seat.heldBy !== userId) {
        throw new ConflictException('Not your hold');
      }
      return seat;
    }

    await this.redis.client.eval(RELEASE_IF_OWNER_LUA, 1, key, userId);

    const updated = this.mapRawSeat(rows[0]);
    await this.seatEvents.publishSeatUpdate({
      eventId,
      seatId,
      status: SeatStatus.AVAILABLE,
    });

    return updated;
  }
}
