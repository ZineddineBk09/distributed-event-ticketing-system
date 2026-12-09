'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { organizerApi } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import { Button, Card } from '@/components/ui';

export default function AdminDashboard() {
  const { user } = useAuthStore();

  const { data: events, isLoading } = useQuery({
    queryKey: ['organizer-events'],
    queryFn: organizerApi.list,
    enabled: !!user && (user.role === 'organizer' || user.role === 'admin'),
  });

  if (!user || (user.role !== 'organizer' && user.role !== 'admin')) {
    return (
      <Card>
        <p>Organizer or admin access required.</p>
        <Link href="/login" className="text-accent hover:underline">
          Sign in
        </Link>
      </Card>
    );
  }

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold">Organizer Dashboard</h1>
        <div className="flex gap-2">
          <Link href="/admin/checkin">
            <Button variant="secondary">Gate Check-In</Button>
          </Link>
          <Link href="/admin/events/new">
            <Button>Create Event</Button>
          </Link>
        </div>
      </div>

      {isLoading && <p className="text-muted">Loading...</p>}

      <div className="space-y-3">
        {events?.map((event) => (
          <Card key={event._id} className="flex justify-between items-center">
            <div>
              <h2 className="font-semibold">{event.title}</h2>
              <p className="text-sm text-muted">{event.venue}</p>
              <span
                className={`text-xs px-2 py-0.5 rounded mt-1 inline-block ${
                  event.status === 'published'
                    ? 'bg-emerald-900/50 text-emerald-300'
                    : event.status === 'draft'
                      ? 'bg-yellow-900/50 text-yellow-300'
                      : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                {event.status}
              </span>
            </div>
            <div className="flex gap-2">
              <Link href={`/admin/events/${event._id}`}>
                <Button variant="secondary">Manage</Button>
              </Link>
              <Link href={`/admin/events/${event._id}/seat-map`}>
                <Button variant="ghost">Seat Map</Button>
              </Link>
            </div>
          </Card>
        ))}
        {events?.length === 0 && (
          <Card>
            <p className="text-muted">No events yet. Create your first event!</p>
          </Card>
        )}
      </div>
    </div>
  );
}
