import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { GatewayController } from './gateway.controller';
import { ProxyService } from '../proxy/proxy.service';
import { AuthGuard } from '../auth/auth.guard';

@Module({
  imports: [
    HttpModule,
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 100 }]),
  ],
  controllers: [GatewayController],
  providers: [
    ProxyService,
    AuthGuard,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class GatewayModule {}
