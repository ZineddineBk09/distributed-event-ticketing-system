import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';

@Injectable()
export class StripeService {
  private stripe: Stripe | null = null;

  constructor(private config: ConfigService) {
    const key = this.config.get<string>('STRIPE_SECRET_KEY');
    if (key && key.startsWith('sk_')) {
      this.stripe = new Stripe(key);
    }
  }

  async createPaymentIntent(params: {
    amount: number;
    orderId: string;
    userId: string;
    stripeCustomerId?: string;
  }) {
    if (!this.stripe) {
      return {
        paymentIntentId: `pi_mock_${params.orderId.slice(0, 8)}`,
        clientSecret: `pi_mock_${params.orderId.slice(0, 8)}_secret_mock`,
      };
    }

    const intent = await this.stripe.paymentIntents.create({
      amount: params.amount,
      currency: 'usd',
      customer: params.stripeCustomerId,
      metadata: { orderId: params.orderId, userId: params.userId },
      automatic_payment_methods: { enabled: true },
    });

    return {
      paymentIntentId: intent.id,
      clientSecret: intent.client_secret!,
    };
  }

  constructWebhookEvent(payload: Buffer, signature: string) {
    if (!this.stripe) return null;
    const secret = this.config.get<string>('STRIPE_WEBHOOK_SECRET');
    if (!secret) return null;
    return this.stripe.webhooks.constructEvent(payload, signature, secret);
  }

  getStripe(): Stripe | null {
    return this.stripe;
  }
}
