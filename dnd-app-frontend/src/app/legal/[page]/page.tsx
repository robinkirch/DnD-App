import type { Metadata } from 'next';
import { LegalPage } from '@/components/legal/legal-page';
import { LEGAL_PAGES, type LegalSlug } from '@/lib/legal';
import { legalConfigured } from '@/lib/config';

// Ohne Pflichtangaben aus der .env (NEXT_PUBLIC_LEGAL_*) nicht in Suchmaschinen aufnehmen
export const metadata: Metadata = legalConfigured ? {} : { robots: { index: false } };
export const dynamicParams = false;
export const generateStaticParams = () => LEGAL_PAGES.map(({ slug }) => ({ page: slug }));

export default async function Page({ params }: { params: Promise<{ page: string }> }) {
    return <LegalPage slug={(await params).page as LegalSlug} />;
}
