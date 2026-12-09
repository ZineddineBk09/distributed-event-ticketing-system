'use client';

import { useParams, usePathname } from 'next/navigation';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { organizerApi } from '@/lib/api';
import { SeatMapEditor } from '@/components/SeatMapEditor';
import { Card } from '@/components/ui';

export default function SeatMapEditorClient() {
  const params = useParams<{ id: string }>();
  const pathname = usePathname();
  const id = params.id && params.id !== '_' ? params.id : (pathname.split('/').filter(Boolean)[2] ?? '');

  const { data: event } = useQuery({
    queryKey: ['organizer-event', id],
    queryFn: () => organizerApi.get(id),
  });

  if (!event) return <p className="text-muted">Loading...</p>;

  if (event.status === 'published') {
    return (
      <Card>
        <p>Cannot edit seat map of a published event.</p>
        <Link href={`/admin/events/${id}`} className="text-accent hover:underline">
          Back to event
        </Link>
      </Card>
    );
  }

  return (
    <div>
      <Link href={`/admin/events/${id}`} className="text-accent text-sm hover:underline mb-4 inline-block">
        ← Back to event
      </Link>
      <h1 className="text-2xl font-bold mb-2">Seat Map Editor</h1>
      <p className="text-muted mb-6">{event.title}</p>
      <SeatMapEditor
        initialMap={event.seatMap?.sections?.length ? event.seatMap : { sections: [] }}
        onSave={(seatMap) => organizerApi.updateSeatMap(id, seatMap)}
      />
    </div>
  );
}
