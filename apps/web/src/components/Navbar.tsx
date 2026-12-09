'use client';

import Link from 'next/link';
import { useAuthStore } from '@/lib/store';
import { IS_DEMO_API } from '@/lib/config';
import { resetDemoDb } from '@/lib/demo-api';

export function Navbar() {
  const { user, logout } = useAuthStore();

  return (
    <nav className="border-b border-border bg-card/50 backdrop-blur sticky top-0 z-50">
      <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Link href="/" className="font-bold text-lg tracking-tight">
            Ticket<span className="text-accent">Flow</span>
          </Link>
          {IS_DEMO_API && (
            <span className="text-[11px] px-2 py-0.5 rounded bg-accent/20 text-accent font-medium">
              Demo Mode
            </span>
          )}
        </div>
        <div className="flex items-center gap-4 text-sm">
          {IS_DEMO_API && (
            <button
              onClick={() => {
                resetDemoDb();
                window.location.reload();
              }}
              className="text-xs text-muted hover:text-foreground transition"
              title="Reset local demo events and orders"
            >
              Reset Demo
            </button>
          )}
          <Link href="/" className="text-muted hover:text-foreground transition">
            Events
          </Link>
          {user && (
            <Link href="/orders" className="text-muted hover:text-foreground transition">
              My Orders
            </Link>
          )}
          {(user?.role === 'organizer' || user?.role === 'admin') && (
            <Link href="/admin" className="text-muted hover:text-foreground transition">
              Admin
            </Link>
          )}
          {user ? (
            <button
              onClick={logout}
              className="px-3 py-1.5 rounded-md bg-border hover:bg-border/80 transition"
            >
              Logout ({user.name.split(' ')[0]})
            </button>
          ) : (
            <Link
              href="/login"
              className="px-3 py-1.5 rounded-md bg-accent hover:bg-accent/90 text-white transition"
            >
              Login
            </Link>
          )}
        </div>
      </div>
    </nav>
  );
}
