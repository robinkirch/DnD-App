import type { PoolConnection } from 'mysql2/promise';
import type { Queryable, SqlParam } from '../db';
import { badRequest, forbidden, notFound } from '../httpError';
import { generateId, parseJson } from '../util';
import type { CampaignContext } from '../campaignAccess';
import {
    AMMO_SLOT_BASE, MAX_AMMO_SLOTS, MAX_CARRY_WEIGHT, MAX_PLAYER_INVENTORY_SIZE, ammoSlotIndex, ammoSlotsFor, inventoryRuleOf, isAmmoRecipe,
    overweightItems, playerBaseSize, playerUsesWeight, playerWeightLimit, type AmmoSettings, type TemplateInventory,
} from '@tavern/shared';
import { effectiveItemData, getCampaignTemplateInfo, loadTemplateVersion } from './templates';

/**
 * Inventar-Logik (Kapazität, Slots, Container, Rechte).
 * Einzige Stelle für die Kapazitätsberechnung – früher dreifach in den Routen.
 *
 * Container:
 * - Spieler-Hauptinventar: `userId = <Spieler>` und `inventoryName IS NULL` (Munitionsplätze: Slots -100 … -119, siehe unten)
 * - Gruppeninventar: `inventoryName = <Name>` (gemeinsam für alle Mitglieder, userId egal)
 */

export type Container =
    | { kind: 'player'; userId: string }
    | { kind: 'group'; name: string };

export interface InventorySettings {
    type?: 'free' | 'limited' | string;
    defaultSize?: number;
    /** Gewichtsmodus: Standard-Tragegewicht (Einheit der Vorlage). */
    weightDefault?: number;
    /** Gewichtsmodus: Tragegewicht je Spieler (Key = Username). */
    playerWeights?: Record<string, number>;
    /** Rucksäcke anlegen erlaubt? Nur `false` schaltet es ab. */
    backpack?: boolean;
    /** Inventargröße je Spieler (Key = Username). */
    playerSizes?: Record<string, number>;
    additionalInventories?: { name: string; size?: number; [key: string]: unknown }[];
    [key: string]: unknown;
}

/** URL-/Client-Werte für das Hauptinventar ("default", "none", "null", "") → null. */
export function normalizeInventoryName(name: unknown): string | null {
    if (name === null || name === undefined) return null;
    const value = String(name).trim();
    return value === '' || value === 'default' || value === 'none' || value === 'null' ? null : value;
}

export function playerContainer(userId: string): Container {
    return { kind: 'player', userId };
}

export function containerOf(inventoryName: string | null, userId: string): Container {
    return inventoryName === null ? playerContainer(userId) : { kind: 'group', name: inventoryName };
}

/** WHERE-Teil (ohne campaignId) für einen Container. */
export function containerWhere(container: Container, alias = ''): { sql: string; params: SqlParam[] } {
    const a = alias ? `${alias}.` : '';
    return container.kind === 'player'
        ? { sql: `${a}userId = ? AND ${a}inventoryName IS NULL`, params: [container.userId] }
        : { sql: `${a}inventoryName = ?`, params: [container.name] };
}

export function sameContainer(item: { userId: string; inventoryName: string | null }, container: Container): boolean {
    return container.kind === 'player'
        ? item.inventoryName === null && item.userId === container.userId
        : item.inventoryName === container.name;
}

export async function loadInventorySettings(db: Queryable, campaignId: string): Promise<InventorySettings> {
    const [rows]: any = await db.execute('SELECT inventorySettings FROM Campaigns WHERE id = ?', [campaignId]);
    return parseJson<InventorySettings>(rows[0]?.inventorySettings, {});
}

/** Im Modus "free" gibt es keine Kapazitätsgrenze für Spielerinventare. */
export function isFreeInventory(settings: InventorySettings): boolean {
    return settings?.type !== 'limited';
}

/** Gruppeninventare müssen in den Kampagnen-Einstellungen existieren. */
export function assertGroupInventoryExists(settings: InventorySettings, name: string): void {
    if (!settings.additionalInventories?.some(inv => inv.name === name)) {
        throw badRequest(`Unknown inventory "${name}".`);
    }
}

/** Was der getragene Rucksack bringt: Plätze (`slots`) und Tragegewicht (`carryWeight`) aus den Rezept-Metadaten. */
export async function backpackBonus(db: Queryable, campaignId: string, userId: string): Promise<{ slots: number; weight: number }> {
    const [rows]: any = await db.execute(
        `SELECT r.metadata FROM InventoryItems i JOIN Recipes r ON i.recipeId = r.id
         WHERE i.campaignId = ? AND i.userId = ? AND i.isCurrentBackpack = 1 LIMIT 1`,
        [campaignId, userId],
    );
    const meta = parseJson<any>(rows[0]?.metadata, {});
    return { slots: Number(meta?.slots) || 0, weight: Math.max(0, Number(meta?.carryWeight) || 0) };
}

/**
 * Inventar-Regel der Spielvorlage dieser Kampagne (Plätze oder Gewicht). Ohne Vorlage/bei Fehlern: Plätze.
 */
export async function campaignInventoryRule(db: Queryable, campaignId: string): Promise<{ rule: TemplateInventory; templateId: string | null }> {
    try {
        const info = await getCampaignTemplateInfo(db, campaignId);
        const { template } = await loadTemplateVersion(info.templateId, info.version);
        return { rule: inventoryRuleOf(template), templateId: info.templateId };
    } catch {
        return { rule: { mode: 'slots' }, templateId: null };
    }
}

export interface WeightStatus {
    total: number;
    /** null = unbegrenzt (kein Standard-/Spielerwert gesetzt). */
    limit: number | null;
    unit: string;
    /** Items über dem Limit (werden als temporär angezeigt). */
    overweight: Set<string>;
}

/**
 * Gewicht des Hauptinventars eines Spielers (null, wenn für ihn Plätze gelten, siehe `playerUsesWeight`). Stückgewicht aus den Systemwerten
 * (`weightField` der Vorlage, inkl. Kampagnen-Ausnahmen) × Menge; Items ohne Grimoire-Rezept wiegen nichts.
 */
export async function getWeightStatus(db: Queryable, campaignId: string, userId: string, settings?: InventorySettings): Promise<WeightStatus | null> {
    const { rule, templateId } = await campaignInventoryRule(db, campaignId);
    if (rule.mode !== 'weight' || !templateId || !rule.weightField) return null;
    const s = settings ?? await loadInventorySettings(db, campaignId);
    const username = await usernameForSettings(db, userId, s);
    if (!playerUsesWeight(rule.mode, s, username)) return null;
    const [rows]: any = await db.execute(
        'SELECT id, recipeId, slotNumber, quantity FROM InventoryItems WHERE campaignId = ? AND userId = ? AND inventoryName IS NULL',
        [campaignId, userId]);
    const recipeIds = [...new Set<string>(rows.map((r: any) => r.recipeId).filter(Boolean))];
    const data = await effectiveItemData(db, campaignId, templateId, recipeIds);
    const base = playerWeightLimit(s, username);
    const limit = base === null ? null : base + (await backpackBonus(db, campaignId, userId)).weight;
    const field = rule.weightField;
    const { ids, total } = overweightItems(rows as { id: string; recipeId: string | null; slotNumber: number; quantity: number }[],
        item => (item.recipeId ? Number(data.get(item.recipeId)?.fields?.[field]) || 0 : 0), limit);
    return { total, limit, unit: rule.unit ?? 'kg', overweight: ids };
}

/** Username für `playerSizes`/`playerWeights`; ohne Einzelwerte keine Abfrage (null). */
async function usernameForSettings(db: Queryable, userId: string, settings: InventorySettings): Promise<string | null> {
    if (Object.keys({ ...settings.playerSizes, ...settings.playerWeights }).length === 0) return null;
    const [rows]: any = await db.execute('SELECT username FROM Users WHERE id = ?', [userId]);
    return rows[0]?.username ?? null;
}

/**
 * Kapazität eines Containers (Infinity im Modus "free" und für Spieler, bei denen das Gewicht gilt).
 * Spieler: eigene Größe (`inventorySettings.playerSizes`, Key = Username) oder Standardgröße, plus Rucksack.
 */
export async function getCapacity(db: Queryable, campaignId: string, container: Container, settings?: InventorySettings): Promise<number> {
    const s = settings ?? await loadInventorySettings(db, campaignId);
    if (container.kind === 'player') {
        if (isFreeInventory(s)) return Number.POSITIVE_INFINITY;
        const username = await usernameForSettings(db, container.userId, s);
        if (playerUsesWeight((await campaignInventoryRule(db, campaignId)).rule.mode, s, username)) return Number.POSITIVE_INFINITY;
        return playerBaseSize(s, username) + (await backpackBonus(db, campaignId, container.userId)).slots;
    }
    const group = s.additionalInventories?.find(inv => inv.name === container.name);
    return Number(group?.size ?? s.defaultSize) || 0;
}

/**
 * Belegte Slots eines Containers. Der aktive Rucksack (Slot -1) und Sonder-Items
 * mit negativen Slots (z. B. Geld) zählen nicht.
 */
export async function getOccupiedSlots(
    db: Queryable,
    campaignId: string,
    container: Container,
    options: { excludeTemporary?: boolean } = {},
): Promise<number[]> {
    const where = containerWhere(container);
    const [rows]: any = await db.execute(
        `SELECT slotNumber FROM InventoryItems
         WHERE campaignId = ? AND ${where.sql} AND isCurrentBackpack = 0 ${options.excludeTemporary ? 'AND isTemporary = 0' : ''}`,
        [campaignId, ...where.params],
    );
    return rows.map((r: any) => Number(r.slotNumber)).filter((slot: number) => Number.isInteger(slot) && slot >= 0);
}

/** Kleinster freier Slot (0-basiert) unterhalb der Kapazität, sonst undefined. */
export function firstFreeSlot(occupied: number[], capacity: number): number | undefined {
    const used = new Set(occupied);
    const limit = Number.isFinite(capacity) ? capacity : occupied.length + 1;
    for (let slot = 0; slot < limit; slot++) {
        if (!used.has(slot)) return slot;
    }
    return undefined;
}

/**
 * Nächster Slot für ein neues Item. Ist der Container voll, landet das Item
 * temporär hinter dem letzten Slot (`isTemporary`).
 */
export async function findSlot(
    db: Queryable,
    campaignId: string,
    container: Container,
    settings?: InventorySettings,
): Promise<{ slot: number; isTemporary: boolean }> {
    const capacity = await getCapacity(db, campaignId, container, settings);
    const occupied = await getOccupiedSlots(db, campaignId, container);
    const free = firstFreeSlot(occupied, capacity);
    if (free !== undefined) return { slot: free, isTemporary: false };

    const maxSlot = occupied.length > 0 ? Math.max(...occupied) : capacity - 1;
    return { slot: maxSlot + 1, isTemporary: true };
}

// ============================================================================= Essen & Schlüssel („Beutel“)

/**
 * Regel: Im Hauptinventar eines Spielers teilen sich alle Essens-Items **einen** Slot, ebenso alle Schlüssel.
 * Ein einzelnes Essen/ein einzelner Schlüssel ist also ein normaler Slot; bei mehreren zeigt das Frontend
 * einen Sammel-Block (Nahrung bzw. Schlüsselbund) und die Items in einem eigenen Beutel. Der Block zählt
 * als ein belegter Slot. Gruppeninventare sind davon nicht betroffen.
 *
 * Erkennung wie im Frontend: Rezept-Flag `isFood` bzw. `isFood`/`isKey` in den Rezept- oder Item-Metadaten.
 * Essen hat Vorrang vor Schlüssel.
 */
export type BagKind = 'food' | 'key';

/** NULL-sicher: fehlende/ungültige Metadaten ergeben 0 (sonst würde NOT NULL die Schlüssel-Erkennung kippen). */
const jsonFlag = (column: string, key: string) => `COALESCE(JSON_VALUE(${column}, '$.${key}') IN ('true', '1'), 0)`;
export const FOOD_SQL = (i = 'i', r = 'r') =>
    `(COALESCE(${r}.isFood, 0) = 1 OR ${jsonFlag(`${r}.metadata`, 'isFood')} OR ${jsonFlag(`${i}.customMetadata`, 'isFood')})`;
export const KEY_SQL = (i = 'i', r = 'r') =>
    `(NOT ${FOOD_SQL(i, r)} AND (${jsonFlag(`${r}.metadata`, 'isKey')} OR ${jsonFlag(`${i}.customMetadata`, 'isKey')}))`;

/** Essen, Schlüssel oder normales Item? */
export async function bagKindOf(db: Queryable, itemId: string): Promise<BagKind | null> {
    const [rows]: any = await db.execute(
        `SELECT ${FOOD_SQL()} AS isFood, ${KEY_SQL()} AS isKey FROM InventoryItems i LEFT JOIN Recipes r ON r.id = i.recipeId WHERE i.id = ?`,
        [itemId],
    );
    if (!rows[0]) return null;
    return Number(rows[0].isFood) ? 'food' : Number(rows[0].isKey) ? 'key' : null;
}

/** Alle Items einer Art im Hauptinventar eines Spielers (ohne aktiven Rucksack und Sonder-Items). */
export async function bagItems(db: Queryable, campaignId: string, userId: string, kind: BagKind): Promise<{ id: string; slotNumber: number; isTemporary: number }[]> {
    const [rows]: any = await db.execute(
        `SELECT i.id, i.slotNumber, i.isTemporary FROM InventoryItems i LEFT JOIN Recipes r ON r.id = i.recipeId
         WHERE i.campaignId = ? AND i.userId = ? AND i.inventoryName IS NULL AND i.isCurrentBackpack = 0 AND i.slotNumber >= 0
           AND ${kind === 'food' ? FOOD_SQL() : KEY_SQL()}`,
        [campaignId, userId],
    );
    return rows.map((row: any) => ({ id: row.id, slotNumber: Number(row.slotNumber), isTemporary: Number(row.isTemporary) }));
}

/**
 * Stellt die Beutel-Regel her: alle Essens-Items (bzw. Schlüssel) eines Spielers auf einen gemeinsamen Slot.
 * Gewählt wird der Slot, auf dem schon die meisten liegen (nicht temporär bevorzugt, sonst der kleinste).
 * Wird nach jedem Anlegen/Übertragen im Hauptinventar aufgerufen (saveItem, transfer).
 */
export async function normalizeBags(db: Queryable, campaignId: string, userId: string): Promise<void> {
    for (const kind of ['food', 'key'] as const) {
        const items = await bagItems(db, campaignId, userId, kind);
        if (items.length < 2) continue;
        const bySlot = new Map<number, { count: number; temporary: boolean }>();
        for (const item of items) {
            const entry = bySlot.get(item.slotNumber) ?? { count: 0, temporary: true };
            entry.count++;
            entry.temporary = entry.temporary && item.isTemporary === 1;
            bySlot.set(item.slotNumber, entry);
        }
        if (bySlot.size === 1 && items.every(i => i.isTemporary === 0)) continue;
        const [slot] = [...bySlot.entries()].sort(([slotA, a], [slotB, b]) =>
            Number(a.temporary) - Number(b.temporary) || b.count - a.count || slotA - slotB)[0];
        const ids = items.map(i => i.id);
        await db.execute(
            `UPDATE InventoryItems SET slotNumber = ?, isTemporary = 0 WHERE id IN (${ids.map(() => '?').join(',')})`,
            [slot, ...ids],
        );
    }
}

/** Anzahl belegter Slots (ein Beutel zählt einmal, da sich seine Items einen Slot teilen). */
export const countUsedSlots = (occupied: number[]) => new Set(occupied).size;

/** Ist der Slot frei und innerhalb der Kapazität? Ohne Grenze höchstens `MAX_PLAYER_INVENTORY_SIZE`, weil der Browser alle Plätze davor zeichnet. */
export async function isSlotFree(db: Queryable, campaignId: string, container: Container, slot: number, settings?: InventorySettings): Promise<boolean> {
    const capacity = await getCapacity(db, campaignId, container, settings);
    if (slot >= (Number.isFinite(capacity) ? capacity : MAX_PLAYER_INVENTORY_SIZE)) return false;
    return !(await getOccupiedSlots(db, campaignId, container)).includes(slot);
}

/**
 * Rucksack eines Spielers anlegen/wechseln (`itemId`) oder ablegen (null), danach die Plätze neu verteilen
 * (Überhang wird temporär). In einer Transaktion aufrufen.
 */
export async function changeBackpack(connection: PoolConnection, campaignId: string, userId: string, itemId: string | null): Promise<void> {
    const container = playerContainer(userId);
    const where = containerWhere(container);

    const [currentRows]: any = await connection.execute(
        'SELECT id FROM InventoryItems WHERE isCurrentBackpack = 1 AND campaignId = ? AND userId = ? LIMIT 1 FOR UPDATE', [campaignId, userId]);
    const current = currentRows[0];
    let droppedId: string | null = null;

    if (itemId === null) {
        if (!current) throw badRequest('No backpack active');
        await connection.execute('UPDATE InventoryItems SET isCurrentBackpack = 0 WHERE id = ?', [current.id]);
        droppedId = current.id;
    } else {
        const [rows]: any = await connection.execute('SELECT slotNumber FROM InventoryItems WHERE id = ? AND campaignId = ? AND userId = ?', [itemId, campaignId, userId]);
        if (!rows[0]) throw notFound('Item not found');
        if (current) await connection.execute('UPDATE InventoryItems SET isCurrentBackpack = 0, slotNumber = ? WHERE id = ?', [rows[0].slotNumber, current.id]);
        await connection.execute('UPDATE InventoryItems SET isCurrentBackpack = 1, slotNumber = -1, isTemporary = 0 WHERE id = ?', [itemId]);
    }

    const settings = await loadInventorySettings(connection, campaignId);
    const capacity = await getCapacity(connection, campaignId, container, settings);
    // Frei oder Gewichtsmodus: keine Platzgrenze (temporär im Gewichtsmodus berechnet das Lesen)
    if (isFreeInventory(settings) || !Number.isFinite(capacity)) {
        if (droppedId) {
            const slot = firstFreeSlot(await getOccupiedSlots(connection, campaignId, container), Number.POSITIVE_INFINITY) ?? 0;
            await connection.execute('UPDATE InventoryItems SET slotNumber = ?, isTemporary = 0 WHERE id = ?', [slot, droppedId]);
        }
        await connection.execute(`UPDATE InventoryItems SET isTemporary = 0 WHERE campaignId = ? AND ${where.sql}`, [campaignId, ...where.params]);
        return;
    }

    const occupied = await getOccupiedSlots(connection, campaignId, container, { excludeTemporary: true });
    const used = new Set(occupied);
    const freeSlots = Array.from({ length: capacity }, (_, i) => i).filter(s => !used.has(s));

    if (droppedId) {
        const slot = freeSlots.shift();
        if (slot !== undefined) {
            await connection.execute('UPDATE InventoryItems SET slotNumber = ?, isTemporary = 0 WHERE id = ?', [slot, droppedId]);
        } else {
            const highest = occupied.length > 0 ? Math.max(...occupied) : capacity - 1;
            await connection.execute('UPDATE InventoryItems SET slotNumber = ?, isTemporary = 1 WHERE id = ?', [highest + 1, droppedId]);
        }
    }
    if (freeSlots.length > 0) {
        const [tempRows]: any = await connection.execute(
            `SELECT id FROM InventoryItems WHERE campaignId = ? AND ${where.sql} AND isCurrentBackpack = 0 AND isTemporary = 1 ${droppedId ? 'AND id <> ?' : ''} ORDER BY slotNumber ASC`,
            droppedId ? [campaignId, ...where.params, droppedId] : [campaignId, ...where.params],
        );
        for (let i = 0; i < Math.min(freeSlots.length, tempRows.length); i++) {
            await connection.execute('UPDATE InventoryItems SET slotNumber = ?, isTemporary = 0 WHERE id = ?', [freeSlots[i], tempRows[i].id]);
        }
    }
    await connection.execute(
        `UPDATE InventoryItems SET isTemporary = 1 WHERE campaignId = ? AND ${where.sql} AND isCurrentBackpack = 0 AND isTemporary = 0 AND slotNumber >= ?`,
        [campaignId, ...where.params, capacity],
    );
}

/** Rucksäcke abgeschaltet: alle getragenen zurück ins Inventar legen. In einer Transaktion aufrufen. */
export async function dropAllBackpacks(connection: PoolConnection, campaignId: string): Promise<void> {
    const [rows]: any = await connection.execute('SELECT DISTINCT userId FROM InventoryItems WHERE campaignId = ? AND isCurrentBackpack = 1', [campaignId]);
    for (const row of rows) await changeBackpack(connection, campaignId, row.userId, null);
}

/** Positive Ganzzahl oder 400. */
export function toPositiveInt(value: unknown, field: string): number {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1) throw badRequest(`${field} must be a positive integer.`);
    return n;
}

export interface InventoryItemRow {
    id: string;
    campaignId: string;
    userId: string;
    recipeId: string | null;
    name: string;
    description: string;
    quantity: number;
    value: string;
    isCustom: number;
    inventoryName: string | null;
    slotNumber: number;
    isLocked: number;
    isTemporary: number;
    isCurrentBackpack: number;
    customMetadata: string | null;
}

export async function loadItem(db: Queryable, campaignId: string, itemId: unknown, forUpdate = false): Promise<InventoryItemRow> {
    if (typeof itemId !== 'string' || itemId === '') throw badRequest('itemId is required.');
    const [rows]: any = await db.execute(
        `SELECT * FROM InventoryItems WHERE id = ? AND campaignId = ? ${forUpdate ? 'FOR UPDATE' : ''}`,
        [itemId, campaignId],
    );
    if (!rows[0]) throw notFound('Item not found.');
    return rows[0];
}

/**
 * Darf der User dieses Item ändern?
 * DM: alles. Gruppeninventar: alle Mitglieder. Sonst nur der Besitzer.
 */
export function assertCanModifyItem(ctx: CampaignContext, item: Pick<InventoryItemRow, 'userId' | 'inventoryName'>): void {
    if (ctx.isDm || item.inventoryName !== null || item.userId === ctx.user.id) return;
    throw forbidden('You can only change your own items.');
}

/** Nur der Spieler selbst oder der DM. */
export function assertSelfOrDm(ctx: CampaignContext, playerName: string): void {
    if (!ctx.isDm && playerName !== ctx.username) throw forbidden('You can only change your own inventory.');
}

/**
 * Legt ein neues Item an. Ohne `slotNumber` wird der nächste freie Slot gesucht.
 * @returns ID des neuen Items
 */
export async function saveItem(
    connection: PoolConnection,
    campaignId: string,
    ownerUserId: string,
    itemData: any,
    settings?: InventorySettings,
): Promise<string> {
    if (!itemData?.name || typeof itemData.name !== 'string') throw badRequest('Item name is required.');

    const itemId: string = itemData.id || await generateId();
    const inventoryName = normalizeInventoryName(itemData.inventoryName);
    const quantity = itemData.quantity === undefined || itemData.quantity === null || itemData.quantity === ''
        ? 1
        : toPositiveInt(itemData.quantity, 'quantity');

    let slotNumber: number;
    let isTemporary = Boolean(itemData.isTemporary);
    const container = containerOf(inventoryName, ownerUserId);
    const requested = itemData.slotNumber === null || itemData.slotNumber === undefined ? null : Number(itemData.slotNumber) || 0;
    if (requested !== null && requested < 0) {
        // Sonder-Slots (z. B. aktiver Rucksack) unverändert übernehmen
        slotNumber = requested;
    } else if (requested !== null && await isSlotFree(connection, campaignId, container, requested, settings)) {
        slotNumber = requested;
    } else {
        // Kein Wunsch-Slot oder belegt/außerhalb der Kapazität → nächster freier Slot (nie zwei Items auf einem Slot)
        const slot = await findSlot(connection, campaignId, container, settings);
        slotNumber = slot.slot;
        isTemporary = slot.isTemporary;
    }

    await connection.execute(
        `INSERT INTO InventoryItems (
            id, campaignId, userId, recipeId, name, description,
            quantity, value, isCustom, inventoryName, slotNumber,
            isLocked, isTemporary, isCurrentBackpack, customMetadata
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            itemId,
            campaignId,
            ownerUserId,
            itemData.recipeId || null,
            itemData.name,
            itemData.description || '',
            quantity,
            itemData.value || 0,
            itemData.recipeId ? 0 : 1,
            inventoryName,
            slotNumber,
            (itemData.isLocked ?? true) ? 1 : 0,
            isTemporary ? 1 : 0,
            itemData.isCurrentBackpack ? 1 : 0,
            itemData.metadata || null,
        ],
    );

    // Essen/Schlüssel im Hauptinventar teilen sich einen Slot
    if (inventoryName === null) await normalizeBags(connection, campaignId, ownerUserId);

    return itemId;
}

/** Formatiert "G,S,C" als lesbaren Betrag. */
export function formatMoney(value: unknown): string {
    const [g = 0, s = 0, c = 0] = String(value ?? '0,0,0').split(',').map(v => Number(v) || 0);
    return `${g}G, ${s}S, ${c}C`;
}

/**
 * Inventarzeile (mit Rezeptdaten) in das Client-Format bringen.
 * `toImageUrl` erzeugt aus Rezept-ID und Bild-Hash die signierte Bild-URL (siehe services/images.ts).
 */
export function transformItem(item: any, toImageUrl?: (key: string | null) => string | null) {
    const { recipeImageKey, ...rest } = item;
    return {
        ...rest,
        image: (toImageUrl ? toImageUrl(recipeImageKey ?? null) : null) || '',
        name: item.name || item.recipeName,
        isFood: Boolean(item.recipeIsFood),
        isBackpack: Boolean(item.recipeIsBackpack),
        metadata: item.recipeMetadata || '',
        isCustom: Boolean(item.isCustom),
        customMetadata: item.customMetadata || '',
        isLocked: Boolean(item.isLocked),
        isTemporary: Boolean(item.isTemporary),
        isCurrentBackpack: Boolean(item.isCurrentBackpack),
    };
}

/** SELECT für Inventarlisten inkl. Rezeptdaten (Bild nur als Hash). */
export const INVENTORY_SELECT = `
    SELECT i.*,
           r.name AS recipeName, r.imageKey AS recipeImageKey,
           r.isFood AS recipeIsFood, r.isBackpack AS recipeIsBackpack, r.metadata AS recipeMetadata
    FROM InventoryItems i
    LEFT JOIN Recipes r ON i.recipeId = r.id`;

// ============================================================================= Munition („Köcher“)

/**
 * Munitionsplätze: Items im Hauptinventar eines Spielers auf den Slots `ammoSlotNumber(0…n-1)` (-100, -101, …).
 * Konfiguration in `inventorySettings.ammo` (Name, erlaubte Grimoire-Kategorien, Plätze je Username).
 * Negative Slots zählen nicht zur Kapazität (`getOccupiedSlots` filtert sie) und nie zu Beuteln.
 */
export const ammoOf = (settings: InventorySettings): Partial<AmmoSettings> | undefined =>
    (settings?.ammo && typeof settings.ammo === 'object') ? settings.ammo as Partial<AmmoSettings> : undefined;

/** Item muss ein Grimoire-Item aus einer Munitions-Kategorie sein, sonst 400. */
export async function assertAmmoItem(db: Queryable, item: Pick<InventoryItemRow, 'recipeId'>, settings: InventorySettings): Promise<void> {
    const ammo = ammoOf(settings);
    if (!ammo?.categoryIds?.length) throw badRequest('No ammunition is configured for this campaign.');
    if (!item.recipeId) throw badRequest('Only ammunition fits here.');
    const [rows]: any = await db.execute('SELECT categoryId FROM RecipeCategories WHERE recipeId = ?', [item.recipeId]);
    if (!isAmmoRecipe({ categoryIds: rows.map((row: any) => row.categoryId) }, ammo)) throw badRequest('Only ammunition fits here.');
}

/** Items auf Munitionsplätzen eines Spielers (Slot-Index → Item). */
export async function ammoItems(db: Queryable, campaignId: string, userId: string, forUpdate = false): Promise<{ id: string; recipeId: string | null; slotNumber: number; quantity: number; index: number }[]> {
    const [rows]: any = await db.execute(
        `SELECT id, recipeId, slotNumber, quantity FROM InventoryItems
         WHERE campaignId = ? AND userId = ? AND inventoryName IS NULL AND slotNumber <= ? AND slotNumber > ? ${forUpdate ? 'FOR UPDATE' : ''}`,
        [campaignId, userId, AMMO_SLOT_BASE, AMMO_SLOT_BASE - MAX_AMMO_SLOTS],
    );
    return rows.map((row: any) => ({ ...row, slotNumber: Number(row.slotNumber), quantity: Number(row.quantity), index: ammoSlotIndex(row.slotNumber)! }));
}

/**
 * Nach dem Speichern der Einstellungen: Munition auf Plätzen, die es nicht mehr gibt (weniger Plätze oder
 * Bereich entfernt), zurück ins Hauptinventar (nächster freier Slot, sonst temporär). Gibt die Anzahl zurück.
 */
export async function releaseAmmoOverflow(db: Queryable, campaignId: string, settings: InventorySettings, defaultSlots = 0): Promise<number> {
    const [rows]: any = await db.execute(
        `SELECT i.id, i.userId, i.slotNumber, u.username FROM InventoryItems i JOIN Users u ON u.id = i.userId AND u.campaignId = i.campaignId
         WHERE i.campaignId = ? AND i.inventoryName IS NULL AND i.slotNumber <= ? AND i.slotNumber > ?`,
        [campaignId, AMMO_SLOT_BASE, AMMO_SLOT_BASE - MAX_AMMO_SLOTS],
    );
    let moved = 0;
    for (const row of rows as any[]) {
        if ((ammoSlotIndex(row.slotNumber) ?? 0) < ammoSlotsFor(ammoOf(settings), row.username, defaultSlots)) continue;
        const slot = await findSlot(db, campaignId, playerContainer(row.userId), settings);
        await db.execute('UPDATE InventoryItems SET slotNumber = ?, isTemporary = ? WHERE id = ?', [slot.slot, slot.isTemporary ? 1 : 0, row.id]);
        moved++;
    }
    return moved;
}

/** Schlüssel `oldKey` in einem Objekt umbenennen (null, wenn nicht vorhanden). */
function renameKey<T>(map: Record<string, T> | undefined, oldKey: string, newKey: string): Record<string, T> | null {
    if (!map || typeof map !== 'object' || !(oldKey in map)) return null;
    const { [oldKey]: value, ...rest } = map;
    return { ...rest, [newKey]: value };
}

/** Username-Änderung: Munitionsplätze (`ammo.slots`) und Inventargröße (`playerSizes`) hängen am Username. */
export async function renamePlayerInventoryKeys(db: Queryable, campaignId: string, oldUsername: string, newUsername: string): Promise<void> {
    const settings = await loadInventorySettings(db, campaignId);
    const ammo = ammoOf(settings);
    const slots = renameKey(ammo?.slots, oldUsername, newUsername);
    const sizes = renameKey(settings.playerSizes as Record<string, number> | undefined, oldUsername, newUsername);
    const weights = renameKey(settings.playerWeights, oldUsername, newUsername);
    if (!slots && !sizes && !weights) return;
    const updated: InventorySettings = { ...settings };
    if (slots) updated.ammo = { ...ammo, slots };
    if (sizes) updated.playerSizes = sizes;
    if (weights) updated.playerWeights = weights;
    await db.execute('UPDATE Campaigns SET inventorySettings = ? WHERE id = ?', [JSON.stringify(updated), campaignId]);
}

/**
 * Vor dem Speichern bereinigen: `playerSizes` (nur ganze Zahlen 1 … MAX, leer entfällt) und
 * `ammo` (Kategorie-IDs, Plätze je Spieler 0 … MAX – fehlt = Standard der Vorlage; ohne Kategorie entfällt der Bereich).
 * Der Name kommt aus der Spielvorlage; ein mitgeschickter Name bleibt nur als Altwert erhalten.
 */
export function sanitizeInventorySettings(settings: unknown): InventorySettings {
    const s = (settings && typeof settings === 'object' ? { ...(settings as InventorySettings) } : {}) as InventorySettings;
    if ('playerSizes' in s) {
        const sizes: Record<string, number> = {};
        for (const [username, value] of Object.entries(s.playerSizes && typeof s.playerSizes === 'object' ? s.playerSizes as Record<string, unknown> : {})) {
            const n = Math.floor(Number(value));
            if (Number.isInteger(n) && n > 0) sizes[username] = Math.min(n, MAX_PLAYER_INVENTORY_SIZE);
        }
        if (Object.keys(sizes).length > 0) s.playerSizes = sizes; else delete s.playerSizes;
    }
    if ('weightDefault' in s) {
        const n = Number(s.weightDefault);
        if (s.weightDefault !== null && s.weightDefault !== undefined && (s.weightDefault as unknown) !== '' && Number.isFinite(n) && n > 0) {
            s.weightDefault = Math.min(Math.round(n * 100) / 100, MAX_CARRY_WEIGHT);
        } else delete s.weightDefault;
    }
    if ('playerWeights' in s) {
        const weights: Record<string, number> = {};
        for (const [username, value] of Object.entries(s.playerWeights && typeof s.playerWeights === 'object' ? s.playerWeights as Record<string, unknown> : {})) {
            const n = Number(value);
            if (value !== null && value !== '' && Number.isFinite(n) && n > 0) weights[username] = Math.min(Math.round(n * 100) / 100, MAX_CARRY_WEIGHT);
        }
        if (Object.keys(weights).length > 0) s.playerWeights = weights; else delete s.playerWeights;
    }
    if (s.backpack !== false) delete s.backpack;
    const ammo = ammoOf(s);
    if (!ammo) return s;
    const categoryIds = [...new Set((Array.isArray(ammo.categoryIds) ? ammo.categoryIds : []).filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 255))];
    if (categoryIds.length === 0) { delete s.ammo; return s; }
    const slots: Record<string, number> = {};
    for (const [username, value] of Object.entries(ammo.slots && typeof ammo.slots === 'object' ? ammo.slots : {})) {
        // Leer = Standard der Vorlage (Eintrag entfällt), 0 = bewusst keine Plätze
        if (value === null || value === undefined || (value as unknown) === '' || !Number.isFinite(Number(value))) continue;
        slots[username] = Math.max(0, Math.min(MAX_AMMO_SLOTS, Math.floor(Number(value))));
    }
    const name = typeof ammo.name === 'string' && ammo.name.trim() ? ammo.name.trim().slice(0, 50) : undefined;
    return { ...s, ammo: { ...(name ? { name } : {}), categoryIds, slots } as AmmoSettings };
}
