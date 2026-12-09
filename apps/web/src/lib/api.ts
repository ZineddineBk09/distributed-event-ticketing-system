import { API_URL, IS_DEMO_API } from './config';
import { useAuthStore } from './store';
import {
  demoAuthApi,
  demoCheckinApi,
  demoCheckoutApi,
  demoEventsApi,
  demoOrdersApi,
  demoOrganizerApi,
} from './demo-api';

export interface ApiUser {
  id: string;
  email: string;
  name: string;
  role: string;
  stripeCustomerId?: string | null;
}

export interface AuthResponse {
  user: ApiUser;
  tokens: { accessToken: string; refreshToken: string };
}

function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return useAuthStore.getState().accessToken ?? localStorage.getItem('accessToken');
}

function getRefreshToken(): string | null {
  if (typeof window === 'undefined') return null;
  return useAuthStore.getState().refreshToken ?? localStorage.getItem('refreshToken');
}

let refreshPromise: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const refreshToken = getRefreshToken();
    if (!refreshToken) return null;

    try {
      const res = await fetch(`${API_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!res.ok) {
        useAuthStore.getState().logout();
        return null;
      }
      const tokens = (await res.json()) as { accessToken: string; refreshToken: string };
      useAuthStore.getState().setTokens(tokens.accessToken, tokens.refreshToken);
      return tokens.accessToken;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export async function api<T>(
  path: string,
  options: RequestInit = {},
  _retried = false,
): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_URL}${path}`, { ...options, headers });

  if (
    res.status === 401 &&
    !_retried &&
    !path.startsWith('/auth/login') &&
    !path.startsWith('/auth/register') &&
    !path.startsWith('/auth/refresh')
  ) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      return api<T>(path, options, true);
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || `Request failed: ${res.status}`);
  }
  return data as T;
}

export const authApi = IS_DEMO_API
  ? demoAuthApi
  : {
      login: (email: string, password: string) =>
        api<AuthResponse>('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        }),
      register: (email: string, password: string, name: string) =>
        api<AuthResponse>('/auth/register', {
          method: 'POST',
          body: JSON.stringify({ email, password, name }),
        }),
      me: () => api<ApiUser>('/users/me'),
      createStripeCustomer: () =>
        api<{ stripeCustomerId: string }>('/users/me/stripe-customer', { method: 'POST' }),
    };

export const eventsApi = IS_DEMO_API
  ? demoEventsApi
  : {
      list: (page = 1, limit = 20) =>
        api<PaginatedResponse<EventSummary>>(`/events?page=${page}&limit=${limit}`),
      get: (id: string) => api<EventDetail>(`/events/${id}`),
      getSeats: (eventId: string) => api<SeatInventory[]>(`/events/${eventId}/seats`),
      hold: (eventId: string, seatId: string) =>
        api(`/events/${eventId}/seats/${seatId}/hold`, { method: 'POST' }),
      release: (eventId: string, seatId: string) =>
        api(`/events/${eventId}/seats/${seatId}/release`, { method: 'POST' }),
    };

export const checkoutApi = IS_DEMO_API
  ? demoCheckoutApi
  : {
      start: (eventId: string, seatIds: string[]) =>
        api<{ jobId: string; status: string }>('/checkout', {
          method: 'POST',
          body: JSON.stringify({ eventId, seatIds }),
        }),
      status: (jobId: string) => api<CheckoutJob>(`/checkout/${jobId}`),
    };

export const ordersApi = IS_DEMO_API
  ? demoOrdersApi
  : {
      list: () => api<Order[]>('/orders'),
      cancel: (orderId: string) => api<Order>(`/orders/${orderId}/cancel`, { method: 'POST' }),
      transferTicket: (ticketId: string, recipientUserId: string) =>
        api<TicketPass>(`/tickets/${ticketId}/transfer`, {
          method: 'POST',
          body: JSON.stringify({ recipientUserId }),
        }),
      joinWaitlist: (eventId: string) =>
        api<{ id: string }>(`/events/${eventId}/waitlist`, { method: 'POST', body: JSON.stringify({}) }),
    };

export const checkinApi = IS_DEMO_API
  ? demoCheckinApi
  : {
      verify: (qrToken: string) =>
        api<{
          valid: boolean;
          ticketId: string;
          eventId: string;
          seatId: string;
          label: string;
          checkedInAt: string;
        }>('/checkin/verify', {
          method: 'POST',
          body: JSON.stringify({ qrToken }),
        }),
    };

export const organizerApi = IS_DEMO_API
  ? demoOrganizerApi
  : {
      list: () => api<EventDetail[]>('/organizer/events'),
      get: (id: string) => api<EventDetail>(`/organizer/events/${id}`),
      create: (data: {
        title: string;
        description: string;
        venue: string;
        datetime: string;
        timezone?: string;
      }) =>
        api<EventDetail>('/organizer/events', { method: 'POST', body: JSON.stringify(data) }),
      analytics: (eventId: string) =>
        api<EventAnalytics>(`/organizer/events/${eventId}/analytics`),
      update: (id: string, data: Partial<{ title: string; description: string; venue: string; datetime: string }>) =>
        api<EventDetail>(`/organizer/events/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
      updateSeatMap: (id: string, seatMap: SeatMapDefinition) =>
        api<EventDetail>(`/organizer/events/${id}/seat-map`, {
          method: 'PATCH',
          body: JSON.stringify({ seatMap }),
        }),
      publish: (id: string) => api<EventDetail>(`/events/${id}/publish`, { method: 'POST' }),
      archive: (id: string) => api<EventDetail>(`/events/${id}/archive`, { method: 'POST' }),
    };

export interface PaginatedResponse<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface EventSummary {
  _id: string;
  title: string;
  description: string;
  venue: string;
  datetime: string;
  timezone?: string;
  images: string[];
  status: string;
}

export interface EventAnalytics {
  eventId: string;
  totalSeats: number;
  available: number;
  held: number;
  reserved: number;
  sold: number;
  confirmedOrders: number;
  grossRevenueCents: number;
  checkedInTickets: number;
}

export interface SeatMapDefinition {
  sections: Array<{
    id: string;
    name: string;
    rows: Array<{
      id: string;
      label: string;
      seats: Array<{ id: string; label: string; price: number; x: number; y: number }>;
    }>;
  }>;
}

export interface EventDetail extends EventSummary {
  organizerId: string;
  seatMap: SeatMapDefinition;
}

export interface SeatInventory {
  id: string;
  eventId: string;
  seatId: string;
  label: string;
  price: string;
  status: 'available' | 'held' | 'reserved' | 'sold';
  heldBy?: string | null;
  isHeldByMe?: boolean;
  heldUntil?: string | null;
}

export interface CheckoutJob {
  id: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  orderId?: string;
  clientSecret?: string;
  errorMessage?: string;
}

export interface TicketPass {
  id: string;
  seatId: string;
  label: string;
  qrToken: string;
  checkedInAt?: string | null;
}

export interface Order {
  id: string;
  eventId: string;
  status: string;
  total: string;
  createdAt: string;
  items: Array<{ seatId: string; label: string; price: string }>;
  tickets?: TicketPass[];
}
