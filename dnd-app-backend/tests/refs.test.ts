import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findMarkdownRefs, logRef, parseRefHref, refMarkdown, splitLogMessage } from '@tavern/shared';
import { fakeDb } from './fakeDb';

const state = vi.hoisted(() => ({ main: null as any, access: null as any }));

vi.mock('../src/grimoirePoolManager', () => ({
    get mainPool() { return state.main; },
    getGrimoirePoolUnchecked: vi.fn(async () => null),
    invalidateGrimoirePool: vi.fn(async () => undefined),
    closeAllPools: vi.fn(async () => undefined),
}));

// Rezept-Rechte: Spieler mit Kategorie "geheim" = none (Regel selbst echt aus @tavern/shared)
vi.mock('../src/services/recipes', async importOriginal => ({
    ...(await importOriginal<typeof import('../src/services/recipes')>()),
    getRecipeAccess: vi.fn(async () => state.access),
}));

const { resolveRefs } = await import('../src/services/refs');
const { entityRef, itemRef, userRef, withCreators } = await import('../src/logService');

const viewer = { grimoireId: 'g1', campaignId: 'c1', username: 'anna', baseUrl: 'http://api.test' };
const playerAccess = {
    editor: false,
    permissionSets: [{ categories: { geheim: 'none' }, recipes: {}, canEditTracking: false, canEditBestiary: false }],
};

/** Grimoire-DB mit je einem Eintrag pro Typ; Rezept r2 liegt in der Kategorie "geheim". */
const grimoireDb = () => fakeDb([
    [/FROM Users WHERE campaignId = \? AND username IN/, [{ id: 'u1', username: 'anna' }]],
    [/SELECT id, username, characterName, characterImageKey FROM Users/, (ids: unknown[]) =>
        [{ id: 'u1', username: 'anna', characterName: 'Elandra', characterImageKey: null }].filter(u => ids.includes(u.id))],
    [/SELECT id, name FROM Recipes/, [{ id: 'r1', name: 'Heiltrank' }, { id: 'r2', name: 'Drachenblut' }]],
    [/FROM RecipeCategories/, [{ recipeId: 'r2', categoryId: 'geheim' }]],
    [/FROM Monsters/, [{ id: 'm1', name: 'Höhlentroll' }]],
    [/FROM Notes/, [{ id: 'n1', name: 'Brief' }]],
    [/FROM Quests/, [{ id: 'q1', name: 'Rattenplage' }]],
]);

beforeEach(() => {
    state.main = fakeDb([[/SELECT username, avatarKey FROM Users/, [{ username: 'anna', avatarKey: null }]]]);
    state.access = playerAccess;
});

describe('Verweise: Format (@tavern/shared)', () => {
    it('Protokoll-Platzhalter: Name mit Sonderzeichen übersteht Hin- und Rückweg', () => {
        const message = `Item ${logRef('recipe', 'r1', 'Trank {groß} | 100%')} added by ${userRef('u1')}`;
        expect(splitLogMessage(message)).toEqual([
            { kind: 'text', text: 'Item ' },
            { kind: 'ref', type: 'recipe', id: 'r1', name: 'Trank {groß} | 100%' },
            { kind: 'text', text: ' added by ' },
            { kind: 'ref', type: 'user', id: 'u1', name: null },
        ]);
    });

    it('Text ohne Platzhalter bleibt ein Textteil, unbekannte Typen bleiben Text', () => {
        expect(splitLogMessage('Item alt added by anna')).toEqual([{ kind: 'text', text: 'Item alt added by anna' }]);
        expect(splitLogMessage('{{spell:x|Feuerball}}')).toEqual([{ kind: 'text', text: '{{spell:x|Feuerball}}' }]);
    });

    it('Markdown-Links: erzeugen, finden, parsen', () => {
        const md = `Wir trafen ${refMarkdown('monster', 'm1', 'Troll [alt]')} und ${refMarkdown('user', 'anna', 'Elandra')}. `
            + `Nochmal ${refMarkdown('monster', 'm1', 'Troll')}, [extern](https://example.org), [kaputt](#ref/zauber/x)`;
        expect(md).toContain('[Troll \\[alt\\]](#ref/monster/m1)');
        expect(findMarkdownRefs(md)).toEqual([{ type: 'monster', id: 'm1' }, { type: 'user', id: 'anna' }]);
        expect(parseRefHref('#ref/note/a%2Fb')).toEqual({ type: 'note', id: 'a/b' });
        expect(parseRefHref('https://example.org')).toBeNull();
    });

    it('itemRef: Grimoire-Item als Verweis, freies Item nur als Text', () => {
        expect(itemRef({ name: 'Heiltrank', recipeId: 'r1' })).toBe(logRef('recipe', 'r1', 'Heiltrank'));
        expect(itemRef({ name: 'Omas Kette', recipeId: null })).toBe('Omas Kette');
        expect(entityRef('quest', 'q1', 'Ratten')).toBe('{{quest:q1|Ratten}}');
    });
});

describe('Verweise: Auflösung für den Betrachter', () => {
    it('Rezept ohne Recht: Name bleibt, aber kein Zugriff; gelöschte Einträge: exists=false', async () => {
        const refs = await resolveRefs({ ...viewer, pool: grimoireDb() as any }, [
            { type: 'recipe', id: 'r1' }, { type: 'recipe', id: 'r2' }, { type: 'recipe', id: 'weg' },
            { type: 'monster', id: 'm1' }, { type: 'note', id: 'n1' }, { type: 'quest', id: 'q1' }, { type: 'note', id: 'weg' },
        ], 'id');
        expect(refs.get('recipe:r1')).toMatchObject({ name: 'Heiltrank', exists: true, access: true });
        expect(refs.get('recipe:r2')).toMatchObject({ name: 'Drachenblut', exists: true, access: false });
        expect(refs.get('recipe:weg')).toMatchObject({ exists: false, access: false });
        expect(refs.get('monster:m1')).toMatchObject({ name: 'Höhlentroll', access: true });
        expect(refs.get('note:n1')).toMatchObject({ name: 'Brief', access: true });
        expect(refs.get('quest:q1')).toMatchObject({ name: 'Rattenplage', access: true });
        expect(refs.get('note:weg')).toMatchObject({ exists: false });
    });

    it('DM/Grimoire-Editor sieht alle Rezepte', async () => {
        state.access = { editor: true };
        const refs = await resolveRefs({ ...viewer, pool: grimoireDb() as any }, [{ type: 'recipe', id: 'r2' }], 'id');
        expect(refs.get('recipe:r2')?.access).toBe(true);
    });

    it('Spieler in Notizen per Username → Charaktername', async () => {
        const refs = await resolveRefs({ ...viewer, pool: grimoireDb() as any }, [{ type: 'user', id: 'anna' }, { type: 'user', id: 'niemand' }], 'username');
        expect(refs.get('user:anna')).toMatchObject({ name: 'Elandra', exists: true, access: true });
        expect(refs.get('user:niemand')).toMatchObject({ exists: false });
    });

    it('nur Monster/Notizen/Quests dieser Kampagne werden gesucht', async () => {
        const db = grimoireDb();
        await resolveRefs({ ...viewer, pool: db as any }, [{ type: 'monster', id: 'm1' }], 'id');
        expect(db.callsMatching(/FROM Monsters/)[0].params).toEqual(['c1', 'm1']);
    });
});

describe('Protokoll: withCreators liefert parts', () => {
    it('Teile mit aufgelösten Verweisen, Text mit aktuellen Namen, gelöschte mit gespeichertem Namen', async () => {
        const logs = await withCreators(grimoireDb() as any, [
            { id: 'l1', creatorId: 'u1', message: `Item ${logRef('recipe', 'r2', 'Altname')} added by ${userRef('u1')}` },
            { id: 'l2', creatorId: 'u1', message: `Note ${logRef('note', 'weg', 'Verbrannter Brief')} deleted by ${userRef('u1')}` },
            { id: 'l3', creatorId: 'u1', message: 'Item alt added by anna' },
        ], viewer);

        expect(logs[0].message).toBe('Item Drachenblut added by Elandra');
        expect(logs[0].parts[1]).toEqual({ kind: 'ref', ref: { type: 'recipe', id: 'r2', name: 'Drachenblut', exists: true, access: false } });
        expect(logs[0].parts[3]).toMatchObject({ kind: 'ref', ref: { type: 'user', name: 'Elandra', access: true } });
        expect(logs[0].creator).toEqual({ name: 'Elandra', image: null });

        expect(logs[1].message).toBe('Note Verbrannter Brief deleted by Elandra');
        expect(logs[1].parts[1]).toMatchObject({ kind: 'ref', ref: { type: 'note', name: 'Verbrannter Brief', exists: false } });

        expect(logs[2].parts).toEqual([{ kind: 'text', text: 'Item alt added by anna' }]);
    });
});
