import { Module } from '@nestjs/common';
import { InventoryController, SeatHoldController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { SeatEventsService } from '../events/seat-events.service';
import { WebsocketModule } from '../websocket/websocket.module';

@Module({
  imports: [WebsocketModule],
  controllers: [InventoryController, SeatHoldController],
  providers: [InventoryService, SeatEventsService],
  exports: [InventoryService, SeatEventsService],
})
export class InventoryModule {}
