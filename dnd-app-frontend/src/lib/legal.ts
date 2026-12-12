/**
 * Rechtliche Seiten unter /legal/<slug>, verlinkt in beiden Footern.
 * Texte in components/legal/legal-texts.ts, persönliche Angaben aus der .env (`legalConfig` in lib/config.ts).
 */
export const LEGAL_PAGES = [
    { slug: 'imprint', title: 'Legal notice' },
    { slug: 'privacy', title: 'Privacy policy' },
    { slug: 'licenses', title: 'Licenses and sources' },
    { slug: 'contact', title: 'Contact' },
] as const;

export type LegalSlug = (typeof LEGAL_PAGES)[number]['slug'];

export const legalPath = (slug: LegalSlug) => `/legal/${slug}`;
