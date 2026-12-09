import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { InventoryService } from './inventory.service';
import { InitInventoryInput, initInventorySchema } from '@ticketing/shared';
import { ZodValidationPipe } from '@ticketing/shared/server';

@Controller('inventory')
export class InventoryController {
  constructor(private inventoryService: InventoryService) {}

  @Post('init')
  init(@Body(new ZodValidationPipe(initInventorySchema)) input: InitInventoryInput) {
    return this.inventoryService.initInventory(input);
  }

  @Post('events/:eventId/close')
  closeEvent(@Param('eventId') eventId: string) {
    return this.inventoryService.closeEventInventory(eventId);
  }

  @Get('events/:eventId/seats')
  getSeats(
    @Param('eventId') eventId: string,
    @Headers('x-user-id') viewerUserId?: string,
  ) {
    return this.inventoryService.getEventSeats(eventId, viewerUserId);
  }
}

@Controller('events/:eventId/seats')
export class SeatHoldController {
  constructor(private inventoryService: InventoryService) {}

  @Post(':seatId/hold')
  hold(
    @Param('eventId') eventId: string,
    @Param('seatId') seatId: string,
    @Headers('x-user-id') userId?: string,
  ) {
    if (!userId) throw new UnauthorizedException('Not authenticated');
    return this.inventoryService.holdSeat(eventId, seatId, userId);
  }

  @Post(':seatId/release')
  release(
    @Param('eventId') eventId: string,
    @Param('seatId') seatId: string,
    @Headers('x-user-id') userId?: string,
  ) {
    if (!userId) throw new UnauthorizedException('Not authenticated');
    return this.inventoryService.releaseSeat(eventId, seatId, userId);
  }
}
