export enum UserRole {
  BUYER = 'buyer',
  ORGANIZER = 'organizer',
  ADMIN = 'admin',
}

export enum EventStatus {
  DRAFT = 'draft',
  PUBLISHING = 'publishing',
  PUBLISHED = 'published',
  ARCHIVED = 'archived',
}

export enum SeatStatus {
  AVAILABLE = 'available',
  HELD = 'held',
  RESERVED = 'reserved',
  SOLD = 'sold',
}

export enum OrderStatus {
  PENDING = 'pending',
  AWAITING_PAYMENT = 'awaiting_payment',
  CONFIRMED = 'confirmed',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

export enum CheckoutJobStatus {
  QUEUED = 'queued',
  PROCESSING = 'processing',
  COMPLETED = 'completed',
  FAILED = 'failed',
}
