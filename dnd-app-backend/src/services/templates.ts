import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
    BUILTIN_TEMPLATE_IDS, DEFAULT_TEMPLATE_ID, emptyCharacterData, defaultCharacterData, indexTemplate, labelText, parseFormula, isDiceNotation, equipSlotsFor, sanitizeEquipSlots,
    type CampaignTemplateSettings, type CharacterData, type DiceRng, type EquippedItem, type GameTemplate, type ItemTemplateData, type SpellLike, type EquipSlotSettings,
} from '@tavern/shared';
import { gameTemplateSchema, itemTemplateDataSchema } from '@tavern/shared/schemas';
import logger from '../logger';
import { mainPool } from '../grimoirePoolManager';
import { badRequest, forbidden, HttpError, notFound } from '../httpError';
import { generateId, parseJson } from '../util';
import { placeholders, type Queryable } from '../db';
import type { CampaignContext } from '../campaignAccess';

/**
 * Spielvorlagen (Main-DB `Templates`/`TemplateVersions`), Vorlage einer Kampagne, Charaktere,
 * Systemwerte von Items, Zauber-Import. Rechenlogik liegt in `@tavern/shared` (Engine).
 */

const TEMPLATE_DIR = path.join(__dirname, '../../templates');

/**
 * Mitgelieferte Vorlagen: ID → Datei in `dnd-app-backend/templates`. Jede `<name>.json` dort wird zu `builtin-<name>`
 * (neue mitgelieferte Vorlage = nur eine neue Datei, keine Code-Änderung).
 */
export function scanBuiltinFiles(dir: string = TEMPLATE_DIR): Record<string, string> {
    const files: Record<string, string> = {};
    let names: string[] = [];
    try {
        names = fs.readdirSync(dir);
    } catch (error) {
        logger.error('Template folder not readable', { dir, error });
    }
    for (const file of names.sort()) {
        const match = /^([a-z0-9][a-z0-9-]{0,50})\.json$/.exec(file);
        if (match) files[`builtin-${match[1]}`] = file;
    }
    // Die festen IDs aus @tavern/shared müssen eine Datei haben (Standardvorlage, Kopiervorlage „leer“)
    for (const id of Object.values(BUILTIN_TEMPLATE_IDS)) {
        if (!files[id]) logger.error('Built-in template file missing', { id });
    }
    return files;
}

export const BUILTIN_FILES: Record<string, string> = scanBuiltinFiles();

/** Zufall für Würfe (Server). */
export const serverRng: DiceRng = sides => crypto.randomInt(1, sides + 1);

const now = () => Date.now();

/** Prüft die Struktur (zod). Inhaltliche Prüfung: `validateTemplate()` aus `@tavern/shared`. */
export function parseTemplate(input: unknown): GameTemplate {
    const parsed = gameTemplateSchema.safeParse(input);
    if (!parsed.success) {
        const first = parsed.error.issues.slice(0, 5).map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
        throw badRequest(`Invalid template: ${first}`);
    }
    return parsed.data as unknown as GameTemplate;
}

function readBuiltinFile(id: string): GameTemplate | null {
    const file = BUILTIN_FILES[id];
    if (!file) return null;
    try {
        return parseTemplate(JSON.parse(fs.readFileSync(path.join(TEMPLATE_DIR, file), 'utf8')));
    } catch (error) {
        logger.error('Built-in template is invalid', { id, error });
        return null;
    }
}

// ============================================================================= Mitgelieferte Vorlagen

let seeding: Promise<void> | null = null;

/**
 * Spielt die mitgelieferten Vorlagen ein: fehlt eine, wird sie mit Version 1 angelegt; weicht die Datei von der
 * neuesten Version ab, entsteht eine neue Version (Kampagnen bleiben auf ihrer Version und sehen den Update-Hinweis).
 */
export function seedBuiltinTemplates(): Promise<void> {
    seeding ??= (async () => {
        for (const id of Object.keys(BUILTIN_FILES)) {
            const template = readBuiltinFile(id);
            if (!template) continue;
            const json = JSON.stringify(template);
            const [rows]: any = await mainPool.execute('SELECT id FROM Templates WHERE id = ?', [id]);
            const name = labelText(template.meta.name);
            if (rows.length === 0) {
                await mainPool.execute(
                    'INSERT INTO Templates (id, creatorUsername, name, builtin, `system`, draft, createdAt, updatedAt) VALUES (?, NULL, ?, 1, ?, NULL, ?, ?)',
                    [id, name, template.meta.system ?? null, now(), now()]);
                await mainPool.execute('INSERT INTO TemplateVersions (templateId, version, json, publishedAt) VALUES (?, 1, ?, ?)', [id, json, now()]);
                logger.info('Built-in template installed', { id });
                continue;
            }
            const [latest]: any = await mainPool.execute('SELECT version, json FROM TemplateVersions WHERE templateId = ? ORDER BY version DESC LIMIT 1', [id]);
            const current = latest[0] ? JSON.stringify(parseJson(latest[0].json, null)) : null;
            if (current !== json) {
                const version = (latest[0]?.version ?? 0) + 1;
                await mainPool.execute('INSERT INTO TemplateVersions (templateId, version, json, publishedAt) VALUES (?, ?, ?, ?)', [id, version, json, now()]);
                await mainPool.execute('UPDATE Templates SET name = ?, `system` = ?, updatedAt = ? WHERE id = ?', [name, template.meta.system ?? null, now(), id]);
                logger.info('Built-in template updated', { id, version });
            }
        }
    })().catch(error => {
        seeding = null;
        throw error;
    });
    return seeding;
}

// ============================================================================= Vorlagen lesen

export interface TemplateRow {
    id: string;
    creatorUsername: string | null;
    name: string;
    builtin: number;
    system: string | null;
    draft: string | null;
    createdAt: number;
    updatedAt: number;
}

export async function getTemplateRow(id: string): Promise<TemplateRow> {
    const [rows]: any = await mainPool.execute('SELECT id, creatorUsername, name, builtin, `system`, draft, createdAt, updatedAt FROM Templates WHERE id = ?', [id]);
    if (!rows[0]) {
        if (BUILTIN_FILES[id]) {
            await seedBuiltinTemplates();
            return getTemplateRow(id);
        }
        throw notFound('Template not found.');
    }
    return rows[0];
}

/** Lesen: mitgelieferte Vorlagen alle, eigene nur der Ersteller. */
export function assertCanReadTemplate(row: TemplateRow, username: string): void {
    if (!row.builtin && row.creatorUsername !== username) throw notFound('Template not found.');
}

/** Ändern: nur eigene, nicht mitgelieferte. */
export function assertCanEditTemplate(row: TemplateRow, username: string): void {
    if (row.builtin) throw forbidden('Built-in templates cannot be changed. Create a copy instead.');
    if (row.creatorUsername !== username) throw notFound('Template not found.');
}

export async function latestVersionOf(id: string): Promise<number | null> {
    const [rows]: any = await mainPool.execute('SELECT MAX(version) AS version FROM TemplateVersions WHERE templateId = ?', [id]);
    return rows[0]?.version ?? null;
}

/** Veröffentlichte Versionen sind unveränderlich → Cache im Prozess. */
const versionCache = new Map<string, GameTemplate>();

export async function loadTemplateVersion(id: string, version?: number | null): Promise<{ version: number; template: GameTemplate }> {
    const v = version ?? await latestVersionOf(id);
    if (!v) {
        if (BUILTIN_FILES[id]) {
            await seedBuiltinTemplates();
            const seeded = await latestVersionOf(id);
            if (seeded) return loadTemplateVersion(id, seeded);
        }
        throw notFound('Template has no published version.');
    }
    const cacheKey = `${id}@${v}`;
    const cached = versionCache.get(cacheKey);
    if (cached) return { version: v, template: cached };
    const [rows]: any = await mainPool.execute('SELECT json FROM TemplateVersions WHERE templateId = ? AND version = ?', [id, v]);
    if (!rows[0]) {
        if (BUILTIN_FILES[id]) {
            await seedBuiltinTemplates();
            const [again]: any = await mainPool.execute('SELECT json FROM TemplateVersions WHERE templateId = ? AND version = ?', [id, v]);
            if (again[0]) return cacheVersion(cacheKey, v, again[0].json);
        }
        throw notFound(`Template version ${v} not found.`);
    }
    return cacheVersion(cacheKey, v, rows[0].json);
}

function cacheVersion(cacheKey: string, version: number, json: unknown) {
    const template = parseJson<GameTemplate>(json, null as unknown as GameTemplate);
    if (!template) throw new HttpError(500, 'Stored template is not valid JSON.');
    if (versionCache.size > 200) versionCache.clear();
    versionCache.set(cacheKey, template);
    return { version, template };
}

export async function listTemplates(username: string) {
    const [rows]: any = await mainPool.execute(
        `SELECT t.id, t.creatorUsername, t.name, t.builtin, t.\`system\`, t.draft IS NOT NULL AS hasDraft, t.updatedAt,
                (SELECT MAX(v.version) FROM TemplateVersions v WHERE v.templateId = t.id) AS latestVersion
         FROM Templates t WHERE t.builtin = 1 OR t.creatorUsername = ?
         ORDER BY t.builtin DESC, t.name`,
        [username],
    );
    return rows.map((row: any) => toSummary(row));
}

export function toSummary(row: any) {
    return {
        id: row.id,
        name: row.name,
        builtin: Boolean(row.builtin),
        creatorUsername: row.creatorUsername ?? null,
        system: row.system ?? null,
        latestVersion: row.latestVersion === null || row.latestVersion === undefined ? null : Number(row.latestVersion),
        hasDraft: Boolean(row.hasDraft ?? row.draft),
        updatedAt: Number(row.updatedAt),
    };
}

/** Darf der User diese Vorlage für eine Kampagne nutzen? (mitgeliefert oder eigene) */
export async function assertCanUseTemplate(id: string, username: string): Promise<TemplateRow> {
    const row = await getTemplateRow(id);
    assertCanReadTemplate(row, username);
    return row;
}

export async function newTemplateId(): Promise<string> {
    return `t${(await generateId()).slice(0, 24)}`;
}

// ============================================================================= Vorlage einer Kampagne

export interface CampaignTemplateInfo {
    templateId: string;
    version: number;
    settings: CampaignTemplateSettings & { pendingPhase?: PendingPhase | null };
}

export interface PendingPhase {
    track: string;
    startedAt: number;
    /** userId → Ergebnisse */
    results: Record<string, import('@tavern/shared').PhaseResult[]>;
}

export async function getCampaignTemplateInfo(db: Queryable, campaignId: string): Promise<CampaignTemplateInfo> {
    const [rows]: any = await db.execute('SELECT templateId, templateVersion, templateSettings FROM Campaigns WHERE id = ?', [campaignId]);
    const row = rows[0];
    if (!row) throw notFound('Campaign not found in grimoire.');
    let templateId: string = row.templateId || DEFAULT_TEMPLATE_ID;
    let version: number | null = row.templateVersion ?? null;
    if (!row.templateId || !version) {
        // Kampagne ohne Vorlage (z. B. vor der Migration angelegt): Standard setzen
        version = (await loadTemplateVersion(templateId)).version;
        await db.execute('UPDATE Campaigns SET templateId = ?, templateVersion = ? WHERE id = ?', [templateId, version, campaignId]);
        templateId = templateId ?? DEFAULT_TEMPLATE_ID;
    }
    return { templateId, version, settings: parseJson(row.templateSettings, {}) };
}

export async function loadCampaignTemplate(ctx: CampaignContext) {
    const info = await getCampaignTemplateInfo(ctx.pool, ctx.campaignId);
    const { template } = await loadTemplateVersion(info.templateId, info.version);
    return { ...info, template };
}

export async function saveCampaignTemplateSettings(db: Queryable, campaignId: string, settings: CampaignTemplateInfo['settings']) {
    await db.execute('UPDATE Campaigns SET templateSettings = ? WHERE id = ?', [JSON.stringify(settings), campaignId]);
}

/** Standard-Munitionsplätze je Spieler aus der Vorlage der Kampagne (0, wenn die Vorlage keine Munition kennt). */
export async function templateAmmoDefault(db: Queryable, campaignId: string): Promise<number> {
    try {
        const info = await getCampaignTemplateInfo(db, campaignId);
        const { template } = await loadTemplateVersion(info.templateId, info.version);
        return Math.max(0, Math.floor(Number(template.ammo?.defaultSlots ?? 0)));
    } catch (error) {
        logger.warn('Could not load template ammo default', { campaignId, error });
        return 0;
    }
}

// ============================================================================= Systemwerte von Items

const cleanItemData = (value: unknown): ItemTemplateData => {
    const parsed = itemTemplateDataSchema.safeParse(parseJson(value, {}));
    return parsed.success ? parsed.data as ItemTemplateData : {};
};

/** Systemwerte (Item + Ausnahme der Kampagne, feldweise überschrieben) je Rezept, gleich für jede Vorlage. */
export async function effectiveItemData(db: Queryable, campaignId: string, recipeIds?: string[]): Promise<Map<string, ItemTemplateData>> {
    const result = new Map<string, ItemTemplateData>();
    if (recipeIds && recipeIds.length === 0) return result;
    const filter = (prefix: string) => recipeIds ? `${prefix} recipeId IN (${placeholders(recipeIds)})` : '';
    const [base]: any = await db.execute(`SELECT recipeId, data FROM RecipeItemData${filter(' WHERE')}`, [...(recipeIds ?? [])]);
    for (const row of base) result.set(row.recipeId, cleanItemData(row.data));
    const [overrides]: any = await db.execute(`SELECT recipeId, data FROM CampaignItemOverrides WHERE campaignId = ?${filter(' AND')}`, [campaignId, ...(recipeIds ?? [])]);
    for (const row of overrides) result.set(row.recipeId, { ...(result.get(row.recipeId) ?? {}), ...cleanItemData(row.data) });
    return result;
}

/** Kategorien (ID + Name) je Rezept. */
export async function recipeCategoriesOf(db: Queryable, recipeIds?: string[]): Promise<Map<string, { id: string; name: string }[]>> {
    const result = new Map<string, { id: string; name: string }[]>();
    if (recipeIds && recipeIds.length === 0) return result;
    const [rows]: any = await db.execute(
        `SELECT rc.recipeId, c.id, c.name FROM RecipeCategories rc JOIN Categories c ON c.id = rc.categoryId${recipeIds ? ` WHERE rc.recipeId IN (${placeholders(recipeIds)})` : ''}`,
        [...(recipeIds ?? [])]);
    for (const row of rows) result.set(row.recipeId, [...(result.get(row.recipeId) ?? []), { id: row.id, name: row.name }]);
    return result;
}

/** Zuordnung Kategorie → Platz der Kampagne (`inventorySettings.equipSlots`). */
export async function campaignEquipSlots(db: Queryable, campaignId: string): Promise<EquipSlotSettings | undefined> {
    const [rows]: any = await db.execute('SELECT inventorySettings FROM Campaigns WHERE id = ?', [campaignId]);
    return sanitizeEquipSlots(parseJson<Record<string, unknown>>(rows[0]?.inventorySettings, {}).equipSlots);
}

/** Plätze, auf die jedes Rezept in dieser Kampagne darf (Vorlage + Abweichungen der Kampagne). */
export async function equipSlotsByRecipe(
    db: Queryable, campaignId: string, template: GameTemplate, recipeIds?: string[],
    knownCategories?: Map<string, { id: string; name: string }[]>,
): Promise<Map<string, string[]>> {
    const [categories, settings] = await Promise.all([knownCategories ?? recipeCategoriesOf(db, recipeIds), campaignEquipSlots(db, campaignId)]);
    const result = new Map<string, string[]>();
    const ids = recipeIds ?? [...categories.keys()];
    for (const recipeId of ids) result.set(recipeId, equipSlotsFor(template, settings, { recipeId, categories: categories.get(recipeId) ?? [] }));
    // Kampagne erlaubt einzelne Items ohne Kategorie
    if (!recipeIds) {
        for (const rule of Object.values(settings ?? {})) {
            for (const recipeId of rule.items) if (!result.has(recipeId)) result.set(recipeId, equipSlotsFor(template, settings, { recipeId, categories: [] }));
        }
    }
    return result;
}

/** Ausgerüstete Items eines Spielers (Hauptinventar, normale Slots) mit wirksamen Systemwerten. */
export async function loadEquipped(db: Queryable, campaignId: string, userId: string): Promise<EquippedItem[]> {
    const [rows]: any = await db.execute(
        `SELECT i.id, i.recipeId, COALESCE(NULLIF(i.name, ''), r.name) AS name, i.equipSlot, i.chargesUsed
         FROM InventoryItems i LEFT JOIN Recipes r ON r.id = i.recipeId
         WHERE i.campaignId = ? AND i.userId = ? AND i.inventoryName IS NULL AND i.equipSlot IS NOT NULL AND i.slotNumber >= 0`,
        [campaignId, userId],
    );
    if (rows.length === 0) return [];
    const data = await effectiveItemData(db, campaignId, [...new Set<string>(rows.map((r: any) => r.recipeId).filter(Boolean))]);
    return rows.map((row: any) => {
        const itemData: ItemTemplateData = row.recipeId ? data.get(row.recipeId) ?? {} : {};
        return {
            id: row.id,
            name: row.name ?? '',
            recipeId: row.recipeId ?? null,
            slot: row.equipSlot,
            data: itemData,
            ...(itemData.charges ? { chargesUsed: Number(row.chargesUsed ?? 0) || 0 } : {}),
        };
    });
}

/** Items des Hauptinventars mit Ladungen (auch nicht ausgerüstete, z. B. für die Rast). */
export async function loadChargedItems(db: Queryable, campaignId: string, userId: string): Promise<EquippedItem[]> {
    const [rows]: any = await db.execute(
        `SELECT i.id, i.recipeId, COALESCE(NULLIF(i.name, ''), r.name) AS name, i.equipSlot, i.chargesUsed
         FROM InventoryItems i LEFT JOIN Recipes r ON r.id = i.recipeId
         WHERE i.campaignId = ? AND i.userId = ? AND i.inventoryName IS NULL AND i.recipeId IS NOT NULL AND i.slotNumber >= 0`,
        [campaignId, userId],
    );
    if (rows.length === 0) return [];
    const data = await effectiveItemData(db, campaignId, [...new Set<string>(rows.map((r: any) => r.recipeId))]);
    return rows.flatMap((row: any) => {
        const itemData = data.get(row.recipeId);
        if (!itemData?.charges) return [];
        return [{ id: row.id, name: row.name ?? '', recipeId: row.recipeId, slot: row.equipSlot ?? '', data: itemData, chargesUsed: Number(row.chargesUsed ?? 0) || 0 }];
    });
}

// ============================================================================= Charaktere

export async function loadCharacterRow(db: Queryable, userId: string): Promise<{ data: CharacterData; templateVersion: number | null; updatedAt: number | null } | null> {
    const [rows]: any = await db.execute('SELECT data, templateVersion, updatedAt FROM Characters WHERE userId = ?', [userId]);
    if (!rows[0]) return null;
    const data = { ...emptyCharacterData(), ...parseJson<Partial<CharacterData>>(rows[0].data, {}) } as CharacterData;
    return { data, templateVersion: rows[0].templateVersion ?? null, updatedAt: rows[0].updatedAt === null ? null : Number(rows[0].updatedAt) };
}

/** Charakterdaten oder Standardwerte der Vorlage (neuer Charakter). */
export async function characterDataOf(db: Queryable, userId: string, template: GameTemplate): Promise<{ data: CharacterData; updatedAt: number | null }> {
    const row = await loadCharacterRow(db, userId);
    return row ? { data: row.data, updatedAt: row.updatedAt } : { data: defaultCharacterData(template), updatedAt: null };
}

export async function saveCharacterData(db: Queryable, campaignId: string, userId: string, version: number, data: CharacterData): Promise<number> {
    const json = JSON.stringify(data);
    if (json.length > 500_000) throw badRequest('Character data too large.');
    const updatedAt = now();
    await db.execute(
        `INSERT INTO Characters (userId, campaignId, data, templateVersion, updatedAt) VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE data = VALUES(data), templateVersion = VALUES(templateVersion), updatedAt = VALUES(updatedAt)`,
        [userId, campaignId, json, version, updatedAt],
    );
    return updatedAt;
}

// ============================================================================= Zauber

/** Importiert die Zauberliste der Vorlage (Abgleich über `key`), wenn diese Version noch nicht importiert ist. */
export async function ensureSpellsImported(db: Queryable, templateId: string, version: number, template: GameTemplate): Promise<void> {
    const [rows]: any = await db.execute('SELECT version FROM SpellImports WHERE templateId = ?', [templateId]);
    if (rows[0] && Number(rows[0].version) === version) return;
    const entries = template.spells?.entries ?? [];
    const keys = new Set<string>();
    for (const entry of entries) {
        if (!entry?.key) continue;
        keys.add(entry.key);
        const { key, label, ...data } = entry;
        await db.execute(
            `INSERT INTO Spells (templateId, spellKey, label, source, removedFromTemplate, data) VALUES (?, ?, ?, 'template', 0, ?)
             ON DUPLICATE KEY UPDATE label = IF(source = 'template', VALUES(label), label),
                                     data = IF(source = 'template', VALUES(data), data),
                                     removedFromTemplate = IF(source = 'template', 0, removedFromTemplate)`,
            [templateId, key, labelText(label as any).slice(0, 255) || key, JSON.stringify({ ...data, label })],
        );
    }
    // Aus der Vorlage entfernte Zauber nur markieren (ein Charakter könnte sie nutzen)
    const [existing]: any = await db.execute("SELECT spellKey FROM Spells WHERE templateId = ? AND source = 'template'", [templateId]);
    const removed = existing.map((r: any) => r.spellKey).filter((k: string) => !keys.has(k));
    if (removed.length) await db.execute(`UPDATE Spells SET removedFromTemplate = 1 WHERE templateId = ? AND spellKey IN (${placeholders(removed)})`, [templateId, ...removed]);
    await db.execute(
        'INSERT INTO SpellImports (templateId, version, importedAt) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE version = VALUES(version), importedAt = VALUES(importedAt)',
        [templateId, version, now()]);
    logger.info('Spells imported', { templateId, version, count: entries.length, removed: removed.length });
}

export async function listSpells(db: Queryable, templateId: string) {
    const [rows]: any = await db.execute('SELECT spellKey, label, source, removedFromTemplate, data FROM Spells WHERE templateId = ? ORDER BY label', [templateId]);
    return rows.map((row: any) => ({
        key: row.spellKey,
        label: row.label,
        source: row.source === 'custom' ? 'custom' : 'template',
        removedFromTemplate: Boolean(row.removedFromTemplate),
        data: parseJson<Record<string, unknown>>(row.data, {}),
    }));
}

/** Ein Zauber der Vorlage (auch eigene), null = gibt es nicht. */
export async function loadSpell(db: Queryable, templateId: string, key: string): Promise<SpellLike | null> {
    const [rows]: any = await db.execute('SELECT spellKey, label, data FROM Spells WHERE templateId = ? AND spellKey = ?', [templateId, key]);
    return rows[0] ? { key: rows[0].spellKey, label: rows[0].label, data: parseJson<Record<string, unknown>>(rows[0].data, {}) } : null;
}

/** Ausrüstungsplätze, die ein Item auf `slot` belegt (der Platz selbst + `occupies`). */
export function slotsOccupiedBy(slot: string, data: ItemTemplateData): string[] {
    return [...new Set([slot, ...(data.occupies ?? [])].filter((s): s is string => !!s))];
}

/**
 * Prüft, ob ein Item auf `slot` darf (`allowed` = Plätze aus der Zuordnung Kategorie → Platz) und dort Platz ist
 * (Anzahl je Platz aus der Vorlage). Belegt das Item weitere Plätze (`occupies`), die die Vorlage nicht kennt, zählen sie nicht.
 */
export function assertEquipPossible(template: GameTemplate, data: ItemTemplateData, slot: string, allowed: readonly string[], alreadyEquipped: EquippedItem[]): void {
    const slots = new Map((template.slots ?? []).map(s => [s.key, s.count ?? 1]));
    if (!slots.has(slot)) throw badRequest(`Unknown equipment slot "${slot}".`);
    if (!allowed.includes(slot)) throw badRequest('This item does not fit this slot.');
    for (const needed of slotsOccupiedBy(slot, data)) {
        const capacity = slots.get(needed);
        if (capacity === undefined) continue;
        const used = alreadyEquipped.filter(item => slotsOccupiedBy(item.slot, item.data).includes(needed)).length;
        if (used >= capacity) throw new HttpError(409, `Slot "${needed}" is already in use.`);
    }
}

/**
 * Prüft Formeln auf Syntax. Systemwerte gelten für jede Vorlage, deshalb keine Prüfung von Plätzen oder Proben
 * (unbekannte bleiben in einer Vorlage ohne Wirkung).
 */
export function assertValidItemData(data: ItemTemplateData) {
    for (const action of data.actions ?? []) {
        if (action.bonus) {
            try { parseFormula(action.bonus); } catch (error) { throw badRequest(`Action bonus: ${(error as Error).message}`); }
        }
    }
    for (const mod of data.modifiers ?? []) {
        if (mod.op === 'append' || mod.op === 'variant') continue;
        try { parseFormula(mod.value); } catch (error) { throw badRequest(`Modifier ${mod.target}: ${(error as Error).message}`); }
    }
    if (data.proficient?.trim()) {
        try { parseFormula(data.proficient); } catch (error) { throw badRequest(`Proficiency: ${(error as Error).message}`); }
    }
    if (data.charges) {
        try { parseFormula(data.charges.max); } catch (error) { throw badRequest(`Charges: ${(error as Error).message}`); }
        for (const rule of data.charges.recharge ?? []) {
            const amount = rule.amount.trim();
            if (amount.toLowerCase() === 'max' || isDiceNotation(amount)) continue;
            try { parseFormula(amount); } catch (error) { throw badRequest(`Recharge: ${(error as Error).message}`); }
        }
    }
}
