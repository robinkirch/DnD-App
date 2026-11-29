import type { PoolConnection } from 'mysql2/promise';
import type { Queryable, SqlParam } from '../db';
import { badRequest, forbidden, notFound } from '../httpError';
import { generateId, parseJson } from '../util';
import type { CampaignContext } from '../campaignAccess';

/**
 * Inventar-Logik (Kapazität, Slots, Container, Rechte).
 * Einzige Stelle für die Kapazitätsberechnung – früher dreifach in den Routen.
 *
 * Container:
 * - Spieler-Hauptinventar: `userId = <Spieler>` und `inventoryName IS NULL`
 * - Gruppeninventar: `inventoryName = <Name>` (gemeinsam für alle Mitglieder, userId egal)
 */

export type Container =
    | { kind: 'player'; userId: string }
    | { kind: 'group'; name: string };

export interface InventorySettings {
    type?: 'free' | 'limited' | string;
    defaultSize?: number;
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

/** Zusätzliche Slots durch den aktiven Rucksack eines Spielers. */
export async function backpackSlots(db: Queryable, campaignId: string, userId: string): Promise<number> {
    const [rows]: any = await db.execute(
        `SELECT r.metadata FROM InventoryItems i JOIN Recipes r ON i.recipeId = r.id
         WHERE i.campaignId = ? AND i.userId = ? AND i.isCurrentBackpack = 1 LIMIT 1`,
        [campaignId, userId],
    );
    if (!rows[0]) return 0;
    return Number(parseJson<any>(rows[0].metadata, {})?.slots) || 0;
}

/** Kapazität eines Containers (Infinity im Modus "free" für Spielerinventare). */
export async function getCapacity(db: Queryable, campaignId: string, container: Container, settings?: InventorySettings): Promise<number> {
    const s = settings ?? await loadInventorySettings(db, campaignId);
    if (container.kind === 'player') {
        if (isFreeInventory(s)) return Number.POSITIVE_INFINITY;
        return (Number(s.defaultSize) || 0) + await backpackSlots(db, campaignId, container.userId);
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

/** Ist der Slot frei und innerhalb der Kapazität? */
export async function isSlotFree(db: Queryable, campaignId: string, container: Container, slot: number, settings?: InventorySettings): Promise<boolean> {
    const capacity = await getCapacity(db, campaignId, container, settings);
    if (slot >= capacity) return false;
    return !(await getOccupiedSlots(db, campaignId, container)).includes(slot);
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
