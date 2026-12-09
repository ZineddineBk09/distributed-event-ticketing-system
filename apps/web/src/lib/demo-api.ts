import type {
  ApiUser,
  AuthResponse,
  CheckoutJob,
  EventAnalytics,
  EventDetail,
  EventSummary,
  Order,
  PaginatedResponse,
  SeatInventory,
  SeatMapDefinition,
  TicketPass,
} from './api';
import { SeatStatus } from '@ticketing/shared';

const DEMO_STORAGE_KEY = 'ticketflow_demo_db_v1';
export const DEMO_SEAT_CHANNEL = 'ticketflow-demo-seats';

interface DemoUserRecord extends ApiUser {
  password: string;
}

interface DemoDb {
  users: DemoUserRecord[];
  events: EventDetail[];
  seats: Record<string, SeatInventory[]>;
  jobs: Record<string, CheckoutJob & { userId: string; eventId: string; seatIds: string[]; createdAtMs: number }>;
  orders: Array<Order & { userId: string }>;
}

function makeSection(rows: number, seatsPerRow: number, basePrice: number, sectionName: string, yOffset = 0) {
  const sectionId = sectionName.toLowerCase().replace(/\s+/g, '-');
  const rowDefs = [];
  for (let r = 0; r < rows; r++) {
    const seats = [];
    for (let s = 0; s < seatsPerRow; s++) {
      seats.push({
        id: `${sectionId}-r${r}-s${s}`,
        label: String(s + 1),
        price: basePrice + (rows - r) * 5,
        x: s,
        y: r + yOffset,
      });
    }
    rowDefs.push({ id: `${sectionId}-row-${r}`, label: String.fromCharCode(65 + r), seats });
  }
  return { id: sectionId, name: sectionName, rows: rowDefs };
}

function buildInventoryForEvent(event: EventDetail, preSoldIndices: number[] = []): SeatInventory[] {
  const all = event.seatMap.sections.flatMap((sec) =>
    sec.rows.flatMap((row) =>
      row.seats.map((seat) => ({
        id: `inv-${event._id}-${seat.id}`,
        eventId: event._id,
        seatId: seat.id,
        label: `${sec.name} ${row.label}${seat.label}`,
        price: seat.price.toFixed(2),
        status: 'available' as SeatInventory['status'],
        heldBy: null,
        isHeldByMe: false,
        heldUntil: null,
      })),
    ),
  );
  for (const idx of preSoldIndices) {
    if (all[idx]) all[idx].status = 'sold';
  }
  return all;
}

function createSeedDb(): DemoDb {
  const now = Date.now();
  const future = (days: number) => new Date(now + days * 86_400_000).toISOString();

  const users: DemoUserRecord[] = [
    {
      id: 'demo-buyer-1',
      email: 'buyer@ticketing.dev',
      password: 'password123',
      name: 'Ticket Buyer',
      role: 'buyer',
      stripeCustomerId: 'cus_demo_buyer',
    },
    {
      id: 'demo-org-1',
      email: 'organizer@ticketing.dev',
      password: 'password123',
      name: 'Event Organizer',
      role: 'organizer',
      stripeCustomerId: 'cus_demo_org',
    },
    {
      id: 'demo-admin-1',
      email: 'admin@ticketing.dev',
      password: 'password123',
      name: 'Admin User',
      role: 'admin',
      stripeCustomerId: 'cus_demo_admin',
    },
  ];

  const events: EventDetail[] = [
    {
      _id: 'demo-evt-neon',
      title: 'Neon Nights Festival',
      description: 'An electrifying night of electronic music featuring top DJs from around the world.',
      venue: 'Metro Arena, San Francisco',
      datetime: future(21),
      timezone: 'America/Los_Angeles',
      images: [],
      status: 'published',
      organizerId: 'demo-org-1',
      seatMap: {
        sections: [
          makeSection(6, 12, 75, 'Floor', 0),
          makeSection(4, 12, 45, 'Balcony', 7),
        ],
      },
    },
    {
      _id: 'demo-evt-symphony',
      title: 'Symphony Under the Stars',
      description: 'The city orchestra performs classic and contemporary pieces in an open-air venue.',
      venue: 'Golden Gate Park Amphitheater',
      datetime: future(35),
      timezone: 'America/Los_Angeles',
      images: [],
      status: 'published',
      organizerId: 'demo-org-1',
      seatMap: {
        sections: [makeSection(7, 10, 55, 'Orchestra', 0)],
      },
    },
    {
      _id: 'demo-evt-finals',
      title: 'Championship Finals',
      description: 'The season culminates in an epic showdown for the championship title.',
      venue: 'Grand Stadium, New York',
      datetime: future(48),
      timezone: 'America/New_York',
      images: [],
      status: 'published',
      organizerId: 'demo-org-1',
      seatMap: {
        sections: [
          makeSection(6, 14, 120, 'Lower Bowl', 0),
          makeSection(4, 14, 80, 'Upper Bowl', 7),
        ],
      },
    },
  ];

  const seats: Record<string, SeatInventory[]> = {
    'demo-evt-neon': buildInventoryForEvent(events[0], [2, 3, 14, 15, 28]),
    'demo-evt-symphony': buildInventoryForEvent(events[1], [0, 1, 11]),
    'demo-evt-finals': buildInventoryForEvent(events[2], [5, 6, 7, 20, 21]),
  };

  return { users, events, seats, jobs: {}, orders: [] };
}

function loadDb(): DemoDb {
  if (typeof window === 'undefined') return createSeedDb();
  const raw = localStorage.getItem(DEMO_STORAGE_KEY);
  if (!raw) {
    const seed = createSeedDb();
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(seed));
    return seed;
  }
  try {
    return JSON.parse(raw) as DemoDb;
  } catch {
    const seed = createSeedDb();
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(seed));
    return seed;
  }
}

function saveDb(db: DemoDb) {
  if (typeof window !== 'undefined') {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(db));
  }
}

function broadcastSeat(update: {
  eventId: string;
  seatId: string;
  status: SeatStatus;
  heldBy?: string;
  heldUntil?: string;
}) {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  const ch = new BroadcastChannel(DEMO_SEAT_CHANNEL);
  ch.postMessage(update);
  ch.close();
}

function getCurrentUserId(): string | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem('auth-storage');
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { state?: { user?: ApiUser | null } };
    return parsed?.state?.user?.id ?? null;
  } catch {
    return null;
  }
}

function getCurrentUser(db: DemoDb): DemoUserRecord {
  const uid = getCurrentUserId();
  const found = db.users.find((u) => u.id === uid);
  if (!found) throw new Error('Not authenticated');
  return found;
}

function signDemoToken(ticketId: string, eventId: string, seatId: string): string {
  const payload = btoa(JSON.stringify({ tid: ticketId, eid: eventId, sid: seatId, demo: true }))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `v1.${payload}.demo-sig`;
}

export function resetDemoDb() {
  if (typeof window === 'undefined') return;
  localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(createSeedDb()));
}

export function completeDemoPayment(orderId: string, succeed = true) {
  const db = loadDb();
  const order = db.orders.find((o) => o.id === orderId);
  if (!order || order.status !== 'awaiting_payment') return order;

  const eventSeats = db.seats[order.eventId] ?? [];
  if (succeed) {
    order.status = 'confirmed';
    order.tickets = order.items.map((item) => {
      const tid = `tkt-${crypto.randomUUID().slice(0, 8)}`;
      return {
        id: tid,
        seatId: item.seatId,
        label: item.label,
        qrToken: signDemoToken(tid, order.eventId, item.seatId),
        checkedInAt: null,
      };
    });
    for (const item of order.items) {
      const seat = eventSeats.find((s) => s.seatId === item.seatId);
      if (seat) {
        seat.status = 'sold';
        seat.heldBy = null;
        seat.isHeldByMe = false;
        seat.heldUntil = null;
        broadcastSeat({ eventId: order.eventId, seatId: seat.seatId, status: SeatStatus.SOLD });
      }
    }
  } else {
    order.status = 'failed';
    for (const item of order.items) {
      const seat = eventSeats.find((s) => s.seatId === item.seatId);
      if (seat && seat.status === 'reserved') {
        seat.status = 'available';
        seat.heldBy = null;
        seat.isHeldByMe = false;
        seat.heldUntil = null;
        broadcastSeat({ eventId: order.eventId, seatId: seat.seatId, status: SeatStatus.AVAILABLE });
      }
    }
  }
  saveDb(db);
  return order;
}

export const demoAuthApi = {
  async login(email: string, password: string): Promise<AuthResponse> {
    const db = loadDb();
    const user = db.users.find(
      (u) => u.email.toLowerCase() === email.trim().toLowerCase() && u.password === password,
    );
    if (!user) throw new Error('Invalid credentials');
    const { password: _p, ...safeUser } = user;
    return {
      user: safeUser,
      tokens: { accessToken: `demo-access-${user.id}`, refreshToken: `demo-refresh-${user.id}` },
    };
  },
  async register(email: string, password: string, name: string): Promise<AuthResponse> {
    const db = loadDb();
    const norm = email.trim().toLowerCase();
    if (db.users.some((u) => u.email === norm)) throw new Error('Email already registered');
    const newUser: DemoUserRecord = {
      id: `demo-user-${crypto.randomUUID().slice(0, 8)}`,
      email: norm,
      password,
      name: name.trim(),
      role: 'buyer',
      stripeCustomerId: `cus_demo_${Date.now()}`,
    };
    db.users.push(newUser);
    saveDb(db);
    const { password: _p, ...safeUser } = newUser;
    return {
      user: safeUser,
      tokens: { accessToken: `demo-access-${newUser.id}`, refreshToken: `demo-refresh-${newUser.id}` },
    };
  },
  async me(): Promise<ApiUser> {
    const db = loadDb();
    const { password: _p, ...safeUser } = getCurrentUser(db);
    return safeUser;
  },
  async createStripeCustomer(): Promise<{ stripeCustomerId: string }> {
    const db = loadDb();
    const user = getCurrentUser(db);
    return { stripeCustomerId: user.stripeCustomerId || 'cus_demo' };
  },
};

export const demoEventsApi = {
  async list(page = 1, limit = 20): Promise<PaginatedResponse<EventSummary>> {
    const db = loadDb();
    const published = db.events.filter((e) => e.status === 'published');
    const start = (page - 1) * limit;
    return {
      items: published.slice(start, start + limit),
      page,
      limit,
      total: published.length,
      totalPages: Math.max(1, Math.ceil(published.length / limit)),
    };
  },
  async get(id: string): Promise<EventDetail> {
    const db = loadDb();
    const evt = db.events.find((e) => e._id === id);
    if (!evt) throw new Error('Event not found');
    return evt;
  },
  async getSeats(eventId: string): Promise<SeatInventory[]> {
    const db = loadDb();
    const uid = getCurrentUserId();
    const now = Date.now();
    const list = db.seats[eventId] ?? [];
    let dirty = false;
    const mapped = list.map((s) => {
      if (s.status === 'held' && s.heldUntil && new Date(s.heldUntil).getTime() < now) {
        dirty = true;
        s.status = 'available';
        s.heldBy = null;
        s.heldUntil = null;
      }
      const mine = Boolean(uid && s.status === 'held' && s.heldBy === uid);
      return { ...s, heldBy: mine ? s.heldBy : null, isHeldByMe: mine };
    });
    if (dirty) saveDb(db);
    return mapped;
  },
  async hold(eventId: string, seatId: string) {
    const db = loadDb();
    const user = getCurrentUser(db);
    const list = db.seats[eventId] ?? [];
    const seat = list.find((s) => s.seatId === seatId);
    if (!seat) throw new Error('Seat not found');
    const now = Date.now();
    if (seat.status === 'sold' || seat.status === 'reserved') {
      throw new Error(`Seat already ${seat.status}`);
    }
    if (seat.status === 'held' && seat.heldBy !== user.id && seat.heldUntil && new Date(seat.heldUntil).getTime() > now) {
      throw new Error('Seat is held by another user');
    }
    const activeByUser = list.filter(
      (s) => s.status === 'held' && s.heldBy === user.id && (!s.heldUntil || new Date(s.heldUntil).getTime() > now),
    ).length;
    if (seat.heldBy !== user.id && activeByUser >= 8) {
      throw new Error('Cannot hold more than 8 seats per event');
    }
    const heldUntil = new Date(now + 600_000).toISOString();
    seat.status = 'held';
    seat.heldBy = user.id;
    seat.heldUntil = heldUntil;
    saveDb(db);
    broadcastSeat({ eventId, seatId, status: SeatStatus.HELD, heldBy: user.id, heldUntil });
    return { ...seat, isHeldByMe: true };
  },
  async release(eventId: string, seatId: string) {
    const db = loadDb();
    const user = getCurrentUser(db);
    const list = db.seats[eventId] ?? [];
    const seat = list.find((s) => s.seatId === seatId);
    if (!seat) throw new Error('Seat not found');
    if (seat.status === 'held' && seat.heldBy !== user.id) {
      throw new Error('Not your hold');
    }
    seat.status = 'available';
    seat.heldBy = null;
    seat.isHeldByMe = false;
    seat.heldUntil = null;
    saveDb(db);
    broadcastSeat({ eventId, seatId, status: SeatStatus.AVAILABLE });
    return seat;
  },
};

export const demoCheckoutApi = {
  async start(eventId: string, seatIds: string[]) {
    const db = loadDb();
    const user = getCurrentUser(db);
    const unique = [...new Set(seatIds)];
    const list = db.seats[eventId] ?? [];
    const selected = unique.map((sid) => list.find((s) => s.seatId === sid));
    if (selected.some((s) => !s || s.status !== 'held' || s.heldBy !== user.id)) {
      throw new Error('One or more seats are not held by you');
    }

    const jobId = `job-${crypto.randomUUID().slice(0, 8)}`;
    db.jobs[jobId] = {
      id: jobId,
      userId: user.id,
      eventId,
      seatIds: unique,
      status: 'queued',
      createdAtMs: Date.now(),
    };
    saveDb(db);
    return { jobId, status: 'queued' };
  },
  async status(jobId: string): Promise<CheckoutJob> {
    const db = loadDb();
    const user = getCurrentUser(db);
    const job = db.jobs[jobId];
    if (!job || job.userId !== user.id) throw new Error('Job not found');

    if (job.status === 'queued' || job.status === 'processing') {
      const list = db.seats[job.eventId] ?? [];
      const items = job.seatIds.map((sid) => {
        const s = list.find((x) => x.seatId === sid)!;
        return { seatId: sid, label: s.label, price: s.price };
      });
      const subtotalCents = items.reduce((sum, i) => sum + Math.round(Number(i.price) * 100), 0);
      const feeCents = Math.round(subtotalCents * 0.05);
      const totalCents = subtotalCents + feeCents;

      const orderId = `ord-${crypto.randomUUID().slice(0, 8)}`;
      db.orders.unshift({
        id: orderId,
        userId: user.id,
        eventId: job.eventId,
        status: 'awaiting_payment',
        total: (totalCents / 100).toFixed(2),
        createdAt: new Date().toISOString(),
        items,
        tickets: [],
      });

      for (const sid of job.seatIds) {
        const s = list.find((x) => x.seatId === sid);
        if (s) {
          s.status = 'reserved';
          s.heldBy = user.id;
          s.heldUntil = new Date(Date.now() + 900_000).toISOString();
          broadcastSeat({
            eventId: job.eventId,
            seatId: sid,
            status: SeatStatus.RESERVED,
            heldBy: user.id,
            heldUntil: s.heldUntil,
          });
        }
      }

      job.status = 'completed';
      job.orderId = orderId;
      job.clientSecret = `pi_demo_${orderId}_secret`;
      saveDb(db);
    }

    return job;
  },
};

export const demoOrdersApi = {
  async list(): Promise<Order[]> {
    const db = loadDb();
    const user = getCurrentUser(db);
    return db.orders.filter((o) => o.userId === user.id);
  },
  async cancel(orderId: string): Promise<Order> {
    const db = loadDb();
    const user = getCurrentUser(db);
    const order = db.orders.find((o) => o.id === orderId && o.userId === user.id);
    if (!order) throw new Error('Order not found');
    if (order.tickets?.some((t) => t.checkedInAt)) {
      throw new Error('Cannot refund order after check-in');
    }
    order.status = 'cancelled';
    order.tickets = [];
    const list = db.seats[order.eventId] ?? [];
    for (const item of order.items) {
      const seat = list.find((s) => s.seatId === item.seatId);
      if (seat) {
        seat.status = 'available';
        seat.heldBy = null;
        seat.isHeldByMe = false;
        seat.heldUntil = null;
        broadcastSeat({ eventId: order.eventId, seatId: seat.seatId, status: SeatStatus.AVAILABLE });
      }
    }
    saveDb(db);
    return order;
  },
  async transferTicket(ticketId: string, recipientUserId: string): Promise<TicketPass> {
    const db = loadDb();
    const user = getCurrentUser(db);
    const order = db.orders.find((o) => o.userId === user.id && o.tickets?.some((t) => t.id === ticketId));
    const ticket = order?.tickets?.find((t) => t.id === ticketId);
    if (!ticket || !order) throw new Error('Ticket not found');
    ticket.qrToken = signDemoToken(ticket.id, order.eventId, ticket.seatId);
    saveDb(db);
    void recipientUserId;
    return ticket;
  },
  async joinWaitlist(eventId: string) {
    void eventId;
    return { id: `wl-${Date.now()}` };
  },
};

export const demoCheckinApi = {
  async verify(qrToken: string) {
    const db = loadDb();
    const user = getCurrentUser(db);
    if (user.role !== 'organizer' && user.role !== 'admin') {
      throw new Error('Organizer or admin access required');
    }
    for (const order of db.orders) {
      if (order.status !== 'confirmed') continue;
      const ticket = order.tickets?.find((t) => t.qrToken === qrToken);
      if (ticket) {
        if (ticket.checkedInAt) {
          throw new Error(`Ticket already checked in at ${ticket.checkedInAt}`);
        }
        ticket.checkedInAt = new Date().toISOString();
        saveDb(db);
        return {
          valid: true,
          ticketId: ticket.id,
          eventId: order.eventId,
          seatId: ticket.seatId,
          label: ticket.label,
          checkedInAt: ticket.checkedInAt,
        };
      }
    }
    throw new Error('Invalid or tampered ticket QR code');
  },
};

export const demoOrganizerApi = {
  async list(): Promise<EventDetail[]> {
    const db = loadDb();
    const user = getCurrentUser(db);
    if (user.role === 'admin') return db.events;
    return db.events.filter((e) => e.organizerId === user.id);
  },
  async get(id: string): Promise<EventDetail> {
    return demoEventsApi.get(id);
  },
  async create(data: {
    title: string;
    description: string;
    venue: string;
    datetime: string;
    timezone?: string;
  }): Promise<EventDetail> {
    const db = loadDb();
    const user = getCurrentUser(db);
    const created: EventDetail = {
      _id: `demo-evt-${crypto.randomUUID().slice(0, 8)}`,
      title: data.title,
      description: data.description,
      venue: data.venue,
      datetime: data.datetime,
      timezone: data.timezone || 'UTC',
      images: [],
      status: 'draft',
      organizerId: user.id,
      seatMap: { sections: [] },
    };
    db.events.unshift(created);
    saveDb(db);
    return created;
  },
  async update(
    id: string,
    data: Partial<{ title: string; description: string; venue: string; datetime: string }>,
  ): Promise<EventDetail> {
    const db = loadDb();
    const evt = db.events.find((e) => e._id === id);
    if (!evt) throw new Error('Event not found');
    Object.assign(evt, data);
    saveDb(db);
    return evt;
  },
  async updateSeatMap(id: string, seatMap: SeatMapDefinition): Promise<EventDetail> {
    const db = loadDb();
    const evt = db.events.find((e) => e._id === id);
    if (!evt) throw new Error('Event not found');
    evt.seatMap = seatMap;
    saveDb(db);
    return evt;
  },
  async publish(id: string): Promise<EventDetail> {
    const db = loadDb();
    const evt = db.events.find((e) => e._id === id);
    if (!evt) throw new Error('Event not found');
    evt.status = 'published';
    if (!db.seats[id]) {
      db.seats[id] = buildInventoryForEvent(evt);
    }
    saveDb(db);
    return evt;
  },
  async archive(id: string): Promise<EventDetail> {
    const db = loadDb();
    const evt = db.events.find((e) => e._id === id);
    if (!evt) throw new Error('Event not found');
    evt.status = 'archived';
    saveDb(db);
    return evt;
  },
  async analytics(eventId: string): Promise<EventAnalytics> {
    const db = loadDb();
    const list = db.seats[eventId] ?? [];
    const orders = db.orders.filter((o) => o.eventId === eventId && o.status === 'confirmed');
    const checkedInTickets = orders.reduce(
      (sum, o) => sum + (o.tickets?.filter((t) => t.checkedInAt)?.length ?? 0),
      0,
    );
    return {
      eventId,
      totalSeats: list.length,
      available: list.filter((s) => s.status === 'available').length,
      held: list.filter((s) => s.status === 'held').length,
      reserved: list.filter((s) => s.status === 'reserved').length,
      sold: list.filter((s) => s.status === 'sold').length,
      confirmedOrders: orders.length,
      grossRevenueCents: orders.reduce((sum, o) => sum + Math.round(Number(o.total) * 100), 0),
      checkedInTickets,
    };
  },
};
