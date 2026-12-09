import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { CheckoutInput } from '@ticketing/shared';
import { CheckoutJobData } from './checkout.processor';

@Injectable()
export class CheckoutService {
  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
    @InjectQueue('checkout') private checkoutQueue: Queue<CheckoutJobData>,
  ) {}

  async enqueueCheckout(
    userId: string,
    input: CheckoutInput,
    stripeCustomerId?: string,
  ) {
    if (await this.redis.client.get(`event:closed:${input.eventId}`)) {
      throw new BadRequestException('Event is closed for ticket sales');
    }
    const seats = await this.prisma.seatInventory.findMany({
      where: {
        eventId: input.eventId,
        seatId: { in: input.seatIds },
      },
    });

    if (seats.length !== input.seatIds.length) {
      throw new BadRequestException('Invalid seat selection');
    }

    for (const seat of seats) {
      if (seat.status !== 'held' || seat.heldBy !== userId) {
        throw new BadRequestException(`Seat ${seat.seatId} is not held by you`);
      }
    }

    const job = await this.prisma.checkoutJob.create({
      data: {
        userId,
        eventId: input.eventId,
        seatIds: input.seatIds,
        status: 'queued',
      },
    });

    const bullJob = await this.checkoutQueue.add(
      'process-checkout',
      {
        jobId: job.id,
        userId,
        eventId: input.eventId,
        seatIds: input.seatIds,
        stripeCustomerId,
      },
      { attempts: 3, backoff: { type: 'exponential', delay: 1000 } },
    );

    await this.prisma.checkoutJob.update({
      where: { id: job.id },
      data: { bullJobId: bullJob.id },
    });

    return { jobId: job.id, status: 'queued' };
  }

  async getJobStatus(jobId: string, userId: string) {
    const job = await this.prisma.checkoutJob.findUnique({ where: { id: jobId } });
    if (!job || job.userId !== userId) {
      throw new BadRequestException('Job not found');
    }
    return job;
  }
}
