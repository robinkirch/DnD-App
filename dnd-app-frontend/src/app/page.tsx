'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/auth-context';
import CampaignsDashboard from '@/components/campaigns-dashboard';
import { Header } from '@/components/header';
import { useTavernTheme } from '@/components/tavern/tavern-theme';
import { TavernFloor, TavernWall } from '@/components/tavern/tavern-room';

export default function HomePage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  useTavernTheme();

  // Ohne Login zur Anmeldung. Abgelaufene Tokens fängt der 401-Interceptor (lib/api.ts) ab.
  useEffect(() => {
    if (!loading && !user) router.push('/login');
  }, [user, loading, router]);

  return (
    <div className="min-h-screen flex flex-col">
      <Header tavern />
      <main className="flex-1 flex flex-col">
        {loading || !user ? (
          <>
            <div className="tv-hero"><TavernWall /></div>
            <div className="tv-bar"><div className="tv-wrap" /></div>
            <div className="tv-area flex-1"><TavernFloor /></div>
          </>
        ) : <CampaignsDashboard />}
      </main>
    </div>
  );
}
