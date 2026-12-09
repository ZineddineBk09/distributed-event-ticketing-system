'use client';

import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import clsx from 'clsx';
import { IS_DEMO_API, WS_URL } from '@/lib/config';
import { DEMO_SEAT_CHANNEL } from '@/lib/demo-api';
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

const CELL = 36;
const TILE = 28;
const PADDING = 24;

export function SeatMap({ event, seats, userId, onSeatClick, onSeatsUpdate }: SeatMapProps) {
  const [localSeats, setLocalSeats] = useState<Map<string, SeatInventory>>(new Map());
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hoveredSeatId, setHoveredSeatId] = useState<string | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);
  const draggingRef = useRef<{ active: boolean; startX: number; startY: number; moved: boolean }>({
    active: false,
    startX: 0,
    startY: 0,
    moved: false,
  });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const accessToken = useAuthStore((s) => s.accessToken);

  useEffect(() => {
    setLocalSeats(new Map(seats.map((s) => [s.seatId, s])));
  }, [seats]);

  useEffect(() => {
    const applyUpdate = (update: {
      eventId: string;
      seatId: string;
      status: SeatStatus;
      heldBy?: string;
      isHeldByMe?: boolean;
      heldUntil?: string;
    }) => {
      if (update.eventId !== event._id) return;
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
    };

    if (IS_DEMO_API) {
      if (typeof BroadcastChannel === 'undefined') return;
      const channel = new BroadcastChannel(DEMO_SEAT_CHANNEL);
      channel.onmessage = (evt) => applyUpdate(evt.data);
      return () => channel.close();
    }

    const socket: Socket = io(WS_URL, {
      transports: ['websocket'],
      auth: accessToken ? { token: accessToken } : undefined,
    });
    socket.emit('join-event', { eventId: event._id });
    socket.on('seat:update', applyUpdate);

    return () => {
      socket.emit('leave-event', { eventId: event._id });
      socket.disconnect();
    };
  }, [event._id, accessToken, userId, onSeatsUpdate]);

  const allSeats = useMemo(
    () =>
      event.seatMap.sections.flatMap((section) =>
        section.rows.flatMap((row) =>
          row.seats.map((seat) => ({
            ...seat,
            sectionName: section.name,
            rowLabel: row.label,
          })),
        ),
      ),
    [event.seatMap],
  );

  const seatLookup = useMemo(() => new Map(allSeats.map((s) => [s.id, s])), [allSeats]);

  const getFillColor = useCallback(
    (inv: SeatInventory | undefined) => {
      if (!inv) return '#52525b';
      if (inv.status === 'sold') return '#dc2626';
      if (inv.status === 'reserved') return '#b45309';
      if (inv.status === 'held') {
        if (inv.isHeldByMe || inv.heldBy === userId) return '#eab308';
        return '#ea580c';
      }
      return '#059669';
    },
    [userId],
  );

  const maxX = useMemo(() => Math.max(...allSeats.map((s) => s.x), 10), [allSeats]);
  const maxY = useMemo(() => Math.max(...allSeats.map((s) => s.y), 10), [allSeats]);
  const mapWidth = (maxX + 1) * CELL + PADDING * 2;
  const mapHeight = (maxY + 1) * CELL + PADDING * 2;

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const width = container.clientWidth || 640;
    const height = 420;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const offsetX = Math.max(0, (width - mapWidth * zoom) / 2) + pan.x;
    const offsetY = PADDING + pan.y;

    ctx.translate(offsetX, offsetY);
    ctx.scale(zoom, zoom);

    ctx.font = '600 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const seat of allSeats) {
      const x = PADDING + seat.x * CELL;
      const y = seat.y * CELL;
      const inv = localSeats.get(seat.id);
      ctx.fillStyle = getFillColor(inv);

      ctx.beginPath();
      ctx.roundRect(x, y, TILE, TILE, 5);
      ctx.fill();

      if (hoveredSeatId === seat.id) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.fillStyle = '#ffffff';
      ctx.fillText(seat.label, x + TILE / 2, y + TILE / 2);
    }

    ctx.restore();
  }, [allSeats, localSeats, zoom, pan, hoveredSeatId, mapWidth, mapHeight, getFillColor]);

  const hitTestSeat = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return null;

      const rect = canvas.getBoundingClientRect();
      const width = container.clientWidth || 640;
      const offsetX = Math.max(0, (width - mapWidth * zoom) / 2) + pan.x;
      const offsetY = PADDING + pan.y;

      const worldX = (clientX - rect.left - offsetX) / zoom;
      const worldY = (clientY - rect.top - offsetY) / zoom;

      for (const seat of allSeats) {
        const sx = PADDING + seat.x * CELL;
        const sy = seat.y * CELL;
        if (worldX >= sx && worldX <= sx + TILE && worldY >= sy && worldY <= sy + TILE) {
          return seat;
        }
      }
      return null;
    },
    [allSeats, mapWidth, zoom, pan],
  );

  const hoveredSeat = hoveredSeatId ? seatLookup.get(hoveredSeatId) : null;
  const hoveredInv = hoveredSeatId ? localSeats.get(hoveredSeatId) : null;

  return (
    <div>
      <div className="flex items-center justify-between gap-4 mb-4 flex-wrap">
        <div className="flex gap-4 text-sm flex-wrap">
          <Legend color="bg-emerald-600" label="Available" />
          <Legend color="bg-yellow-500" label="Your hold" />
          <Legend color="bg-orange-600" label="Held by other" />
          <Legend color="bg-amber-700" label="Reserved" />
          <Legend color="bg-red-600" label="Sold" />
        </div>
        <div className="flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.2).toFixed(2)))}
            className="px-2 py-1 rounded border border-border hover:bg-border/50"
          >
            -
          </button>
          <span className="w-12 text-center font-mono">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.5, +(z + 0.2).toFixed(2)))}
            className="px-2 py-1 rounded border border-border hover:bg-border/50"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className="px-2 py-1 rounded border border-border hover:bg-border/50"
          >
            Reset
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="relative bg-card border border-border rounded-xl overflow-hidden select-none"
        style={{ height: 420 }}
      >
        <canvas
          ref={canvasRef}
          className="cursor-grab active:cursor-grabbing block"
          onWheel={(e) => {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.1 : -0.1;
            setZoom((z) => Math.min(2.5, Math.max(0.4, +(z + delta).toFixed(2))));
          }}
          onMouseDown={(e) => {
            draggingRef.current = {
              active: true,
              startX: e.clientX,
              startY: e.clientY,
              moved: false,
            };
          }}
          onMouseMove={(e) => {
            if (draggingRef.current.active) {
              const dx = e.clientX - draggingRef.current.startX;
              const dy = e.clientY - draggingRef.current.startY;
              if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
                draggingRef.current.moved = true;
              }
              draggingRef.current.startX = e.clientX;
              draggingRef.current.startY = e.clientY;
              setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
              return;
            }
            const hit = hitTestSeat(e.clientX, e.clientY);
            setHoveredSeatId(hit?.id ?? null);
            if (hit && containerRef.current) {
              const rect = containerRef.current.getBoundingClientRect();
              setTooltipPos({ x: e.clientX - rect.left + 12, y: e.clientY - rect.top - 12 });
            } else {
              setTooltipPos(null);
            }
          }}
          onMouseUp={(e) => {
            const wasMoved = draggingRef.current.moved;
            draggingRef.current.active = false;
            if (wasMoved) return;
            const hit = hitTestSeat(e.clientX, e.clientY);
            if (!hit) return;
            const inv = localSeats.get(hit.id);
            const status = inv?.status ?? 'available';
            const disabled =
              status === 'sold' ||
              status === 'reserved' ||
              (status === 'held' && !inv?.isHeldByMe && inv?.heldBy !== userId);
            if (!disabled) {
              onSeatClick(hit.id, status);
            }
          }}
          onMouseLeave={() => {
            draggingRef.current.active = false;
            setHoveredSeatId(null);
            setTooltipPos(null);
          }}
        />
        {hoveredSeat && tooltipPos && (
          <div
            className="pointer-events-none absolute z-10 rounded bg-background/95 border border-border px-2.5 py-1.5 text-xs shadow-lg"
            style={{ left: tooltipPos.x, top: Math.max(8, tooltipPos.y) }}
          >
            <div className="font-semibold">
              {hoveredSeat.sectionName} {hoveredSeat.rowLabel}
              {hoveredSeat.label}
            </div>
            <div className="text-muted">
              ${hoveredSeat.price} · {hoveredInv?.status ?? 'available'}
            </div>
          </div>
        )}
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
