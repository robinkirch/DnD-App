import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
    advancementPreview, advancementStepsFor, characterDarkvision, characterSize, applyAdvancement, applyPhaseResults, scopeFromSheet, averageDice, computeSheet, defaultCharacterData, diffTemplates, evaluateFormula, FormulaError,
    optionEmblem, parseDice, parseIcon, pendingStartItems, valueOptions, resolveRollSource, rollCheck, rollCheckmarkPhase, rollDice, sanitizeCharacterData, TEMPLATE_EMBLEMS, trackStatus, validateTemplate,
    type GameTemplate,
} from '@tavern/shared';
import { gameTemplateSchema } from '@tavern/shared/schemas';

/** Engine der Spielvorlagen (aus @tavern/shared) mit den mitgelieferten Vorlagen. */
const load = (file: string) => JSON.parse(fs.readFileSync(path.join(__dirname, '../templates', file), 'utf8')) as GameTemplate;
const dnd = load('dnd5e.json');
const pendragon = load('pendragon.json');
const fixed = (...values: number[]) => { let i = 0; return () => values[i++ % values.length]; };
const scope = (vars: Record<string, unknown> = {}) => ({ resolve: (n: string) => vars[n] as any });

describe('Formelsprache', () => {
    it('rechnet mit Vorrang, Funktionen, Vergleichen und Listen', () => {
        expect(evaluateFormula('2 + 3 * 4', scope())).toBe(14);
        expect(evaluateFormula('floor((x - 10) / 2)', scope({ x: 15 }))).toBe(2);
        expect(evaluateFormula('level in [4, 8, 12]', scope({ level: 8 }))).toBe(true);
        expect(evaluateFormula('if(a > 1 and not b, "ja", "nein")', scope({ a: 2, b: false }))).toBe('ja');
        expect(evaluateFormula('concat(round(19 / 6), "W6")', scope())).toBe('3W6');
        expect(evaluateFormula('clamp(25, 0, 20)', scope())).toBe(20);
    });

    it('meldet unbekannte Namen, Syntaxfehler und Division durch 0', () => {
        expect(() => evaluateFormula('foo + 1', scope())).toThrow(FormulaError);
        expect(() => evaluateFormula('(1 + 2', scope())).toThrow(FormulaError);
        expect(() => evaluateFormula('1 / 0', scope())).toThrow(/Division/);
    });

    it('führt keinen Code aus', () => {
        expect(() => evaluateFormula('constructor.constructor("return 1")()', scope())).toThrow(FormulaError);
    });
});

describe('Würfelnotation', () => {
    it('parst und würfelt kh/kl, Konstanten und Erfolge', () => {
        expect(parseDice('2d20kh1+3').text).toBe('2d20kh1+3');
        expect(rollDice('2d20kh1+3', fixed(5, 17)).total).toBe(20);
        expect(rollDice('2d20kl1', fixed(5, 17)).total).toBe(5);
        expect(rollDice('4d6cs>=5', fixed(6, 2, 5, 1)).successes).toBe(2);
        expect(rollDice('1d6!', fixed(6, 6, 3)).total).toBe(15);
    });

    it('lehnt ungültige oder zu große Ausdrücke ab', () => {
        expect(() => parseDice('d')).toThrow();
        expect(() => parseDice('1000d6')).toThrow();
        expect(() => parseDice('1d20; drop table')).toThrow();
    });

    it('Durchschnitt wie beim Stufenaufstieg (aufgerundet)', () => {
        expect(averageDice('1d10')).toBe(6);
        expect(averageDice('1d8')).toBe(5);
        expect(averageDice('1d12')).toBe(7);
    });
});

describe('Mitgelieferte Vorlagen', () => {
    const templateFiles = fs.readdirSync(path.join(__dirname, '../templates')).filter(f => f.endsWith('.json')).map(f => [f]);

    it('enthält mindestens die festen Vorlagen', () => {
        expect(templateFiles.flat()).toEqual(expect.arrayContaining(['dnd5e.json', 'pendragon.json', 'pendragon-1988.json', 'brp.json', 'empty.json']));
    });

    it('BRP: W100 ≤ Wert mit kritisch/speziell/Patzer, abgeleitete Werte, Steigerung um 1W6', () => {
        const brp = load('brp.json');
        expect(validateTemplate(brp).filter(i => i.level === 'error')).toEqual([]);
        const data = defaultCharacterData(brp);
        Object.assign(data.values, { st: 14, ko: 12, gr: 15, int: 13, ma: 11, ge: 10, ch: 9 });
        const sheet = computeSheet(brp, data);
        expect(sheet.errors).toEqual([]);
        expect(sheet.values.tp_max.value).toBe(14);
        expect(sheet.values.schadensbonus.value).toBe('+1W4');
        expect(sheet.values.idee.value).toBe(65);
        expect(sheet.resources.mp.max).toBe(11);
        const outcome = (natural: number) => rollCheck(brp, 'w100', { value: 50, bonus: 0 }, fixed(natural)).outcome?.tone;
        expect([3, 10, 50, 51, 98].map(outcome)).toEqual(['great', 'great', 'good', 'bad', 'bad']);
        expect(rollCheck(brp, 'w100', { value: 50, bonus: 0 }, fixed(98)).outcome?.label).toBe('Patzer');
        data.lists.fertigkeiten = { klettern: { wert: 40, check: true } };
        const [result] = rollCheckmarkPhase(brp, 'erfahrung', data, fixed(80, 4));
        expect(result).toMatchObject({ entry: 'klettern', success: true, from: 40, to: 44 });
    });

    it('D&D: jede Klasse hat ein Symbol (Katalog), Symbole bleiben beim Prüfen erhalten', () => {
        const klassen = dnd.catalogs!.find(c => c.key === 'klasse')!;
        const emblems = klassen.entries.map(e => optionEmblem(e));
        expect(emblems).toHaveLength(13);
        // Der Magieschmied hat kein gemaltes Medaillon, sondern ein Lucide-Symbol
        expect(new Set(emblems.filter(Boolean))).toEqual(new Set(TEMPLATE_EMBLEMS));
        expect(klassen.entries.every(e => parseIcon(e.icon!))).toBe(true);
        const parsed = gameTemplateSchema.parse(dnd) as GameTemplate;
        expect(valueOptions(parsed, parsed.values!.find(v => v.key === 'klasse')!).map(o => optionEmblem(o))[0]).toBe('barbarian');
        expect(optionEmblem({ key: 'x', icon: 'unbekannt' })).toBeNull();
        expect(parseIcon('lucide:Axe')).toEqual({ kind: 'lucide', name: 'Axe' });
        expect(parseIcon('lucide:<script>')).toBeNull();
        expect(parseIcon('data:image/svg+xml;base64,AAAA')).toBeNull();
    });

    it.each(templateFiles)('%s ist gültig (Struktur und Inhalt)', file => {
        const template = load(file);
        expect(gameTemplateSchema.safeParse(template).success).toBe(true);
        expect(validateTemplate(template).filter(i => i.level === 'error')).toEqual([]);
    });

    it('D&D: enthält alle 339 SRD-Zauber mit Klassen-Schlüsseln', () => {
        const spells = dnd.spells?.entries ?? [];
        expect(spells).toHaveLength(339);
        expect(new Set(spells.map(s => s.key)).size).toBe(339);
        const classes = new Set(spells.flatMap(s => String((s as any).klassen).split(', ')));
        expect([...classes].sort()).toEqual(['barde', 'druide', 'hexenmeister', 'kleriker', 'magier', 'magieschmied', 'paladin', 'waldlaeufer', 'zauberer']);
    });

    it('Pendragon 1988: Ritterwürde ist die Summe der ritterlichen Merkmale', () => {
        const p88 = load('pendragon-1988.json');
        const data = defaultCharacterData(p88);
        expect(computeSheet(p88, data).values.ritterwuerde.value).toBe(60);
        data.lists = { ...data.lists, wesenszuege: { ...(data.lists?.wesenszuege as object), tapfer: { left: 16 } } };
        const sheet = computeSheet(p88, data);
        expect(sheet.errors).toEqual([]);
        expect(sheet.values.ritterwuerde.value).toBe(66);
        expect(sheet.values.tp_max.value).toBe(20);
    });

    it('D&D: Rüstung setzt die RK-Basis, Schild addiert, Herleitung sichtbar', () => {
        const data = defaultCharacterData(dnd);
        data.values.ges = 16;
        const sheet = computeSheet(dnd, data, [
            { id: 'a', name: 'Lederrüstung', slot: 'ruestung', data: { modifiers: [{ target: 'rk_basis', op: 'set', value: '11 + mod(ges)' }] } },
            { id: 'b', name: 'Schild', slot: 'nebenhand', data: { modifiers: [{ target: 'rk_bonus', op: 'add', value: '2' }] } },
        ]);
        expect(sheet.values.rk.value).toBe(16);
        expect(sheet.values.rk_basis.parts.map(p => p.op)).toEqual(['base', 'set']);
        expect(sheet.errors).toEqual([]);
    });

    it('D&D: Fertigkeit = Attributsmodifikator + Übung, Zauberplätze nach Klasse', () => {
        const data = defaultCharacterData(dnd);
        Object.assign(data.values, { klasse: 'magier', stufe: 5, wei: 14 });
        data.lists.fertigkeiten = { wahrnehmung: { uebung: 2 } };
        const sheet = computeSheet(dnd, data);
        expect(sheet.entries.fertigkeiten.find(e => e.key === 'wahrnehmung')!.value).toBe(2 + 3 * 2);
        expect(sheet.values.pw.value).toBe(18);
        expect(sheet.resources.zauber_3.max).toBe(2);
        expect(sheet.resources.paktmagie.max).toBe(0);
    });

    it('D&D: Probe mit Vorteil und Zielwert', () => {
        const data = defaultCharacterData(dnd);
        data.values.ges = 14;
        const sheet = computeSheet(dnd, data);
        const source = resolveRollSource(dnd, sheet, { type: 'value', key: 'ges' }, []);
        expect(source.bonus).toBe(2);
        const result = rollCheck(dnd, source.check!, { value: source.value!, bonus: source.bonus!, target: 15 }, fixed(4, 13), 'vorteil');
        expect(result.total).toBe(15);
        expect(result.outcome?.label).toBe('Erfolg');
    });

    it('D&D: EP-Schwelle → Aufstieg mit Durchschnitts-TP, Freigabe-Regel', () => {
        const data = defaultCharacterData(dnd);
        Object.assign(data.values, { klasse: 'waldlaeufer', stufe: 5, ep: 14000, kon: 14, tp_basis: 44 });
        expect(trackStatus(dnd, 'stufe_ep', data, { requireApproval: true }).awaitingApproval).toBe(true);
        expect(() => applyAdvancement(dnd, data, 'stufe_ep', {}, fixed(1), { requireApproval: true })).toThrow();
        const result = applyAdvancement(dnd, data, 'stufe_ep', { 0: { mode: 'average' } }, fixed(1));
        expect(result.newLevel).toBe(6);
        expect(result.data.values.tp_basis).toBe(52);
        expect(result.data.values.stufe).toBe(6);
    });

    it('D&D: Aufstieg zeigt neue Merkmale, Unterklasse per Katalog, Talent statt Attributspunkte', () => {
        const data = defaultCharacterData(dnd);
        Object.assign(data.values, { klasse: 'kaempfer', stufe: 2, ep: 900, kon: 12, tp_basis: 18, str: 16 });
        const preview = advancementPreview(dnd, data, 'stufe_ep');
        expect(preview.newLevel).toBe(3);
        expect(preview.features.map(f => f.key)).toContain('unterklasse');
        const choice = preview.catalogChoices.find(c => c.catalog === 'unterklasse');
        expect(choice?.options.map(o => o.key)).toContain('kampfmeister');
        expect(choice?.options.every(o => dnd.catalogs!.find(c => c.key === 'unterklasse')!.entries.find(e => e.key === o.key)?.parent === 'kaempfer')).toBe(true);
        // Merkmale der gewählten Unterklasse erscheinen in der Vorschau mit
        const picked = advancementPreview(dnd, data, 'stufe_ep', { unterklasse: 'kampfmeister' });
        expect(picked.features.some(f => f.catalog === 'unterklasse')).toBe(true);
        expect(() => applyAdvancement(dnd, data, 'stufe_ep', { 'catalog:unterklasse': { value: 'dieb' } }, fixed(1))).toThrow();
        const result = applyAdvancement(dnd, data, 'stufe_ep', { 'catalog:unterklasse': { value: 'kampfmeister' } }, fixed(1));
        expect(result.data.values.unterklasse).toBe('kampfmeister');
        // gewählt → nicht mehr fällig, nochmal wählen nicht erlaubt
        expect(advancementPreview(dnd, result.data, 'stufe_ep').catalogChoices).toHaveLength(0);

        // Kämpfer bekommt auf Stufe 6 eine Attributswerterhöhung, Magier nicht
        const at6 = { ...data, values: { ...data.values, stufe: 5, ep: 14000 } };
        const steps = (klasse: string) => {
            const d = { ...at6, values: { ...at6.values, klasse } };
            return advancementStepsFor(dnd, 'stufe_ep', 6, scopeFromSheet(dnd, computeSheet(dnd, d))).map(s => s.step.type);
        };
        expect(steps('kaempfer')).toContain('points');
        expect(steps('magier')).not.toContain('points');
        const feat = applyAdvancement(dnd, at6, 'stufe_ep', { 1: { feat: 'Wachsam' } }, fixed(1));
        expect(feat.data.choices?.['adv:stufe_ep:6:talente']).toEqual(['wachsam']);
        // Talent wirkt: Initiative + Übungsbonus (Stufe 6 → +3), Chip mit Beschreibung und Wirkung
        const sheet6 = computeSheet(dnd, feat.data);
        expect(sheet6.values.ini.value).toBe(computeSheet(dnd, at6).values.ini.value + 3);
        expect(sheet6.chips.merkmale.find(c => c.key === 'wachsam')).toMatchObject({ effect: 'partial' });
        expect(feat.data.values.str).toBe(16);
        expect(feat.log.some(l => l.includes('Wachsam'))).toBe(true);
    });

    it('Pendragon: Winterphase steigert Häkchen, Gegenseite folgt, Häkchen werden gelöscht', () => {
        const data = defaultCharacterData(pendragon);
        data.lists.wesenszuege = { ...(data.lists.wesenszuege as object), tapfer: { left: 16, check: true } };
        data.lists.kampf = { schwert: { wert: 15, check: true } };
        const results = rollCheckmarkPhase(pendragon, 'winterphase', data, fixed(17, 3));
        expect(results).toHaveLength(2);
        expect(results[0]).toMatchObject({ entry: 'tapfer', success: true, to: 17 });
        expect(results[1]).toMatchObject({ entry: 'schwert', success: false, to: 15 });
        const next = applyPhaseResults(pendragon, 'winterphase', data, results);
        expect((next.lists.wesenszuege as any).tapfer).toEqual({ left: 17 });
        expect((next.lists.kampf as any).schwert).toEqual({ wert: 15 });
    });

    it('Pendragon: Gegensatzpaar würfelt die rechte Seite mit Summe − links', () => {
        const data = defaultCharacterData(pendragon);
        const sheet = computeSheet(pendragon, data);
        const source = resolveRollSource(pendragon, sheet, { type: 'entry', list: 'wesenszuege', entry: 'tapfer', side: 'right' }, []);
        expect(source.value).toBe(5);
        expect(rollCheck(pendragon, 'w20u', { value: 5, bonus: 5 }, fixed(5)).outcome?.label).toBe('Kritischer Erfolg');
        expect(rollCheck(pendragon, 'w20u', { value: 5, bonus: 5 }, fixed(20)).outcome?.label).toBe('Patzer');
    });
});

describe('Prüfung und Bereinigung', () => {
    it('findet unbekannte Namen, Zirkel und falsche Blöcke', () => {
        const template: GameTemplate = {
            format: 'tavern-template', formatVersion: 1, meta: { name: 'Test' },
            values: [
                { key: 'a', label: 'A', kind: 'derived', formula: 'b + 1' },
                { key: 'b', label: 'B', kind: 'derived', formula: 'a + 1' },
                { key: 'c', label: 'C', kind: 'derived', formula: 'unbekannt * 2' },
            ],
            layout: { columns: [[{ block: 'bar', source: 'a' }]] },
        };
        const messages = validateTemplate(template).map(i => i.message).join('\n');
        expect(messages).toMatch(/Circular reference/);
        expect(messages).toMatch(/Unknown name "unbekannt"/);
        expect(messages).toMatch(/does not fit block type "bar"/);
    });

    it('Spieler können EP, Stufe und DM-Boni nicht selbst ändern; Grenzen greifen', () => {
        const previous = defaultCharacterData(dnd);
        previous.bonuses = [{ id: 'x', target: 'rk_bonus', op: 'add', value: '2', reason: 'Segen', by: 'dm' }];
        const result = sanitizeCharacterData(dnd, {
            values: { ep: 999999, stufe: 20, str: 99, klasse: 'nope' },
            bonuses: [
                { target: 'rk_bonus', op: 'add', value: '5', reason: 'Schummeln', by: 'dm' },
                { target: 'ini', op: 'add', value: '1', reason: 'Glücksbringer', by: 'player' },
            ],
        }, previous, { isDm: false });
        expect(result.values.ep).toBe(0);
        expect(result.values.stufe).toBe(1);
        expect(result.values.str).toBe(30);
        expect(result.values.klasse).toBe('kaempfer');
        // Als „DM“ ausgegebene Boni eines Spielers werden verworfen, die echten DM-Boni bleiben
        expect(result.bonuses.map(b => `${b.by}:${b.value}`)).toEqual(['dm:2', 'player:1']);
    });

    it('vergleicht Versionen über die Schlüssel', () => {
        const next = JSON.parse(JSON.stringify(dnd)) as GameTemplate;
        next.values = next.values.filter(v => v.key !== 'gesinnung');
        next.values.push({ key: 'glueck', label: 'Glück', kind: 'input', type: 'number' });
        const diff = diffTemplates(dnd, next);
        expect(diff.added).toContain('values.glueck');
        expect(diff.removed).toContain('values.gesinnung');
    });
});

describe('Kataloge (Klassen, Unterklassen, Spezies, Hintergründe)', () => {
    const empty = () => ({ values: {}, lists: {}, resources: {} }) as any;
    const character = (values: Record<string, unknown>) =>
        sanitizeCharacterData(dnd, { values: { stufe: 1, str: 16, ges: 14, kon: 16, tp_basis: 12, ...values }, lists: {}, resources: {} }, empty(), { isDm: true });

    it('wandelt alte Freitexte über den Namen in Schlüssel um, Unbekanntes bleibt als eigener Text', () => {
        const data = character({ klasse: 'barbar', unterklasse: 'Pfad des Berserkers', spezies: 'Zwerg', hintergrund: 'Seefahrer' });
        expect(data.values).toMatchObject({ klasse: 'barbar', unterklasse: 'pfad_berserker', spezies: 'zwerg', hintergrund: 'Seefahrer' });
        expect(character({ klasse: 'Unbekannt' }).values.klasse).not.toBe('Unbekannt');
    });

    it('Klasse, Spezies und Hintergrund wirken auf Werte, Felder, Merkmale und Resistenzen', () => {
        const sheet = computeSheet(dnd, character({ klasse: 'barbar', unterklasse: 'pfad_berserker', spezies: 'zwerg', hintergrund: 'soldat', stufe: 5, tp_basis: 40 }));
        expect(sheet.errors).toEqual([]);
        expect(sheet.values.rk_basis.value).toBe(15);          // 10 + GES 2 + KON 3 (Ungerüstete Verteidigung)
        expect(sheet.values.bewegung.value).toBe(12);          // Schnelle Bewegung ab Stufe 5
        expect(sheet.resources.tp.max).toBe(45);               // Zwergische Zähigkeit
        const labels = sheet.chips.merkmale.map(c => c.label);
        expect(labels).toEqual(expect.arrayContaining(['Kampfrausch', 'Schnelle Bewegung', 'Raserei', 'Wilder Angreifer']));
        expect(labels).not.toContain('Wilder Instinkt');      // erst ab Stufe 7
        expect(sheet.chips.resistenzen).toEqual([{ key: 'gift', label: 'Gift', source: 'Zwerg' }]);
        expect(sheet.catalogs.unterklasse.features.find(f => f.key === 'achtloser_zorn')?.active).toBe(false);
    });

    it('Unterklasse einer anderen Klasse wirkt nicht und wird markiert', () => {
        const sheet = computeSheet(dnd, character({ klasse: 'magier', unterklasse: 'pfad_berserker', stufe: 3 }));
        expect(sheet.catalogs.unterklasse.parentMismatch).toBe(true);
        expect(sheet.chips.merkmale.map(c => c.label)).not.toContain('Raserei');
    });

    it('Abstammung und weitere Unterklassen wirken mit Stufe; fremde Abstammung wirkt nicht', () => {
        const sheet = computeSheet(dnd, character({ klasse: 'paladin', unterklasse: 'eid_ruhm', spezies: 'elf', abstammung: 'waldelf', stufe: 7 }));
        expect(sheet.errors).toEqual([]);
        expect(sheet.values.bewegung.value).toBe(13.5);        // 9 + Waldelf 1,5 + Aura der Eile 3
        const tief = computeSheet(dnd, character({ klasse: 'kleriker', unterklasse: 'domaene_krieg', spezies: 'tiefling', abstammung: 'infernalisch', stufe: 17 }));
        expect(tief.chips.resistenzen.map(c => c.key)).toEqual(['wucht', 'stich', 'hieb', 'feuer']);
        expect(computeSheet(dnd, character({ klasse: 'kleriker', unterklasse: 'domaene_krieg', stufe: 16 })).chips.resistenzen).toEqual([]);
        const fremd = computeSheet(dnd, character({ klasse: 'kaempfer', spezies: 'mensch', abstammung: 'waldelf' }));
        expect(fremd.catalogs.abstammung.parentMismatch).toBe(true);
        expect(fremd.values.bewegung.value).toBe(9);
        const subclasses = dnd.catalogs!.find(c => c.key === 'unterklasse')!.entries;
        expect(new Set(subclasses.map(e => e.parent)).size).toBe(13);
        expect(subclasses.every(e => subclasses.filter(s => s.parent === e.parent).length >= 4)).toBe(true);
        expect(subclasses.find(e => e.key === 'hexklinge')?.parent).toBe('hexenmeister');
    });

    it('Startausrüstung: offen je Klasse/Hintergrund, nach Übernahme nicht mehr', () => {
        const data = character({ klasse: 'kaempfer', hintergrund: 'weiser' });
        expect(pendingStartItems(dnd, data).map(p => p.id)).toEqual(['klasse:kaempfer', 'hintergrund:weiser']);
        expect(pendingStartItems(dnd, { ...data, startItems: ['klasse:kaempfer'] }).map(p => p.id)).toEqual(['hintergrund:weiser']);
    });

    it('Körpergröße kommt aus der Spezies, mehrere erlaubte sind wählbar, ohne Angabe gilt mittelgroß', () => {
        expect(computeSheet(dnd, character({ spezies: 'gnom' })).size).toEqual({ size: 'small', options: [], source: 'Gnom' });
        expect(computeSheet(dnd, character({ spezies: 'zwerg' })).size.size).toBe('medium');
        // Mensch: mittelgroß oder klein, Standard = erste, Wahl bleibt beim Speichern erhalten
        const mensch = character({ spezies: 'mensch' });
        expect(computeSheet(dnd, mensch).size).toEqual({ size: 'medium', options: ['medium', 'small'], source: 'Mensch' });
        const klein = sanitizeCharacterData(dnd, { ...mensch, size: 'small' }, mensch, { isDm: false });
        expect(klein.size).toBe('small');
        expect(computeSheet(dnd, klein).size.size).toBe('small');
        // Gewählte Größe, die die Spezies nicht erlaubt, gilt nicht; ungültige Werte werden verworfen
        expect(characterSize(dnd, { ...character({ spezies: 'gnom' }), size: 'huge' }).size).toBe('small');
        expect(sanitizeCharacterData(dnd, { ...mensch, size: 'riesig' }, mensch, { isDm: true }).size).toBeUndefined();
        // Eigener Text oder Vorlage ohne Größen: frei wählbar, Standard mittelgroß
        expect(characterSize(dnd, character({ spezies: 'Feenwesen' }))).toEqual({ size: 'medium', options: ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'], source: null });
        expect(characterSize(pendragon, { values: {}, lists: {}, resources: {}, bonuses: [], notes: {}, size: 'large' }).size).toBe('large');
        // Jede mitgelieferte D&D-Spezies hat eine Größe
        expect(dnd.catalogs!.find(c => c.key === 'spezies')!.entries.every(e => (e.sizes?.length ?? 0) > 0)).toBe(true);
        // Größe nur aus dem Katalog der Vorlage (body.sizeCatalog): Größen an anderen Katalogen wirken nicht
        const klassenGroesse = { ...dnd, catalogs: dnd.catalogs!.map(c => (c.key === 'klasse' ? { ...c, entries: c.entries.map(e => ({ ...e, sizes: ['huge' as const] })) } : c)) };
        expect(characterSize(klassenGroesse, character({ klasse: 'barbar', spezies: 'gnom' })).size).toBe('small');
        expect(characterSize({ ...dnd, body: null }, character({ spezies: 'gnom' })).source).toBeNull();
        expect(validateTemplate({ ...dnd, body: { sizeCatalog: 'gibtsnicht' } }).some(i => i.path === 'body.sizeCatalog')).toBe(true);
    });

    it('Fliegen/Schwimmen: Schalter nur, wenn die Spezies es kann (Wert > 0)', () => {
        // Mensch kann weder fliegen noch schwimmen → keine Schalter, auch wenn gespeichert
        const mensch = { ...character({ spezies: 'mensch', stufe: 5 }), movement: ['fly' as const] };
        expect(computeSheet(dnd, mensch).movement).toEqual([]);
        // Drachenblütiger: Drachenflug ab Stufe 5, Fluggeschwindigkeit = Bewegung
        expect(computeSheet(dnd, character({ spezies: 'drachenbluetiger', stufe: 4 })).movement).toEqual([]);
        const drache = character({ spezies: 'drachenbluetiger', stufe: 5 });
        expect(computeSheet(dnd, drache).movement).toEqual([{ mode: 'fly', value: 'flug', speed: 9, active: false }]);
        const fliegt = sanitizeCharacterData(dnd, { ...drache, movement: ['fly', 'fly', 'teleport'] }, drache, { isDm: false });
        expect(fliegt.movement).toEqual(['fly']);
        expect(computeSheet(dnd, fliegt).movement[0].active).toBe(true);
        // Bonus „Schwimmen“ macht den Schalter sichtbar (z. B. Zaubertrank)
        const trank = { ...drache, bonuses: [{ id: 'b1', target: 'schwimmen', op: 'set' as const, value: '6', reason: 'Trank', by: 'dm' as const }] };
        expect(computeSheet(dnd, trank).movement.map(m => m.mode)).toEqual(['fly', 'swim']);
        // Prüfung: unbekannter Wert
        expect(validateTemplate({ ...dnd, body: { movement: [{ mode: 'fly', value: 'gibtsnicht' }] } }).some(i => i.path === 'body.movement[0]')).toBe(true);
    });

    it('ausgeschalteter Katalog wirkt nicht, Prüfung meldet falsche Verweise', () => {
        const off = { ...dnd, catalogs: dnd.catalogs!.map(c => (c.key === 'spezies' ? { ...c, disabled: true } : c)) };
        const sheet = computeSheet(off, character({ klasse: 'barbar', spezies: 'zwerg' }));
        expect(sheet.catalogs.spezies).toBeUndefined();
        expect(sheet.chips.resistenzen).toEqual([]);
        const broken = { ...dnd, catalogs: [...dnd.catalogs!, { key: 'gibtsnicht', label: 'X', parent: 'auchnicht', featureList: 'rettungswuerfe', entries: [{ key: 'a', label: 'A', features: [{ key: 'f', label: 'F', if: 'stufe >=' }] }] }] };
        const errors = validateTemplate(broken as GameTemplate).filter(i => i.level === 'error').map(i => i.path);
        expect(errors.some(p => p.startsWith('catalogs['))).toBe(true);
    });
});

describe('Dunkelsicht in der D&D-Vorlage', () => {
    const darkvision = (spezies: string, klasse = 'kaempfer', unterklasse = '', stufe = 3) => {
        const data = defaultCharacterData(dnd);
        Object.assign(data.values, { spezies, klasse, unterklasse, stufe });
        return characterDarkvision(dnd, computeSheet(dnd, data, [], 'de').values)?.distance;
    };
    it('kommt aus Spezies und Unterklasse; „+18 m“ zählt zu einer vorhandenen dazu', () => {
        expect([darkvision('mensch'), darkvision('elf'), darkvision('zwerg')]).toEqual([0, 18, 36]);
        expect([darkvision('mensch', 'waldlaeufer', 'duesterpirscher'), darkvision('elf', 'waldlaeufer', 'duesterpirscher')]).toEqual([18, 36]);
        expect(darkvision('elf', 'kleriker', 'domaene_zwielicht')).toBe(90);
    });
});
