import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import { SeatStatus } from '@ticketing/shared';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { SeatEventsService } from '../events/seat-events.service';

@Injectable()
@Processor('hold-reaper')
export class HoldReaperService extends WorkerHost implements OnModuleInit {
  private readonly logger = new Logger(HoldReaperService.name);

  constructor(
    @InjectQueue('hold-reaper') private readonly reaperQueue: Queue,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly seatEvents: SeatEventsService,
  ) {
    super();
  }

  async onModuleInit() {
    await this.reaperQueue.add(
      'reap-expired-holds',
      {},
      {
        jobId: 'reap-expired-holds-repeat',
        repeat: { every: 15_000 },
        removeOnComplete: true,
        removeOnFail: 10,
      },
    );
  }

  async process(_job: Job) {
    const expiredSeats = await this.prisma.$queryRaw<
      Array<{ event_id: string; seat_id: string }>
    >`
      UPDATE seat_inventory
      SET status = 'available',
          held_by = NULL,
          held_until = NULL,
          version = version + 1,
          updated_at = NOW()
      WHERE id IN (
        SELECT id
        FROM seat_inventory
        WHERE status = 'held'
          AND held_until < NOW()
        LIMIT 100
        FOR UPDATE SKIP LOCKED
      )
      RETURNING event_id, seat_id
    `;

    for (const seat of expiredSeats) {
      await this.redis.client.del(this.redis.seatKey(seat.event_id, seat.seat_id));
      await this.seatEvents.publishSeatUpdate({
        eventId: seat.event_id,
        seatId: seat.seat_id,
        status: SeatStatus.AVAILABLE,
      });
    }

    if (expiredSeats.length > 0) {
      this.logger.log(`Reaped ${expiredSeats.length} expired seat hold(s)`);
    }
  }
}
