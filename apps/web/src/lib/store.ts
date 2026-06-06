import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ApiUser } from './api';

interface AuthState {
  user: ApiUser | null;
  accessToken: string | null;
  refreshToken: string | null;
  setAuth: (user: ApiUser, accessToken: string, refreshToken: string) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      accessToken: null,
      refreshToken: null,
      setAuth: (user, accessToken, refreshToken) => {
        localStorage.setItem('accessToken', accessToken);
        set({ user, accessToken, refreshToken });
      },
      logout: () => {
        localStorage.removeItem('accessToken');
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
