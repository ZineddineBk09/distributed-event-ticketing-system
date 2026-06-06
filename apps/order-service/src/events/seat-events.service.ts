import { Injectable } from '@nestjs/common';
import { SeatStatus as SharedSeatStatus } from '@ticketing/shared';
import { RedisService } from '../redis/redis.service';
import { SeatsGateway } from '../websocket/seats.gateway';

@Injectable()
export class SeatEventsService {
  constructor(
    private redis: RedisService,
    private seatsGateway: SeatsGateway,
  ) {
    this.redis.sub.subscribe('seat-events');
    this.redis.sub.on('message', (_channel, message) => {
      try {
        const update = JSON.parse(message);
        this.seatsGateway.broadcastSeatUpdate(update);
      } catch {
        // ignore malformed messages
      }
    });
  }

  async publishSeatUpdate(update: {
    eventId: string;
    seatId: string;
    status: SharedSeatStatus;
    heldBy?: string;
    heldUntil?: string;
  }) {
    await this.redis.pub.publish('seat-events', JSON.stringify(update));
    this.seatsGateway.broadcastSeatUpdate(update);
  }
}
