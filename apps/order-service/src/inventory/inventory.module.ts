import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { InventoryController, SeatHoldController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { HoldReaperService } from './hold-reaper.service';
import { SeatEventsService } from '../events/seat-events.service';
import { WebsocketModule } from '../websocket/websocket.module';

@Module({
  imports: [WebsocketModule, BullModule.registerQueue({ name: 'hold-reaper' })],
  controllers: [InventoryController, SeatHoldController],
  providers: [InventoryService, HoldReaperService, SeatEventsService],
  exports: [InventoryService, SeatEventsService],
})
export class InventoryModule {}
