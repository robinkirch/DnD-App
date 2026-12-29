import type { PoolConnection } from 'mysql2/promise';
import type { Queryable, SqlParam } from '../db';
import { badRequest, forbidden, notFound } from '../httpError';
import { generateId, parseJson } from '../util';
import type { CampaignContext } from '../campaignAccess';
import {
    MAX_BAG_SLOTS, bagAccepts, bagSlotLimit, bagsFor, freeBagSlot, layoutBags, pickBag, sanitizeBagList, sanitizePlayerBags, baseBags, sanitizeEquipSlots,
    type BagDef, type BagItem, type BagLayout, type PlayerBagSettings, type EffectiveBag,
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
    /** Beutel im Hauptinventar (Standard für alle Spieler, leer = `DEFAULT_BAGS`). */
    bags?: BagDef[];
    /** Abweichungen je Spieler (Key = Username). */
    playerBags?: Record<string, PlayerBagSettings>;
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
    const data = await effectiveItemData(db, campaignId, recipeIds);
    const base = playerWeightLimit(s, username);
    const limit = base === null ? null : base + (await backpackBonus(db, campaignId, userId)).weight;
    const field = rule.weightField;
    const { ids, total } = overweightItems(rows as { id: string; recipeId: string | null; slotNumber: number; quantity: number }[],
        item => (item.recipeId ? Number(data.get(item.recipeId)?.fields?.[field]) || 0 : 0), limit);
    return { total, limit, unit: rule.unit ?? 'kg', overweight: ids };
}

/** Username für `playerSizes`/`playerWeights`; ohne Einzelwerte keine Abfrage (null). */
async function usernameForSettings(db: Queryable, userId: string, settings: InventorySettings): Promise<string | null> {
    if (Object.keys({ ...settings.playerSizes, ...settings.playerWeights, ...settings.playerBags }).length === 0) return null;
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

// ============================================================================= Beutel (Hauptinventar eines Spielers)

/**
 * Beutel (Regeln in `@tavern/shared` → bags.ts): Jedes Item im Hauptinventar eines Spielers liegt in einem Beutel
 * (`InventoryItems.bagId`), `slotNumber` ist der Platz **im Beutel**. Was zu viel ist, wird beim Lesen berechnet
 * (`layoutBags`), nie gespeichert. Ohne gültigen Beutel (Altdaten, gelöschter Beutel, passt nicht mehr) sortiert
 * `ensureBags` die Items beim Lesen ein. Gruppeninventare haben keine Beutel. Munition (negative Slots), Geld und
 * der getragene Rucksack gehören zu keinem Beutel.
 *
 * Erkennung von Nahrung/Schlüssel wie im Frontend: Rezept-Flag `isFood` bzw. `isFood`/`isKey` in den Rezept- oder
 * Item-Metadaten. Nahrung hat Vorrang vor Schlüssel.
 */

/** NULL-sicher: fehlende/ungültige Metadaten ergeben 0 (sonst würde NOT NULL die Schlüssel-Erkennung kippen). */
const jsonFlag = (column: string, key: string) => `COALESCE(JSON_VALUE(${column}, '$.${key}') IN ('true', '1'), 0)`;
export const FOOD_SQL = (i = 'i', r = 'r') =>
    `(COALESCE(${r}.isFood, 0) = 1 OR ${jsonFlag(`${r}.metadata`, 'isFood')} OR ${jsonFlag(`${i}.customMetadata`, 'isFood')})`;
export const KEY_SQL = (i = 'i', r = 'r') =>
    `(NOT ${FOOD_SQL(i, r)} AND (${jsonFlag(`${r}.metadata`, 'isKey')} OR ${jsonFlag(`${i}.customMetadata`, 'isKey')}))`;

export interface PlayerBagItem extends BagItem {
    quantity: number;
}

export interface PlayerBags {
    username: string | null;
    bags: EffectiveBag[];
    /** Eigene Namen des Spielers (bagId → Name). */
    names: Record<string, string>;
    items: PlayerBagItem[];
    /** Gewicht statt Plätze? */
    weight: boolean;
    unit: string;
    /** Gesamtgrenze (Plätze oder Gewicht inkl. Rucksack), null = unbegrenzt. */
    total: number | null;
    backpack: { slots: number; weight: number };
    layout: BagLayout;
}

/** Beutel, Items und Belegung des Hauptinventars eines Spielers. */
export async function loadPlayerBags(db: Queryable, campaignId: string, userId: string, settings?: InventorySettings, forUpdate = false): Promise<PlayerBags> {
    const s = settings ?? await loadInventorySettings(db, campaignId);
    const [userRows]: any = await db.execute('SELECT username, bagNames FROM Users WHERE id = ?', [userId]);
    const username: string | null = userRows[0]?.username ?? null;
    const names = parseJson<Record<string, string>>(userRows[0]?.bagNames, {});
    const { rule, templateId } = await campaignInventoryRule(db, campaignId);
    const weight = rule.mode === 'weight' && !!templateId && !!rule.weightField && playerUsesWeight(rule.mode, s, username);
    const bags = bagsFor(s, username, weight);
    const backpack = await backpackBonus(db, campaignId, userId);

    const [rows]: any = await db.execute(
        `SELECT i.id, i.bagId, i.slotNumber, i.recipeId, i.quantity, i.equipSlot, ${FOOD_SQL()} AS isFood, ${KEY_SQL()} AS isKey,
                (SELECT GROUP_CONCAT(rc.categoryId) FROM RecipeCategories rc WHERE rc.recipeId = i.recipeId) AS categoryIds
         FROM InventoryItems i LEFT JOIN Recipes r ON r.id = i.recipeId
         WHERE i.campaignId = ? AND i.userId = ? AND i.inventoryName IS NULL AND i.isCurrentBackpack = 0 AND i.slotNumber >= 0
         ORDER BY i.slotNumber, i.id ${forUpdate ? 'FOR UPDATE' : ''}`,
        [campaignId, userId]);
    let weightOf = (_item: { recipeId: string | null; quantity: number }) => 0;
    if (weight) {
        const recipeIds = [...new Set<string>(rows.map((r: any) => r.recipeId).filter(Boolean))];
        const data = await effectiveItemData(db, campaignId, recipeIds);
        const field = rule.weightField!;
        weightOf = item => (item.recipeId ? (Number(data.get(item.recipeId)?.fields?.[field]) || 0) * Math.max(0, item.quantity) : 0);
    }
    const items: PlayerBagItem[] = (rows as any[]).map(row => {
        const quantity = Number(row.quantity) || 0;
        return {
            id: String(row.id),
            bagId: row.bagId ?? null,
            slot: Number(row.slotNumber) || 0,
            recipeId: row.recipeId ?? null,
            categoryIds: row.categoryIds ? String(row.categoryIds).split(',') : [],
            food: Number(row.isFood) === 1,
            key: Number(row.isKey) === 1,
            quantity,
            weight: weightOf({ recipeId: row.recipeId ?? null, quantity }),
            ...(row.equipSlot ? { equipped: true } : {}),
        };
    });
    let total: number | null;
    if (weight) {
        const base = playerWeightLimit(s, username);
        total = base === null ? null : base + backpack.weight;
    } else {
        total = isFreeInventory(s) ? null : playerBaseSize(s, username) + backpack.slots;
    }
    return { username, bags, names, items, weight, unit: rule.unit ?? 'kg', total, backpack, layout: layoutBags(bags, items, { total, weight }) };
}

/** Ausgerüstete Items in einem Beutel (zählen nicht, belegen aber einen Platz). */
export const equippedInBag = (items: readonly BagItem[], bagId: string) => items.filter(i => i.equipped && i.bagId === bagId).length;

/** Sitzt das Item richtig (gültiger Beutel, passt hinein, Platz innerhalb der eigenen Größe + ausgerüstete)? */
export function wellPlaced(pb: Pick<PlayerBags, 'bags' | 'weight' | 'items'>, item: BagItem): boolean {
    const bag = pb.bags.find(b => b.id === item.bagId);
    return !!bag && (item.equipped || bagAccepts(bag, item))
        && (pb.weight || item.slot < bagSlotLimit(bag, equippedInBag(pb.items, bag.id))) && item.slot < MAX_BAG_SLOTS;
}

/**
 * Beutel und Platz für ein Item wählen. Wunsch-Beutel gilt, wenn er das Item nimmt; Wunsch-Platz, wenn er dort frei ist.
 * `others` = alle übrigen Items des Hauptinventars.
 */
function choosePlace(pb: PlayerBags, item: BagItem, others: BagItem[], wish: { bagId?: string | null; slot?: number | null } = {}): { bagId: string; slot: number } {
    const layout = layoutBags(pb.bags, others, { total: pb.total, weight: pb.weight });
    const wished = pb.bags.find(b => b.id === wish.bagId);
    const bag = wished && bagAccepts(wished, item) ? wished : pickBag(pb.bags, layout, item, pb.weight);
    if (!bag) throw badRequest('This inventory has no bags.');
    const used = others.filter(o => o.bagId === bag.id).map(o => o.slot);
    const limit = bagSlotLimit(bag, equippedInBag(others, bag.id) + (item.equipped ? 1 : 0));
    // Wunsch-Platz nur im gewünschten Beutel; ohne Wunsch-Beutel (Altdaten) nur im ersten Beutel (dort lag es vorher)
    const slot = bag === wished || (!wished && bag === pb.bags[0]) ? wish.slot : null;
    const fits = slot !== null && slot !== undefined && Number.isInteger(slot) && slot >= 0 && slot < MAX_BAG_SLOTS
        && !used.includes(slot) && (pb.weight || slot < limit);
    return { bagId: bag.id, slot: fits ? slot : freeBagSlot(bag, used, pb.weight, equippedInBag(others, bag.id) + (item.equipped ? 1 : 0)) };
}

/**
 * Items ohne gültigen Platz einsortieren (Altdaten ohne Beutel, gelöschte oder geänderte Beutel, doppelte Plätze).
 * Items mit Beutel, die nur über die Gesamtgrenze gehen, bleiben, wo sie sind. Gibt den neuen Stand zurück.
 * Items im Beutel für alles behalten beim ersten Einsortieren ihren Platz (wie vorher im Raster).
 */
export async function ensureBags(db: Queryable, campaignId: string, userId: string, settings?: InventorySettings): Promise<PlayerBags> {
    const pb = await loadPlayerBags(db, campaignId, userId, settings, true);
    const placed: BagItem[] = [];
    const pending: BagItem[] = [];
    const taken = new Set<string>();
    for (const item of pb.items) {
        const key = `${item.bagId}:${item.slot}`;
        if (wellPlaced(pb, item) && !taken.has(key)) { taken.add(key); placed.push(item); }
        else pending.push(item);
    }
    if (pending.length === 0) return pb;
    for (const item of pending) {
        const place = choosePlace(pb, item, placed, { slot: item.slot, bagId: item.bagId && pb.bags.some(b => b.id === item.bagId) ? item.bagId : undefined });
        placed.push({ ...item, ...place });
        if (place.bagId === item.bagId && place.slot === item.slot) continue; // passt nirgends besser → bleibt (zu viel)
        await db.execute('UPDATE InventoryItems SET bagId = ?, slotNumber = ?, isTemporary = 0 WHERE id = ?', [place.bagId, place.slot, item.id]);
    }
    const items = pb.items.map(item => ({ ...item, ...(placed.find(p => p.id === item.id) ?? {}) })) as PlayerBagItem[];
    return { ...pb, items, layout: layoutBags(pb.bags, items, { total: pb.total, weight: pb.weight }) };
}

/**
 * Ein Item im Hauptinventar von `userId` (schon dort gespeichert) in einen Beutel legen: Wunsch-Beutel/-Platz,
 * sonst der passendste Beutel und der erste freie Platz darin. Gibt Beutel und Platz zurück.
 */
export async function placeItemInBag(db: Queryable, campaignId: string, userId: string, itemId: string, wish: { bagId?: string | null; slot?: number | null } = {}, settings?: InventorySettings): Promise<{ bagId: string; slot: number }> {
    const pb = await loadPlayerBags(db, campaignId, userId, settings, true);
    const item = pb.items.find(i => i.id === itemId) ?? await bagItemInfo(db, campaignId, itemId);
    const place = choosePlace(pb, item, pb.items.filter(i => i.id !== itemId), wish);
    await db.execute('UPDATE InventoryItems SET bagId = ?, slotNumber = ?, isTemporary = 0 WHERE id = ?', [place.bagId, place.slot, itemId]);
    return place;
}

/** Beutel-Angaben eines einzelnen Items (z. B. eines, das gerade auf einem Munitionsplatz liegt). */
export async function bagItemInfo(db: Queryable, campaignId: string, itemId: string): Promise<PlayerBagItem> {
    const [rows]: any = await db.execute(
        `SELECT i.id, i.recipeId, i.quantity, ${FOOD_SQL()} AS isFood, ${KEY_SQL()} AS isKey,
                (SELECT GROUP_CONCAT(rc.categoryId) FROM RecipeCategories rc WHERE rc.recipeId = i.recipeId) AS categoryIds
         FROM InventoryItems i LEFT JOIN Recipes r ON r.id = i.recipeId WHERE i.id = ? AND i.campaignId = ?`, [itemId, campaignId]);
    const row = rows[0] ?? {};
    return {
        id: itemId, bagId: null, slot: MAX_BAG_SLOTS, recipeId: row.recipeId ?? null,
        categoryIds: row.categoryIds ? String(row.categoryIds).split(',') : [],
        food: Number(row.isFood) === 1, key: Number(row.isKey) === 1, quantity: Number(row.quantity) || 0, weight: 0,
    };
}

/** Beutel-Stand für die Antwort von `…/capacity` (inkl. eigener Namen). */
export function bagStates(pb: PlayerBags) {
    return pb.bags.map((bag, index) => {
        const state = pb.layout.bags[index];
        return {
            id: bag.id, name: bag.name, ownName: pb.names[bag.id] ?? null, accepts: bag.accepts, categoryIds: bag.categoryIds,
            size: bag.size, count: bag.count, flat: bag.flat,
            ...(bag.overridden ? { overridden: true } : {}), ...(bag.own ? { own: true } : {}),
            used: state.used, counted: state.counted, free: Number.isFinite(state.free) ? state.free : null, extent: state.extent,
            ...(state.equipped ? { equipped: state.equipped } : {}),
        };
    });
}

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
    const [currentRows]: any = await connection.execute(
        'SELECT id FROM InventoryItems WHERE isCurrentBackpack = 1 AND campaignId = ? AND userId = ? LIMIT 1 FOR UPDATE', [campaignId, userId]);
    const current = currentRows[0];

    if (itemId === null) {
        if (!current) throw badRequest('No backpack active');
        // Abgelegt: kommt in einen Beutel (passt er nirgends, ist er zu viel)
        await connection.execute('UPDATE InventoryItems SET isCurrentBackpack = 0, slotNumber = ?, bagId = NULL, isTemporary = 0 WHERE id = ?', [MAX_BAG_SLOTS, current.id]);
        await placeItemInBag(connection, campaignId, userId, current.id);
        return;
    }
    const [rows]: any = await connection.execute('SELECT slotNumber, bagId FROM InventoryItems WHERE id = ? AND campaignId = ? AND userId = ? AND inventoryName IS NULL', [itemId, campaignId, userId]);
    if (!rows[0]) throw notFound('Item not found');
    await connection.execute('UPDATE InventoryItems SET isCurrentBackpack = 1, slotNumber = -1, bagId = NULL, isTemporary = 0 WHERE id = ?', [itemId]);
    if (current) {
        // Der alte Rucksack nimmt den Platz des neuen ein (passt er dort nicht, sortiert placeItemInBag ihn ein)
        await connection.execute('UPDATE InventoryItems SET isCurrentBackpack = 0, slotNumber = ?, bagId = NULL WHERE id = ?', [MAX_BAG_SLOTS, current.id]);
        await placeItemInBag(connection, campaignId, userId, current.id, { bagId: rows[0].bagId, slot: Number(rows[0].slotNumber) });
    }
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
    bagId?: string | null;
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
    // Hauptinventar eines Spielers: Beutel und Platz wählt placeItemInBag nach dem Anlegen
    const inBag = container.kind === 'player' && !itemData.isCurrentBackpack && (requested === null || requested >= 0);
    if (inBag) {
        slotNumber = MAX_BAG_SLOTS; // vorläufig, wird gleich gesetzt
        isTemporary = false;
    } else if (requested !== null && requested < 0) {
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
            isLocked, isTemporary, isCurrentBackpack, customMetadata, bagId
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
            null,
        ],
    );

    if (inBag) await placeItemInBag(connection, campaignId, ownerUserId, itemId, { bagId: itemData.bagId ?? null, slot: requested }, settings);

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
        await db.execute('UPDATE InventoryItems SET slotNumber = ?, bagId = NULL, isTemporary = 0 WHERE id = ?', [MAX_BAG_SLOTS, row.id]);
        await placeItemInBag(db, campaignId, row.userId, row.id, {}, settings);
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
    const bags = renameKey(settings.playerBags, oldUsername, newUsername);
    if (!slots && !sizes && !weights && !bags) return;
    const updated: InventorySettings = { ...settings };
    if (slots) updated.ammo = { ...ammo, slots };
    if (sizes) updated.playerSizes = sizes;
    if (weights) updated.playerWeights = weights;
    if (bags) updated.playerBags = bags;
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
    if ('equipSlots' in s) {
        const equipSlots = sanitizeEquipSlots(s.equipSlots);
        if (equipSlots) s.equipSlots = equipSlots; else delete s.equipSlots;
    }
    if ('bags' in s) {
        const bags = sanitizeBagList(s.bags);
        if (bags) s.bags = bags; else delete s.bags;
    }
    if ('playerBags' in s) {
        const playerBags = sanitizePlayerBags(s.playerBags, baseBags(s), !!s.bags); // ohne eigene Beutel hängt der Standard vom Modus ab
        if (playerBags) s.playerBags = playerBags; else delete s.playerBags;
    }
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
