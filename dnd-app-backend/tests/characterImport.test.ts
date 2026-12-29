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
const { baseItemNames, dropRepeatedTail, groupArmor, matchRecipe, parseDndBeyond, proficiencyVariants, resolveUnits, spellVariants } = await import('../src/services/characterImport');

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
    spellHeader0: '=== CANTRIPS ===', spellName0: 'Fire Bolt', spellPrepared0: 'O',
    spellHeader1: '=== 1st LEVEL ===', spellName1: 'Magic Missile', spellPrepared1: 'O', spellName2: 'Alarm [R]', spellPrepared2: 'O',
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
        [/SELECT recipeId, data FROM RecipeItemData/, [
            { recipeId: 'waffen-dnd5e--quarterstaff', data: JSON.stringify({ fields: { gewicht: 1.8 } }) },
        ]],
        [/FROM RecipeCategories rc JOIN Categories c/, [{ recipeId: 'waffen-dnd5e--quarterstaff', id: 'c-simple', name: 'Einfache Nahkampfwaffen' }]],
    ]);
    state.grimoire = grimoire;
});

const pdfBody = (apply: boolean, fields = FIELDS, units?: 'auto' | 'ft' | 'm', extra: object = {}) => ({ source: 'dndbeyond-pdf', file: `data:application/pdf;base64,${buildPdf(fields).toString('base64')}`, apply, ...(units ? { units } : {}), ...extra });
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
        expect(ddb.spells).toEqual([{ name: 'Fire Bolt', prepared: true }, { name: 'Magic Missile', prepared: true }, { name: 'Alarm [R]', prepared: false }]);
        expect(() => parseDndBeyond({ Foo: 'bar' })).toThrow();
    });

    it('Übungen: „Crossbow, Light“ bleibt ein Eintrag, vollständige Rüstungsgruppen werden zur Gruppe', () => {
        const ddb = parseDndBeyond(readPdfFormFields(buildPdf({ ...FIELDS,
            ProficienciesLang: '=== ARMOR ===\nHide, Leather, Padded, Studded Leather\n=== WEAPONS ===\nCrossbow, Light, Dagger, Crossbow, Hand\n=== LANGUAGES ===\nCommon' })));
        expect(ddb.proficiencies.WEAPONS).toEqual(['Crossbow, Light', 'Dagger', 'Crossbow, Hand']);
        expect(proficiencyVariants('Crossbow, Light')).toContain('Light Crossbow');
        expect(groupArmor(ddb.proficiencies.ARMOR)).toEqual(['Hide', 'Light Armor']);
        expect(groupArmor(['Light', 'Leather'])).toEqual(['Light', 'Leather']);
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
        // Erhöhte Bewegung in Metern: 10 m, nicht 10 Fuß
        expect(resolveUnits(speed('10 ft. (Walking), 12 ft. (Climbing)'), 'auto')).toBe('m');
        expect(resolveUnits(speed('15 ft. (Walking), 30 ft. (Flying)'), 'auto')).toBe('ft');
        expect(speed('6 ft. (Walking), 9 ft. (Flying)')).toMatchObject({ speed: 6, speedFly: 9, speedSwim: null });
    });

    it('Zauber: Klassenliste nur mit Vorbereitetem, Wiederholungen zusammengefasst', () => {
        const list = ['Moonbeam', 'Barkskin', 'Aid', 'Beast Sense', 'Darkvision', 'Find Traps', 'Heat Metal', 'Moonbeam', 'Web'];
        const spells = (className: string, names: string[], marks: Record<number, string> = {}) => parseDndBeyond({
            'CLASS LEVEL': className, spellHeader0: '=== 2nd LEVEL ===',
            ...Object.fromEntries(names.flatMap((n, i) => [[`spellPrepared${i}`, marks[i] ?? 'O'], [`spellName${i}`, n]])),
        });
        const druid = spells('Druid 4', list);
        expect(druid.spells.map(s => s.name)).toEqual(['Moonbeam', 'Barkskin']);
        expect(druid.unpreparedSpells).toBe(6);
        // Immer vorbereitete stehen zwischen Vorbereitetem und Rest
        expect(spells('Cleric 4', ['Bless', 'Charm Person', 'Aid', 'Bane'], { 1: 'P' }).spells.map(s => s.name)).toEqual(['Bless', 'Charm Person']);
        // Wer Zauber kennt statt vorbereitet, behält alle
        expect(spells('Bard 4', ['Sleep', 'Charm Person', 'Sleep']).spells).toEqual([{ name: 'Sleep', prepared: true }, { name: 'Charm Person', prepared: true }]);
    });

    it('halber Übungsbonus ist keine Übung, Menge 0 fällt weg, doppeltes Listenende zählt einmal', () => {
        const ddb = parseDndBeyond({ CharacterName: 'x', ArcanaProf: 'H', Arcana: '+1', StealthProf: 'E', 'Eq Name0': 'Kiesel', 'Eq Qty0': '0', 'Eq Name1': 'Torch', 'Eq Qty1': '2' });
        expect(ddb.skills.Arcana).toEqual({ prof: 0, total: 1 });
        expect(ddb.skills.Stealth.prof).toBe(2);
        expect(ddb.equipment.map(e => e.name)).toEqual(['Torch']);
        const items = (names: string) => names.split('').map(name => ({ name, quantity: 1, weight: '--' }));
        expect(dropRepeatedTail(items('abcdbc')).map(i => i.name).join('')).toBe('abcd');
        expect(dropRepeatedTail(items('aab')).length).toBe(3);
    });

    it('Grundform besonderer Gegenstände', () => {
        expect(baseItemNames('Longsword, +1')).toEqual(['Longsword']);
        expect(baseItemNames('Armor of Gleaming, Hide')).toEqual(['Hide']);
        expect(baseItemNames('Adamantine Breastplate')).toEqual(['Breastplate']);
        expect(baseItemNames('Ring of Lightning Resistance')).toEqual(['Ring of Resistance']);
        expect(baseItemNames('Crossbow, Light')).toEqual([]);
        expect(baseItemNames('Flame Tongue Shortsword')).toEqual(['Tongue Shortsword', 'Shortsword']);
        expect(baseItemNames('Chain Mail of Fire Resistance')).toContain('Chain Mail');
        expect(baseItemNames('Bag of Holding')).toEqual([]);
    });

    it('magische Waffen und Rüstungen: genaue Variante vor der Grundform', () => {
        const recipes = [
            { id: 'w--longsword', name: 'Langschwert', value: null, aliases: 'Longsword' },
            { id: 'w--shortsword', name: 'Kurzschwert', value: null, aliases: 'Shortsword' },
            { id: 'w--longsword_1', name: 'Langschwert +1', value: null, aliases: 'Longsword, +1; +1 Longsword; Longsword +1' },
            { id: 'w--flame_tongue_longsword', name: 'Flammenzunge (Langschwert)', value: null, aliases: 'Flame Tongue Longsword; Flame Tongue (Longsword)' },
            { id: 'r--chain_mail', name: 'Kettenpanzer', value: null, aliases: 'Chain Mail' },
            { id: 'r--chain_mail_of_fire_resistance', name: 'Kettenpanzer der Resistenz (Feuer)', value: null, aliases: 'Chain Mail of Fire Resistance; Armor of Fire Resistance (Chain Mail)' },
        ];
        const hit = (name: string) => { const m = matchRecipe(recipes, name); return m && [m.recipe.id, m.base]; };
        expect(hit('Longsword, +1')).toEqual(['w--longsword_1', false]);
        expect(hit('Longsword')).toEqual(['w--longsword', false]);
        expect(hit('Flame Tongue Longsword')).toEqual(['w--flame_tongue_longsword', false]);
        expect(hit('Flame Tongue Shortsword')).toEqual(['w--shortsword', true]);
        expect(hit('Shortsword, +2')).toEqual(['w--shortsword', true]);
        expect(hit('Chain Mail of Fire Resistance')).toEqual(['r--chain_mail_of_fire_resistance', false]);
        expect(hit('Chain Mail of Cold Resistance')).toEqual(['r--chain_mail', true]);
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

    it('Abgleich: zeigt fehlende Zauber, Attribute, Fertigkeiten und Hintergrund vor dem Übernehmen', async () => {
        const complete = (await importAs('dm', 'dm', pdfBody(false))).body.preview;
        const checkOf = (preview: any, key: string) => preview.checks.find((c: any) => c.key === key);
        expect(checkOf(complete, 'abilities')).toMatchObject({ total: 6, ok: 6, issues: [] });
        expect(checkOf(complete, 'background')).toMatchObject({ total: 1, ok: 1, issues: [] });
        expect(checkOf(complete, 'spells')).toMatchObject({ total: 3, ok: 3, issues: [] });
        expect(checkOf(complete, 'feats')).toMatchObject({ total: 1, ok: 1, issues: [] });

        const { CHA: _cha, ...rest } = FIELDS;
        const fields = { ...rest, BACKGROUND: 'Leuchtturmwärter', spellName2: "Melf's Acid Arrow", spellName3: 'Testas Funkenregen', Arcana: '+5', FeaturesTraits1: '=== FEATS ===\n* Alert • PHB 2024\n* Kieselmeister • HB' };
        const preview = (await importAs('dm', 'dm', pdfBody(false, fields))).body.preview;
        expect(checkOf(preview, 'abilities').issues).toEqual([{ name: 'Charisma', result: 'notInExport' }]);
        expect(checkOf(preview, 'background').issues).toEqual([{ name: 'Leuchtturmwärter', result: 'text' }]);
        expect(checkOf(preview, 'spells')).toMatchObject({ total: 4, ok: 3, issues: [{ name: 'Testas Funkenregen', result: 'created' }] });
        // Vorschau schreibt nichts, Übernehmen legt den fehlenden Zauber an
        expect(grimoire.callsMatching(/INSERT INTO Spells/)).toHaveLength(0);
        await importAs('dm', 'dm', pdfBody(true, fields));
        const inserts = grimoire.callsMatching(/INSERT INTO Spells/);
        expect(inserts).toHaveLength(1);
        expect(inserts[0].params.slice(0, 3)).toEqual(['builtin-dnd5e', 'testas_funkenregen', 'Testas Funkenregen']);
        expect(Object.values(JSON.parse(stored['u-player']).lists.zauber ?? {}).map((e: any) => Object.values(e)).flat()).toContain('testas_funkenregen');
        expect(checkOf(preview, 'feats').issues).toEqual([{ name: 'Kieselmeister', result: 'missing' }]);
        const skills = checkOf(preview, 'skills');
        expect(skills.total).toBe(18);
        expect(skills.ok + skills.issues.length).toBe(18);
        expect(skills.issues.map((i: any) => i.name)).not.toContain('Arkane Kunde');
        expect(checkOf(preview, 'class').issues).toEqual([{ name: expect.any(String), result: 'notInExport' }]);
        expect(preview.openChoices.length).toBeGreaterThan(0);
    });

    it('Zaubernamen: Erfindername und Ritual-Zusatz stören nicht', () => {
        expect(spellVariants("Melf’s Acid Arrow")).toContain('acid arrow');
        expect(spellVariants("Bigby's Hand")).toContain('arcane hand');
        expect(spellVariants('Detect Magic [R]')).toEqual(['detect magic']);
        expect(spellVariants('Fire Bolt')).toEqual(['fire bolt']);
    });

    it('ohne Inventar: Bogen ersetzt, Items, Geld und übernommene Startausrüstung bleiben, kein RK-Bonus', async () => {
        stored['u-player'] = JSON.stringify({ ...JSON.parse(stored['u-player']), startItems: ['klasse:kaempfer'] });
        const armored = { ...FIELDS, AC: '18' };
        const withItems = (await importAs('dm', 'dm', pdfBody(false, armored))).body.preview;
        expect(withItems.inventory).toBe(true);
        const res = await importAs('dm', 'dm', pdfBody(true, armored, undefined, { inventory: false }));
        expect(res.status).toBe(200);
        expect(res.body.preview.inventory).toBe(false);
        expect(res.body.preview.bonuses.length).toBe(withItems.bonuses.length - 1);
        expect(res.body.preview.notices).toEqual(expect.arrayContaining([{ code: 'acFromGear', params: { ac: '18' } }]));
        expect(res.body.character.data.values).toMatchObject({ klasse: 'magier', stufe: 3, int: 17 });
        expect(JSON.parse(stored['u-player']).startItems).toEqual(['klasse:kaempfer']);
        expect(grimoire.callsMatching(/(DELETE FROM|INSERT INTO|UPDATE) InventoryItems/)).toHaveLength(0);
        expect(grimoire.callsMatching(/DELETE FROM CharacterAdvancements/)).toHaveLength(1);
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
        // Nur ohne vorhandenen Charakternamen (vorhandenen nie überschreiben)
        expect(grimoire.callsMatching(/UPDATE Users SET characterName/)[0].sql).toMatch(/characterName IS NULL OR characterName = ''/);
        expect(grimoire.callsMatching(/INSERT INTO Logs/).some(c => c.params.some(p => /imported a character from D&D Beyond/.test(String(p))))).toBe(true);
    });
});
