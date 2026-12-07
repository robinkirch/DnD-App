'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/auth-context';
import { Header } from '@/components/header';
import { PlanPage } from '@/components/pricing/plan-page';
import { pricingVisible } from '@/lib/pricing';

/** Tarif & Preise (`/account/plan`), nur für angemeldete DMs. Spieler zahlen nie. */
export default function AccountPlanPage() {
    const { user, loading } = useAuth();
    const router = useRouter();
    const allowed = pricingVisible && user?.role === 'dm';

    useEffect(() => {
        if (loading) return;
        if (!user) router.push('/login');
        else if (!allowed) router.replace('/');
    }, [user, loading, allowed, router]);

    return (
        <div className="flex min-h-screen flex-col">
            <Header />
            {allowed && <PlanPage />}
        </div>
    );
}
