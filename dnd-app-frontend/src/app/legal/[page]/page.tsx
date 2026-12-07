import type { Metadata } from 'next';
import { LegalPage } from '@/components/legal/legal-page';
import { LEGAL_PAGES, type LegalSlug } from '@/lib/legal';

// Solange die Seiten leer sind, nicht in Suchmaschinen aufnehmen
export const metadata: Metadata = { robots: { index: false } };
export const dynamicParams = false;
export const generateStaticParams = () => LEGAL_PAGES.map(({ slug }) => ({ page: slug }));

export default async function Page({ params }: { params: Promise<{ page: string }> }) {
    return <LegalPage slug={(await params).page as LegalSlug} />;
}
