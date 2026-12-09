import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';
import { NotificationsModule } from './notifications/notifications.module';
import { StripeModule } from './stripe/stripe.module';
import { SeatEventsService } from './events/seat-events.service';
import { CheckoutProcessor } from './checkout/checkout.processor';
import { ReservationReaperService } from './checkout/reservation-reaper.service';
import { HoldReaperService } from './inventory/hold-reaper.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: { url: config.get<string>('REDIS_URL', 'redis://localhost:6379') },
      }),
    }),
    BullModule.registerQueue(
      { name: 'checkout' },
      { name: 'hold-reaper' },
      { name: 'reservation-reaper' },
    ),
    PrismaModule,
    RedisModule,
    NotificationsModule,
    StripeModule,
  ],
  providers: [
    SeatEventsService,
    CheckoutProcessor,
    HoldReaperService,
    ReservationReaperService,
  ],
})
export class WorkerModule {}
