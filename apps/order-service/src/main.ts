import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import {
  AllExceptionsFilter,
  JsonLoggerService,
  getCorsOrigins,
  requestContextMiddleware,
} from '@ticketing/shared/server';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    rawBody: true,
    logger: new JsonLoggerService('order-service'),
  });
  app.use(requestContextMiddleware);
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();
  app.enableCors({ origin: getCorsOrigins(), credentials: true });
  const port = process.env.ORDER_PORT || 3003;
  await app.listen(port);
  new Logger('Bootstrap').log(`Order service running on port ${port}`);
}

bootstrap();
