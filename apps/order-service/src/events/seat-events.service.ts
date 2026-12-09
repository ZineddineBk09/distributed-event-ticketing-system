import { Injectable, Optional } from '@nestjs/common';
import { SeatStatus as SharedSeatStatus } from '@ticketing/shared';
import { RedisService } from '../redis/redis.service';
import { SeatsGateway } from '../websocket/seats.gateway';

@Injectable()
export class SeatEventsService {
  constructor(
    private redis: RedisService,
    @Optional() private seatsGateway?: SeatsGateway,
  ) {
    if (this.seatsGateway) {
      this.redis.sub.subscribe('seat-events');
      this.redis.sub.on('message', (_channel, message) => {
        try {
          const update = JSON.parse(message);
          this.seatsGateway?.broadcastSeatUpdate(update);
        } catch {
          // ignore malformed messages
        }
      });
    }
  }

  async publishSeatUpdate(update: {
    eventId: string;
    seatId: string;
    status: SharedSeatStatus;
    heldBy?: string;
    heldUntil?: string;
  }) {
    if (typeof this.redis.client?.del === 'function') {
      await this.redis.client.del(`seatmap:snapshot:${update.eventId}`);
    }
    await this.redis.pub.publish('seat-events', JSON.stringify(update));
  }
}
