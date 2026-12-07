/**
 * Zutatenmengen sind Text: „2“, „1/2“, „1 1/2“, „0,5“, „1 Tasse“ oder „Etwas“.
 * Gelesen wird die Zahl am Anfang; ohne Zahl zählt die Zutat als 1 Stück.
 */
export function ingredientQuantity(raw: string | number | null | undefined): number {
    const text = String(raw ?? '').trim();
    const fraction = /^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)/.exec(text);
    if (fraction) return Number(fraction[1] ?? 0) + Number(fraction[2]) / Number(fraction[3]);
    const decimal = /^\d+(?:[.,]\d+)?/.exec(text);
    return decimal ? Number(decimal[0].replace(',', '.')) : 1;
}

/** Gültige Menge: nicht leer, keine 0, nicht negativ, kein Bruch durch 0. */
export function isValidIngredientQuantity(raw: string | number): boolean {
    const text = String(raw).trim();
    const value = ingredientQuantity(text);
    return text !== '' && !/^-\s*\d/.test(text) && Number.isFinite(value) && value > 0;
}

/** Ganze Stücke, die `times` Herstellungen verbrauchen: erst malnehmen, dann aufrunden (2 × „1/2“ = 1 Stück). */
export const ingredientTotal = (quantity: string | number | null | undefined, times = 1) => Math.ceil(ingredientQuantity(quantity) * times - 1e-9);

/** Wie oft `have` Stücke reichen. */
export const ingredientUses = (quantity: string | number | null | undefined, have: number) => Math.floor(have / ingredientQuantity(quantity) + 1e-9);
