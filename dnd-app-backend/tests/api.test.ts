import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { grimoireLook } from '@tavern/shared';
import { fakeDb, type FakeDb } from './fakeDb';

/**
 * API-Tests ohne echte Datenbank: Der Pool-Manager wird durch Fake-Pools ersetzt.
 * Szenario: Kampagne c1 (Grimoire g1), DM = "dm", Spieler = "player".
 */
const state = vi.hoisted(() => ({ main: null as any, grimoire: null as any }));

vi.mock('../src/grimoirePoolManager', () => ({
    get mainPool() { return state.main; },
    getGrimoirePoolUnchecked: vi.fn(async () => state.grimoire),
    invalidateGrimoirePool: vi.fn(async () => undefined),
    closeAllPools: vi.fn(async () => undefined),
}));

const { app } = await import('../src/app');
const { signToken } = await import('../src/middleware/auth');
const { imageUrlFactory, storage } = await import('../src/services/images');

const tokenFor = (username: string, role: 'dm' | 'player' = 'player') => `Bearer ${signToken({ username, role })}`;

const CAMPAIGN = { id: 'c1', name: 'Kampagne', description: '', creatorUsername: 'dm', imageKey: null, grimoireId: 'g1' };
const userRule: [RegExp, (params: unknown[]) => unknown] = [
    /FROM Users WHERE username = \? AND campaignId = \?/,
    (params: unknown[]) => [{ id: `u-${params[0]}`, username: params[0], campaignId: params[1] }],
];
let main: FakeDb;
let grimoire: FakeDb;

beforeEach(() => {
    main = fakeDb([
        // getCampaignForMember: player und dm sind Mitglieder von c1 (vor "SELECT 1", die Abfrage enthält ein EXISTS)
        [/FROM Campaigns c\s+WHERE c\.id = \?/, (params: unknown[]) => (params[0] === 'c1' && ['dm', 'player'].includes(String(params[1])) ? [CAMPAIGN] : [])],
        [/^SELECT 1$/, [{ 1: 1 }]],
    ]);
    grimoire = fakeDb([
        userRule,
        [/SELECT \* FROM Sessions WHERE id = \?/, (params: unknown[]) => [{ id: params[0], campaignId: 'c1', name: 'Session 1', date: '2026-11-14', number: 1 }]],
    ]);
    state.main = main;
    state.grimoire = grimoire;
});

describe('Grundfunktionen', () => {
    it('Health-Check', async () => {
        const res = await request(app).get('/api/health');
        expect(res.status).toBe(200);
        expect(res.body.status).toBe('ok');
    });

    it('ohne Token → 401', async () => {
        expect((await request(app).get('/api/campaigns/c1/inventory')).status).toBe(401);
        expect((await request(app).get('/api/me')).status).toBe(401);
    });

    it('unbekannte Route → 404 im einheitlichen Fehlerformat', async () => {
        const res = await request(app).get('/api/nope');
        expect(res.status).toBe(404);
        expect(res.body).toMatchObject({ error: 'Route not found.' });
        expect(res.body.requestId).toBeTruthy();
    });

    it('alte v1-Routen gibt es nicht mehr', async () => {
        const res = await request(app).get('/api/inventories/g1/c1/default').set('Authorization', tokenFor('player'));
        expect(res.status).toBe(404);
    });

    it('Swagger UI und OpenAPI-JSON sind erreichbar', async () => {
        const json = await request(app).get('/api/docs/openapi.json');
        expect(json.status).toBe(200);
        expect(json.body.openapi).toBe('3.1.0');
        expect(json.body.paths['/campaigns/{campaignId}/inventory/items/{itemId}/move']).toBeTruthy();
        const ui = await request(app).get('/api/docs/');
        expect(ui.status).toBe(200);
        expect(ui.text).toContain('swagger');
    });
});

describe('Logging ohne Passwörter', () => {
    it('kaputtes JSON beim Login: kein Body-Ausschnitt im Log', async () => {
        const { default: logger } = await import('../src/logger');
        const spy = vi.spyOn(logger, 'log');
        const res = await request(app).post('/api/auth/login')
            .set('Content-Type', 'application/json').send('x{"password":"geheim123"}');
        expect(res.status).toBe(400);
        const logged = JSON.stringify(spy.mock.calls);
        expect(logged).toContain('Invalid JSON body');
        expect(logged).not.toContain('geheim');
        expect(logged).not.toContain('passwor');
        spy.mockRestore();
    });

    it('sensible Schlüssel werden auch in Varianten geschwärzt', async () => {
        const { isSensitiveKey } = await import('../src/logger');
        for (const key of ['password', 'currentPassword', 'newPassword', 'confirmPassword', 'password_hash', 'token', 'refreshToken', 'Authorization', 'connectionString', 'connection_string', 'jwtSecret']) {
            expect(isSensitiveKey(key), key).toBe(true);
        }
        for (const key of ['username', 'campaignId', 'requestId', 'status', 'path']) {
            expect(isSensitiveKey(key), key).toBe(false);
        }
    });
});

describe('Validierung (zod-Schemas)', () => {
    it('Login ohne Passwort → 400', async () => {
        const res = await request(app).post('/api/auth/login').send({ username: 'x' });
        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/password/);
    });

    it('Inventar-Item ohne Namen → 400', async () => {
        const res = await request(app).post('/api/campaigns/c1/inventory/items').set('Authorization', tokenFor('player')).send({ quantity: 1 });
        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/name/);
    });

    it('negative Menge → 400', async () => {
        const res = await request(app).patch('/api/campaigns/c1/inventory/items/i1/quantity')
            .set('Authorization', tokenFor('player')).send({ quantity: -2 });
        expect(res.status).toBe(400);
    });

    it('unbekannter Quest-Status → 400 (DB-Enum)', async () => {
        const res = await request(app).post('/api/campaigns/c1/questboards/b1/quests')
            .set('Authorization', tokenFor('player')).send({ name: 'Q', status: 'irgendwas' });
        expect(res.status).toBe(400);
    });

    it('Move-Ziel muss player oder group sein', async () => {
        const res = await request(app).post('/api/campaigns/c1/inventory/items/i1/move')
            .set('Authorization', tokenFor('player')).send({ target: { kind: 'chest' } });
        expect(res.status).toBe(400);
    });
});

describe('Rechte', () => {
    it('Nicht-Mitglied → 404', async () => {
        const res = await request(app).get('/api/campaigns/c1/notes').set('Authorization', tokenFor('stranger'));
        expect(res.status).toBe(404);
    });

    it('Spieler darf keine Session anlegen, der DM schon', async () => {
        const body = { name: 'Session 1', date: '2026-11-14' };
        const asPlayer = await request(app).post('/api/campaigns/c1/sessions').set('Authorization', tokenFor('player')).send(body);
        expect(asPlayer.status).toBe(403);

        const asDm = await request(app).post('/api/campaigns/c1/sessions').set('Authorization', tokenFor('dm', 'dm')).send(body);
        expect(asDm.status).toBe(201);
        expect(asDm.body).toMatchObject({ campaignId: 'c1', name: 'Session 1' });
    });

    it('Sessions: Verweise in Notiz und Protokoll werden für den Spieler aufgelöst', async () => {
        grimoire = fakeDb([
            [/SELECT \* FROM Sessions WHERE campaignId = \?/, [{ id: 's1', campaignId: 'c1', name: 'Session 1', date: '2026-11-14', number: 1 }]],
            [/SELECT \* FROM Logs WHERE sessionId IN/, [{ id: 'l1', sessionId: 's1', campaignId: 'c1', creatorId: 'u-dm', time: '2026-11-14T20:00:00Z', logLevel: 'Information', message: 'Creature {{monster:m1|Troll}} added by {{user:u-dm}}' }]],
            [/SELECT \* FROM SessionNotes WHERE sessionId IN/, [{ id: 'sn1', sessionId: 's1', note: 'Wir trafen [Troll](#ref/monster/m1) und [Weg](#ref/note/n9).' }]],
            [/FROM Monsters WHERE campaignId = \? AND id IN/, [{ id: 'm1', name: 'Höhlentroll' }]],
            [/SELECT id, username, characterName, characterImageKey FROM Users/, [{ id: 'u-dm', username: 'dm', characterName: 'Meister', characterImageKey: null }]],
            userRule,
        ]);
        state.grimoire = grimoire;
        const res = await request(app).get('/api/campaigns/c1/sessions').set('Authorization', tokenFor('player'));
        expect(res.status).toBe(200);
        const [session] = res.body;
        expect(session.logs[0].message).toBe('Creature Höhlentroll added by Meister');
        expect(session.logs[0].parts[1]).toEqual({ kind: 'ref', ref: { type: 'monster', id: 'm1', name: 'Höhlentroll', exists: true, access: true } });
        expect(session.note.refs['monster:m1']).toMatchObject({ name: 'Höhlentroll', access: true });
        expect(session.note.refs['note:n9']).toMatchObject({ exists: false, access: false });
    });

    it('fremdes Spielerinventar ansehen: Spieler 403, DM erlaubt', async () => {
        const asPlayer = await request(app).get('/api/campaigns/c1/inventory/players/other').set('Authorization', tokenFor('player'));
        expect(asPlayer.status).toBe(403);
        const asDm = await request(app).get('/api/campaigns/c1/inventory/players/player').set('Authorization', tokenFor('dm', 'dm'));
        expect(asDm.status).toBe(200);
    });

    it('Items an andere Spieler vergeben (owner) nur als DM', async () => {
        const res = await request(app).post('/api/campaigns/c1/inventory/items').set('Authorization', tokenFor('player'))
            .send({ name: 'Schwert', owner: 'other' });
        expect(res.status).toBe(403);
    });

    it('Grimoire anlegen nur mit globaler Rolle dm', async () => {
        const res = await request(app).post('/api/grimoires').set('Authorization', tokenFor('player'))
            .send({ connectionString: 'Server=x;Database=y', name: 'G' });
        expect(res.status).toBe(403);
    });
});

describe('Spieler-Rechte (Tabellen)', () => {
    const flags = (canEditTracking: boolean, canEditBestiary: boolean) =>
        [/FROM PlayerPermissions WHERE userId IN/, [{ userId: 'u-player', canEditTracking: canEditTracking ? 1 : 0, canEditBestiary: canEditBestiary ? 1 : 0 }]] as [RegExp, unknown[]];
    const monster = [/SELECT campaignId, creatorId FROM Monsters WHERE id = \?/, [{ campaignId: 'c1', creatorId: 'u-other' }]] as [RegExp, unknown[]];

    it('fremdes Monster löschen: ohne Recht 403, mit canEditBestiary erlaubt', async () => {
        state.grimoire = fakeDb([userRule, monster, flags(false, false)]);
        const denied = await request(app).delete('/api/campaigns/c1/monsters/m1').set('Authorization', tokenFor('player'));
        expect(denied.status).toBe(403);

        state.grimoire = fakeDb([userRule, monster, flags(false, true)]);
        const allowed = await request(app).delete('/api/campaigns/c1/monsters/m1').set('Authorization', tokenFor('player'));
        expect(allowed.status).toBe(204);
    });

    it('Tracking: Spieler ohne Recht 403; mit canEditTracking erlaubt, Sichtbarkeit bleibt beim DM', async () => {
        const tracking = { currentTimeOfDay: 'evening', visibility: { showDate: false } };
        const stored = [/SELECT tracking FROM Campaigns WHERE id = \?/, [{ tracking: JSON.stringify({ visibility: { showDate: true } }) }]] as [RegExp, unknown[]];

        state.grimoire = fakeDb([userRule, stored, flags(false, false)]);
        const denied = await request(app).patch('/api/campaigns/c1/tracking').set('Authorization', tokenFor('player')).send({ tracking });
        expect(denied.status).toBe(403);

        state.grimoire = fakeDb([userRule, stored, flags(true, false)]);
        const allowed = await request(app).patch('/api/campaigns/c1/tracking').set('Authorization', tokenFor('player')).send({ tracking });
        expect(allowed.status).toBe(200);
        expect(allowed.body.tracking).toEqual({ currentTimeOfDay: 'evening', visibility: { showDate: true } });
        const update = (state.grimoire as FakeDb).callsMatching(/UPDATE Campaigns SET tracking/)[0];
        expect(JSON.parse(String(update.params[0])).visibility).toEqual({ showDate: true });
    });

    it('Kampagne speichern: Rechte landen in den Tabellen (DM übersprungen, Kategorie full nicht gespeichert)', async () => {
        state.main = fakeDb([
            [/FROM Campaigns WHERE id = \?/, [CAMPAIGN]],
        ]);
        state.grimoire = fakeDb([
            [/SELECT id, username FROM Users WHERE campaignId = \? AND \(isDM IS NULL OR isDM = 0\) AND username IN/, [{ id: 'u-player', username: 'player' }]],
            [/FROM Users WHERE username = \? AND campaignId = \?/, [{ id: 'u-x' }]],
        ]);
        const res = await request(app).put('/api/campaigns/c1').set('Authorization', tokenFor('dm', 'dm')).send({
            name: 'Kampagne',
            userPermissions: {
                player: { categories: { relikte: 'none', traenke: 'full' }, recipes: { abz: 'partial' }, canEditTracking: true, canEditBestiary: false },
                dm: { categories: { relikte: 'none' } },
            },
        });
        expect(res.status).toBe(200);
        const g = state.grimoire as FakeDb;
        const users = g.callsMatching(/AND username IN/)[0];
        expect(users.params).toEqual(['c1', 'player', 'dm']);
        expect(g.callsMatching(/INSERT INTO PlayerPermissions/)[0].params).toEqual(['u-player', 1, 0]);
        expect(g.callsMatching(/INSERT INTO PlayerCategoryPermissions/).map(c => c.params)).toEqual([['u-player', 'none', 'relikte']]);
        expect(g.callsMatching(/INSERT INTO PlayerRecipePermissions/).map(c => c.params)).toEqual([['u-player', 'partial', 'abz']]);
        expect(g.callsMatching(/userPermissions = \?/)).toHaveLength(0);
    });

    it('altes JSON-Format wird beim Umzug korrekt gelesen', async () => {
        const { parseLegacyPermissions } = await import('../src/services/permissions');
        expect(parseLegacyPermissions({ c1: 'none', c2: 'partial', canEditBestiary: true, kaputt: 'x' })).toEqual({
            categories: { c1: 'none', c2: 'partial' }, recipes: {}, canEditTracking: false, canEditBestiary: true,
        });
        expect(parseLegacyPermissions(null)).toEqual({ categories: {}, recipes: {}, canEditTracking: false, canEditBestiary: false });
    });
});

describe('Kapazität für die DM-Ansicht', () => {
    it('liefert die Kapazität im Modus limited', async () => {
        state.grimoire = fakeDb([
            userRule,
            [/SELECT inventorySettings/, [{ inventorySettings: '{"type":"limited","defaultSize":8}' }]],
            [/isCurrentBackpack = 1/, [{ metadata: '{"slots":2}' }]],
            [/SELECT i\.id, i\.bagId/, [
                { id: 'a', bagId: 'general', slotNumber: 0, quantity: 1 },
                { id: 'b', bagId: 'general', slotNumber: 1, quantity: 1 },
                { id: 'f', bagId: 'food', slotNumber: 0, quantity: 3, isFood: 1 },
            ]],
        ]);
        const res = await request(app).get('/api/campaigns/c1/inventory/players/player/capacity').set('Authorization', tokenFor('dm', 'dm'));
        expect(res.status).toBe(200);
        const { bags, ...rest } = res.body;
        // Nahrung zählt pauschal einen Platz (Standard-Beutel)
        expect(rest).toEqual({ capacity: 10, freeMode: false, usedSlots: 3, backpackSlots: 2, backpackWeight: 0, mode: 'slots' });
        expect(bags.map((b: any) => [b.id, b.used, b.counted, b.free])).toEqual([['general', 2, 2, 7], ['food', 1, 1, null], ['keys', 0, 0, null]]);
    });
});

describe('Bild-Endpunkt (Dateien unter UPLOAD_DIR)', () => {
    const KEY = 'grimoires/g1/recipes/r1-abcdef0123456789';
    beforeEach(async () => {
        await storage.put(KEY, { full: Buffer.from('FULLDATA'), thumb: Buffer.from('THUMBDATA') });
    });

    it('gültige Signatur liefert die große Variante ohne Bearer-Token', async () => {
        const url = imageUrlFactory('')(KEY)!;
        const res = await request(app).get(url);
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toBe('image/webp');
        expect(res.headers['cache-control']).toMatch(/immutable/);
        expect(res.body.toString()).toBe('FULLDATA');
    });

    it('size=thumb liefert die Vorschau mit derselben Signatur', async () => {
        const res = await request(app).get(`${imageUrlFactory('')(KEY)}&size=thumb`);
        expect(res.status).toBe(200);
        expect(res.body.toString()).toBe('THUMBDATA');
    });

    it('manipulierte Signatur → 403', async () => {
        const url = imageUrlFactory('')(KEY)!.replace(/sig=[^&]+/, 'sig=falsch');
        expect((await request(app).get(url)).status).toBe(403);
    });

    it('Signatur für ein anderes Bild gilt nicht', async () => {
        const url = imageUrlFactory('')(KEY)!.replace('/r1-', '/r2-');
        expect((await request(app).get(url)).status).toBe(403);
    });

    it('Pfad-Tricks werden abgewiesen', async () => {
        const res = await request(app).get('/api/images/f/..%2F..%2Fetc%2Fpasswd.webp?exp=1&sig=x');
        expect([403, 404]).toContain(res.status);
    });
});

describe('Body-Limits', () => {
    it('Routen ohne Bilder haben ein kleines Limit (413)', async () => {
        const res = await request(app).post('/api/campaigns/c1/questboards').set('Authorization', tokenFor('player'))
            .send({ cityName: 'x'.repeat(5_000) });
        expect(res.status).toBe(413);
    });

    it('Routen mit Bildern erlauben größere Bodies', async () => {
        const res = await request(app).post('/api/campaigns/c1/notes').set('Authorization', tokenFor('player'))
            .send({ title: 'Notiz', content: 'x'.repeat(5_000) });
        expect(res.status).not.toBe(413);
    });
});

describe('Aussehen eines Grimoires (Farbe, Symbol)', () => {
    const put = (body: object) => request(app).put('/api/grimoires/g1').set('Authorization', tokenFor('dm', 'dm')).send(body);

    beforeEach(() => {
        state.main = fakeDb([
            [/FROM Grimoires WHERE id = \?/, [{ id: 'g1', creatorUsername: 'dm', name: 'G', description: '', connection_string: 'Server=x;Database=y', color: 'moss', symbol: 'leaf' }]],
        ]);
    });

    it('speichert die Auswahl, fehlende Felder bleiben, null = automatisch', async () => {
        const changed = await put({ name: 'Buch', color: 'wine' });
        expect(changed.status).toBe(200);
        expect(changed.body).toMatchObject({ name: 'Buch', color: 'wine', symbol: 'leaf' });
        expect((await put({ name: 'Buch', color: null, symbol: null })).body).toMatchObject({ color: null, symbol: null });
    });

    it('lehnt unbekannte Farben und Symbole ab', async () => {
        expect((await put({ name: 'Buch', color: '#ff0000' })).status).toBe(400);
        expect((await put({ name: 'Buch', symbol: 'unicorn' })).status).toBe(400);
    });

    it('ohne Auswahl ist das Aussehen je ID fest', () => {
        expect(grimoireLook({ id: 'g1' })).toEqual(grimoireLook({ id: 'g1', color: null, symbol: 'unbekannt' }));
        expect(grimoireLook({ id: 'g1', color: 'plum', symbol: 'crown' })).toEqual({ color: 'plum', symbol: 'crown' });
    });
});

describe('Rezept-Rechte serverseitig', () => {
    const recipes = [
        { id: 'r-full', name: 'Brot', description: 'Mehl + Wasser', secretDescription: 'geheim', imageKey: 'grimoires/g1/recipes/r-full-0123456789abcdef' },
        { id: 'r-partial', name: 'Trank', description: 'Kräuter', secretDescription: 'geheim', imageKey: null },
        { id: 'r-none', name: 'Gift', description: 'Tollkirsche', secretDescription: 'geheim', imageKey: null },
    ];

    beforeEach(() => {
        state.main = fakeDb([
            [/FROM Campaigns c\s+WHERE c\.id = \?/, (params: unknown[]) => (['dm', 'player'].includes(String(params[1])) ? [CAMPAIGN] : [])],
            [/UNION/, (params: unknown[]) => (params[1] === 'dm' ? [{ 1: 1 }] : [])], // isGrimoireEditor
            [/FROM Grimoires WHERE id = \?/, [{ id: 'g1', creatorUsername: 'dm', name: 'G', description: '', connection_string: 'Server=x;Database=y' }]],
            [/JOIN CampaignPlayers cp ON cp\.campaignId = c\.id\s+WHERE c\.grimoireId/, [{ id: 'c1' }]],
        ]);
        state.grimoire = fakeDb([
            userRule,
            [/FROM Recipes/, recipes],
            [/FROM RecipeCategories/, [{ recipeId: 'r-partial', categoryId: 'halb' }, { recipeId: 'r-none', categoryId: 'versteckt' }]],
            [/FROM RecipeComponents/, [{ parentRecipeId: 'r-partial', componentRecipeId: 'r-full', quantity: 2 }]],
            [/SELECT id FROM Users WHERE username = \? AND campaignId IN/, [{ id: 'u-player' }]],
            [/FROM PlayerCategoryPermissions/, [{ userId: 'u-player', categoryId: 'halb', level: 'partial' }, { userId: 'u-player', categoryId: 'versteckt', level: 'none' }]],
            [/FROM PlayerRecipePermissions/, () => recipeOverrides],
        ]);
        recipeOverrides = [];
    });
    let recipeOverrides: unknown[] = [];

    it('Ausnahme je Rezept: gesperrte Kategorie, aber ein Rezept teilweise sichtbar', async () => {
        recipeOverrides = [{ userId: 'u-player', recipeId: 'r-none', level: 'partial' }];
        const res = await request(app).get('/api/campaigns/c1/grimoire').set('Authorization', tokenFor('player'));
        expect(res.status).toBe(200);
        const byId = Object.fromEntries(res.body.recipes.map((r: any) => [r.id, r]));
        expect(byId['r-none']).toMatchObject({ description: '', permissionLevel: 'partial' });
    });

    it('Spieler: none fehlt, partial ohne Beschreibung/Zutaten, keine geheime Beschreibung', async () => {
        const res = await request(app).get('/api/campaigns/c1/grimoire').set('Authorization', tokenFor('player'));
        expect(res.status).toBe(200);
        const byId = Object.fromEntries(res.body.recipes.map((r: any) => [r.id, r]));
        expect(Object.keys(byId).sort()).toEqual(['r-full', 'r-partial']);
        expect(byId['r-partial']).toMatchObject({ description: '', components: [], secretDescription: null, permissionLevel: 'partial' });
        expect(byId['r-full']).toMatchObject({ description: 'Mehl + Wasser', secretDescription: null, permissionLevel: 'full' });
        expect(byId['r-full'].image).toMatch(/^http:\/\/api\.test\/api\/images\/f\/grimoires\/g1\/recipes\/r-full-0123456789abcdef\.webp\?exp=\d+&sig=/);
        expect(byId['r-partial'].image).toBeNull();
        expect(res.body.connectionString).toBeUndefined();
    });

    it('Grimoire-Verwaltung: DM sieht alles inkl. geheimer Beschreibung und Connection-String', async () => {
        const res = await request(app).get('/api/grimoires/g1').set('Authorization', tokenFor('dm', 'dm'));
        expect(res.status).toBe(200);
        expect(res.body.recipes).toHaveLength(3);
        expect(res.body.recipes.every((r: any) => r.secretDescription === 'geheim')).toBe(true);
        expect(res.body.connectionString).toBe('Server=x;Database=y');
    });

    it('Grimoire-Verwaltung: Spieler 403', async () => {
        const res = await request(app).get('/api/grimoires/g1').set('Authorization', tokenFor('player'));
        expect(res.status).toBe(403);
    });
});

describe('Einführung (Touren, Changelog)', () => {
    it('GET liefert Standardwerte, PATCH ergänzt Touren und setzt die Changelog-Version', async () => {
        let stored: string | null = null;
        state.main = fakeDb([
            [/SELECT onboarding FROM Users WHERE username = \?/, () => [{ onboarding: stored }]],
            [/UPDATE Users SET onboarding = \?/, (params: unknown[]) => { stored = String(params[0]); return { affectedRows: 1 }; }],
        ]);
        const empty = await request(app).get('/api/me/onboarding').set('Authorization', tokenFor('player'));
        expect(empty.status).toBe(200);
        expect(empty.body).toEqual({ completedTours: [], lastSeenChangelog: null });

        await request(app).patch('/api/me/onboarding').set('Authorization', tokenFor('player')).send({ completedTours: ['dashboard'] });
        const res = await request(app).patch('/api/me/onboarding').set('Authorization', tokenFor('player'))
            .send({ completedTours: ['campaign', 'dashboard'], lastSeenChangelog: '1.1.0' });
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ completedTours: ['dashboard', 'campaign'], lastSeenChangelog: '1.1.0' });

        const reset = await request(app).patch('/api/me/onboarding').set('Authorization', tokenFor('player')).send({ resetTours: true });
        expect(reset.body).toEqual({ completedTours: [], lastSeenChangelog: '1.1.0' });
    });

    it('ungültige Eingaben → 400', async () => {
        const res = await request(app).patch('/api/me/onboarding').set('Authorization', tokenFor('player')).send({ completedTours: 'dashboard' });
        expect(res.status).toBe(400);
    });
});

describe('Questboards: wer hat angenommen?', () => {
    const board = [/SELECT id, cityName, hidden FROM QuestBoards WHERE id = \?/, [{ id: 'b1', cityName: 'Eichenfurt', hidden: 0 }]] as [RegExp, unknown[]];
    const people = [/SELECT id, username, characterName, characterImageKey FROM Users WHERE id IN/, [{ id: 'u-player', username: 'player', characterName: 'Elara', characterImageKey: null }]] as [RegExp, unknown[]];
    const put = (status: string) => request(app).put('/api/campaigns/c1/questboards/b1/quests/q1').set('Authorization', tokenFor('player'))
        .send({ name: 'Wölfe am Mühlbach', status });

    it('annehmen setzt den aufrufenden Spieler, zurückgeben leert, erledigt behält', async () => {
        let current: any = { id: 'q1', questBoardId: 'b1', name: 'Wölfe', status: 'none', acceptedBy: null };
        const g = fakeDb([
            userRule, board, people,
            [/SELECT \* FROM Quests WHERE id = \?/, () => [current]],
            [/UPDATE Quests SET/, (params: unknown[]) => { current = { ...current, status: params[4], acceptedBy: params[5] }; return { affectedRows: 1 }; }],
        ]);
        state.grimoire = g;

        const accepted = await put('accepted');
        expect(accepted.status).toBe(200);
        expect(current.acceptedBy).toBe('u-player');
        expect(accepted.body.acceptedBy).toEqual({ username: 'player', name: 'Elara', image: null });

        await put('done');
        expect(current.acceptedBy).toBe('u-player');

        await put('none');
        expect(current.acceptedBy).toBeNull();
    });
});

describe('Questboards: verbergen (nur DM)', () => {
    const logs = (g: ReturnType<typeof fakeDb>) => g.callsMatching(/INSERT INTO Logs/).map(c => String(c.params[6]));

    it('Spieler bekommen verborgene Bretter und Aufträge nicht', async () => {
        const g = fakeDb([
            userRule,
            [/SELECT \* FROM QuestBoards WHERE campaignId = \?/, (_p: unknown[]) => []],
            [/SELECT q\.\* FROM Quests q/, []],
        ]);
        state.grimoire = g;
        await request(app).get('/api/campaigns/c1/questboards').set('Authorization', tokenFor('player'));
        await request(app).get('/api/campaigns/c1/questboards').set('Authorization', tokenFor('dm', 'dm'));
        const [player, dm] = g.callsMatching(/FROM QuestBoards WHERE campaignId = \?/).map(c => c.sql);
        expect(player).toContain('hidden = 0');
        expect(dm).not.toContain('hidden = 0');
        const [playerQuests, dmQuests] = g.callsMatching(/SELECT q\.\* FROM Quests q/).map(c => c.sql);
        expect(playerQuests).toContain('q.hidden = 0');
        expect(dmQuests).not.toContain('hidden');
    });

    it('verborgenes Brett: Spieler 404, verbergen darf nur der DM', async () => {
        state.grimoire = fakeDb([userRule, [/SELECT id, cityName, hidden FROM QuestBoards WHERE id = \?/, [{ id: 'b1', cityName: 'Unterreich', hidden: 1 }]]]);
        const asPlayer = await request(app).post('/api/campaigns/c1/questboards/b1/quests').set('Authorization', tokenFor('player')).send({ name: 'Q' });
        expect(asPlayer.status).toBe(404);
        const hide = await request(app).post('/api/campaigns/c1/questboards').set('Authorization', tokenFor('player')).send({ cityName: 'X', hidden: true });
        expect(hide.status).toBe(403);
        const patch = await request(app).patch('/api/campaigns/c1/questboards/b1').set('Authorization', tokenFor('player')).send({ hidden: false });
        expect(patch.status).toBe(403);
    });

    it('verborgen anlegen landet nicht im Protokoll, Aufdecken schon', async () => {
        let hidden = 1;
        const g = fakeDb([
            userRule,
            [/SELECT id, cityName, hidden FROM QuestBoards WHERE id = \?/, () => [{ id: 'b1', cityName: 'Unterreich', hidden }]],
            [/UPDATE QuestBoards SET hidden/, (params: unknown[]) => { hidden = Number(params[0]); return { affectedRows: 1 }; }],
        ]);
        state.grimoire = g;
        const created = await request(app).post('/api/campaigns/c1/questboards').set('Authorization', tokenFor('dm', 'dm')).send({ cityName: 'Unterreich', hidden: true });
        expect(created.status).toBe(201);
        expect(created.body.hidden).toBe(true);
        expect(logs(g)).toEqual([]);

        const shown = await request(app).patch('/api/campaigns/c1/questboards/b1').set('Authorization', tokenFor('dm', 'dm')).send({ hidden: false });
        expect(shown.status).toBe(200);
        expect(shown.body.hidden).toBe(false);
        expect(hidden).toBe(0);
        expect(logs(g)).toEqual([expect.stringContaining('Questboard Unterreich revealed')]);
    });

    it('Auftrag: Spieler ändern ihn ohne Sichtbarkeit, Aufdecken durch den DM = Aushang im Protokoll', async () => {
        let quest: any = { id: 'q1', questBoardId: 'b1', name: 'Gruft', status: 'none', acceptedBy: null, hidden: 1 };
        const g = fakeDb([
            userRule,
            [/SELECT id, cityName, hidden FROM QuestBoards WHERE id = \?/, [{ id: 'b1', cityName: 'Wasserdeep', hidden: 0 }]],
            [/SELECT \* FROM Quests WHERE id = \?/, () => [quest]],
            [/UPDATE Quests SET/, (params: unknown[]) => { quest = { ...quest, hidden: params[6] }; return { affectedRows: 1 }; }],
        ]);
        state.grimoire = g;
        const put = (who: string, body: object) => request(app).put('/api/campaigns/c1/questboards/b1/quests/q1')
            .set('Authorization', who === 'dm' ? tokenFor('dm', 'dm') : tokenFor('player')).send({ name: 'Gruft', ...body });

        expect((await put('player', {})).status).toBe(404);
        expect((await put('dm', { description: 'neu' })).status).toBe(200);
        expect(quest.hidden).toBe(1);
        expect(logs(g)).toEqual([]);

        const posted = await put('dm', { hidden: false });
        expect(posted.body.hidden).toBe(false);
        expect(logs(g)).toEqual([expect.stringContaining('posted at questboard Wasserdeep')]);

        expect((await put('player', { hidden: true })).status).toBe(403);
        expect((await put('player', { status: 'accepted' })).status).toBe(200);
        expect(quest.hidden).toBe(0);
    });
});

describe('Notizen: verbergen (nur DM)', () => {
    const logs = (g: ReturnType<typeof fakeDb>) => g.callsMatching(/INSERT INTO Logs/).map(c => String(c.params[6]));
    let note: any;
    const db = () => fakeDb([
        userRule,
        [/SELECT campaignId, creatorId, hidden FROM Notes WHERE id = \?/, () => (note ? [note] : [])],
        [/SELECT id FROM Notes WHERE id = \?/, () => (note ? [{ id: note.id }] : [])],
        [/FROM Notes WHERE campaignId = \?/, () => (note ? [{ ...note, title: note.title, content: '', location: '', tags: '[]', imageKey: null }] : [])],
        [/UPDATE Notes SET/, (params: unknown[]) => { note = { ...note, title: params[0], hidden: params[4] }; return { affectedRows: 1 }; }],
        [/INSERT INTO Notes/, (params: unknown[]) => { note = { id: params[6], campaignId: 'c1', creatorId: params[8], title: params[0], hidden: params[4] }; return { affectedRows: 1 }; }],
    ]);
    const as = (who: 'dm' | 'player') => (who === 'dm' ? tokenFor('dm', 'dm') : tokenFor('player'));

    it('Liste: Spieler ohne Verborgenes, DM mit', async () => {
        note = null;
        const g = state.grimoire = db();
        await request(app).get('/api/campaigns/c1/notes').set('Authorization', as('player'));
        await request(app).get('/api/campaigns/c1/notes').set('Authorization', as('dm'));
        const [player, dm] = g.callsMatching(/FROM Notes WHERE campaignId = \?/).map(c => c.sql);
        expect(player).toContain('hidden = 0');
        expect(dm).not.toContain('hidden = 0');
    });

    it('verborgen anlegen nur DM und ohne Protokoll; Spieler 404 auf Verborgenes; Aufdecken im Protokoll', async () => {
        note = null;
        const g = state.grimoire = db();
        expect((await request(app).post('/api/campaigns/c1/notes').set('Authorization', as('player')).send({ title: 'X', hidden: true })).status).toBe(403);
        const created = await request(app).post('/api/campaigns/c1/notes').set('Authorization', as('dm')).send({ id: 'n1', title: 'Geheimnis', hidden: true });
        expect(created.status).toBe(201);
        expect(created.body.hidden).toBe(true);
        expect(logs(g)).toEqual([]);

        const put = (who: 'dm' | 'player', body: object) => request(app).put('/api/campaigns/c1/notes/n1').set('Authorization', as(who)).send({ title: 'Geheimnis', ...body });
        expect((await put('player', {})).status).toBe(404);
        expect((await request(app).delete('/api/campaigns/c1/notes/n1').set('Authorization', as('player'))).status).toBe(404);
        expect((await put('dm', { content: 'mehr' })).status).toBe(200);
        expect(note.hidden).toBe(1);
        expect(logs(g)).toEqual([]);

        const shown = await put('dm', { hidden: false });
        expect(shown.body.hidden).toBe(false);
        expect(logs(g)).toEqual([expect.stringContaining('revealed')]);
        expect((await put('dm', { hidden: true })).status).toBe(200);
        expect(note.hidden).toBe(1);
        expect(logs(g)).toHaveLength(1);
    });

    it('Spieler darf eine eigene sichtbare Notiz ändern, aber nicht verbergen', async () => {
        note = { id: 'n2', campaignId: 'c1', creatorId: 'u-player', title: 'Meine', hidden: 0 };
        state.grimoire = db();
        const put = (body: object) => request(app).put('/api/campaigns/c1/notes/n2').set('Authorization', as('player')).send({ title: 'Meine', ...body });
        expect((await put({ hidden: true })).status).toBe(403);
        expect((await put({ hidden: false, content: 'x' })).status).toBe(200);
    });
});

describe('Crafting mit Menge', () => {
    it('zieht Zutaten × Menge ab und legt die Menge ins Inventar', async () => {
        const updates: unknown[][] = [];
        state.grimoire = fakeDb([
            userRule,
            [/SELECT id, name, value FROM Recipes WHERE id = \?/, [{ id: 'heil', name: 'Heiltrank', value: '' }]],
            [/SELECT categoryId FROM RecipeCategories/, []],
            [/SELECT componentRecipeId, quantity FROM RecipeComponents/, [{ componentRecipeId: 'kraut', quantity: '2' }]],
            [/SELECT id, quantity FROM InventoryItems/, [{ id: 'i-kraut', quantity: 7 }]],
            [/SELECT id FROM InventoryItems WHERE campaignId = \? AND .* LIMIT 1/, [{ id: 'i-heil' }]],
            [/UPDATE InventoryItems SET quantity/, (params: unknown[]) => { updates.push(params); return { affectedRows: 1 }; }],
        ]);
        const res = await request(app).post('/api/campaigns/c1/inventory/craft').set('Authorization', tokenFor('player')).send({ recipeId: 'heil', quantity: 3 });
        expect(res.status).toBe(201);
        expect(updates).toContainEqual([6, 'i-kraut']); // 3 × 2 Kraut
        expect(updates).toContainEqual([3, 'i-heil']);  // +3 Heiltränke
    });

    it('Bruch-Menge „1/2“: ohne Vorrat 400, drei Herstellungen verbrauchen 2 Stück', async () => {
        const craft = async (stock: unknown[]) => {
            state.grimoire = fakeDb([
                userRule,
                [/SELECT id, name, value FROM Recipes WHERE id = \?/, [{ id: 'heil', name: 'Heiltrank', value: '' }]],
                [/SELECT componentRecipeId, quantity FROM RecipeComponents/, [{ componentRecipeId: 'kraut', quantity: '1/2' }]],
                [/SELECT id, quantity FROM InventoryItems/, stock],
                [/SELECT id FROM InventoryItems WHERE campaignId = \? AND .* LIMIT 1/, [{ id: 'i-heil' }]],
            ]);
            return (await request(app).post('/api/campaigns/c1/inventory/craft').set('Authorization', tokenFor('player')).send({ recipeId: 'heil', quantity: 3 })).status;
        };
        expect(await craft([])).toBe(400);
        expect(await craft([{ id: 'i-kraut', quantity: 5 }])).toBe(201);
        expect((state.grimoire as FakeDb).callsMatching(/SET quantity = quantity - /)[0].params).toEqual([2, 'i-kraut']);
    });

    describe('Zutaten aus Gruppeninventaren', () => {
        const settings = '{"type":"free","additionalInventories":[{"name":"Truhe","size":20},{"name":"Wagen","size":20}]}';
        /** Eigenes Inventar: `own` Kraut, Gruppeninventar "Truhe": `chest` Kraut. Rezept braucht 2 Kraut. */
        const setup = (own: number, chest: number) => {
            const writes: { sql: string; params: unknown[] }[] = [];
            const log: string[] = [];
            const record = (sql: string) => (params: unknown[]) => { writes.push({ sql, params }); return { affectedRows: 1 }; };
            state.grimoire = fakeDb([
                userRule,
                [/SELECT id, name, value FROM Recipes WHERE id = \?/, [{ id: 'heil', name: 'Heiltrank', value: '' }]],
                [/SELECT categoryId FROM RecipeCategories/, []],
                [/SELECT componentRecipeId, quantity FROM RecipeComponents/, [{ componentRecipeId: 'kraut', quantity: '2' }]],
                [/SELECT inventorySettings/, [{ inventorySettings: settings }]],
                [/SELECT id, quantity FROM InventoryItems WHERE campaignId = \? AND inventoryName = \?/, chest > 0 ? [{ id: 'g-kraut', quantity: chest }] : []],
                [/SELECT id, quantity FROM InventoryItems WHERE campaignId = \? AND userId = \?/, own > 0 ? [{ id: 'i-kraut', quantity: own }] : []],
                [/SELECT id FROM InventoryItems WHERE campaignId = \? AND .* LIMIT 1/, [{ id: 'i-heil' }]],
                [/^DELETE FROM InventoryItems/, record('DELETE')],
                [/^UPDATE InventoryItems SET quantity = quantity - \?/, record('TAKE')],
                [/INSERT INTO Logs/, (params: unknown[]) => { log.push(String(params[6])); return { affectedRows: 1 }; }],
            ]);
            return { writes, log };
        };
        const craft = (body: Record<string, unknown>) =>
            request(app).post('/api/campaigns/c1/inventory/craft').set('Authorization', tokenFor('player')).send({ recipeId: 'heil', ...body });

        it('eigenes Inventar zuerst, der Rest aus dem gewählten Gruppeninventar', async () => {
            const { writes, log } = setup(3, 10);
            const res = await craft({ quantity: 2, sources: { kraut: 'Truhe' } });
            expect(res.status).toBe(201);
            expect(writes).toContainEqual({ sql: 'DELETE', params: ['i-kraut'] });  // alle 3 eigenen verbraucht
            expect(writes).toContainEqual({ sql: 'TAKE', params: [1, 'g-kraut'] }); // 4 − 3 = 1 aus der Truhe
            expect(log.join(' ')).toContain('1× from "Truhe"');
        });

        it('reicht das eigene Inventar, bleibt das Gruppeninventar unberührt', async () => {
            const { writes } = setup(5, 10);
            const res = await craft({ quantity: 2, sources: { kraut: 'Truhe' } });
            expect(res.status).toBe(201);
            expect(writes).toContainEqual({ sql: 'TAKE', params: [4, 'i-kraut'] });
            expect(writes.some(w => w.params.includes('g-kraut'))).toBe(false);
        });

        it('fehlt etwas und kein Gruppeninventar gewählt → 400', async () => {
            setup(1, 10);
            expect((await craft({ quantity: 1 })).status).toBe(400);
        });

        it('unbekanntes Gruppeninventar → 400', async () => {
            setup(1, 10);
            expect((await craft({ quantity: 1, sources: { kraut: 'Keller' } })).status).toBe(400);
        });

        it('zu wenig im Gruppeninventar → 400, nichts wird abgezogen', async () => {
            const { writes } = setup(1, 2);
            const res = await craft({ quantity: 2, sources: { kraut: 'Truhe' } }); // braucht 4: 1 eigen + 3 Truhe, Truhe hat 2
            expect(res.status).toBe(400);
            expect(writes).toHaveLength(0);
        });
    });

    it('zu wenige Zutaten für die Menge → 400', async () => {
        state.grimoire = fakeDb([
            userRule,
            [/SELECT id, name, value FROM Recipes WHERE id = \?/, [{ id: 'heil', name: 'Heiltrank', value: '' }]],
            [/SELECT componentRecipeId, quantity FROM RecipeComponents/, [{ componentRecipeId: 'kraut', quantity: '2' }]],
            [/SELECT id, quantity FROM InventoryItems/, [{ id: 'i-kraut', quantity: 5 }]],
        ]);
        const res = await request(app).post('/api/campaigns/c1/inventory/craft').set('Authorization', tokenFor('player')).send({ recipeId: 'heil', quantity: 3 });
        expect(res.status).toBe(400);
    });
});
