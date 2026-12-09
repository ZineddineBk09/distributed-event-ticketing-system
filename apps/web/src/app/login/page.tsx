'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { authApi } from '@/lib/api';
import { IS_DEMO_MODE } from '@/lib/config';
import { useAuthStore } from '@/lib/store';
import { Button, Card, Input } from '@/components/ui';

export default function LoginPage() {
  const router = useRouter();
  const setAuth = useAuthStore((s) => s.setAuth);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function loginWith(loginEmail: string, loginPassword: string) {
    setLoading(true);
    setError('');
    try {
      const res = await authApi.login(loginEmail, loginPassword);
      setAuth(res.user, res.tokens.accessToken, res.tokens.refreshToken);
      router.push('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await loginWith(email, password);
  }

  return (
    <div className="max-w-md mx-auto">
      <Card>
        <h1 className="text-2xl font-bold mb-4">Sign In</h1>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-sm text-muted block mb-1">Email</label>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div>
            <label className="text-sm text-muted block mb-1">Password</label>
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          {error && <p className="text-red-400 text-sm">{error}</p>}
          <Button type="submit" disabled={loading} className="w-full">
            {loading ? 'Signing in...' : 'Sign In'}
          </Button>
        </form>
        {IS_DEMO_MODE && (
          <div className="mt-4 pt-4 border-t border-border space-y-2">
            <p className="text-xs text-muted text-center">
              Quick Demo Login (password: <code className="text-foreground">password123</code>)
            </p>
            <div className="grid grid-cols-3 gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={loading}
                onClick={() => loginWith('buyer@ticketing.dev', 'password123')}
              >
                Buyer
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={loading}
                onClick={() => loginWith('organizer@ticketing.dev', 'password123')}
              >
                Organizer
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={loading}
                onClick={() => loginWith('admin@ticketing.dev', 'password123')}
              >
                Admin
              </Button>
            </div>
          </div>
        )}
        <p className="text-sm text-center mt-2">
          <Link href="/register" className="text-accent hover:underline">
            Create account
          </Link>
        </p>
      </Card>
    </div>
  );
}
