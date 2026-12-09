import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';

@Controller('health')
export class HealthController {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  @Get('live')
  live() {
    return { status: 'ok', service: 'catalog-service' };
  }

  @Get('ready')
  async ready() {
    try {
      if (this.connection.readyState !== 1 || !this.connection.db) {
        throw new Error('MongoDB not connected');
      }
      await this.connection.db.admin().ping();
      return { status: 'ready', service: 'catalog-service', mongodb: 'up' };
    } catch {
      throw new ServiceUnavailableException({ status: 'not_ready', mongodb: 'down' });
    }
  }
}
