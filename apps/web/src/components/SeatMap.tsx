'use client';

import { useEffect, useMemo, useState, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import clsx from 'clsx';
import { WS_URL } from '@/lib/config';
import type { EventDetail, SeatInventory } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import { SeatStatus } from '@ticketing/shared';

interface SeatMapProps {
  event: EventDetail;
  seats: SeatInventory[];
  userId?: string;
  onSeatClick: (seatId: string, status: string) => void;
  onSeatsUpdate: () => void;
}

export function SeatMap({ event, seats, userId, onSeatClick, onSeatsUpdate }: SeatMapProps) {
  const [localSeats, setLocalSeats] = useState<Map<string, SeatInventory>>(new Map());
  const accessToken = useAuthStore((s) => s.accessToken);

  useEffect(() => {
    setLocalSeats(new Map(seats.map((s) => [s.seatId, s])));
  }, [seats]);

  useEffect(() => {
    const socket: Socket = io(WS_URL, {
      transports: ['websocket'],
      auth: accessToken ? { token: accessToken } : undefined,
    });
    socket.emit('join-event', { eventId: event._id });

    socket.on('seat:update', (update: {
      eventId: string;
      seatId: string;
      status: SeatStatus;
      heldBy?: string;
      isHeldByMe?: boolean;
      heldUntil?: string;
    }) => {
      setLocalSeats((prev) => {
        const next = new Map(prev);
        const existing = next.get(update.seatId);
        if (existing) {
          const isMine = Boolean(update.isHeldByMe || (userId && update.heldBy === userId));
          next.set(update.seatId, {
            ...existing,
            status: update.status as SeatInventory['status'],
            heldBy: isMine ? (update.heldBy ?? userId ?? null) : null,
            isHeldByMe: isMine,
            heldUntil: update.heldUntil ?? null,
          });
        }
        return next;
      });
      onSeatsUpdate();
    });

    return () => {
      socket.emit('leave-event', { eventId: event._id });
      socket.disconnect();
    };
  }, [event._id, accessToken, userId, onSeatsUpdate]);

  const seatStatusMap = useMemo(() => localSeats, [localSeats]);

  const getSeatColor = useCallback(
    (seatId: string) => {
      const inv = seatStatusMap.get(seatId);
      if (!inv) return 'bg-zinc-600';
      if (inv.status === 'sold') return 'bg-red-600 cursor-not-allowed';
      if (inv.status === 'reserved') return 'bg-amber-700 cursor-not-allowed';
      if (inv.status === 'held') {
        if (inv.isHeldByMe || inv.heldBy === userId) return 'bg-yellow-500 hover:bg-yellow-400';
        return 'bg-orange-600 cursor-not-allowed';
      }
      return 'bg-emerald-600 hover:bg-emerald-500 cursor-pointer';
    },
    [seatStatusMap, userId],
  );

  const allSeats = event.seatMap.sections.flatMap((section) =>
    section.rows.flatMap((row) =>
      row.seats.map((seat) => ({ ...seat, sectionName: section.name, rowLabel: row.label })),
    ),
  );

  const maxX = Math.max(...allSeats.map((s) => s.x), 10);
  const maxY = Math.max(...allSeats.map((s) => s.y), 10);

  return (
    <div>
      <div className="flex gap-4 mb-4 text-sm flex-wrap">
        <Legend color="bg-emerald-600" label="Available" />
        <Legend color="bg-yellow-500" label="Your hold" />
        <Legend color="bg-orange-600" label="Held by other" />
        <Legend color="bg-red-600" label="Sold" />
      </div>
      <div
        className="relative bg-card border border-border rounded-xl p-4 overflow-auto"
        style={{ minHeight: 400 }}
      >
        <div
          className="relative mx-auto"
          style={{ width: (maxX + 1) * 36, height: (maxY + 1) * 36 }}
        >
          {allSeats.map((seat) => {
            const inv = seatStatusMap.get(seat.id);
            const status = inv?.status ?? 'available';
            return (
              <button
                key={seat.id}
                title={`${seat.sectionName} ${seat.rowLabel}${seat.label} — $${seat.price}`}
                disabled={
                  status === 'sold' ||
                  status === 'reserved' ||
                  (status === 'held' && !inv?.isHeldByMe && inv?.heldBy !== userId)
                }
                onClick={() => onSeatClick(seat.id, status)}
                className={clsx(
                  'absolute w-7 h-7 rounded text-[10px] font-medium text-white transition transform hover:scale-110',
                  getSeatColor(seat.id),
                )}
                style={{ left: seat.x * 36, top: seat.y * 36 }}
              >
                {seat.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-2">
      <span className={clsx('w-3 h-3 rounded', color)} />
      {label}
    </span>
  );
}
