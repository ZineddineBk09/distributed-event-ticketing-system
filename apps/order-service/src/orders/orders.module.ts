import { Module } from '@nestjs/common';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { InventoryModule } from '../inventory/inventory.module';
import { StripeModule } from '../stripe/stripe.module';

@Module({
  imports: [InventoryModule, StripeModule],
  controllers: [OrdersController],
  providers: [OrdersService],
})
export class OrdersModule {}
