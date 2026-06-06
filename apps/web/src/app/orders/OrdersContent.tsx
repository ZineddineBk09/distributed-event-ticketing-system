'use client';

import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { ordersApi } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import { Card } from '@/components/ui';
import Link from 'next/link';

export default function OrdersContent() {
  const { user } = useAuthStore();
  const searchParams = useSearchParams();
  const success = searchParams.get('success');

  const { data: orders, isLoading } = useQuery({
    queryKey: ['orders'],
    queryFn: ordersApi.list,
    enabled: !!user,
  });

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
      {success && (
        <div className="mb-4 p-4 bg-emerald-900/30 border border-emerald-700 rounded-lg text-emerald-300">
          Payment successful! Your tickets are confirmed.
        </div>
      )}
      {isLoading && <p className="text-muted">Loading orders...</p>}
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
            <p className="font-semibold">Total: ${order.total}</p>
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
