import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Param,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { transferTicketSchema, verifyTicketSchema } from '@ticketing/shared';
import { ZodValidationPipe } from '@ticketing/shared/server';
import { TicketsService } from './tickets.service';

@Controller()
export class TicketsController {
  constructor(private readonly ticketsService: TicketsService) {}

  @Post('checkin/verify')
  verify(
    @Headers('x-user-id') userId: string | undefined,
    @Headers('x-user-role') role: string | undefined,
    @Body(new ZodValidationPipe(verifyTicketSchema)) body: { qrToken: string },
  ) {
    if (!userId) throw new UnauthorizedException('Not authenticated');
    if (role !== 'organizer' && role !== 'admin') {
      throw new ForbiddenException('Organizer or admin access required');
    }
    return this.ticketsService.verifyAndCheckIn(body.qrToken, userId);
  }

  @Get('tickets/me')
  myTickets(@Headers('x-user-id') userId: string | undefined) {
    if (!userId) throw new UnauthorizedException('Not authenticated');
    return this.ticketsService.getUserTickets(userId);
  }

  @Post('tickets/:id/transfer')
  transfer(
    @Param('id') ticketId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Body(new ZodValidationPipe(transferTicketSchema)) body: { recipientUserId: string },
  ) {
    if (!userId) throw new UnauthorizedException('Not authenticated');
    return this.ticketsService.transferTicket(ticketId, userId, body.recipientUserId);
  }
}
