'use client';

import { useEffect, useState } from 'react';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { loadStripe } from '@stripe/stripe-js';
import { Elements, PaymentElement, useStripe, useElements } from '@stripe/react-stripe-js';
import { checkoutApi } from '@/lib/api';
import { IS_DEMO_API, STRIPE_KEY } from '@/lib/config';
import { completeDemoPayment } from '@/lib/demo-api';
import { Button, Card } from '@/components/ui';

const stripePromise = STRIPE_KEY.startsWith('pk_') ? loadStripe(STRIPE_KEY) : null;

function StripeCheckoutForm({ orderId }: { orderId?: string }) {
  const stripe = useStripe();
  const elements = useElements();
  const router = useRouter();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const ordersUrl = orderId ? `/orders?orderId=${orderId}&pending=1` : '/orders?pending=1';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!stripe || !elements) return;

    setLoading(true);
    setError('');

    const { error: submitError } = await stripe.confirmPayment({
      elements,
      confirmParams: { return_url: `${window.location.origin}${ordersUrl}` },
      redirect: 'if_required',
    });

    if (submitError) {
      setError(submitError.message ?? 'Payment failed');
      setLoading(false);
    } else {
      router.push(ordersUrl);
    }
  }

  return (
    <Card>
      <form onSubmit={handleSubmit} className="space-y-4">
        <PaymentElement />
        {error && <p className="text-red-400 text-sm">{error}</p>}
        <Button type="submit" disabled={!stripe || loading} className="w-full">
          {loading ? 'Processing...' : 'Pay Now'}
        </Button>
      </form>
    </Card>
  );
}

function DemoPaymentCard({ orderId }: { orderId?: string }) {
  const router = useRouter();
  const ordersUrl = orderId ? `/orders?orderId=${orderId}&pending=1` : '/orders?pending=1';

  return (
    <Card>
      <p className="text-sm text-muted mb-4">
        Demo Payment Simulator — test a confirmed Stripe payment (issues QR passes) or a failed payment (releases reserved seats).
      </p>
      <div className="flex gap-3 flex-wrap">
        <Button
          onClick={() => {
            if (orderId) completeDemoPayment(orderId, true);
            router.push(ordersUrl);
          }}
        >
          Pay & Confirm Order (Demo)
        </Button>
        <Button
          variant="danger"
          onClick={() => {
            if (orderId) completeDemoPayment(orderId, false);
            router.push(ordersUrl);
          }}
        >
          Simulate Payment Failure
        </Button>
      </div>
    </Card>
  );
}

export default function CheckoutClient() {
  const params = useParams<{ jobId: string }>();
  const pathname = usePathname();
  const jobId =
    params.jobId && params.jobId !== '_' ? params.jobId : (pathname.split('/').filter(Boolean)[1] ?? '');
  const router = useRouter();
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [orderId, setOrderId] = useState<string | undefined>(undefined);
  const [status, setStatus] = useState('queued');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    let attempts = 0;

    async function poll() {
      try {
        const job = await checkoutApi.status(jobId);
        if (cancelled) return;

        setStatus(job.status);

        if (job.status === 'completed' && job.clientSecret) {
          setOrderId(job.orderId);
          setClientSecret(job.clientSecret);
          return;
        }

        if (job.status === 'failed') {
          setError(job.errorMessage ?? 'Checkout failed');
          return;
        }

        attempts++;
        if (attempts < 60) {
          setTimeout(poll, 1000);
        } else {
          setError('Checkout timed out');
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to check status');
        }
      }
    }

    poll();
    return () => {
      cancelled = true;
    };
  }, [jobId]);

  return (
    <div className="max-w-lg mx-auto">
      <h1 className="text-2xl font-bold mb-4">Checkout</h1>

      {(status === 'queued' || status === 'processing') && (
        <Card>
          <div className="flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-accent border-t-transparent rounded-full animate-spin" />
            <p>
              {status === 'queued'
                ? 'Your request is queued — protecting the system during high traffic...'
                : 'Processing your order securely...'}
            </p>
          </div>
        </Card>
      )}

      {error && (
        <Card>
          <p className="text-red-400 mb-4">{error}</p>
          <Button variant="secondary" onClick={() => router.push('/')}>
            Back to Events
          </Button>
        </Card>
      )}

      {clientSecret && IS_DEMO_API && <DemoPaymentCard orderId={orderId} />}

      {clientSecret && !IS_DEMO_API && stripePromise && (
        <Elements stripe={stripePromise} options={{ clientSecret }}>
          <StripeCheckoutForm orderId={orderId} />
        </Elements>
      )}

      {clientSecret && !IS_DEMO_API && !stripePromise && (
        <Card>
          <p className="text-muted mb-4">
            Stripe publishable key not configured. Configure Stripe keys and webhooks to complete payment.
          </p>
          <Button
            variant="secondary"
            onClick={() =>
              router.push(orderId ? `/orders?orderId=${orderId}&pending=1` : '/orders?pending=1')
            }
          >
            View Order Status
          </Button>
        </Card>
      )}
    </div>
  );
}
