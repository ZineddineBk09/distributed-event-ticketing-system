import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Headers,
  UnauthorizedException,
} from '@nestjs/common';
import { EventsService } from './events.service';
import { createEventSchema, updateEventSchema, updateSeatMapSchema } from '@ticketing/shared';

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
  findPublished() {
    return this.eventsService.findPublished();
  }

  @Get('events/:id')
  findOne(@Param('id') id: string) {
    return this.eventsService.findById(id);
  }

  @Get('organizer/events')
  findOrganizerEvents(@Headers() headers: Record<string, string | undefined>) {
    const { userId } = this.organizerUser(headers);
    return this.eventsService.findByOrganizer(userId);
  }

  @Post('organizer/events')
  create(@Headers() headers: Record<string, string | undefined>, @Body() body: unknown) {
    const { userId } = this.organizerUser(headers);
    const input = createEventSchema.parse(body);
    return this.eventsService.create(userId, input);
  }

  @Patch('organizer/events/:id')
  update(
    @Headers() headers: Record<string, string | undefined>,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const { userId, role } = this.organizerUser(headers);
    const input = updateEventSchema.parse(body);
    return this.eventsService.update(id, userId, role, input);
  }

  @Patch('organizer/events/:id/seat-map')
  updateSeatMap(
    @Headers() headers: Record<string, string | undefined>,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const { userId, role } = this.organizerUser(headers);
    const { seatMap } = updateSeatMapSchema.parse(body);
    return this.eventsService.updateSeatMap(id, userId, role, seatMap);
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
