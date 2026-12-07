import { describe, expect, it } from 'vitest';
import { ingredientQuantity, ingredientTotal, ingredientUses, isValidIngredientQuantity } from '@tavern/shared';
import { recipeSchema } from '@tavern/shared/schemas';

describe('Zutatenmengen', () => {
    it('liest Zahlen, Brüche und Text', () => {
        expect(['2', 3, '1/2', '1/16', '1 1/2', '0,5', '0.5', '1 Tasse', 'Etwas', null].map(ingredientQuantity)).toEqual([2, 3, 0.5, 0.0625, 1.5, 0.5, 0.5, 1, 1, 1]);
    });
    it('rundet erst nach dem Malnehmen auf; Verbrauch und „wie oft“ passen zusammen', () => {
        expect([1, 2, 3].map(n => ingredientTotal('1/2', n))).toEqual([1, 1, 2]);
        expect(ingredientTotal('1/3', 3)).toBe(1);
        expect(ingredientTotal('0.1', 30)).toBe(3);
        for (const q of ['1/2', '1/3', '1/16', '1 1/2', '0.1', '3', 'Etwas']) for (let have = 0; have < 12; have++) {
            const n = ingredientUses(q, have);
            if (n > 0) expect(ingredientTotal(q, n)).toBeLessThanOrEqual(have);
            expect(ingredientTotal(q, n + 1)).toBeGreaterThan(have);
        }
    });
    it('Schema: erlaubt Brüche und Text, lehnt leer, 0, negativ und /0 ab', () => {
        const parse = (quantity: unknown) => recipeSchema.safeParse({ name: 'x', description: 'x', components: [{ recipeId: 'a', quantity }] });
        for (const q of ['1/2', 'Etwas', 2, '1 Tasse']) expect(parse(q).data?.components?.[0].quantity).toBe(String(q));
        for (const q of ['', ' ', '0', 0, -1, '-1', '1/0', '0/4', null]) expect(parse(q).success, String(q)).toBe(false);
        expect(isValidIngredientQuantity('- Prise')).toBe(true);
    });
});
