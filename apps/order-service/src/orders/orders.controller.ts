import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Param,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { joinWaitlistSchema } from '@ticketing/shared';
import { ZodValidationPipe } from '@ticketing/shared/server';
import { OrdersService } from './orders.service';

@Controller()
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get('orders')
  findUserOrders(@Headers('x-user-id') userId?: string) {
    if (!userId) throw new UnauthorizedException('Not authenticated');
    return this.ordersService.findUserOrders(userId);
  }

  @Post('orders/:id/cancel')
  cancelOrder(@Param('id') orderId: string, @Headers('x-user-id') userId?: string) {
    if (!userId) throw new UnauthorizedException('Not authenticated');
    return this.ordersService.cancelOrRefundOrder(orderId, userId);
  }

  @Post('events/:eventId/waitlist')
  joinWaitlist(
    @Param('eventId') eventId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Body(new ZodValidationPipe(joinWaitlistSchema)) body: { email?: string },
  ) {
    if (!userId) throw new UnauthorizedException('Not authenticated');
    return this.ordersService.joinWaitlist(eventId, userId, body.email ?? '');
  }

  @Get('organizer/events/:eventId/analytics')
  analytics(
    @Param('eventId') eventId: string,
    @Headers('x-user-role') role?: string,
  ) {
    if (role !== 'organizer' && role !== 'admin') {
      throw new ForbiddenException('Organizer or admin access required');
    }
    return this.ordersService.getEventAnalytics(eventId);
  }

  @Get('organizer/events/:eventId/attendees.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  attendeesCsv(
    @Param('eventId') eventId: string,
    @Headers('x-user-role') role?: string,
  ) {
    if (role !== 'organizer' && role !== 'admin') {
      throw new ForbiddenException('Organizer or admin access required');
    }
    return this.ordersService.getAttendeesCsv(eventId);
  }
}
