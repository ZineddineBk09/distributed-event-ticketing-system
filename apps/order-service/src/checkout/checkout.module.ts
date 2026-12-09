import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { CheckoutController } from './checkout.controller';
import { CheckoutService } from './checkout.service';
import { CheckoutProcessor } from './checkout.processor';
import { ReservationReaperService } from './reservation-reaper.service';
import { InventoryModule } from '../inventory/inventory.module';
import { StripeModule } from '../stripe/stripe.module';

const workersEnabled = process.env.ORDER_ENABLE_WORKERS !== 'false';

@Module({
  imports: [
    BullModule.registerQueue({ name: 'checkout' }, { name: 'reservation-reaper' }),
    InventoryModule,
    StripeModule,
  ],
  controllers: [CheckoutController],
  providers: [
    CheckoutService,
    ...(workersEnabled ? [CheckoutProcessor, ReservationReaperService] : []),
  ],
})
export class CheckoutModule {}
