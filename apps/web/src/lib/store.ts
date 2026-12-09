import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ApiUser } from './api';
import { API_URL, IS_DEMO_API } from './config';

interface AuthState {
  user: ApiUser | null;
  accessToken: string | null;
  refreshToken: string | null;
  setAuth: (user: ApiUser, accessToken: string, refreshToken: string) => void;
  setTokens: (accessToken: string, refreshToken: string) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      accessToken: null,
      refreshToken: null,
      setAuth: (user, accessToken, refreshToken) => {
        if (typeof window !== 'undefined') {
          localStorage.setItem('accessToken', accessToken);
          localStorage.setItem('refreshToken', refreshToken);
        }
        set({ user, accessToken, refreshToken });
      },
      setTokens: (accessToken, refreshToken) => {
        if (typeof window !== 'undefined') {
          localStorage.setItem('accessToken', accessToken);
          localStorage.setItem('refreshToken', refreshToken);
        }
        set({ accessToken, refreshToken });
      },
      logout: () => {
        const refreshToken = get().refreshToken ?? (typeof window !== 'undefined' ? localStorage.getItem('refreshToken') : null);
        if (!IS_DEMO_API && refreshToken && typeof window !== 'undefined') {
          fetch(`${API_URL}/auth/logout`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken }),
          }).catch(() => {});
        }
        if (typeof window !== 'undefined') {
          localStorage.removeItem('accessToken');
          localStorage.removeItem('refreshToken');
        }
        set({ user: null, accessToken: null, refreshToken: null });
      },
    }),
    { name: 'auth-storage' },
  ),
);

interface SeatSelectionState {
  selectedSeatIds: string[];
  toggleSeat: (seatId: string) => void;
  clear: () => void;
}

export const useSeatSelection = create<SeatSelectionState>((set, get) => ({
  selectedSeatIds: [],
  toggleSeat: (seatId) => {
    const current = get().selectedSeatIds;
    if (current.includes(seatId)) {
      set({ selectedSeatIds: current.filter((id) => id !== seatId) });
    } else {
      set({ selectedSeatIds: [...current, seatId] });
    }
  },
  clear: () => set({ selectedSeatIds: [] }),
}));
