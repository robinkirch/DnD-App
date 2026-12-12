import { describe, expect, it } from 'vitest';
import { threeWayMerge } from '@tavern/shared';

describe('threeWayMerge (gleichzeitiges Bearbeiten)', () => {
    const base = { values: { str: 10, dex: 12, name: 'Kael' }, notes: { a: 'x' }, bonuses: [{ v: 1 }] };

    it('übernimmt Änderungen beider Seiten an verschiedenen Feldern ohne Konflikt', () => {
        const mine = { ...base, values: { ...base.values, str: 14 } };
        const theirs = { ...base, values: { ...base.values, dex: 16 }, notes: { a: 'x', b: 'neu' } };
        const { merged, conflicts } = threeWayMerge(base, mine, theirs);
        expect(conflicts).toEqual([]);
        expect(merged).toEqual({ values: { str: 14, dex: 16, name: 'Kael' }, notes: { a: 'x', b: 'neu' }, bonuses: [{ v: 1 }] });
    });

    it('meldet Konflikte im selben Feld; Listen zählen als ein Wert; Auswahl je Pfad', () => {
        const mine = { ...base, values: { ...base.values, str: 14 }, bonuses: [{ v: 2 }] };
        const theirs = { ...base, values: { ...base.values, str: 8 }, bonuses: [{ v: 3 }] };
        const result = threeWayMerge(base, mine, theirs);
        expect(result.conflicts.map(c => [c.path.join('.'), c.mine, c.theirs])).toEqual([['values.str', 14, 8], ['bonuses', [{ v: 2 }], [{ v: 3 }]]]);
        expect(result.merged.values.str).toBe(14);
        const chosen = threeWayMerge(base, mine, theirs, { choices: { 'values.str': 'theirs' } });
        expect(chosen.merged.values.str).toBe(8);
        expect(chosen.merged.bonuses).toEqual([{ v: 2 }]);
        expect(threeWayMerge(base, mine, theirs, { prefer: 'theirs' }).merged.bonuses).toEqual([{ v: 3 }]);
    });

    it('gleiche Änderung auf beiden Seiten ist kein Konflikt; gelöschte Felder bleiben gelöscht', () => {
        const mine = { ...base, values: { str: 11, dex: 12 } };
        const theirs = { ...base, values: { str: 11, dex: 12, name: 'Kael' } };
        const { merged, conflicts } = threeWayMerge(base, mine, theirs);
        expect(conflicts).toEqual([]);
        expect(merged.values).toEqual({ str: 11, dex: 12 });
    });
});
