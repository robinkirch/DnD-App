/**
 * Preisbaukasten (Vorschau, noch ohne Backend). Beträge in Euro pro Monat inkl. MwSt.
 * Sobald gebucht werden kann, muss der Server den Preis berechnen.
 */

/** Tarifseite anzeigen: lokal immer, im Produktions-Build nur mit `NEXT_PUBLIC_SHOW_PRICING=true`. */
export const pricingVisible = process.env.NEXT_PUBLIC_SHOW_PRICING
    ? process.env.NEXT_PUBLIC_SHOW_PRICING === 'true'
    : process.env.NODE_ENV !== 'production';

export const BASE_PRICE = 3;
export const HOSTED_GRIMOIRE_PRICE = 1;
/** Rabatt, wenn kein Grimoire bei uns liegt (alle auf eigenen Datenbanken). */
export const OWN_DATABASE_DISCOUNT = 1;
/** Bei Jahreszahlung werden so viele Monate berechnet. */
export const MONTHS_PER_YEAR_PAID = 10;
export const MAX_HOSTED = 30;
export const FREE_STORAGE_GB = 1;
export const STORAGE_TIERS = [{ gb: 10, price: 0 }, { gb: 25, price: 1 }, { gb: 50, price: 2 }, { gb: 100, price: 4 }] as const;

export interface PlanSelection {
    /** Spielleiter-Tarif gewünscht (mehrere Kampagnen oder mehr Speicher) */
    paid: boolean;
    /** Grimoires bei uns; 0 nur mit eigener Datenbank */
    hosted: number;
    ownDatabase: boolean;
    /** Speicherstufe im Spielleiter-Tarif */
    storageGb: number;
    yearly: boolean;
}

/** Ungültige Kombinationen auflösen: mehr Grimoires und eigene Datenbanken gibt es nur im Spielleiter-Tarif. */
export function normalizePlan(s: PlanSelection): PlanSelection {
    const hosted = Math.min(MAX_HOSTED, Math.max(s.ownDatabase ? 0 : 1, s.hosted));
    return { ...s, hosted, paid: s.paid || hosted > 1 || s.ownDatabase };
}

/** Preis mit Einzelposten für den gewählten Zeitraum (Monat oder Jahr). */
export function pricePlan(selection: PlanSelection) {
    const s = normalizePlan(selection);
    const factor = s.yearly ? MONTHS_PER_YEAR_PAID : 1;
    const tier = STORAGE_TIERS.find(x => x.gb === s.storageGb) ?? STORAGE_TIERS[0];
    const extraGrimoires = Math.max(0, s.hosted - 1);
    const base = s.paid ? BASE_PRICE * factor : 0;
    const grimoires = extraGrimoires * HOSTED_GRIMOIRE_PRICE * factor;
    const storage = s.paid ? tier.price * factor : 0;
    const discount = s.ownDatabase && s.hosted === 0 ? OWN_DATABASE_DISCOUNT * factor : 0;
    return { base, extraGrimoires, grimoires, storage, storageGb: s.paid ? tier.gb : FREE_STORAGE_GB, discount, total: base + grimoires + storage - discount };
}
