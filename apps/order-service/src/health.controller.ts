import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from './prisma/prisma.service';
import { RedisService } from './redis/redis.service';

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Get('live')
  live() {
    return { status: 'ok', service: 'order-service' };
  }

  @Get('ready')
  async ready() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      const pong = await this.redis.client.ping();
      if (pong !== 'PONG') throw new Error('Redis ping failed');
      return { status: 'ready', service: 'order-service', postgres: 'up', redis: 'up' };
    } catch {
      throw new ServiceUnavailableException({ status: 'not_ready' });
    }
  }
}
