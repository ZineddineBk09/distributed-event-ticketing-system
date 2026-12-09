import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { GatewayController } from './gateway.controller';
import { ProxyService } from '../proxy/proxy.service';
import { AuthGuard } from '../auth/auth.guard';
import { RedisThrottlerStorage } from './redis-throttler.storage';

@Module({
  imports: [
    HttpModule,
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        throttlers: [{ ttl: 60000, limit: 100 }],
        storage: new RedisThrottlerStorage(config),
      }),
    }),
  ],
  controllers: [GatewayController],
  providers: [
    ProxyService,
    AuthGuard,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class GatewayModule {}
