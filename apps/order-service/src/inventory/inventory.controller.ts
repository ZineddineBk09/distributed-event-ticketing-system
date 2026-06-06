import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { InventoryService } from './inventory.service';
import { initInventorySchema } from '@ticketing/shared';

@Controller('inventory')
export class InventoryController {
  constructor(private inventoryService: InventoryService) {}

  @Post('init')
  init(@Body() body: unknown) {
    const input = initInventorySchema.parse(body);
    return this.inventoryService.initInventory(input);
  }

  @Get('events/:eventId/seats')
  getSeats(@Param('eventId') eventId: string) {
    return this.inventoryService.getEventSeats(eventId);
  }
}

@Controller('events/:eventId/seats')
export class SeatHoldController {
  constructor(private inventoryService: InventoryService) {}

  @Post(':seatId/hold')
  hold(
    @Param('eventId') eventId: string,
    @Param('seatId') seatId: string,
    @Body() body: { userId: string },
  ) {
    return this.inventoryService.holdSeat(eventId, seatId, body.userId);
  }

  @Post(':seatId/release')
  release(
    @Param('eventId') eventId: string,
    @Param('seatId') seatId: string,
    @Body() body: { userId: string },
  ) {
    return this.inventoryService.releaseSeat(eventId, seatId, body.userId);
  }
}
