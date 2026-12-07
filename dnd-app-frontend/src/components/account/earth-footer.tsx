'use client';

import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useI18n } from '@/context/i18n-context';
import { appConfig } from '@/lib/config';
import { LEGAL_PAGES, legalPath } from '@/lib/legal';

// Nur Zierde, deshalb wie die Lagerszene erst im Browser nachgeladen
const EarthArt = dynamic(() => import('./earth-art').then(m => m.EarthArt), { ssr: false });
const GroundEdge = dynamic(() => import('./earth-art').then(m => m.GroundEdge), { ssr: false });

export { GroundEdge };

/** Footer der Login- und Konto-Seiten: Beim Scrollen geht es unter die Erde, darunter stehen die rechtlichen Links. */
export function EarthFooter() {
    const { t } = useI18n();
    const link = 'w-fit underline-offset-4 hover:underline';
    const heading = 'font-headline text-lg font-bold text-primary';
    const legal = LEGAL_PAGES.filter(({ slug }) => slug !== 'contact');
    return (
        <footer id="legal" className="relative" data-testid="earth-footer">
            <div className="earth-edge earth-edge-wide"><GroundEdge /></div>
            <div className="earth-art"><EarthArt /></div>
            <div className="earth-links px-6 pb-8 pt-4 min-[900px]:px-20">
                <div className="grid grid-cols-2 gap-8 min-[900px]:grid-cols-[2fr_1fr_1fr]">
                    <div className="col-span-2 max-w-md space-y-2 min-[900px]:col-span-1">
                        <p className="font-headline text-2xl font-bold text-primary">{appConfig.appName}</p>
                        <p className="text-muted-foreground">{t('Campaigns, characters, inventory, maps and dice for your pen & paper group.')}</p>
                    </div>
                    <nav className="flex flex-col gap-3" aria-labelledby="footer-legal">
                        <h2 id="footer-legal" className={heading}>{t('Legal')}</h2>
                        {legal.map(({ slug, title }) => <Link key={slug} href={legalPath(slug)} className={link}>{t(title)}</Link>)}
                    </nav>
                    <nav className="flex flex-col gap-3" aria-labelledby="footer-help">
                        <h2 id="footer-help" className={heading}>{t('Help')}</h2>
                        <Link href={legalPath('contact')} className={link}>{t('Contact')}</Link>
                        <Link href="/forgot-password" className={link}>{t('Reset your password')}</Link>
                    </nav>
                </div>
                <p className="mt-8 border-t border-white/15 pt-5 text-sm text-muted-foreground">
                    {t('Contains material from the SRD 5.2.1 by Wizards of the Coast LLC, licensed under CC BY 4.0.')}
                </p>
            </div>
        </footer>
    );
}
