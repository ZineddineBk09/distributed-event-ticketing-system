import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';
import { EventStatus, SeatMapDefinition } from '@ticketing/shared';

@Schema({ timestamps: true })
export class Event {
  @Prop({ required: true })
  title!: string;

  @Prop({ required: true })
  description!: string;

  @Prop({ required: true })
  venue!: string;

  @Prop({ required: true })
  datetime!: Date;

  @Prop({ default: 'UTC' })
  timezone!: string;

  @Prop({ type: [String], default: [] })
  images!: string[];

  @Prop({ required: true, enum: EventStatus, default: EventStatus.DRAFT })
  status!: EventStatus;

  @Prop({ required: true })
  organizerId!: string;

  @Prop({ type: Object, default: { sections: [] } })
  seatMap!: SeatMapDefinition;
}

export type EventDocument = Event & Document;
export const EventSchema = SchemaFactory.createForClass(Event);

EventSchema.index({ status: 1, datetime: 1 });
EventSchema.index({ organizerId: 1, createdAt: -1 });
