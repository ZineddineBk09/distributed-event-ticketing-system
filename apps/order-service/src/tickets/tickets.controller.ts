import {
  Body,
  Controller,
  ForbiddenException,
  Headers,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { verifyTicketSchema } from '@ticketing/shared';
import { ZodValidationPipe } from '@ticketing/shared/server';
import { TicketsService } from './tickets.service';

@Controller('checkin')
export class TicketsController {
  constructor(private readonly ticketsService: TicketsService) {}

  @Post('verify')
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
}
