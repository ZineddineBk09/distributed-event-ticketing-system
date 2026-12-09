'use client';

import { useState } from 'react';
import Link from 'next/link';
import { checkinApi } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import { Button, Card, Input } from '@/components/ui';

export default function GateCheckinPage() {
  const { user } = useAuthStore();
  const [qrToken, setQrToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ label: string; checkedInAt: string } | null>(null);
  const [error, setError] = useState('');

  if (!user || (user.role !== 'organizer' && user.role !== 'admin')) {
    return (
      <Card>
        <p>Organizer or admin access required.</p>
      </Card>
    );
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const res = await checkinApi.verify(qrToken.trim());
      setResult({ label: res.label, checkedInAt: res.checkedInAt });
      setQrToken('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check-in failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-lg mx-auto">
      <Link href="/admin" className="text-accent text-sm hover:underline mb-4 inline-block">
        ← Back to dashboard
      </Link>
      <h1 className="text-2xl font-bold mb-4">Gate Ticket Scanner</h1>
      <Card>
        <form onSubmit={handleVerify} className="space-y-4">
          <div>
            <label className="text-sm text-muted block mb-1">Ticket QR Token</label>
            <Input
              value={qrToken}
              onChange={(e) => setQrToken(e.target.value)}
              placeholder="Paste scanned v1.xxx.yyy ticket token"
              required
            />
          </div>
          <Button type="submit" disabled={loading} className="w-full">
            {loading ? 'Verifying...' : 'Verify & Check In'}
          </Button>
        </form>
        {result && (
          <div className="mt-4 p-3 rounded bg-emerald-900/30 border border-emerald-700 text-emerald-300 text-sm">
            Admitted: <strong>{result.label}</strong> (Checked in at{' '}
            {new Date(result.checkedInAt).toLocaleTimeString()})
          </div>
        )}
        {error && (
          <div className="mt-4 p-3 rounded bg-red-900/30 border border-red-700 text-red-300 text-sm">
            {error}
          </div>
        )}
      </Card>
    </div>
  );
}
