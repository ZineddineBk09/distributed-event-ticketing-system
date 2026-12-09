import { Injectable, BadRequestException, ConflictException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { CheckoutInput, CreatePromoCodeInput } from '@ticketing/shared';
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
    idempotencyKey?: string,
  ) {
    if (idempotencyKey) {
      const existing = await this.prisma.checkoutJob.findUnique({
        where: { idempotencyKey },
      });
      if (existing) {
        if (existing.userId !== userId) {
          throw new ConflictException('Idempotency key belongs to another user');
        }
        return { jobId: existing.id, status: existing.status, deduplicated: true };
      }
    }

    if (await this.redis.client.get(`event:closed:${input.eventId}`)) {
      throw new BadRequestException('Event is closed for ticket sales');
    }

    const uniqueSeatIds = [...new Set(input.seatIds)];

    const seats = await this.prisma.seatInventory.findMany({
      where: {
        eventId: input.eventId,
        seatId: { in: uniqueSeatIds },
      },
    });

    if (seats.length !== uniqueSeatIds.length) {
      throw new BadRequestException('Invalid seat selection');
    }

    const now = new Date();
    for (const seat of seats) {
      if (seat.status !== 'held' || seat.heldBy !== userId) {
        throw new BadRequestException(`Seat ${seat.seatId} is not held by you`);
      }
      if (seat.heldUntil && seat.heldUntil < now) {
        throw new BadRequestException(`Seat ${seat.seatId} hold expired`);
      }
    }

    const promoCode = input.promoCode?.trim().toUpperCase();

    const job = await this.prisma.checkoutJob.create({
      data: {
        userId,
        eventId: input.eventId,
        seatIds: uniqueSeatIds,
        ...(promoCode ? { promoCode } : {}),
        ...(idempotencyKey ? { idempotencyKey } : {}),
        status: 'queued',
      },
    });

    const bullJob = await this.checkoutQueue.add(
      'process-checkout',
      {
        jobId: job.id,
        userId,
        eventId: input.eventId,
        seatIds: uniqueSeatIds,
        promoCode,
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

  async createPromoCode(input: CreatePromoCodeInput) {
    const code = input.code.trim().toUpperCase();
    return this.prisma.promoCode.create({
      data: {
        code,
        eventId: input.eventId ?? null,
        percentOff: input.percentOff,
        maxUses: input.maxUses ?? null,
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
      },
    });
  }
}
