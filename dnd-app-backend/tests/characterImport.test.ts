import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import request from 'supertest';
import { fakeDb, type FakeDb } from './fakeDb';

/**
 * Charakter-Import aus D&D Beyond (PDF-Export). Nur **erfundene** Testdaten – nie echte Bögen von Spielern einchecken.
 * Das PDF wird hier aus Formularfeldern zusammengesetzt (wie der Export: Widgets mit /T und /V, optional in einem Objekt-Stream).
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
const { readPdfFormFields, decodePdfText, PdfFormError } = await import('../src/services/pdfForm');
const { parseDndBeyond, resolveUnits } = await import('../src/services/characterImport');

const tokenFor = (username: string, role: 'dm' | 'player' = 'player') => `Bearer ${signToken({ username, role })}`;
const DND_JSON = fs.readFileSync(path.join(__dirname, '../templates/dnd5e.json'), 'utf8');
const CAMPAIGN = { id: 'c1', name: 'Kampagne', description: '', creatorUsername: 'dm', imageKey: null, grimoireId: 'g1' };

/** PDF-String: ASCII als Literal, sonst UTF-16BE als Hex (wie PDFsharp). */
function pdfString(value: string): string {
    if (/^[\x20-\x7e\n]*$/.test(value)) return `(${value.replace(/[()\\]/g, m => `\\${m}`).replace(/\n/g, '\\n')})`;
    const buf = Buffer.alloc(2 + value.length * 2);
    buf.writeUInt16BE(0xfeff, 0);
    for (let i = 0; i < value.length; i++) buf.writeUInt16BE(value.charCodeAt(i), 2 + i * 2);
    return `<${buf.toString('hex').toUpperCase()}>`;
}

/** Minimales PDF mit Formularfeldern. `objStm`: Felder in einem gepackten Objekt-Stream. */
function buildPdf(fields: Record<string, string>, objStm = false): Buffer {
    const bodies = Object.entries(fields).map(([name, value]) => `<< /FT /Tx /Subtype /Widget /T ${pdfString(name)} /V ${pdfString(value)} >>`);
    let out = '%PDF-1.4\n';
    if (!objStm) {
        bodies.forEach((body, i) => { out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
    } else {
        let header = '';
        let content = '';
        bodies.forEach((body, i) => { header += `${i + 1} ${content.length} `; content += `${body}\n`; });
        const raw = Buffer.from(header + content, 'latin1');
        const packed = zlib.deflateSync(raw);
        out += `${bodies.length + 1} 0 obj\n<< /Type /ObjStm /N ${bodies.length} /First ${header.length} /Filter /FlateDecode /Length ${packed.length} >>\nstream\n`;
        return Buffer.concat([Buffer.from(out, 'latin1'), packed, Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1')]);
    }
    return Buffer.from(`${out}%%EOF\n`, 'latin1');
}

/** Erfundener Magier, Stufe 3. */
const FIELDS: Record<string, string> = {
    CharacterName: 'Testa Funkelbach',
    'CLASS  LEVEL': 'Wizard 3',
    RACE: 'Human',
    BACKGROUND: 'Sage',
    'EXPERIENCE POINTS': '1.200',
    STR: '8', DEX: '14', CON: '13', INT: '17', WIS: '12', CHA: '10',
    IntProf: '•', WisProf: '•',
    ArcanaProf: 'P', HistoryProf: 'P', InvestigationProf: 'P',
    AC: '12', Init: '+2', Speed: '30 ft. (Walking)', MaxHP: '17', CurrentHP: '15',
    GP: '12', SP: '3', CP: '7', PP: '1', EP: '2',
    'Eq Name0': 'Quarterstaff', 'Eq Qty0': '1',
    'Eq Name1': 'Torch', 'Eq Qty1': '3',
    'Eq Name2': 'Glühender Kiesel', 'Eq Qty2': '1',
    'Wpn Name': 'Quarterstaff',
    FeaturesTraits1: '=== WIZARD FEATURES ===\n* Arcane Recovery • PHB 2024\n\n=== FEATS ===\n* Alert • PHB 2024',
    ProficienciesLang: '=== LANGUAGES ===\nCommon, Draconic',
    SpellName0: 'Fire Bolt', SpellName1: 'Magic Missile', Prepared1: 'O',
    Backstory: 'Wuchs in einer Bibliothek auf.',
};

let grimoire: FakeDb;
let stored: Record<string, string>;

beforeEach(() => {
    stored = { 'u-player': JSON.stringify({ values: { ep: 300, stufe: 2, klasse: 'kaempfer' }, lists: {}, resources: {}, bonuses: [], notes: {}, progression: {}, startItems: [] }) };
    state.main = fakeDb([
        [/FROM Campaigns c\s+WHERE c\.id = \?/, (p: unknown[]) => (p[0] === 'c1' && ['dm', 'player'].includes(String(p[1])) ? [CAMPAIGN] : [])],
        [/FROM Templates WHERE id = \?/, [{ id: 'builtin-dnd5e', creatorUsername: null, name: 'D&D 5e', builtin: 1, system: 'D&D 5e', draft: null, createdAt: 1, updatedAt: 1 }]],
        [/SELECT MAX\(version\) AS version FROM TemplateVersions/, [{ version: 1 }]],
        [/SELECT json FROM TemplateVersions WHERE templateId = \? AND version = \?/, [{ json: DND_JSON }]],
        [/SELECT name FROM Templates WHERE id = \?/, [{ name: 'D&D 5e' }]],
    ]);
    grimoire = fakeDb([
        [/FROM Users WHERE username = \? AND campaignId = \?/, (p: unknown[]) => [{ id: `u-${p[0]}`, username: p[0], campaignId: p[1] }]],
        [/SELECT templateId, templateVersion, templateSettings FROM Campaigns/, [{ templateId: 'builtin-dnd5e', templateVersion: 1, templateSettings: '{}' }]],
        [/SELECT data, templateVersion, updatedAt FROM Characters WHERE userId = \?/, (p: unknown[]) => {
            const c = stored[String(p[0])];
            return c ? [{ data: c, templateVersion: 1, updatedAt: 1 }] : [];
        }],
        [/INSERT INTO Characters/, (p: unknown[]) => { stored[String(p[0])] = String(p[2]); return { affectedRows: 1 }; }],
        [/SELECT characterName FROM Users WHERE id = \?/, [{ characterName: 'Held' }]],
        [/SELECT id, name, value, aliases FROM Recipes/, [
            { id: 'waffen-dnd5e--quarterstaff', name: 'Kampfstab', value: '2 SM', aliases: 'Quarterstaff' },
            { id: 'ausruestung-dnd5e--torch', name: 'Fackel', value: '1 KM', aliases: 'Torch' },
        ]],
        [/SELECT recipeId, data FROM RecipeTemplateData/, [
            { recipeId: 'waffen-dnd5e--quarterstaff', data: JSON.stringify({ slot: 'haupthand', fields: { gewicht: 1.8 } }) },
        ]],
    ]);
    state.grimoire = grimoire;
});

const pdfBody = (apply: boolean, fields = FIELDS, units?: 'auto' | 'ft' | 'm') => ({ source: 'dndbeyond-pdf', file: `data:application/pdf;base64,${buildPdf(fields).toString('base64')}`, apply, ...(units ? { units } : {}) });
const importAs = (who: string, role: 'dm' | 'player', body: object) => request(app).post('/api/campaigns/c1/characters/player/import')
    .set('Authorization', tokenFor(who, role)).send(body);

describe('PDF-Formularfelder lesen', () => {
    it('liest Literale, UTF-16-Hex und Objekt-Streams, normalisiert Feldnamen', () => {
        for (const objStm of [false, true]) {
            const fields = readPdfFormFields(buildPdf({ 'CLASS  LEVEL': 'Wizard 3', Name: 'Größe (groß)', Text: 'a\nb' }, objStm));
            expect(fields).toEqual({ 'CLASS LEVEL': 'Wizard 3', Name: 'Größe (groß)', Text: 'a\nb' });
        }
    });

    it('lehnt Nicht-PDFs und verschlüsselte PDFs ab', () => {
        expect(() => readPdfFormFields(Buffer.from('hallo'))).toThrow(PdfFormError);
        expect(() => readPdfFormFields(Buffer.from('%PDF-1.4\n1 0 obj\n<< /Encrypt 2 0 R >>\nendobj\n'))).toThrow(PdfFormError);
        expect(decodePdfText('Abc')).toBe('Abc');
    });

    it('parseDndBeyond: Klassen, Zahlen mit Tausenderpunkt, Geld, Ausrüstung, Talente', () => {
        const ddb = parseDndBeyond(readPdfFormFields(buildPdf(FIELDS)));
        expect(ddb.classes).toEqual([{ name: 'Wizard', level: 3 }]);
        expect(ddb.xp).toBe(1200);
        expect(ddb.abilities.INT).toBe(17);
        expect(ddb.saves.int.proficient).toBe(true);
        expect(ddb.skills.Arcana.prof).toBe(1);
        expect(ddb.money).toEqual({ cp: 7, sp: 3, ep: 2, gp: 12, pp: 1 });
        expect(ddb.equipment.map(e => e.name)).toEqual(['Quarterstaff', 'Torch', 'Glühender Kiesel']);
        expect(ddb.spells).toEqual([{ name: 'Fire Bolt', prepared: false }, { name: 'Magic Missile', prepared: true }]);
        expect(() => parseDndBeyond({ Foo: 'bar' })).toThrow();
    });

    it('Einheit: „m“ im Text, kleine Zahl = Meter, sonst Fuß; Vorgabe gewinnt', () => {
        const speed = (text: string) => parseDndBeyond({ CharacterName: 'x', Speed: text });
        expect(speed('30 ft. (Walking)')).toMatchObject({ speed: 30, speedUnit: 'ft' });
        expect(speed('7,5 m (Walking)')).toMatchObject({ speed: 7.5, speedUnit: 'm' });
        expect(resolveUnits(speed('30 ft. (Walking)'), 'auto')).toBe('ft');
        expect(resolveUnits(speed('7 ft. (Walking), 2 ft. (Burrowing)'), 'auto')).toBe('m');
        expect(resolveUnits(speed('7,5 m (Walking)'), 'auto')).toBe('m');
        expect(resolveUnits(speed('7 ft. (Walking)'), 'ft')).toBe('ft');
        expect(resolveUnits(speed('30 ft. (Walking)'), 'm')).toBe('m');
    });
});

describe('POST /characters/:username/import', () => {
    it('nur der DM darf importieren', async () => {
        expect((await importAs('player', 'player', pdfBody(false))).status).toBe(403);
    });

    it('kaputte Datei → 400', async () => {
        const res = await importAs('dm', 'dm', { source: 'dndbeyond-pdf', file: Buffer.from('kein pdf, nur text').toString('base64'), apply: false });
        expect(res.status).toBe(400);
    });

    it('Vorschau schreibt nichts und ordnet Klasse, Werte, Items, Zauber und Talente zu', async () => {
        const res = await importAs('dm', 'dm', pdfBody(false));
        expect(res.status).toBe(200);
        expect(res.body.character).toBeNull();
        const preview = res.body.preview;
        expect(preview.characterName).toBe('Testa Funkelbach');
        expect(preview.fields).toEqual(expect.arrayContaining([
            expect.objectContaining({ key: 'klasse', original: 'Wizard', status: 'ok' }),
            expect.objectContaining({ key: 'stufe', value: '3' }),
            expect.objectContaining({ key: 'int', value: '17' }),
        ]));
        expect(preview.items).toEqual(expect.arrayContaining([
            expect.objectContaining({ name: 'Quarterstaff', recipeName: 'Kampfstab', equipped: 'haupthand' }),
            expect.objectContaining({ name: 'Torch', quantity: 3, recipeName: 'Fackel' }),
            expect.objectContaining({ name: 'Glühender Kiesel', recipeName: null }),
        ]));
        // Elektrum/Platin umgerechnet: Gold 12 + 10, Silber 3 + 10
        expect(preview.money).toBe('22 G, 13 S, 7 C');
        expect(preview.spells).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Fire Bolt', matched: expect.any(String) })]));
        expect(preview.choices).toEqual(expect.arrayContaining([expect.objectContaining({ label: expect.stringMatching(/Herkunftstalent/), value: 'Wachsam' })]));
        expect(preview.units).toBe('ft');
        expect(preview.fields).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'bewegung', value: '9 m' })]));
        expect(grimoire.callsMatching(/DELETE FROM|INSERT INTO Characters/)).toHaveLength(0);
    });

    it('Bewegung in Metern: erkannt oder vom DM vorgegeben', async () => {
        const metric = { ...FIELDS, Speed: '7 ft. (Walking)' };
        const auto = (await importAs('dm', 'dm', pdfBody(false, metric))).body.preview;
        expect(auto.units).toBe('m');
        expect(auto.fields.find((f: { key: string }) => f.key === 'bewegung').value).toBe('7 m');
        const feet = (await importAs('dm', 'dm', pdfBody(false, metric, 'ft'))).body.preview;
        expect(feet.units).toBe('ft');
        expect(feet.fields.find((f: { key: string }) => f.key === 'bewegung').value).toBe('2,1 m');
    });

    it('Übernehmen ersetzt Charakter, Historie und Hauptinventar und protokolliert', async () => {
        const res = await importAs('dm', 'dm', pdfBody(true));
        expect(res.status).toBe(200);
        expect(res.body.character.data.values).toMatchObject({ klasse: 'magier', stufe: 3, ep: 1200 });
        const data = JSON.parse(stored['u-player']);
        expect(data.notes.notes ?? '').toMatch(/Bibliothek/);
        expect(grimoire.callsMatching(/DELETE FROM CharacterAdvancements WHERE userId = \?/)[0].params).toEqual(['u-player']);
        expect(grimoire.callsMatching(/DELETE FROM InventoryItems WHERE campaignId = \? AND userId = \? AND inventoryName IS NULL/)[0].params).toEqual(['c1', 'u-player']);
        expect(grimoire.callsMatching(/UPDATE Users SET characterName/)[0].params[0]).toBe('Testa Funkelbach');
        expect(grimoire.callsMatching(/INSERT INTO Logs/).some(c => c.params.some(p => /imported a character from D&D Beyond/.test(String(p))))).toBe(true);
    });
});
