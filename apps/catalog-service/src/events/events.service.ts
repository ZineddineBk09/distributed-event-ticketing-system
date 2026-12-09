import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';
import { getRequestId, signInternalHeaders } from '@ticketing/shared/server';
import {
  CreateEventInput,
  UpdateEventInput,
  EventStatus,
  SeatMapDefinition,
  updateSeatMapSchema,
} from '@ticketing/shared';
import { Event, EventDocument } from './event.schema';

@Injectable()
export class EventsService {
  constructor(
    @InjectModel(Event.name) private eventModel: Model<EventDocument>,
    private http: HttpService,
    private config: ConfigService,
  ) {}

  async findPublished() {
    return this.eventModel
      .find({ status: EventStatus.PUBLISHED })
      .sort({ datetime: 1 })
      .lean();
  }

  async findById(id: string) {
    const event = await this.eventModel.findById(id).lean();
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }

  async findByOrganizer(organizerId: string) {
    return this.eventModel.find({ organizerId }).sort({ createdAt: -1 }).lean();
  }

  async create(organizerId: string, input: CreateEventInput) {
    return this.eventModel.create({
      ...input,
      datetime: new Date(input.datetime),
      organizerId,
      status: EventStatus.DRAFT,
      seatMap: { sections: [] },
    });
  }

  async update(id: string, organizerId: string, role: string, input: UpdateEventInput) {
    const event = await this.eventModel.findById(id);
    if (!event) throw new NotFoundException('Event not found');
    this.assertOrganizer(event.organizerId, organizerId, role);

    if (event.status === EventStatus.PUBLISHED) {
      throw new BadRequestException('Cannot edit published event metadata');
    }

    Object.assign(event, {
      ...input,
      ...(input.datetime ? { datetime: new Date(input.datetime) } : {}),
    });
    await event.save();
    return event.toObject();
  }

  async updateSeatMap(id: string, organizerId: string, role: string, seatMap: SeatMapDefinition) {
    const parsed = updateSeatMapSchema.parse({ seatMap });
    const event = await this.eventModel.findById(id);
    if (!event) throw new NotFoundException('Event not found');
    this.assertOrganizer(event.organizerId, organizerId, role);

    if (event.status === EventStatus.PUBLISHED) {
      throw new BadRequestException('Cannot edit seat map of published event');
    }

    event.seatMap = parsed.seatMap;
    await event.save();
    return event.toObject();
  }

  async publish(id: string, organizerId: string, role: string) {
    const event = await this.eventModel.findById(id);
    if (!event) throw new NotFoundException('Event not found');
    this.assertOrganizer(event.organizerId, organizerId, role);

    if (!event.seatMap?.sections?.length) {
      throw new BadRequestException('Event must have a seat map before publishing');
    }

    const orderServiceUrl = this.config.get<string>('ORDER_SERVICE_URL', 'http://localhost:3003');
    const requestId = getRequestId();
    await firstValueFrom(
      this.http.post(
        `${orderServiceUrl}/inventory/init`,
        {
          eventId: event._id.toString(),
          seatMap: event.seatMap,
        },
        {
          timeout: 5000,
          headers: {
            ...(requestId ? { 'x-request-id': requestId } : {}),
            ...signInternalHeaders({ method: 'POST', path: '/inventory/init' }),
          },
        },
      ),
    );

    event.status = EventStatus.PUBLISHED;
    await event.save();
    return event.toObject();
  }

  async archive(id: string, organizerId: string, role: string) {
    const event = await this.eventModel.findById(id);
    if (!event) throw new NotFoundException('Event not found');
    this.assertOrganizer(event.organizerId, organizerId, role);
    event.status = EventStatus.ARCHIVED;
    await event.save();
    return event.toObject();
  }

  private assertOrganizer(eventOrganizerId: string, userId: string, role: string) {
    if (role === 'admin') return;
    if (eventOrganizerId !== userId) {
      throw new ForbiddenException('Not authorized for this event');
    }
  }
}
