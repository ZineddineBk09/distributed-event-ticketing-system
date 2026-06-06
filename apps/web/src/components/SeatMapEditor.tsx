'use client';

import { useState } from 'react';
import type { SeatMapDefinition } from '@/lib/api';
import { Button, Card, Input } from '@/components/ui';

function generateTheaterLayout(rows: number, seatsPerRow: number, basePrice: number): SeatMapDefinition {
  const sectionId = 'main';
  const rowDefs = [];
  for (let r = 0; r < rows; r++) {
    const seats = [];
    for (let s = 0; s < seatsPerRow; s++) {
      seats.push({
        id: `${sectionId}-r${r}-s${s}`,
        label: String(s + 1),
        price: basePrice + (rows - r) * 5,
        x: s,
        y: r,
      });
    }
    rowDefs.push({
      id: `row-${r}`,
      label: String.fromCharCode(65 + r),
      seats,
    });
  }
  return {
    sections: [{ id: sectionId, name: 'Main Floor', rows: rowDefs }],
  };
}

export function SeatMapEditor({
  initialMap,
  onSave,
}: {
  initialMap: SeatMapDefinition;
  onSave: (map: SeatMapDefinition) => Promise<unknown>;
}) {
  const [rows, setRows] = useState(8);
  const [seatsPerRow, setSeatsPerRow] = useState(12);
  const [basePrice, setBasePrice] = useState(45);
  const [seatMap, setSeatMap] = useState<SeatMapDefinition>(initialMap);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  function handleGenerate() {
    setSeatMap(generateTheaterLayout(rows, seatsPerRow, basePrice));
  }

  async function handleSave() {
    setSaving(true);
    setMessage('');
    try {
      await onSave(seatMap);
      setMessage('Seat map saved!');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  const allSeats = seatMap.sections.flatMap((s) => s.rows.flatMap((r) => r.seats));
  const maxX = Math.max(...allSeats.map((s) => s.x), 1);
  const maxY = Math.max(...allSeats.map((s) => s.y), 1);

  return (
    <div className="space-y-6">
      <Card>
        <h2 className="font-semibold mb-4">Grid Builder</h2>
        <div className="grid grid-cols-3 gap-4 mb-4">
          <div>
            <label className="text-sm text-muted block mb-1">Rows</label>
            <Input type="number" min={1} max={20} value={rows} onChange={(e) => setRows(+e.target.value)} />
          </div>
          <div>
            <label className="text-sm text-muted block mb-1">Seats per row</label>
            <Input
              type="number"
              min={1}
              max={30}
              value={seatsPerRow}
              onChange={(e) => setSeatsPerRow(+e.target.value)}
            />
          </div>
          <div>
            <label className="text-sm text-muted block mb-1">Base price ($)</label>
            <Input
              type="number"
              min={1}
              value={basePrice}
              onChange={(e) => setBasePrice(+e.target.value)}
            />
          </div>
        </div>
        <div className="flex gap-3">
          <Button variant="secondary" onClick={handleGenerate}>
            Generate Layout
          </Button>
          <Button onClick={handleSave} disabled={saving || allSeats.length === 0}>
            {saving ? 'Saving...' : 'Save Seat Map'}
          </Button>
        </div>
        {message && <p className="text-sm mt-3 text-emerald-400">{message}</p>}
      </Card>

      {allSeats.length > 0 && (
        <Card>
          <h2 className="font-semibold mb-4">Preview ({allSeats.length} seats)</h2>
          <div className="text-center text-muted text-sm mb-4">STAGE</div>
          <div
            className="relative mx-auto bg-background rounded-lg p-4"
            style={{ width: (maxX + 1) * 32, height: (maxY + 1) * 32 }}
          >
            {allSeats.map((seat) => (
              <div
                key={seat.id}
                className="absolute w-6 h-6 rounded bg-accent/70 text-[9px] flex items-center justify-center"
                style={{ left: seat.x * 32, top: seat.y * 32 }}
                title={`$${seat.price}`}
              >
                {seat.label}
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
