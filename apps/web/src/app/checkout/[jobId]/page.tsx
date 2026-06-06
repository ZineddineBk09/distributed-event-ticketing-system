'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { loadStripe } from '@stripe/stripe-js';
import { Elements, PaymentElement, useStripe, useElements } from '@stripe/react-stripe-js';
import { checkoutApi } from '@/lib/api';
import { STRIPE_KEY } from '@/lib/config';
import { Button, Card } from '@/components/ui';

const stripePromise = STRIPE_KEY.startsWith('pk_') ? loadStripe(STRIPE_KEY) : null;

function CheckoutForm({ jobId }: { jobId: string }) {
  const stripe = useStripe();
  const elements = useElements();
  const router = useRouter();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!stripe || !elements) return;

    setLoading(true);
    setError('');

    const { error: submitError } = await stripe.confirmPayment({
      elements,
      confirmParams: { return_url: `${window.location.origin}/orders?success=1` },
      redirect: 'if_required',
    });

    if (submitError) {
      setError(submitError.message ?? 'Payment failed');
      setLoading(false);
    } else {
      router.push('/orders?success=1');
    }
  }

  if (!stripePromise) {
    return (
      <Card>
        <p className="text-muted mb-4">
          Stripe publishable key not configured. Running in mock payment mode.
        </p>
        <Button onClick={() => router.push('/orders?success=1')}>Complete Mock Payment</Button>
      </Card>
    );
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

export default function CheckoutPage() {
  const { jobId } = useParams<{ jobId: string }>();
  const router = useRouter();
  const [clientSecret, setClientSecret] = useState<string | null>(null);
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

      {clientSecret && stripePromise && (
        <Elements stripe={stripePromise} options={{ clientSecret }}>
          <CheckoutForm jobId={jobId} />
        </Elements>
      )}

      {clientSecret && !stripePromise && <CheckoutForm jobId={jobId} />}
    </div>
  );
}
