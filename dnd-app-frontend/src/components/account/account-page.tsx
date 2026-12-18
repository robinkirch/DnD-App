'use client';

import { useEffect, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Coins, HardDrive } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { Header } from '@/components/header';
import { TavernFloor, TavernWall } from '@/components/tavern/tavern-room';
import { useTavernTheme } from '@/components/tavern/tavern-theme';
import { pricingVisible } from '@/lib/pricing';

/**
 * Rahmen der Konto-Seiten für DMs (Statistik, Tarif & Preise) im Stil der Startseite, hell und dunkel: Wand mit Wirt, Balken mit
 * Reitern, Dielenboden. Inhalt auf Blättern (`AccountSheet`). `allowed` = darf der Account die Seite sehen, sonst zur Startseite.
 */
export function AccountPage({ active, title, intro, allowed = true, children }: {
    active: 'stats' | 'plan';
    title: string;
    intro: string;
    allowed?: boolean;
    children: ReactNode;
}) {
    const { t } = useI18n();
    const { user, loading } = useAuth();
    const router = useRouter();
    const visible = allowed && user?.role === 'dm';
    useTavernTheme();

    useEffect(() => {
        if (loading) return;
        if (!user) router.push('/login');
        else if (!visible) router.replace('/');
    }, [user, loading, visible, router]);

    const tabs = [
        { key: 'stats', href: '/account/stats', label: t('Statistics'), icon: HardDrive },
        ...(pricingVisible ? [{ key: 'plan', href: '/account/plan', label: t('Plan & prices'), icon: Coins }] : []),
    ];
    return (
        <div className="flex min-h-screen flex-col">
            <Header tavern />
            <main className="flex flex-1 flex-col">
                <div className="tv-hero">
                    <TavernWall />
                    {visible && <div className="tv-hello"><div className="tv-wrap"><h1 className="font-headline">{title}</h1><p>{intro}</p></div></div>}
                </div>
                <div className="tv-bar">
                    <div className="tv-wrap">
                        {visible && (
                            <>
                                <nav className="tv-tabs max-[620px]:!justify-start" aria-label={t('Account')}>
                                    {tabs.map(({ key, href, label, icon: Icon }) => (
                                        <Link key={key} href={href} className="tv-tab" data-state={key === active ? 'active' : undefined} aria-current={key === active ? 'page' : undefined}><Icon className="h-5 w-5" />{label}</Link>
                                    ))}
                                </nav>
                                <div className="tv-actions"><Link href="/" className="tv-alt"><ArrowLeft className="h-5 w-5" />{t('Back to the dashboard')}</Link></div>
                            </>
                        )}
                    </div>
                </div>
                <div className="tv-area tv-account flex-1">
                    <TavernFloor />
                    {visible && <div className="tv-wrap">{children}</div>}
                </div>
            </main>
        </div>
    );
}

/** Überschrift auf einem Holzschild, darunter einzelne Blätter. */
export function AccountPlate({ title, hint }: { title: string; hint?: string }) {
    return <div className="tv-plate"><h2 className="font-headline">{title}</h2>{hint && <p>{hint}</p>}</div>;
}

/** Ein Blatt mit Überschrift und Inhalt. */
export function AccountSheet({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
    return (
        <section className="tv-sheet">
            <div className="tv-sheet-head"><h2 className="font-headline">{title}</h2>{hint && <p>{hint}</p>}</div>
            {children}
        </section>
    );
}
