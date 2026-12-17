import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import request from 'supertest';
import type { GameTemplate } from '@tavern/shared';
import { fakeDb, type FakeDb } from './fakeDb';

/** Eigene Zauber: Datei- und PDF-Import, anlegen, ändern, löschen. Nur erfundene Daten. */
const state = vi.hoisted(() => ({ main: null as any, grimoire: null as any }));

vi.mock('../src/grimoirePoolManager', () => ({
    get mainPool() { return state.main; },
    getGrimoirePoolUnchecked: vi.fn(async () => state.grimoire),
    invalidateGrimoirePool: vi.fn(async () => undefined),
    closeAllPools: vi.fn(async () => undefined),
}));

const { app } = await import('../src/app');
const { signToken } = await import('../src/middleware/auth');
const { planSpellMerge, spellDraftFromDdb, translateDuration, translateRange, translateTime } = await import('../src/services/spells');

const DND_JSON = fs.readFileSync(path.join(__dirname, '../templates/dnd5e.json'), 'utf8');
const template = JSON.parse(DND_JSON) as GameTemplate;
const CAMPAIGN = { id: 'c1', name: 'Kampagne', description: '', creatorUsername: 'dm', imageKey: null, grimoireId: 'g1' };

interface Row { spellKey: string; label: string; source: string; removedFromTemplate: number; data: string }
let grimoire: FakeDb;
let rows: Row[];

beforeEach(() => {
    rows = [{ spellKey: 'alarm', label: 'Alarm', source: 'template', removedFromTemplate: 0, data: JSON.stringify({ grad: 1, label: { de: 'Alarm', en: 'Alarm' } }) }];
    state.main = fakeDb([
        [/FROM Campaigns c\s+WHERE c\.id = \?/, (p: unknown[]) => (p[0] === 'c1' && ['dm', 'player'].includes(String(p[1])) ? [CAMPAIGN] : [])],
        [/FROM Templates WHERE id = \?/, [{ id: 'builtin-dnd5e', creatorUsername: null, name: 'D&D 5e', builtin: 1, system: 'D&D 5e', draft: null, createdAt: 1, updatedAt: 1 }]],
        [/SELECT MAX\(version\) AS version FROM TemplateVersions/, [{ version: 1 }]],
        [/SELECT json FROM TemplateVersions WHERE templateId = \? AND version = \?/, [{ json: DND_JSON }]],
    ]);
    grimoire = fakeDb([
        [/FROM Users WHERE username = \? AND campaignId = \?/, (p: unknown[]) => [{ id: `u-${p[0]}`, username: p[0], campaignId: p[1] }]],
        [/SELECT templateId, templateVersion, templateSettings FROM Campaigns/, [{ templateId: 'builtin-dnd5e', templateVersion: 1, templateSettings: '{}' }]],
        [/SELECT version FROM SpellImports/, [{ version: 1 }]],
        [/SELECT source FROM Spells/, (p: unknown[]) => rows.filter(r => r.spellKey === p[1])],
        [/FROM Spells WHERE templateId = \? ORDER BY label/, () => rows],
        [/INSERT INTO Spells/, (p: unknown[]) => {
            for (let i = 0; i < p.length; i += 4) {
                const row = { spellKey: String(p[i + 1]), label: String(p[i + 2]), source: 'custom', removedFromTemplate: 0, data: String(p[i + 3]) };
                rows = [...rows.filter(r => r.spellKey !== row.spellKey), row];
            }
            return { affectedRows: 1 };
        }],
        [/DELETE FROM Spells/, (p: unknown[]) => { rows = rows.filter(r => r.spellKey !== p[1]); return { affectedRows: 1 }; }],
    ]);
    state.grimoire = grimoire;
});

const call = (method: 'get' | 'post' | 'put' | 'delete', url: string, body?: object, who: 'dm' | 'player' = 'dm') =>
    request(app)[method](`/api/campaigns/c1/spells${url}`).set('Authorization', `Bearer ${signToken({ username: who, role: who })}`).send(body);
const dataOf = (key: string) => JSON.parse(rows.find(r => r.spellKey === key)!.data);

const pdf = (fields: Record<string, string>) => `data:application/pdf;base64,${Buffer.from(
    `%PDF-1.4\n${Object.entries(fields).map(([k, v], i) => `${i + 1} 0 obj\n<< /FT /Tx /Subtype /Widget /T (${k}) /V (${v.replace(/[()\\]/g, m => `\\${m}`)}) >>\nendobj\n`).join('')}%%EOF\n`, 'latin1').toString('base64')}`;
const spellFields = (i: number, name: string, source: string, rest: Partial<Record<string, string>> = {}) => ({
    [`spellName${i}`]: name, [`spellPrepared${i}`]: 'O', [`spellSource${i}`]: source, [`spellSaveHit${i}`]: rest.save ?? '--', [`spellCastingTime${i}`]: rest.time ?? '1A',
    [`spellRange${i}`]: rest.range ?? '60 ft.', [`spellComponents${i}`]: rest.components ?? 'V,S', [`spellDuration${i}`]: rest.duration ?? 'Instantaneous', [`spellPage${i}`]: rest.page ?? 'TEST 1',
});

describe('Werte aus D&D Beyond übersetzen', () => {
    it('Reichweite, Zeitaufwand, Dauer', () => {
        expect(translateRange('120 ft.')).toEqual({ range: '36 m', area: '' });
        expect(translateRange('5 ft.').range).toBe('1,5 m');
        expect(translateRange('60 ft./5 ft. Cube')).toEqual({ range: '18 m', area: '1,5 m Würfel' });
        expect(translateRange('1 mile').range).toBe('1,5 km');
        expect(translateRange('1,000 ft.').range).toBe('300 m');
        expect(translateRange('Self/15 ft. Cone')).toEqual({ range: 'Selbst', area: '4,5 m Kegel' });
        expect(translateTime('1BA', false)).toBe('Bonusaktion');
        expect(translateTime('1A + 10m', true)).toBe('Aktion oder Ritual');
        expect(translateTime('10m', false)).toBe('10 Minuten');
        expect(translateTime('11m', true)).toBe('1 Minute oder Ritual');
        expect(translateDuration('Concentration, up to 1 minute')).toEqual({ text: 'Konzentration, bis zu 1 Minute', concentration: true });
        expect(translateDuration('Until dispelled').text).toBe('Bis gebannt');
        expect(translateDuration('8 hours').text).toBe('8 Stunden');
    });

    it('Arkaner Betrüger zaubert mit der Liste des Magiers, unbekannte Quellen ergeben keine Klasse', () => {
        const spell = { name: 'Testblitz [R]', level: 2, sources: ['Rogue'], save: 'DEX 14', time: '1A', range: 'Touch', components: 'V/S/M', duration: '1 round', page: 'TEST 3' };
        const draft = spellDraftFromDdb(template, spell, 'Wizard');
        expect(draft.label).toEqual({ de: 'Testblitz', en: 'Testblitz' });
        expect(draft.data).toMatchObject({ grad: 2, ritual: true, klassen: 'magier', komponenten: 'V, G, M', dauer: '1 Runde', incomplete: true });
        expect(draft.data.beschreibung).toContain('Rettungswurf: Geschicklichkeit.');
        expect(spellDraftFromDdb(template, { ...spell, sources: ['Elf'] }, 'Wizard').data.klassen).toBe('');
        expect(spellDraftFromDdb(template, { ...spell, sources: [] }, 'Wizard').data.klassen).toBe('magier');
    });
});

describe('Zauber importieren', () => {
    const FILE = { spells: [
        { key: 'alarm', label: { de: 'Anders', en: 'Other' }, grad: 1, beschreibung: 'x' },
        { key: 'testkugel', label: { de: 'Testkugel', en: 'Test Orb' }, grad: 12, schule: 'quatsch', klassen: 'magier', beschreibung: 'Eine Kugel.', unbekannt: 1 },
        { label: 'Grüne Prüfung', grad: 2, klassen: 'druide' },
    ] };

    it('nur der DM', async () => {
        expect((await call('post', '/import', FILE, 'player')).status).toBe(403);
        expect((await call('post', '', { label: 'x', data: {} }, 'player')).status).toBe(403);
    });

    it('Datei: vorhandene bleiben, Felder werden geprüft, fehlende Beschreibung wird gemerkt', async () => {
        const res = await call('post', '/import', FILE);
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ created: 2, updated: 0, skipped: 1, incomplete: 1 });
        expect(dataOf('testkugel')).toEqual({ grad: 9, klassen: 'magier', beschreibung: 'Eine Kugel.', label: { de: 'Testkugel', en: 'Test Orb' } });
        expect(dataOf('gruene_pruefung').incomplete).toBe(true);
        expect(rows.find(r => r.spellKey === 'alarm')!.source).toBe('template');
        // Zweiter Lauf ändert nichts
        expect((await call('post', '/import', FILE)).body).toEqual({ created: 0, updated: 0, skipped: 3, incomplete: 0 });
    });

    it('PDF: auch nicht vorbereitete Zauber, mehrere Klassen, danach füllt die Datei auf und behält den Schlüssel', async () => {
        const sheet = (klass: string) => ({
            CharacterName: 'Testa', 'CLASS LEVEL': `${klass} 20`, spellHeader0: '=== 2nd LEVEL ===',
            ...spellFields(0, 'Test Orb', klass, { save: 'DEX 14', range: '120 ft./20 ft. Sphere' }), ...spellFields(1, 'Alarm [R]', klass),
        });
        const first = await call('post', '/import-pdf', { file: pdf(sheet('Wizard')) });
        expect(first.body).toEqual({ created: 1, updated: 0, skipped: 1, incomplete: 1 });
        expect(dataOf('test_orb')).toMatchObject({ grad: 2, reichweite: '36 m', klassen: 'magier', incomplete: true });
        const second = await call('post', '/import-pdf', { file: pdf(sheet('Sorcerer')) });
        expect(second.body).toMatchObject({ created: 0, updated: 1 });
        expect(dataOf('test_orb').klassen).toBe('magier, zauberer');
        const file = await call('post', '/import', FILE);
        expect(file.body).toMatchObject({ created: 1, updated: 1 });
        expect(rows.some(r => r.spellKey === 'testkugel')).toBe(false);
        expect(rows.find(r => r.spellKey === 'test_orb')!.label).toBe('Testkugel');
        expect(dataOf('test_orb')).toMatchObject({ beschreibung: 'Eine Kugel.', klassen: 'magier, zauberer' });
        expect(dataOf('test_orb').incomplete).toBeUndefined();
    });

    it('Bogen ohne Zauber und kaputte Datei → 400', async () => {
        expect((await call('post', '/import-pdf', { file: pdf({ CharacterName: 'Testa', 'CLASS LEVEL': 'Fighter 3' }) })).status).toBe(400);
        expect((await call('post', '/import-pdf', { file: Buffer.from('kein pdf, nur text').toString('base64') })).status).toBe(400);
        expect((await call('post', '/import', { spells: [] })).status).toBe(400);
    });

    it('derselbe Zauber doppelt in einer Datei wird einmal angelegt', () => {
        const draft = { label: { de: 'Doppelt', en: 'Twice' }, data: { beschreibung: 'a' } };
        expect(planSpellMerge(template, [], [draft, draft])).toMatchObject({ created: [{ key: 'doppelt' }], updated: [], skipped: 1 });
    });
});

describe('Eigene Zauber bearbeiten', () => {
    it('anlegen, ändern, löschen; Vorlage und doppelte Namen geschützt', async () => {
        const created = await call('post', '', { label: { de: 'Süßer Duft', en: 'Sweet Scent' }, data: { grad: 1, beschreibung: 'Riecht gut.' } });
        expect(created.status).toBe(201);
        expect(created.body).toMatchObject({ key: 'suesser_duft', source: 'custom', data: { grad: 1 } });
        expect((await call('post', '', { label: 'Sweet Scent', data: {} })).status).toBe(409);
        const changed = await call('put', '/suesser_duft', { label: 'Süßer Duft', data: { grad: 2 } });
        expect(changed.body.data).toEqual({ grad: 2, label: 'Süßer Duft', incomplete: true });
        expect((await call('put', '/alarm', { label: 'Alarm', data: {} })).status).toBe(409);
        expect((await call('put', '/fehlt', { label: 'Fehlt', data: {} })).status).toBe(404);
        expect((await call('delete', '/alarm')).status).toBe(409);
        expect((await call('delete', '/suesser_duft')).status).toBe(204);
        expect(rows.map(r => r.spellKey)).toEqual(['alarm']);
    });
});
