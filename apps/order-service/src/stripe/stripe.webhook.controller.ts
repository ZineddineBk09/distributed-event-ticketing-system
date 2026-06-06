import { Controller, Headers, Post, RawBodyRequest, Req } from '@nestjs/common';
import { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { StripeService } from './stripe.service';

@Controller('stripe')
export class StripeWebhookController {
  constructor(
    private stripeService: StripeService,
    private prisma: PrismaService,
  ) {}

  @Post('webhook')
  async handleWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature: string,
  ) {
    const rawBody = req.rawBody;
    if (!rawBody) {
      return { received: false };
    }

    const event = this.stripeService.constructWebhookEvent(rawBody, signature);

    if (!event) {
      const body = req.body as { type?: string; data?: { object?: { metadata?: { orderId?: string } } } };
      if (body?.type === 'payment_intent.succeeded') {
        const orderId = body.data?.object?.metadata?.orderId;
        if (orderId) {
          await this.prisma.order.update({
            where: { id: orderId },
            data: { status: 'confirmed' },
          });
        }
      }
      return { received: true, mode: 'mock' };
    }

    if (event.type === 'payment_intent.succeeded') {
      const intent = event.data.object as { metadata?: { orderId?: string } };
      const orderId = intent.metadata?.orderId;
      if (orderId) {
        await this.prisma.order.update({
          where: { id: orderId },
          data: { status: 'confirmed' },
        });
      }
    }

    return { received: true };
  }
}
