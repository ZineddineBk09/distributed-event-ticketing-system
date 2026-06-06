'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { eventsApi } from '@/lib/api';
import { Card } from '@/components/ui';

export default function HomePage() {
  const { data: events, isLoading, error } = useQuery({
    queryKey: ['events'],
    queryFn: eventsApi.list,
  });

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-3xl font-bold mb-2">Upcoming Events</h1>
        <p className="text-muted">
          Real-time seat selection with distributed concurrency control
        </p>
      </div>

      {isLoading && <p className="text-muted">Loading events...</p>}
      {error && <p className="text-red-400">Failed to load events</p>}

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {events?.map((event) => (
          <Link key={event._id} href={`/events/${event._id}`}>
            <Card className="hover:border-accent/50 transition cursor-pointer h-full">
              <div className="h-32 bg-gradient-to-br from-accent/30 to-purple-900/30 rounded-lg mb-4 flex items-center justify-center text-4xl">
                🎫
              </div>
              <h2 className="font-semibold text-lg mb-1">{event.title}</h2>
              <p className="text-muted text-sm mb-2 line-clamp-2">{event.description}</p>
              <p className="text-sm">{event.venue}</p>
              <p className="text-sm text-accent mt-1">
                {new Date(event.datetime).toLocaleString()}
              </p>
            </Card>
          </Link>
        ))}
      </div>

      {events?.length === 0 && (
        <Card>
          <p className="text-muted">No published events yet. Organizers can create events in the admin panel.</p>
        </Card>
      )}
    </div>
  );
}
