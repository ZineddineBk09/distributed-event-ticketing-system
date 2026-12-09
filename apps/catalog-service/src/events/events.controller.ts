import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Headers,
  UnauthorizedException,
} from '@nestjs/common';
import { EventsService } from './events.service';
import {
  CreateEventInput,
  SeatMapDefinition,
  UpdateEventInput,
  createEventSchema,
  updateEventSchema,
  updateSeatMapSchema,
} from '@ticketing/shared';
import { ZodValidationPipe } from '@ticketing/shared/server';

@Controller()
export class EventsController {
  constructor(private eventsService: EventsService) {}

  private organizerUser(headers: Record<string, string | undefined>) {
    const userId = headers['x-user-id'];
    const role = headers['x-user-role'] ?? 'buyer';
    if (!userId) throw new UnauthorizedException('Not authenticated');
    if (role !== 'organizer' && role !== 'admin') {
      throw new ForbiddenException('Organizer or admin access required');
    }
    return { userId, role };
  }

  @Get('events')
  findPublished(@Query('page') page?: string, @Query('limit') limit?: string) {
    return this.eventsService.findPublished(Number(page) || 1, Number(limit) || 20);
  }

  @Get('events/:id')
  findOne(@Param('id') id: string, @Headers() headers: Record<string, string | undefined>) {
    const userId = headers['x-user-id'];
    const role = headers['x-user-role'] ?? 'buyer';
    return this.eventsService.findById(id, userId ? { userId, role } : undefined);
  }

  @Get('organizer/events')
  findOrganizerEvents(@Headers() headers: Record<string, string | undefined>) {
    const { userId } = this.organizerUser(headers);
    return this.eventsService.findByOrganizer(userId);
  }

  @Get('organizer/events/:id')
  findOrganizerEvent(
    @Param('id') id: string,
    @Headers() headers: Record<string, string | undefined>,
  ) {
    const { userId, role } = this.organizerUser(headers);
    return this.eventsService.findById(id, { userId, role });
  }

  @Post('organizer/events')
  create(
    @Headers() headers: Record<string, string | undefined>,
    @Body(new ZodValidationPipe(createEventSchema)) input: CreateEventInput,
  ) {
    const { userId } = this.organizerUser(headers);
    return this.eventsService.create(userId, input);
  }

  @Patch('organizer/events/:id')
  update(
    @Headers() headers: Record<string, string | undefined>,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateEventSchema)) input: UpdateEventInput,
  ) {
    const { userId, role } = this.organizerUser(headers);
    return this.eventsService.update(id, userId, role, input);
  }

  @Patch('organizer/events/:id/seat-map')
  updateSeatMap(
    @Headers() headers: Record<string, string | undefined>,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateSeatMapSchema)) body: { seatMap: SeatMapDefinition },
  ) {
    const { userId, role } = this.organizerUser(headers);
    return this.eventsService.updateSeatMap(id, userId, role, body.seatMap);
  }

  @Post('events/:id/publish')
  publish(@Headers() headers: Record<string, string | undefined>, @Param('id') id: string) {
    const { userId, role } = this.organizerUser(headers);
    return this.eventsService.publish(id, userId, role);
  }

  @Post('events/:id/archive')
  archive(@Headers() headers: Record<string, string | undefined>, @Param('id') id: string) {
    const { userId, role } = this.organizerUser(headers);
    return this.eventsService.archive(id, userId, role);
  }
}
