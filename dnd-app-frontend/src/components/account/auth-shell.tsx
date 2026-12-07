'use client';

import { useLayoutEffect, type MouseEvent, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { ArrowDown, Beer } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useI18n } from '@/context/i18n-context';
import { appConfig } from '@/lib/config';
import { EarthFooter, GroundEdge } from './earth-footer';
import { clearTavernTheme } from '@/components/tavern/tavern-theme';
import './camp-scene.css';

// Eigenes Bundle: das AccountGate im Layout bindet den Rahmen auf jeder Seite ein, die Szene brauchen nur die Konto-Seiten.
// Ohne SSR: sonst wartet die Hydration auf das Bundle und das Formular steht kurz doppelt im DOM.
const CampScene = dynamic(() => import('./camp-scene'), { ssr: false });

/** Weich zum Footer scrollen, ohne die Adresse (mit ?username=…) zu ändern. */
function scrollToLegal(e: MouseEvent) {
    e.preventDefault();
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById('legal')?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
}

/** Rahmen für Login und Konto-Seiten: Abenteurerlager links (schmal: oben), Karte im rechten Drittel, darunter der Footer „unter der Erde“. */
export function AuthShell({ title, description, children, footer }: { title: string; description?: string; children: ReactNode; footer?: ReactNode }) {
    const { t } = useI18n();
    // Die Sperrseiten erscheinen auch unter „/“: dort hat das Skript im Layout schon die Farben der Taverne gesetzt
    useLayoutEffect(clearTavernTheme, []);
    return (
        <div className="auth-page">
            <div className="relative flex min-h-screen flex-col">
                <main className="relative z-10 flex flex-1 flex-col items-center px-4 pb-2 pt-6 min-[900px]:ml-auto min-[900px]:w-[420px] min-[900px]:pt-10 min-[1180px]:w-1/3 min-[1180px]:pl-0 min-[1180px]:pr-8">
                    <div className="earth-edge"><GroundEdge /></div>
                    <Card className="w-full max-w-md min-[900px]:my-auto rounded-3xl border-white/25 bg-card/90 shadow-2xl">
                        <CardHeader className="space-y-2">
                            <div className="mb-4 flex items-center gap-3 text-primary">
                                <Beer className="h-7 w-7" aria-hidden="true" />
                                <h1 className="font-headline text-2xl font-bold">{appConfig.appName}</h1>
                            </div>
                            <CardTitle className="text-balance font-headline text-3xl leading-tight">{title}</CardTitle>
                            {description && <CardDescription className="text-base">{description}</CardDescription>}
                        </CardHeader>
                        <CardContent className="space-y-4">{children}</CardContent>
                        {footer}
                    </Card>
                    <a href="#legal" onClick={scrollToLegal} className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm underline-offset-4 hover:underline" data-testid="legal-hint">
                        {t('Legal notice and privacy policy')}<ArrowDown className="h-4 w-4 text-primary" aria-hidden="true" />
                    </a>
                </main>
                {/* Nach dem Formular, damit die Tab-Taste zuerst die Eingabefelder erreicht */}
                <div className="camp-scene order-first"><CampScene /></div>
            </div>
            <EarthFooter />
        </div>
    );
}
