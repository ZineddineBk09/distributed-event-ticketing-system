import mongoose from 'mongoose';
import { Pool } from 'pg';
import { EventStatus } from '@ticketing/shared';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/ticketing_catalog';
const AUTH_DB_URL = process.env.DATABASE_URL_AUTH || 'postgresql://auth:auth@localhost:5434/auth_db';

function theaterSeatMap(rows: number, seatsPerRow: number, basePrice: number, sectionName: string) {
  const sectionId = sectionName.toLowerCase().replace(/\s/g, '-');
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
    rowDefs.push({ id: `row-${r}`, label: String.fromCharCode(65 + r), seats });
  }
  return { id: sectionId, name: sectionName, rows: rowDefs };
}

async function getOrganizerId(): Promise<string> {
  const pool = new Pool({ connectionString: AUTH_DB_URL });
  try {
    const result = await pool.query(
      `SELECT id FROM users WHERE email = 'organizer@ticketing.dev' LIMIT 1`,
    );
    if (result.rows[0]?.id) return result.rows[0].id;
    return 'seed-organizer';
  } finally {
    await pool.end();
  }
}

async function main() {
  const organizerId = await getOrganizerId();
  await mongoose.connect(MONGODB_URI);

  const EventModel = mongoose.model(
    'Event',
    new mongoose.Schema({
      title: String,
      description: String,
      venue: String,
      datetime: Date,
      images: [String],
      status: String,
      organizerId: String,
      seatMap: Object,
    }),
  );

  const futureDate = new Date();
  futureDate.setMonth(futureDate.getMonth() + 2);

  const events = [
    {
      title: 'Neon Nights Festival',
      description:
        'An electrifying night of electronic music featuring top DJs from around the world.',
      venue: 'Metro Arena, San Francisco',
      datetime: new Date(futureDate.getTime() + 86400000 * 7),
      images: [],
      status: EventStatus.DRAFT,
      organizerId,
      seatMap: {
        sections: [theaterSeatMap(10, 15, 75, 'Floor'), theaterSeatMap(6, 20, 45, 'Balcony')],
      },
    },
    {
      title: 'Symphony Under the Stars',
      description: 'The city orchestra performs classic and contemporary pieces in an open-air venue.',
      venue: 'Golden Gate Park Amphitheater',
      datetime: new Date(futureDate.getTime() + 86400000 * 14),
      images: [],
      status: EventStatus.DRAFT,
      organizerId,
      seatMap: { sections: [theaterSeatMap(8, 12, 55, 'Orchestra')] },
    },
    {
      title: 'Championship Finals',
      description: 'The season culminates in an epic showdown for the championship title.',
      venue: 'Grand Stadium',
      datetime: new Date(futureDate.getTime() + 86400000 * 21),
      images: [],
      status: EventStatus.DRAFT,
      organizerId,
      seatMap: {
        sections: [
          theaterSeatMap(12, 18, 120, 'Lower Bowl'),
          theaterSeatMap(8, 18, 80, 'Upper Bowl'),
        ],
      },
    },
  ];

  for (const event of events) {
    const existing = await EventModel.findOne({ title: event.title });
    if (!existing) {
      await EventModel.create(event);
      console.log(`Created event: ${event.title}`);
    } else {
      console.log(`Skipped existing: ${event.title}`);
    }
  }

  console.log('Catalog seed complete. Publish events from the admin panel.');
  await mongoose.disconnect();
}

main().catch(console.error);
