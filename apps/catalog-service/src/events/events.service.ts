import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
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

  async findPublished(page = 1, limit = 20) {
    const safePage = Math.max(1, Math.floor(page) || 1);
    const safeLimit = Math.min(100, Math.max(1, Math.floor(limit) || 20));
    const skip = (safePage - 1) * safeLimit;

    const [items, total] = await Promise.all([
      this.eventModel
        .find({ status: EventStatus.PUBLISHED })
        .select('-seatMap')
        .sort({ datetime: 1 })
        .skip(skip)
        .limit(safeLimit)
        .lean(),
      this.eventModel.countDocuments({ status: EventStatus.PUBLISHED }),
    ]);

    return {
      items,
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    };
  }

  async findById(id: string, viewer?: { userId: string; role: string }) {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid event ID');
    }
    const event = await this.eventModel.findById(id).lean();
    if (!event) throw new NotFoundException('Event not found');

    if (event.status !== EventStatus.PUBLISHED) {
      const canView =
        viewer && (viewer.role === 'admin' || viewer.userId === event.organizerId);
      if (!canView) {
        throw new NotFoundException('Event not found');
      }
    }

    return event;
  }

  async findByOrganizer(organizerId: string) {
    return this.eventModel
      .find({ organizerId })
      .select('-seatMap')
      .sort({ createdAt: -1 })
      .lean();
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

    if (event.status !== EventStatus.DRAFT) {
      throw new BadRequestException(`Cannot edit event in ${event.status} status`);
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

    if (event.status !== EventStatus.DRAFT) {
      throw new BadRequestException(`Cannot edit seat map of ${event.status} event`);
    }

    event.seatMap = parsed.seatMap;
    await event.save();
    return event.toObject();
  }

  async publish(id: string, organizerId: string, role: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid event ID');
    }
    const existing = await this.eventModel.findById(id);
    if (!existing) throw new NotFoundException('Event not found');
    this.assertOrganizer(existing.organizerId, organizerId, role);

    if (existing.status === EventStatus.PUBLISHED) {
      return existing.toObject();
    }
    if (existing.status !== EventStatus.DRAFT) {
      throw new ConflictException(`Cannot publish event in ${existing.status} status`);
    }

    if (!existing.seatMap?.sections?.length) {
      throw new BadRequestException('Event must have a seat map before publishing');
    }

    const claimed = await this.eventModel.findOneAndUpdate(
      { _id: id, status: EventStatus.DRAFT },
      { $set: { status: EventStatus.PUBLISHING } },
      { new: true },
    );
    if (!claimed) {
      throw new ConflictException('Event publish already in progress');
    }

    const orderServiceUrl = this.config.get<string>('ORDER_SERVICE_URL', 'http://localhost:3003');
    const requestId = getRequestId();
    try {
      await firstValueFrom(
        this.http.post(
          `${orderServiceUrl}/inventory/init`,
          {
            eventId: claimed._id.toString(),
            seatMap: claimed.seatMap,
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

      claimed.status = EventStatus.PUBLISHED;
      await claimed.save();
      return claimed.toObject();
    } catch (err) {
      await this.eventModel.updateOne(
        { _id: id, status: EventStatus.PUBLISHING },
        { $set: { status: EventStatus.DRAFT } },
      );
      throw err;
    }
  }

  async archive(id: string, organizerId: string, role: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid event ID');
    }
    const event = await this.eventModel.findById(id);
    if (!event) throw new NotFoundException('Event not found');
    this.assertOrganizer(event.organizerId, organizerId, role);

    event.status = EventStatus.ARCHIVED;
    await event.save();

    const orderServiceUrl = this.config.get<string>('ORDER_SERVICE_URL', 'http://localhost:3003');
    const requestId = getRequestId();
    const closePath = `/inventory/events/${event._id.toString()}/close`;
    try {
      await firstValueFrom(
        this.http.post(
          `${orderServiceUrl}${closePath}`,
          {},
          {
            timeout: 5000,
            headers: {
              ...(requestId ? { 'x-request-id': requestId } : {}),
              ...signInternalHeaders({ method: 'POST', path: closePath }),
            },
          },
        ),
      );
    } catch {
      // Best-effort close notification if inventory was never initialized
    }

    return event.toObject();
  }

  private assertOrganizer(eventOrganizerId: string, userId: string, role: string) {
    if (role === 'admin') return;
    if (eventOrganizerId !== userId) {
      throw new ForbiddenException('Not authorized for this event');
    }
  }
}
