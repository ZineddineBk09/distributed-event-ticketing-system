import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { JsonLoggerService } from '@ticketing/shared/server';
import { WorkerModule } from './worker.module';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(WorkerModule, {
    logger: new JsonLoggerService('order-worker'),
  });
  app.enableShutdownHooks();
  new Logger('WorkerBootstrap').log('Order BullMQ workers started');
}

bootstrap();
