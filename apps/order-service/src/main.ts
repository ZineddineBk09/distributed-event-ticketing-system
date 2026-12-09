import { NestFactory } from '@nestjs/core';
import { AllExceptionsFilter } from '@ticketing/shared/server';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableCors({ origin: '*' });
  const port = process.env.ORDER_PORT || 3003;
  await app.listen(port);
  console.log(`Order service running on port ${port}`);
}

bootstrap();
