import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';

function isConfiguredStripeKey(value: string | undefined, prefix: string): value is string {
  return Boolean(
    value &&
      value.startsWith(prefix) &&
      !value.includes('your_key') &&
      !value.includes('your_webhook_secret'),
  );
}

@Injectable()
export class StripeService implements OnModuleInit {
  private readonly logger = new Logger(StripeService.name);
  private stripe: Stripe | null = null;
  private webhookSecret: string | null = null;

  constructor(private config: ConfigService) {
    const key = this.config.get<string>('STRIPE_SECRET_KEY');
    const webhookSecret = this.config.get<string>('STRIPE_WEBHOOK_SECRET');

    if (isConfiguredStripeKey(key, 'sk_')) {
      this.stripe = new Stripe(key);
    }
    if (isConfiguredStripeKey(webhookSecret, 'whsec_')) {
      this.webhookSecret = webhookSecret;
    }
  }

  onModuleInit() {
    const isProd = this.config.get<string>('NODE_ENV') === 'production';
    if (isProd && (!this.stripe || !this.webhookSecret)) {
      throw new Error(
        'STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET must be valid in production',
      );
    }
    if (!this.stripe) {
      this.logger.warn(
        'Stripe secret key is not configured; PaymentIntent creation is running in local dev mock mode',
      );
    }
    if (!this.webhookSecret) {
      this.logger.warn(
        'STRIPE_WEBHOOK_SECRET is not configured; /stripe/webhook will reject unsigned requests',
      );
    }
  }

  async createPaymentIntent(params: {
    amount: number;
    orderId: string;
    userId: string;
    stripeCustomerId?: string;
    idempotencyKey?: string;
  }) {
    if (!this.stripe) {
      return {
        paymentIntentId: `pi_mock_${params.orderId.slice(0, 8)}`,
        clientSecret: `pi_mock_${params.orderId.slice(0, 8)}_secret_mock`,
      };
    }

    const intent = await this.stripe.paymentIntents.create(
      {
        amount: params.amount,
        currency: 'usd',
        customer: params.stripeCustomerId,
        metadata: { orderId: params.orderId, userId: params.userId },
        automatic_payment_methods: { enabled: true },
      },
      params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : undefined,
    );

    return {
      paymentIntentId: intent.id,
      clientSecret: intent.client_secret!,
    };
  }

  async cancelPaymentIntent(paymentIntentId: string): Promise<void> {
    if (!this.stripe || paymentIntentId.startsWith('pi_mock_')) return;
    try {
      await this.stripe.paymentIntents.cancel(paymentIntentId);
    } catch {
      // Best-effort cancellation (intent may already be canceled or succeeded)
    }
  }

  async refundPaymentIntent(paymentIntentId: string, idempotencyKey?: string): Promise<void> {
    if (!this.stripe || paymentIntentId.startsWith('pi_mock_')) return;
    await this.stripe.refunds.create(
      { payment_intent: paymentIntentId },
      idempotencyKey ? { idempotencyKey } : undefined,
    );
  }

  constructWebhookEvent(payload: Buffer, signature: string): Stripe.Event {
    if (!this.stripe || !this.webhookSecret) {
      throw new BadRequestException('Stripe webhook verification is not configured');
    }
    if (!signature) {
      throw new BadRequestException('Missing stripe-signature header');
    }
    try {
      return this.stripe.webhooks.constructEvent(payload, signature, this.webhookSecret);
    } catch {
      throw new BadRequestException('Invalid Stripe webhook signature');
    }
  }

  getStripe(): Stripe | null {
    return this.stripe;
  }
}
