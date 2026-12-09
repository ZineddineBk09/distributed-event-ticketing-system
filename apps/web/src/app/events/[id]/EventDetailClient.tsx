'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { eventsApi, checkoutApi, authApi } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import { SeatMap } from '@/components/SeatMap';
import { Button, Card } from '@/components/ui';

export default function EventDetailClient() {
  const params = useParams<{ id: string }>();
  const pathname = usePathname();
  const id = params.id && params.id !== '_' ? params.id : (pathname.split('/').filter(Boolean)[1] ?? '');
  const router = useRouter();
  const { user } = useAuthStore();
  const [loading, setLoading] = useState<string | null>(null);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [error, setError] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const { data: event, isLoading } = useQuery({
    queryKey: ['event', id],
    queryFn: () => eventsApi.get(id),
  });

  const {
    data: seats,
    refetch: refetchSeats,
  } = useQuery({
    queryKey: ['seats', id, user?.id],
    queryFn: () => eventsApi.getSeats(id),
    enabled: !!id,
    refetchInterval: 15000,
  });

  const heldSeatRecords = useMemo(() => {
    if (!seats || !user) return [];
    return seats.filter(
      (s) =>
        s.status === 'held' &&
        (s.isHeldByMe || s.heldBy === user.id) &&
        (!s.heldUntil || new Date(s.heldUntil).getTime() > nowMs),
    );
  }, [seats, user, nowMs]);

  const heldSeats = useMemo(() => heldSeatRecords.map((s) => s.seatId), [heldSeatRecords]);

  const earliestExpiryMs = useMemo(() => {
    const times = heldSeatRecords
      .map((s) => (s.heldUntil ? new Date(s.heldUntil).getTime() : null))
      .filter((t): t is number => t !== null);
    return times.length > 0 ? Math.min(...times) : null;
  }, [heldSeatRecords]);

  useEffect(() => {
    if (!earliestExpiryMs) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [earliestExpiryMs]);

  const remainingLabel = useMemo(() => {
    if (!earliestExpiryMs) return null;
    const diffSec = Math.max(0, Math.floor((earliestExpiryMs - nowMs) / 1000));
    const mins = Math.floor(diffSec / 60);
    const secs = diffSec % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  }, [earliestExpiryMs, nowMs]);

  const totalPrice = useMemo(() => {
    if (!event || !seats) return 0;
    const seatMap = new Map(
      event.seatMap.sections
        .flatMap((s) => s.rows.flatMap((r) => r.seats))
        .map((s) => [s.id, s.price]),
    );
    return heldSeats.reduce((sum, seatId) => sum + (seatMap.get(seatId) ?? 0), 0);
  }, [event, seats, heldSeats]);

  const handleSeatClick = useCallback(
    async (seatId: string, status: string) => {
      if (!user) {
        router.push('/login');
        return;
      }

      setError('');
      setLoading(seatId);

      try {
        if (heldSeats.includes(seatId)) {
          await eventsApi.release(id, seatId);
        } else if (status === 'available') {
          await eventsApi.hold(id, seatId);
        }
        await refetchSeats();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Seat action failed');
        await refetchSeats();
      } finally {
        setLoading(null);
      }
    },
    [user, id, heldSeats, router, refetchSeats],
  );

  async function handleCheckout() {
    if (!user || heldSeats.length === 0) return;
    setCheckoutLoading(true);
    setError('');
    try {
      await authApi.createStripeCustomer();
      const job = await checkoutApi.start(id, heldSeats);
      router.push(`/checkout/${job.jobId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout failed');
    } finally {
      setCheckoutLoading(false);
    }
  }

  if (isLoading || !event) {
    return <p className="text-muted">Loading event...</p>;
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-3xl font-bold mb-2">{event.title}</h1>
        <p className="text-muted mb-1">{event.venue}</p>
        <p className="text-accent">{new Date(event.datetime).toLocaleString()}</p>
        <p className="mt-3 text-muted">{event.description}</p>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <Card>
            <h2 className="font-semibold mb-4">Select Seats</h2>
            {seats && (
              <SeatMap
                event={event}
                seats={seats}
                userId={user?.id}
                onSeatClick={handleSeatClick}
                onSeatsUpdate={refetchSeats}
              />
            )}
            {loading && <p className="text-sm text-muted mt-2">Updating seat...</p>}
          </Card>
        </div>

        <div>
          <Card className="sticky top-20">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-semibold">Your Selection</h2>
              {remainingLabel && (
                <span className="text-xs px-2 py-1 rounded bg-yellow-900/40 text-yellow-300 font-mono">
                  Hold expires in {remainingLabel}
                </span>
              )}
            </div>
            {heldSeats.length === 0 ? (
              <p className="text-muted text-sm">Click available seats to hold them</p>
            ) : (
              <ul className="space-y-1 mb-4 text-sm">
                {heldSeats.map((seatId) => {
                  const seat = event.seatMap.sections
                    .flatMap((s) => s.rows.flatMap((r) => r.seats))
                    .find((s) => s.id === seatId);
                  return (
                    <li key={seatId} className="flex justify-between">
                      <span>Seat {seat?.label}</span>
                      <span>${seat?.price}</span>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="border-t border-border pt-3 mb-4 flex justify-between font-semibold">
              <span>Total</span>
              <span>${totalPrice.toFixed(2)}</span>
            </div>
            {error && <p className="text-red-400 text-sm mb-3">{error}</p>}
            <Button
              className="w-full"
              disabled={heldSeats.length === 0 || checkoutLoading}
              onClick={handleCheckout}
            >
              {checkoutLoading ? 'Processing...' : 'Proceed to Checkout'}
            </Button>
            {!user && (
              <p className="text-sm text-muted mt-2 text-center">
                <a href="/login" className="text-accent hover:underline">
                  Sign in
                </a>{' '}
                to select seats
              </p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
