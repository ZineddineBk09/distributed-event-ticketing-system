# Distributed Event Ticketing System

> A production-style, backend-heavy ticketing platform built to showcase **high concurrency**, **ACID order processing**, and **race-condition prevention** — with a real-time seat map, microservices, message queues, and Stripe test-mode payments.

[![Live Demo](https://img.shields.io/badge/Live%20Demo-Netlify-00C7B7?style=flat-square&logo=netlify)](https://ticketflow-event-ticketing.netlify.app)
![Next.js](https://img.shields.io/badge/Next.js-15-black?style=flat-square&logo=next.js)
![NestJS](https://img.shields.io/badge/NestJS-10-E0234E?style=flat-square&logo=nestjs)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square&logo=postgresql)
![MongoDB](https://img.shields.io/badge/MongoDB-7-47A248?style=flat-square&logo=mongodb)
![Redis](https://img.shields.io/badge/Redis-7-DC382D?style=flat-square&logo=redis)
![Stripe](https://img.shields.io/badge/Stripe-Test-635BFF?style=flat-square&logo=stripe)
![Turborepo](https://img.shields.io/badge/Turborepo-monorepo-EF4444?style=flat-square)

> **Live Demo:** **[https://ticketflow-event-ticketing.netlify.app](https://ticketflow-event-ticketing.netlify.app)** — interactive client-side demo (`localStorage` + `BroadcastChannel` multi-tab seat sync, 1-click Buyer/Organizer/Admin login, simulated Stripe checkout, QR pass generation, and gate check-in scanner).

---

## Table of contents

- [Why this project exists](#why-this-project-exists)
- [System at a glance](#system-at-a-glance)
- [Architecture](#architecture)
- [Data model](#data-model)
- [Seat lifecycle](#seat-lifecycle)
- [Core flows](#core-flows)
- [API reference](#api-reference)
- [Real-time events](#real-time-events)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Demo walkthrough](#demo-walkthrough)
- [Environment variables](#environment-variables)
- [Design decisions](#design-decisions)
- [Troubleshooting](#troubleshooting)
- [Screenshots](#screenshots)
- [Publish to GitHub](#publish-to-github)
- [License](#license)

---

## Why this project exists

Selling the last tickets to a popular event is a **concurrency problem**, not a CRUD problem. Thousands of users can click the same seat within milliseconds. This project demonstrates how to:

| Challenge | Approach in this repo |
|-----------|------------------------|
| Two users buy the same seat | Redis atomic hold + PostgreSQL row locks |
| Database overload on on-sale | BullMQ checkout queue with backpressure |
| Flexible event layouts | MongoDB document model for seat maps |
| Financial integrity | PostgreSQL ACID transactions for orders |
| Live UX | Socket.io seat updates across browsers |
| Payments | Stripe PaymentIntent + webhook confirmation |

---

## System at a glance

```mermaid
flowchart LR
  subgraph clients [Clients]
    Buyer[Buyer UI]
    Admin[Organizer Admin]
  end

  subgraph edge [Edge]
    Web[Next.js :3100]
    GW[API Gateway :3000]
  end

  subgraph services [NestJS Microservices]
    Auth[Auth :3001]
    Catalog[Catalog :3002]
    Order[Order :3003]
  end

  subgraph stores [Data stores]
    PGA[(PostgreSQL Auth)]
    PGO[(PostgreSQL Orders)]
    Mongo[(MongoDB Events)]
    Redis[(Redis)]
  end

  Stripe[Stripe Test API]

  Buyer --> Web
  Admin --> Web
  Web -->|REST| GW
  Web -->|WebSocket| Order
  GW --> Auth
  GW --> Catalog
  GW --> Order
  Auth --> PGA
  Catalog --> Mongo
  Order --> PGO
  Order --> Redis
  Order --> Stripe
```

| Component | Port | Role |
|-----------|------|------|
| **web** | 3100 | Buyer + admin UI (Next.js App Router) |
| **api-gateway** | 3000 | JWT, rate limits, HTTP routing |
| **auth-service** | 3001 | Users, JWT, Stripe customer IDs |
| **catalog-service** | 3002 | Events, seat map layouts (MongoDB) |
| **order-service** | 3003 | Holds, queue, checkout, WebSocket, payments |
| **postgres-auth** | 5434 | Auth database (Docker) |
| **postgres-order** | 5433 | Order database (Docker) |
| **mongodb** | 27017 | Event catalog (Docker) |
| **redis** | 6379 | Holds, BullMQ, pub/sub (Docker) |

---

## Architecture

### Request routing

All HTTP traffic enters through a single gateway. Internal services are not exposed to the browser directly (except WebSocket on order-service for seat updates).

```mermaid
flowchart TB
  subgraph public [Public routes - no JWT]
    R1["POST /auth/login"]
    R2["POST /auth/register"]
    R3["GET /events"]
    R4["GET /events/:id"]
    R5["GET /events/:id/seats"]
  end

  subgraph protected [Protected routes - JWT required]
    P1["POST .../hold | /release"]
    P2["POST /checkout"]
    P3["GET /checkout/:jobId"]
    P4["GET /orders"]
    P5["Organizer CRUD + publish"]
  end

  Client[Next.js Client] --> GW[API Gateway]
  GW -->|verify Bearer| AuthSvc[auth-service]
  GW --> CatalogSvc[catalog-service]
  GW --> OrderSvc[order-service]
  public --> GW
  protected --> GW
```

### Polyglot persistence

Static event content and seat **geometry** live in MongoDB. Seat **availability** and **orders** live in PostgreSQL. Ephemeral holds and job queues live in Redis.

```mermaid
flowchart TB
  subgraph mongo [MongoDB - catalog-service]
    EventDoc["Event document\n(title, venue, seatMap layout)"]
  end

  subgraph pg [PostgreSQL - order-service]
    Inventory["seat_inventory\n(source of truth at purchase)"]
    Orders["orders + order_items"]
    Jobs["checkout_jobs"]
  end

  subgraph redis [Redis - order-service]
    HoldKey["seat:eventId:seatId\nTTL hold lock"]
    BullMQ["BullMQ checkout queue"]
    PubSub["seat-events channel"]
  end

  Publish["POST /events/:id/publish"] --> EventDoc
  Publish -->|init inventory| Inventory
  Hold["POST .../hold"] --> HoldKey
  Hold --> Inventory
  Hold --> PubSub
  Checkout["POST /checkout"] --> BullMQ
  BullMQ -->|FOR UPDATE txn| Orders
  BullMQ --> Inventory
```

### Monorepo layout

```mermaid
graph TD
  Root[distributed-event-ticketing-system]
  Root --> Apps[apps/]
  Root --> Pkgs[packages/]
  Root --> Docker[docker/]

  Apps --> Web[web - Next.js]
  Apps --> GW[api-gateway]
  Apps --> Auth[auth-service]
  Apps --> Cat[catalog-service]
  Apps --> Ord[order-service]

  Pkgs --> Shared["@ticketing/shared\nZod schemas + enums"]
```

---

## Data model

### Auth database (PostgreSQL)

```mermaid
erDiagram
  users ||--o{ refresh_tokens : has
  users {
    uuid id PK
    string email UK
    string password_hash
    string name
    enum role "buyer | organizer | admin"
    string stripe_customer_id
    timestamp created_at
  }
  refresh_tokens {
    uuid id PK
    uuid user_id FK
    string token_hash
    timestamp expires_at
  }
```

### Order database (PostgreSQL)

```mermaid
erDiagram
  orders ||--|{ order_items : contains
  users_ext["users (auth-service, logical ref)"]
  orders {
    uuid id PK
    uuid user_id
    string event_id
    enum status
    decimal total
    string stripe_payment_intent_id
  }
  order_items {
    uuid id PK
    uuid order_id FK
    string seat_id
    string label
    decimal price
  }
  seat_inventory {
    uuid id PK
    string event_id
    string seat_id UK
    string label
    decimal price
    enum status "available | held | sold"
    uuid held_by
    timestamp held_until
    int version
  }
  checkout_jobs {
    uuid id PK
    uuid user_id
    string event_id
    string_array seat_ids
    enum status
    uuid order_id
    string client_secret
  }
```

**Unique constraint:** `(event_id, seat_id)` on `seat_inventory` — final guard against double booking.

### Event catalog (MongoDB)

Events are flexible documents. The seat map stores **layout only** (coordinates, labels, prices) — not live availability.

```json
{
  "_id": "674a1b2c3d4e5f6789012345",
  "title": "Neon Nights Festival",
  "description": "Electronic music night...",
  "venue": "Metro Arena, San Francisco",
  "datetime": "2026-08-15T20:00:00.000Z",
  "images": ["https://example.com/poster.jpg"],
  "status": "draft",
  "organizerId": "uuid-from-auth-service",
  "seatMap": {
    "sections": [
      {
        "id": "floor",
        "name": "Main Floor",
        "rows": [
          {
            "id": "row-0",
            "label": "A",
            "seats": [
              {
                "id": "floor-r0-s0",
                "label": "1",
                "price": 75,
                "x": 0,
                "y": 0
              }
            ]
          }
        ]
      }
    ]
  },
  "createdAt": "2026-06-06T10:00:00.000Z",
  "updatedAt": "2026-06-06T10:00:00.000Z"
}
```

### Shared Zod schemas (`@ticketing/shared`)

All services and the frontend share validated shapes from `packages/shared`:

| Schema | Purpose |
|--------|---------|
| `registerSchema` | User registration |
| `loginSchema` | User login |
| `createEventSchema` | New event metadata |
| `updateSeatMapSchema` | Seat map editor payload |
| `checkoutSchema` | Checkout request |
| `initInventorySchema` | Publish → inventory sync |
| `seatMapSchema` | Nested section → row → seat tree |

**Seat map tree:**

```json
{
  "sections": [
    {
      "id": "string",
      "name": "string",
      "rows": [
        {
          "id": "string",
          "label": "string",
          "seats": [
            {
              "id": "string",
              "label": "string",
              "price": 45.00,
              "x": 0,
              "y": 0
            }
          ]
        }
      ]
    }
  ]
}
```

### Domain enums

```
UserRole          → buyer | organizer | admin
EventStatus       → draft | published | archived
SeatStatus        → available | held | sold
OrderStatus       → pending | awaiting_payment | confirmed | failed | cancelled
CheckoutJobStatus → queued | processing | completed | failed
```

---

## Seat lifecycle

```mermaid
stateDiagram-v2
  [*] --> available : event published\n(inventory initialized)

  available --> held : user clicks seat\nRedis SET NX + PG update
  held --> available : hold expires / user releases
  held --> sold : checkout worker\nPG transaction

  sold --> [*]

  note right of held
    Redis key: seat:{eventId}:{seatId}
    TTL: SEAT_HOLD_TTL (default 600s)
  end note

  note right of sold
    Unique (event_id, seat_id)
    prevents duplicate rows
  end note
```

### Two-layer locking (anti double-booking)

```mermaid
sequenceDiagram
  participant U1 as User A
  participant U2 as User B
  participant API as API Gateway
  participant OS as order-service
  participant R as Redis
  participant PG as PostgreSQL

  par Race for same seat
    U1->>API: POST .../hold seat-1
    U2->>API: POST .../hold seat-1
  end

  API->>OS: forward hold requests
  OS->>R: SET seat:evt:seat-1 NX EX 600
  R-->>OS: OK (User A wins)
  OS->>PG: UPDATE status=held, held_by=A
  OS-->>U1: 200 held

  OS->>R: SET seat:evt:seat-1 NX EX 600
  R-->>OS: FAIL (key exists)
  OS-->>U2: 409 Conflict
```

| Layer | Mechanism | When | Purpose |
|-------|-----------|------|---------|
| **1 — Fast reject** | Redis `SET key value EX ttl NX` | Seat selection | Sub-ms atomic winner; no DB contention |
| **2 — Hard commit** | `SELECT ... FOR UPDATE` + unique constraint | Checkout worker | ACID purchase; money-safe |
| **3 — Optimistic** | `version` column on `seat_inventory` | Updates | Secondary consistency guard |

---

## Core flows

### 1. Publish event (organizer)

```mermaid
sequenceDiagram
  participant Admin as Admin UI
  participant GW as API Gateway
  participant Cat as catalog-service
  participant Ord as order-service
  participant Mongo as MongoDB
  participant PG as PostgreSQL

  Admin->>GW: POST /events/:id/publish
  GW->>Cat: forward (JWT + organizer role)
  Cat->>Mongo: status = published
  Cat->>Ord: POST /inventory/init { eventId, seatMap }
  Ord->>PG: INSERT seat_inventory rows
  Ord-->>Cat: { count: N }
  Cat-->>Admin: published event
```

### 2. Checkout with queue (traffic spike protection)

```mermaid
sequenceDiagram
  participant UI as Next.js
  participant GW as API Gateway
  participant OS as order-service
  participant Q as BullMQ
  participant PG as PostgreSQL
  participant Stripe as Stripe

  UI->>GW: POST /checkout { eventId, seatIds }
  GW->>OS: enqueue job
  OS->>Q: add CheckoutJob
  OS-->>UI: 202 { jobId }

  loop Poll every 1s
    UI->>GW: GET /checkout/:jobId
    GW->>OS: job status
  end

  Q->>OS: process job
  OS->>PG: BEGIN
  OS->>PG: SELECT seats FOR UPDATE
  OS->>PG: verify held_by + Redis hold
  OS->>PG: INSERT order, UPDATE sold
  OS->>PG: COMMIT
  OS->>Stripe: create PaymentIntent
  OS-->>UI: job completed + clientSecret

  UI->>Stripe: confirmPayment (Stripe.js)
  Stripe->>OS: webhook payment_intent.succeeded
  OS->>PG: order status = confirmed
```

**Why queue instead of synchronous checkout?**

```
Without queue (on-sale spike):
  10,000 requests → 10,000 PG connections → pool exhaustion → outages

With BullMQ:
  10,000 requests → 10,000 Redis enqueues (fast)
                  → N workers drain at safe rate
                  → predictable latency + stable DB
```

### 3. Real-time seat map

```mermaid
sequenceDiagram
  participant UI as Browser tab
  participant WS as order-service WebSocket
  participant R as Redis pub/sub
  participant OS as order-service HTTP

  UI->>WS: join-event { eventId }
  UI->>OS: POST .../hold
  OS->>R: PUBLISH seat-events
  R->>WS: seat:update payload
  WS->>UI: broadcast to room event:{id}
  Note over UI: All tabs see seat turn yellow/red instantly
```

---

## API reference

Base URL: `http://localhost:3000` (API Gateway)

### Authentication

<details>
<summary><strong>POST /auth/register</strong> — public</summary>

**Request**

```json
{
  "email": "buyer@example.com",
  "password": "password123",
  "name": "Jane Buyer",
  "role": "buyer"
}
```

**Response `200`**

```json
{
  "user": {
    "id": "uuid",
    "email": "buyer@example.com",
    "name": "Jane Buyer",
    "role": "buyer",
    "stripeCustomerId": null
  },
  "tokens": {
    "accessToken": "eyJ...",
    "refreshToken": "eyJ..."
  }
}
```

</details>

<details>
<summary><strong>POST /auth/login</strong> — public</summary>

**Request**

```json
{
  "email": "buyer@ticketing.dev",
  "password": "password123"
}
```

**Response:** same shape as register.

</details>

<details>
<summary><strong>POST /auth/refresh</strong> — public</summary>

**Request**

```json
{
  "refreshToken": "eyJ..."
}
```

**Response**

```json
{
  "accessToken": "eyJ...",
  "refreshToken": "eyJ..."
}
```

</details>

### Events (buyer)

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `GET` | `/events` | — | List published events |
| `GET` | `/events/:id` | — | Event detail + seat map layout |
| `GET` | `/events/:eventId/seats` | — | Live seat availability |

**Seat inventory response (excerpt):**

```json
[
  {
    "id": "uuid",
    "eventId": "674a...",
    "seatId": "floor-r0-s0",
    "label": "Main Floor A1",
    "price": "75.00",
    "status": "available",
    "heldBy": null,
    "heldUntil": null
  }
]
```

### Seat holds & checkout

| Method | Path | Auth | Rate limit | Description |
|--------|------|------|------------|-------------|
| `POST` | `/events/:eventId/seats/:seatId/hold` | JWT | 30/min | Atomic hold |
| `POST` | `/events/:eventId/seats/:seatId/release` | JWT | — | Release hold |
| `POST` | `/checkout` | JWT | 10/min | Enqueue checkout → `202` |
| `GET` | `/checkout/:jobId` | JWT | — | Poll job status |
| `GET` | `/orders` | JWT | — | Purchase history |

<details>
<summary><strong>POST /checkout</strong></summary>

**Request**

```json
{
  "eventId": "674a1b2c3d4e5f6789012345",
  "seatIds": ["floor-r0-s0", "floor-r0-s1"]
}
```

**Response `202`**

```json
{
  "jobId": "uuid",
  "status": "queued"
}
```

**Poll `GET /checkout/:jobId` until completed:**

```json
{
  "id": "uuid",
  "status": "completed",
  "orderId": "uuid",
  "clientSecret": "pi_xxx_secret_xxx"
}
```

</details>

### Organizer (JWT + role `organizer` or `admin`)

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/organizer/events` | List my events |
| `POST` | `/organizer/events` | Create draft event |
| `PATCH` | `/organizer/events/:id` | Update metadata |
| `PATCH` | `/organizer/events/:id/seat-map` | Save seat layout |
| `POST` | `/events/:id/publish` | Publish + init inventory |
| `POST` | `/events/:id/archive` | Archive event |

---

## Real-time events

Connect to order-service WebSocket (`NEXT_PUBLIC_WS_URL`, default `http://localhost:3003`).

| Client → Server | Payload |
|-----------------|---------|
| `join-event` | `{ "eventId": "..." }` |
| `leave-event` | `{ "eventId": "..." }` |

| Server → Client | Payload |
|-----------------|---------|
| `seat:update` | `{ "eventId", "seatId", "status", "heldBy?", "heldUntil?" }` |

**Seat colors in UI:**

| Status | Color | Meaning |
|--------|-------|---------|
| `available` | Green | Click to hold |
| `held` (you) | Yellow | Your selection |
| `held` (other) | Orange | Someone else holds it |
| `sold` | Red | Not selectable |

---

## Tech stack

| Layer | Technology | Why |
|-------|------------|-----|
| Monorepo | pnpm + Turborepo | Shared types, parallel builds |
| Frontend | Next.js 15, Tailwind, React Query, Zustand | App Router, server/client split |
| API | NestJS 10 | Modules, guards, WebSocket gateway |
| Validation | Zod (`@ticketing/shared`) | Single source of truth |
| Auth DB | PostgreSQL + Prisma | Relational user data |
| Catalog | MongoDB + Mongoose | Flexible nested seat maps |
| Orders | PostgreSQL + Prisma | ACID transactions |
| Cache / queue | Redis + BullMQ + ioredis | Holds, jobs, pub/sub |
| Payments | Stripe (test mode) | Real integration, no live charges |
| Real-time | Socket.io | Room-based seat broadcasts |

---

## Project structure

```
.
├── apps/
│   ├── web/                 # Next.js — buyer + admin UI
│   ├── api-gateway/         # JWT, throttling, HTTP proxy
│   ├── auth-service/        # Users, tokens, Stripe customers
│   ├── catalog-service/     # MongoDB events + seat layouts
│   └── order-service/       # Holds, queue, orders, WS, webhooks
├── packages/
│   └── shared/              # Enums + Zod schemas (shared contracts)
├── docker/
│   └── docker-compose.yml   # Postgres ×2, MongoDB, Redis
├── .env.example
├── pnpm-workspace.yaml
├── turbo.json
└── README.md
```

**npm scripts:**

| Command | Action |
|---------|--------|
| `pnpm install` | Install all workspace deps |
| `pnpm docker:up` | Start databases + Redis |
| `pnpm db:generate` | Generate Prisma clients |
| `pnpm db:migrate` | Apply migrations |
| `pnpm seed` | Demo users + sample events |
| `pnpm dev` | Start all apps (Turborepo) |
| `pnpm build` | Production build all packages |

---

## Getting started

### Prerequisites

- **Node.js** 18+
- **pnpm** 9+
- **Docker** & Docker Compose

### Setup (copy-paste)

```bash
git clone <your-repo-url>
cd distributed-event-ticketing-system

pnpm install
cp .env.example .env

pnpm docker:up          # Postgres, MongoDB, Redis
pnpm db:generate        # Prisma clients
pnpm db:migrate         # Apply schemas
pnpm seed               # Demo users + events
pnpm dev                # Start everything
```

| URL | App |
|-----|-----|
| http://localhost:3100 | Web UI |
| http://localhost:3000 | API Gateway |

### Demo accounts (after seed)

| Email | Password | Role |
|-------|----------|------|
| `admin@ticketing.dev` | `password123` | Admin |
| `organizer@ticketing.dev` | `password123` | Organizer |
| `buyer@ticketing.dev` | `password123` | Buyer |

### Stripe (optional)

Add test keys to `.env`:

```env
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...
```

Without keys, checkout runs in **mock payment mode** (still exercises the full queue + order flow).

For local webhooks:

```bash
stripe listen --forward-to localhost:3000/stripe/webhook
```

---

## Demo walkthrough

```mermaid
flowchart TD
  A[pnpm seed + pnpm dev] --> B[Login as organizer]
  B --> C[Admin → publish event]
  C --> D[Inventory initialized in PostgreSQL]
  D --> E[Open 2 browsers as different buyers]
  E --> F[Both click the same seat]
  F --> G{Redis SET NX}
  G -->|Winner| H[Seat held — yellow]
  G -->|Loser| I[409 — orange held by other]
  H --> J[Proceed to checkout]
  J --> K[BullMQ processes job]
  K --> L[Stripe / mock payment]
  L --> M[Seat sold — red in both tabs via WebSocket]
```

**Step-by-step:**

1. Start stack (`pnpm docker:up`, `pnpm dev`) and seed data.
2. Sign in as **organizer@ticketing.dev** → **Admin** → open a draft event → **Publish**.
3. Sign in as **buyer@ticketing.dev** in Chrome → open the published event.
4. Sign in as a second buyer (register a new account) in Firefox/Incognito.
5. Both click the **same seat** at the same time — only one succeeds.
6. Winner completes checkout; both tabs see the seat turn **sold** in real time.

---

## Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `DATABASE_URL_AUTH` | `postgresql://auth:auth@localhost:5434/auth_db` | Auth PostgreSQL |
| `DATABASE_URL_ORDER` | `postgresql://order:order@localhost:5433/order_db` | Order PostgreSQL |
| `MONGODB_URI` | `mongodb://localhost:27017/ticketing_catalog` | Event catalog |
| `REDIS_URL` | `redis://localhost:6379` | Holds + BullMQ |
| `JWT_SECRET` | *(change me)* | Access token signing |
| `JWT_REFRESH_SECRET` | *(change me)* | Refresh token signing |
| `SEAT_HOLD_TTL` | `600` | Hold duration in seconds |
| `AUTH_SERVICE_URL` | `http://127.0.0.1:3001` | Gateway → auth |
| `CATALOG_SERVICE_URL` | `http://127.0.0.1:3002` | Gateway → catalog |
| `ORDER_SERVICE_URL` | `http://127.0.0.1:3003` | Gateway → order |
| `NEXT_PUBLIC_API_URL` | `http://localhost:3000` | Frontend REST base |
| `NEXT_PUBLIC_WS_URL` | `http://localhost:3003` | Frontend WebSocket |
| `STRIPE_SECRET_KEY` | — | Stripe test secret |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | — | Stripe test publishable |

> **Note:** Auth Postgres uses host port **5434** (not 5432) to avoid conflicts with a local PostgreSQL install.

---

## Design decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Inter-service comms | HTTP via gateway | Easy to debug; great for portfolio demos |
| Seat layout vs availability | MongoDB vs PostgreSQL | Flexible geometry vs transactional inventory |
| Hold vs purchase | Redis then PG | Speed for UX; ACID for money |
| Checkout | Async BullMQ | Backpressure during on-sale spikes |
| Shared contracts | Zod in `@ticketing/shared` | One schema for API + UI |
| Prisma clients | Per-service generated output | Avoids monorepo client collision |

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| Port 5432 in use | Auth DB uses **5434** — see `.env` |
| `ECONNREFUSED ::1:3001` | Service URLs use `127.0.0.1` in `.env` |
| Empty event list | Publish an event from Admin (seed creates **drafts**) |
| Prisma client errors | Run `pnpm db:generate` |
| Stripe errors | Leave keys empty for mock mode, or use test keys |

---

## Screenshots

> Add images to [`docs/images/`](docs/images/) and embed them here before publishing for maximum GitHub impact.

<!--
![Seat map with real-time holds](docs/images/seat-map.png)
![Admin seat map editor](docs/images/admin-editor.png)
![Checkout queue](docs/images/checkout-queue.png)
-->

| View | Description |
|------|-------------|
| **Buyer seat map** | Interactive grid — green / yellow / orange / red states |
| **Admin editor** | Generate theater layouts, set pricing, publish events |
| **Checkout** | Queue polling → Stripe Payment Element |

---

## Publish to GitHub

Use these commands from the project root to create the repo, set metadata, and push.

### Recommended repository metadata

| Field | Value |
|-------|-------|
| **Name** | `distributed-event-ticketing-system` |
| **Description** | High-concurrency event ticketing — NestJS microservices, Next.js, Redis, BullMQ, Stripe |
| **Visibility** | Public (portfolio) |
| **Topics** | see tag list below |

**Suggested GitHub topics (tags):**

```
nextjs nestjs typescript postgresql mongodb redis stripe
microservices turborepo socketio bullmq prisma zod
event-ticketing portfolio-project full-stack
```

### One-time setup (git + GitHub CLI)

Requires [GitHub CLI](https://cli.github.com/) (`gh`) authenticated: `gh auth login`

```bash
cd "./GitHub/Distributed Event Ticketing System"

# 1. Initialize git and commit
git init
git add .
git commit -m "$(cat <<'EOF'
Initial commit: distributed event ticketing system.

NestJS microservices, Next.js UI, Redis seat holds, BullMQ checkout queue,
PostgreSQL/MongoDB polyglot persistence, and Stripe test-mode payments.
EOF
)"

# 2. Create GitHub repo and push (replace YOUR_USERNAME if needed)
gh repo create distributed-event-ticketing-system \
  --public \
  --description "High-concurrency event ticketing — NestJS microservices, Next.js, Redis, BullMQ, Stripe" \
  --source=. \
  --remote=origin \
  --push

# 3. Add topics (GitHub tags for discoverability)
gh repo edit --add-topic nextjs --add-topic nestjs --add-topic typescript \
  --add-topic postgresql --add-topic mongodb --add-topic redis \
  --add-topic stripe --add-topic microservices --add-topic turborepo \
  --add-topic socketio --add-topic bullmq --add-topic prisma \
  --add-topic zod --add-topic event-ticketing --add-topic portfolio-project \
  --add-topic full-stack
```

### Manual alternative (without `gh repo create`)

```bash
git init
git add .
git commit -m "Initial commit: distributed event ticketing system"
git branch -M main

# Create an empty repo on github.com first, then:
git remote add origin https://github.com/YOUR_USERNAME/distributed-event-ticketing-system.git
git push -u origin main
```

Set description & topics in the GitHub UI: **Settings → General → Description / Topics**, or run the `gh repo edit` command above after pushing.

### After publishing

1. Add screenshots to `docs/images/` and uncomment the image block in [Screenshots](#screenshots).
2. Optionally enable **About** links: live demo URL, LinkedIn, portfolio site.
3. Pin the repo on your GitHub profile for portfolio visibility.

---

## License

[MIT](./LICENSE)
