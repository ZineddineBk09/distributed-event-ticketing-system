import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { InventoryController, SeatHoldController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { HoldReaperService } from './hold-reaper.service';
import { SeatEventsService } from '../events/seat-events.service';
import { WebsocketModule } from '../websocket/websocket.module';

const workersEnabled = process.env.ORDER_ENABLE_WORKERS !== 'false';

@Module({
  imports: [WebsocketModule, BullModule.registerQueue({ name: 'hold-reaper' })],
  controllers: [InventoryController, SeatHoldController],
  providers: [
    InventoryService,
    SeatEventsService,
    ...(workersEnabled ? [HoldReaperService] : []),
  ],
  exports: [InventoryService, SeatEventsService],
})
export class InventoryModule {}
