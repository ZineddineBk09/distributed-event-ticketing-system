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
    logger: new JsonLoggerService('catalog-service'),
  });
  app.use(requestContextMiddleware);
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();
  app.enableCors({ origin: getCorsOrigins(), credentials: true });
  const port = process.env.CATALOG_PORT || 3002;
  await app.listen(port);
  new Logger('Bootstrap').log(`Catalog service running on port ${port}`);
}

bootstrap();
