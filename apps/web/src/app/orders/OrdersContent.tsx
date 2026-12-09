'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { ordersApi } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import { Button, Card } from '@/components/ui';
import Link from 'next/link';

export default function OrdersContent() {
  const { user } = useAuthStore();
  const searchParams = useSearchParams();
  const pendingOrderId = searchParams.get('orderId');
  const isPendingReturn = searchParams.get('pending') === '1';
  const [actionMsg, setActionMsg] = useState('');

  const { data: orders, isLoading, refetch } = useQuery({
    queryKey: ['orders'],
    queryFn: ordersApi.list,
    enabled: !!user,
    refetchInterval: (query) => {
      if (!isPendingReturn) return false;
      const list = query.state.data;
      if (!list) return 1500;
      const target = pendingOrderId
        ? list.find((o) => o.id === pendingOrderId)
        : list[0];
      if (!target || target.status === 'awaiting_payment' || target.status === 'pending') {
        return 1500;
      }
      return false;
    },
  });

  const targetOrder = pendingOrderId
    ? orders?.find((o) => o.id === pendingOrderId)
    : undefined;

  if (!user) {
    return (
      <Card>
        <p>
          Please <Link href="/login" className="text-accent hover:underline">sign in</Link> to view orders.
        </p>
      </Card>
    );
  }

  return (
    <div>
      <h1 className="text-2xl font-bold mb-4">My Orders</h1>
      {isPendingReturn && targetOrder?.status === 'confirmed' && (
        <div className="mb-4 p-4 bg-emerald-900/30 border border-emerald-700 rounded-lg text-emerald-300">
          Payment confirmed! Your tickets are ready.
        </div>
      )}
      {isPendingReturn &&
        (!targetOrder ||
          targetOrder.status === 'awaiting_payment' ||
          targetOrder.status === 'pending') && (
          <div className="mb-4 p-4 bg-yellow-900/30 border border-yellow-700 rounded-lg text-yellow-300 flex items-center gap-3">
            <div className="w-4 h-4 border-2 border-yellow-300 border-t-transparent rounded-full animate-spin" />
            <span>Confirming payment with Stripe webhook...</span>
          </div>
        )}
      {isPendingReturn &&
        (targetOrder?.status === 'failed' || targetOrder?.status === 'cancelled') && (
          <div className="mb-4 p-4 bg-red-900/30 border border-red-700 rounded-lg text-red-300">
            Payment failed or reservation expired. Any held seats have been released.
          </div>
        )}
      {isLoading && <p className="text-muted">Loading orders...</p>}
      {actionMsg && <p className="text-sm text-accent mb-3">{actionMsg}</p>}
      <div className="space-y-4">
        {orders?.map((order) => (
          <Card key={order.id}>
            <div className="flex justify-between items-start mb-2">
              <div>
                <p className="font-semibold">Order #{order.id.slice(0, 8)}</p>
                <p className="text-sm text-muted">
                  {new Date(order.createdAt).toLocaleString()}
                </p>
              </div>
              <span
                className={`text-sm px-2 py-1 rounded ${
                  order.status === 'confirmed'
                    ? 'bg-emerald-900/50 text-emerald-300'
                    : 'bg-yellow-900/50 text-yellow-300'
                }`}
              >
                {order.status}
              </span>
            </div>
            <ul className="text-sm space-y-1 mb-2">
              {order.items.map((item) => (
                <li key={item.seatId}>
                  {item.label} — ${item.price}
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between">
              <p className="font-semibold">Total: ${order.total}</p>
              {(order.status === 'confirmed' || order.status === 'awaiting_payment') && (
                <Button
                  variant="secondary"
                  onClick={async () => {
                    try {
                      await ordersApi.cancel(order.id);
                      setActionMsg(`Order #${order.id.slice(0, 8)} cancelled/refunded.`);
                      refetch();
                    } catch (err) {
                      setActionMsg(err instanceof Error ? err.message : 'Cancellation failed');
                    }
                  }}
                >
                  {order.status === 'confirmed' ? 'Request Refund' : 'Cancel'}
                </Button>
              )}
            </div>
            {order.tickets && order.tickets.length > 0 && (
              <div className="mt-3 pt-3 border-t border-border space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                  Entry Passes
                </p>
                {order.tickets.map((ticket) => (
                  <div
                    key={ticket.id}
                    className="flex items-center justify-between gap-3 bg-background/60 rounded p-2 text-xs"
                  >
                    <div>
                      <span className="font-medium">{ticket.label}</span>
                      <p className="text-muted font-mono truncate max-w-xs">{ticket.qrToken}</p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded ${
                        ticket.checkedInAt
                          ? 'bg-zinc-800 text-zinc-400'
                          : 'bg-emerald-900/40 text-emerald-300'
                      }`}
                    >
                      {ticket.checkedInAt ? 'Checked In' : 'Valid'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        ))}
        {orders?.length === 0 && (
          <Card>
            <p className="text-muted">No orders yet.</p>
          </Card>
        )}
      </div>
    </div>
  );
}
