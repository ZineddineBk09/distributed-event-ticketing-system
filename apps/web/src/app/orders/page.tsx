'use client';

import { Suspense } from 'react';
import OrdersContent from './OrdersContent';

export default function OrdersPage() {
  return (
    <Suspense fallback={<p className="text-muted">Loading orders...</p>}>
      <OrdersContent />
    </Suspense>
  );
}
