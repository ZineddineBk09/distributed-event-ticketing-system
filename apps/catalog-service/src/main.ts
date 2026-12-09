import { NestFactory } from '@nestjs/core';
import { AllExceptionsFilter } from '@ticketing/shared/server';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableCors();
  const port = process.env.CATALOG_PORT || 3002;
  await app.listen(port);
  console.log(`Catalog service running on port ${port}`);
}

bootstrap();
