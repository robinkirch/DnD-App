import { describe, expect, it } from 'vitest';
import { applyRecipePermission, isCampaignDm, mostPermissive, recipePermission } from '@tavern/shared';
import { filterRecipesForAccess, permissionFor } from '../src/services/recipes';

describe('recipePermission (gemeinsame Regel)', () => {
    const r = (categoryIds: string[], id = 'r1') => ({ id, categoryIds });
    const cats = (categories: Record<string, 'full' | 'partial' | 'none'>, recipes: Record<string, 'full' | 'partial' | 'none'> = {}) => ({ categories, recipes });

    it('ohne hinterlegte Rechte gilt full', () => {
        expect(recipePermission(r(['a']), undefined)).toBe('full');
        expect(recipePermission(r(['a']), cats({}))).toBe('full');
    });

    it('Kategorie ohne Eintrag gilt als full', () => {
        expect(recipePermission(r(['x']), cats({ a: 'none' }))).toBe('full');
    });

    it('die strengste Kategorie gewinnt', () => {
        expect(recipePermission(r(['a', 'b']), cats({ a: 'partial', b: 'full' }))).toBe('partial');
        expect(recipePermission(r(['a', 'b']), cats({ a: 'partial', b: 'none' }))).toBe('none');
    });

    it('Rezept ohne Kategorien ist full', () => {
        expect(recipePermission(r([]), cats({ a: 'none' }))).toBe('full');
    });

    it('Ausnahme für ein Rezept hat Vorrang vor der Kategorie (in beide Richtungen)', () => {
        // kein Zugriff auf Relikte, aber Relikt ABZ teilweise
        expect(recipePermission(r(['relikte'], 'abz'), cats({ relikte: 'none' }, { abz: 'partial' }))).toBe('partial');
        expect(recipePermission(r(['relikte'], 'xyz'), cats({ relikte: 'none' }, { abz: 'partial' }))).toBe('none');
        // Kategorie frei, ein Rezept gesperrt
        expect(recipePermission(r(['traenke'], 'gift'), cats({}, { gift: 'none' }))).toBe('none');
    });
});

describe('applyRecipePermission', () => {
    const recipe = { id: 'r1', name: 'Trank', description: 'geheim', components: [{ recipeId: 'x', quantity: 1 }], secretDescription: 'DM only' };

    it('none entfernt das Rezept', () => {
        expect(applyRecipePermission(recipe, 'none')).toBeNull();
    });

    it('partial entfernt Beschreibung, Zutaten und geheime Beschreibung', () => {
        expect(applyRecipePermission(recipe, 'partial')).toMatchObject({
            name: 'Trank', description: '', components: [], secretDescription: null, permissionLevel: 'partial',
        });
    });

    it('full behält alles außer der geheimen Beschreibung', () => {
        expect(applyRecipePermission(recipe, 'full')).toMatchObject({
            description: 'geheim', components: recipe.components, secretDescription: null, permissionLevel: 'full',
        });
    });
});

describe('Rechte über mehrere Kampagnen', () => {
    it('mostPermissive wählt die großzügigere Stufe', () => {
        expect(mostPermissive('none', 'partial')).toBe('partial');
        expect(mostPermissive('full', 'partial')).toBe('full');
    });

    it('permissionFor nimmt die großzügigste Stufe aller Rechte-Sätze', () => {
        const access = { editor: false as const, permissionSets: [{ categories: { a: 'none' }, recipes: {}, canEditTracking: false, canEditBestiary: false }, { categories: { a: 'partial' }, recipes: {}, canEditTracking: false, canEditBestiary: false }] };
        expect(permissionFor({ id: 'r1', categoryIds: ['a'] }, access)).toBe('partial');
    });

    it('Editoren bekommen alle Rezepte inklusive geheimer Beschreibung', () => {
        const recipes = [{ id: '1', categoryIds: ['a'], description: 'd', components: [], secretDescription: 's' }];
        expect(filterRecipesForAccess(recipes, { editor: true })[0]).toMatchObject({ secretDescription: 's', permissionLevel: 'full' });
    });

    it('Spieler: none fällt weg, partial wird gekürzt', () => {
        const recipes = [
            { id: '1', categoryIds: ['hidden'], description: 'd1', components: [], secretDescription: 's1' },
            { id: '2', categoryIds: ['half'], description: 'd2', components: [{ recipeId: '1', quantity: 2 }], secretDescription: 's2' },
            { id: '3', categoryIds: [], description: 'd3', components: [], secretDescription: 's3' },
        ];
        const result = filterRecipesForAccess(recipes, { editor: false, permissionSets: [{ categories: { hidden: 'none', half: 'partial' }, recipes: {}, canEditTracking: false, canEditBestiary: false }] });
        expect(result.map(r => r.id)).toEqual(['2', '3']);
        expect(result[0]).toMatchObject({ description: '', components: [], secretDescription: null });
        expect(result[1]).toMatchObject({ description: 'd3', secretDescription: null });
    });
});

describe('isCampaignDm', () => {
    it('DM ist der Ersteller der Kampagne', () => {
        expect(isCampaignDm({ creatorUsername: 'anna' }, 'anna')).toBe(true);
        expect(isCampaignDm({ creatorUsername: 'anna' }, 'ben')).toBe(false);
        expect(isCampaignDm(null, 'anna')).toBe(false);
    });
});

describe('assertCanEditEntry (Monster, Notizen)', async () => {
    const { assertCanEditEntry } = await import('../src/campaignAccess');
    const ctx = (isDm: boolean, userId = 'u-player') => ({ campaignId: 'c1', isDm, user: { id: userId } }) as any;

    it('Ersteller darf ändern/löschen', () => {
        expect(() => assertCanEditEntry(ctx(false), { campaignId: 'c1', creatorId: 'u-player' })).not.toThrow();
    });
    it('DM darf fremde Einträge ändern/löschen', () => {
        expect(() => assertCanEditEntry(ctx(true, 'u-dm'), { campaignId: 'c1', creatorId: 'u-player' })).not.toThrow();
    });
    it('anderer Spieler → 403', () => {
        expect(() => assertCanEditEntry(ctx(false, 'u-other'), { campaignId: 'c1', creatorId: 'u-player' })).toThrow(/creator or the DM/);
    });
    it('anderer Spieler mit Zusatzrecht (canEditBestiary) darf ändern/löschen', () => {
        expect(() => assertCanEditEntry(ctx(false, 'u-other'), { campaignId: 'c1', creatorId: 'u-player' }, true)).not.toThrow();
        expect(() => assertCanEditEntry(ctx(false, 'u-other'), { campaignId: 'c2', creatorId: 'u-player' }, true)).toThrow(/another campaign/);
    });
    it('Eintrag ohne Ersteller (Altdaten): nur der DM', () => {
        expect(() => assertCanEditEntry(ctx(false), { campaignId: 'c1', creatorId: null })).toThrow();
        expect(() => assertCanEditEntry(ctx(true, 'u-dm'), { campaignId: 'c1', creatorId: null })).not.toThrow();
    });
    it('Eintrag einer anderen Kampagne → 403, auch für den DM', () => {
        expect(() => assertCanEditEntry(ctx(true, 'u-dm'), { campaignId: 'c2', creatorId: 'u-dm' })).toThrow(/another campaign/);
    });
});
