'use client';

import { useState } from 'react';
import { useParams, usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { organizerApi } from '@/lib/api';
import { Button, Card } from '@/components/ui';

export default function ManageEventClient() {
  const params = useParams<{ id: string }>();
  const pathname = usePathname();
  const id = params.id && params.id !== '_' ? params.id : (pathname.split('/').filter(Boolean)[2] ?? '');
  const [loading, setLoading] = useState('');
  const [message, setMessage] = useState('');

  const { data: event, refetch } = useQuery({
    queryKey: ['organizer-event', id],
    queryFn: () => organizerApi.get(id),
  });

  const { data: analytics } = useQuery({
    queryKey: ['organizer-analytics', id],
    queryFn: () => organizerApi.analytics(id),
    enabled: !!event && event.status !== 'draft',
  });

  async function handlePublish() {
    setLoading('publish');
    setMessage('');
    try {
      await organizerApi.publish(id);
      setMessage('Event published! Seat inventory initialized.');
      refetch();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Publish failed');
    } finally {
      setLoading('');
    }
  }

  async function handleArchive() {
    setLoading('archive');
    setMessage('');
    try {
      await organizerApi.archive(id);
      setMessage('Event archived.');
      refetch();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Archive failed');
    } finally {
      setLoading('');
    }
  }

  if (!event) return <p className="text-muted">Loading...</p>;

  const seatCount = event.seatMap.sections.reduce(
    (sum, s) => sum + s.rows.reduce((rs, r) => rs + r.seats.length, 0),
    0,
  );

  return (
    <div className="max-w-2xl mx-auto">
      <Link href="/admin" className="text-accent text-sm hover:underline mb-4 inline-block">
        ← Back to dashboard
      </Link>
      <h1 className="text-2xl font-bold mb-2">{event.title}</h1>
      <p className="text-muted mb-6">{event.status} · {seatCount} seats configured</p>

      <Card className="space-y-4">
        <p>{event.description}</p>
        <p><strong>Venue:</strong> {event.venue}</p>
        <p>
          <strong>Date:</strong>{' '}
          {new Date(event.datetime).toLocaleString(undefined, {
            timeZone: event.timezone || 'UTC',
          })}{' '}
          ({event.timezone || 'UTC'})
        </p>

        {analytics && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            <div className="bg-background/60 rounded p-3">
              <div className="text-xs text-muted">Sold</div>
              <div className="text-lg font-bold">
                {analytics.sold} / {analytics.totalSeats}
              </div>
            </div>
            <div className="bg-background/60 rounded p-3">
              <div className="text-xs text-muted">Revenue</div>
              <div className="text-lg font-bold">
                ${(analytics.grossRevenueCents / 100).toFixed(2)}
              </div>
            </div>
            <div className="bg-background/60 rounded p-3">
              <div className="text-xs text-muted">Orders</div>
              <div className="text-lg font-bold">{analytics.confirmedOrders}</div>
            </div>
            <div className="bg-background/60 rounded p-3">
              <div className="text-xs text-muted">Checked In</div>
              <div className="text-lg font-bold">{analytics.checkedInTickets}</div>
            </div>
          </div>
        )}

        {message && (
          <p className={`text-sm ${message.includes('failed') || message.includes('Failed') ? 'text-red-400' : 'text-emerald-400'}`}>
            {message}
          </p>
        )}

        <div className="flex gap-3 flex-wrap">
          {event.status === 'draft' && (
            <>
              <Link href={`/admin/events/${id}/seat-map`}>
                <Button variant="secondary">Edit Seat Map</Button>
              </Link>
              <Button
                onClick={handlePublish}
                disabled={!!loading || seatCount === 0}
              >
                {loading === 'publish' ? 'Publishing...' : 'Publish Event'}
              </Button>
            </>
          )}
          {event.status === 'published' && (
            <>
              <Link href={`/events/${id}`}>
                <Button variant="secondary">View Public Page</Button>
              </Link>
              <Button variant="danger" onClick={handleArchive} disabled={!!loading}>
                {loading === 'archive' ? 'Archiving...' : 'Archive'}
              </Button>
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
