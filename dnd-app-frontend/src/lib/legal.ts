/**
 * Rechtliche Seiten unter /legal/<slug>, verlinkt in beiden Footern.
 * TODO: Alle Seiten sind noch leer und müssen vor der Veröffentlichung befüllt werden (siehe ../CLAUDE.md, „Rechtliche Seiten“).
 */
export const LEGAL_PAGES = [
    { slug: 'imprint', title: 'Legal notice' },
    { slug: 'privacy', title: 'Privacy policy' },
    { slug: 'licenses', title: 'Licenses and sources' },
    { slug: 'contact', title: 'Contact' },
] as const;

export type LegalSlug = (typeof LEGAL_PAGES)[number]['slug'];

export const legalPath = (slug: LegalSlug) => `/legal/${slug}`;
