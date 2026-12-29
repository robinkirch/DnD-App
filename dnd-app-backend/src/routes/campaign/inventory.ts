import type { Request } from 'express';
import type { PoolConnection } from 'mysql2/promise';
import { ammoSlotIndex, ammoSlotNumber, ammoSlotsFor, bagAccepts, bagSlotLimit, freeBagSlot, MAX_BAG_SLOTS, pickBag, ingredientTotal, isMoneyItemId, moneyItemId, MONEY_ITEM_PREFIX, recipePermission } from '@tavern/shared';
import {
    ammoMoveSchema, backpackSchema, bagNameSchema, craftingSchema, createInventoryItemSchema, moneySchema, moveItemSchema, setQuantitySchema,
    splitItemSchema, updateInventoryItemSchema, type FormerPlayer, type InventoryTarget, type z,
} from '@tavern/shared/schemas';
import { getUserByName } from '../../util';
import { withTransaction, type Queryable } from '../../db';
import { badRequest, forbidden, HttpError, notFound } from '../../httpError';
import { customLogger, itemRef, userRef } from '../../logService';
import { assertCampaignDm, ctxOf, type CampaignContext } from '../../campaignAccess';
import { baseUrlOf, imageUrlFactory } from '../../services/images';
import { campaignMemberNames } from '../../services/campaignMembers';
import { loadPlayerPermissions } from '../../services/permissions';
import {
    ammoItems, ammoOf, assertAmmoItem, equippedInBag, wellPlaced, assertCanModifyItem, assertGroupInventoryExists, assertSelfOrDm, bagStates, changeBackpack, containerWhere, ensureBags, findSlot, firstFreeSlot,
    bagItemInfo, formatMoney, getCapacity, getOccupiedSlots, INVENTORY_SELECT, isFreeInventory, loadInventorySettings, loadItem, loadPlayerBags, placeItemInBag,
    normalizeInventoryName, playerContainer, sameContainer, saveItem, transformItem, type Container, type InventoryItemRow, type InventorySettings, type PlayerBags,
} from '../../services/inventory';
import { documentedRouter } from '../../http/documentedRouter';
import { templateAmmoDefault } from '../../services/templates';
import { schemas } from '../../docs/openapi';

/**
 * Inventar einer Kampagne.
 *
 * Container: Hauptinventar eines Spielers oder ein Gruppeninventar (`inventorySettings.additionalInventories`).
 * Rechte: eigene Items und Gruppeninventare – alle Mitglieder; fremde Spielerinventare ansehen/ändern,
 * Items an Spieler vergeben – nur der DM. Items an andere Spieler **verschieben** darf jeder Besitzer.
 */
const r = documentedRouter('/campaigns/:campaignId', { tags: ['Inventory'] });

const recipeImageUrls = (req: Request, _ctx: CampaignContext) => imageUrlFactory(baseUrlOf(req));

/**
 * Beutel des Hauptinventars eines Spielers; sortiert vorher Items ohne gültigen Platz ein (nur dann mit Transaktion).
 */
async function playerBagsOf(ctx: CampaignContext, userId: string, settings?: InventorySettings): Promise<PlayerBags> {
    const pb = await loadPlayerBags(ctx.pool, ctx.campaignId, userId, settings);
    const seen = new Set<string>();
    const clean = pb.items.every(item => {
        const key = `${item.bagId}:${item.slot}`;
        const ok = !seen.has(key) && wellPlaced(pb, item);
        seen.add(key);
        return ok;
    });
    if (clean) return pb;
    return withTransaction(ctx.pool, connection => ensureBags(connection, ctx.campaignId, userId, settings));
}

/**
 * Items eines Containers inkl. Rezeptdaten (ohne Geld-Item).
 * Hauptinventar eines Spielers: `isTemporary` = zu viel (passt nicht in den Beutel, über dessen Größe oder über die
 * Gesamtgrenze an Plätzen bzw. Gewicht); wird beim Lesen berechnet, nicht gespeichert.
 */
async function listItems(req: Request, ctx: CampaignContext, container: Container) {
    const pb = container.kind === 'player' ? await playerBagsOf(ctx, container.userId) : null;
    const where = containerWhere(container, 'i');
    const [rows]: any = await ctx.pool.execute(`${INVENTORY_SELECT} WHERE i.campaignId = ? AND ${where.sql}`, [ctx.campaignId, ...where.params]);
    const toUrl = recipeImageUrls(req, ctx);
    const items = rows.filter((item: any) => !isMoneyItemId(item.id)).map((item: any) => transformItem(item, toUrl));
    if (!pb) return items;
    return items.map((item: any) => ({ ...item, isTemporary: pb.layout.over.has(String(item.id)) }));
}

/** Grimoire-User zu einem Username dieser Kampagne (eigener User ohne Abfrage). */
const userOf = (db: Queryable, ctx: CampaignContext, username: string) =>
    username === ctx.username ? Promise.resolve(ctx.user) : getUserByName(db, username, ctx.campaignId);

/** Ziel-Container aus `{ kind, username | name }`. Gruppeninventare müssen existieren. */
async function resolveTarget(db: Queryable, ctx: CampaignContext, target: InventoryTarget, settings: InventorySettings, fallbackOwner: string) {
    if (target.kind === 'group') {
        assertGroupInventoryExists(settings, target.name);
        return { container: { kind: 'group', name: target.name } as Container, ownerUserId: fallbackOwner, label: target.name };
    }
    const user = await userOf(db, ctx, target.username);
    return { container: playerContainer(user.id), ownerUserId: user.id, label: `${userRef(user.id)}'s inventory` };
}

const containerOfItem = (item: Pick<InventoryItemRow, 'userId' | 'inventoryName'>): Container =>
    item.inventoryName === null ? playerContainer(item.userId) : { kind: 'group', name: item.inventoryName };

// ============================================================================= Lesen

r.get('/inventory', {
    summary: 'Eigenes Hauptinventar',
    response: { schema: schemas.InventoryItem.array() },
}, async (req, res) => {
    const ctx = ctxOf(req);
    res.json(await listItems(req, ctx, playerContainer(ctx.user.id)));
});

r.get('/inventory/groups/:groupName', {
    summary: 'Gruppeninventar',
    description: 'Gemeinsames Inventar aller Mitglieder (Name aus `inventorySettings.additionalInventories`).',
    response: { schema: schemas.InventoryItem.array() },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { groupName } = req.params as { groupName: string };
    res.json(await listItems(req, ctx, { kind: 'group', name: groupName }));
});

r.get('/inventory/former-players', {
    summary: 'Entfernte Spieler mit Items oder Geld (nur DM)',
    description: 'Ihre Items liefert `GET …/inventory/players/:username`, verschieben wie gewohnt mit `POST …/inventory/items/:itemId/move`.',
    response: { schema: schemas.FormerPlayer.array() },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    // Usernames sind in der DB unabhängig von Groß-/Kleinschreibung
    const members = new Set([ctx.username, ...await campaignMemberNames(ctx.campaignId)].map(name => name.toLowerCase()));
    const [rows]: any = await ctx.pool.execute(
        `SELECT u.username, u.characterName, i.id, i.value FROM Users u
         JOIN InventoryItems i ON i.userId = u.id AND i.campaignId = u.campaignId AND i.inventoryName IS NULL
         WHERE u.campaignId = ? ORDER BY u.username`,
        [ctx.campaignId]);
    const former = new Map<string, FormerPlayer>();
    for (const row of rows) {
        if (members.has(row.username.toLowerCase())) continue;
        const entry = former.get(row.username) ?? { username: row.username, characterName: row.characterName ?? null, items: 0, money: '0,0,0' };
        if (isMoneyItemId(row.id)) entry.money = row.value || '0,0,0';
        else entry.items++;
        former.set(row.username, entry);
    }
    res.json([...former.values()].filter(p => p.items > 0 || /[1-9]/.test(p.money)));
});

r.get('/inventory/players/:username', {
    summary: 'Hauptinventar eines Spielers',
    description: 'Nur der Spieler selbst oder der DM.',
    response: { schema: schemas.InventoryItem.array() },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { username } = req.params as { username: string };
    assertSelfOrDm(ctx, username);
    const user = await userOf(ctx.pool, ctx, username);
    res.json(await listItems(req, ctx, playerContainer(user.id)));
});

r.get('/inventory/players/:username/capacity', {
    summary: 'Kapazität des Hauptinventars eines Spielers',
    description: 'Nur der Spieler selbst oder der DM. `capacity` null = unbegrenzt (Modus "free").',
    response: { schema: schemas.Capacity },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { username } = req.params as { username: string };
    assertSelfOrDm(ctx, username);

    const user = await userOf(ctx.pool, ctx, username);
    const settings = await loadInventorySettings(ctx.pool, ctx.campaignId);
    const pb = await playerBagsOf(ctx, user.id, settings);
    res.json({
        capacity: pb.weight ? null : pb.total,
        freeMode: isFreeInventory(settings),
        usedSlots: pb.weight ? pb.items.length : pb.layout.used,
        backpackSlots: pb.backpack.slots,
        backpackWeight: pb.backpack.weight,
        mode: pb.weight ? 'weight' : 'slots',
        ...(pb.weight ? { weight: { total: pb.layout.used, limit: pb.total, unit: pb.unit, overweight: pb.layout.over.size } } : {}),
        bags: bagStates(pb),
    });
});

r.put('/inventory/players/:username/bags/:bagId', {
    live: 'inventory',
    summary: 'Eigenen Namen eines Beutels setzen',
    description: 'Nur der Spieler selbst oder der DM. `name: null` oder leer = Name aus den Einstellungen.',
    body: bagNameSchema,
    response: { status: 204 },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { username, bagId } = req.params as { username: string; bagId: string };
    assertSelfOrDm(ctx, username);
    const { name } = req.body as z.output<typeof bagNameSchema>;
    await withTransaction(ctx.pool, async connection => {
        const user = await userOf(connection, ctx, username);
        const pb = await loadPlayerBags(connection, ctx.campaignId, user.id);
        if (!pb.bags.some(bag => bag.id === bagId)) throw notFound('Bag not found.');
        const names = Object.fromEntries(Object.entries(pb.names).filter(([id]) => id !== bagId && pb.bags.some(bag => bag.id === id)));
        if (name) names[bagId] = name;
        await connection.execute('UPDATE Users SET bagNames = ? WHERE id = ?', [Object.keys(names).length > 0 ? JSON.stringify(names) : null, user.id]);
    });
    res.status(204).end();
});

// ============================================================================= Geld

r.get('/inventory/money', {
    summary: 'Eigenes Geld',
    response: { schema: schemas.Money },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const id = moneyItemId(ctx.username, ctx.campaignId);
    const [rows]: any = await ctx.pool.execute('SELECT value FROM InventoryItems WHERE campaignId = ? AND userId = ? AND id = ?', [ctx.campaignId, ctx.user.id, id]);
    res.json({ id, value: rows[0]?.value ?? '0,0,0' });
});

r.put('/inventory/money', {
    live: 'inventory',
    summary: 'Eigenes Geld setzen',
    body: moneySchema,
    response: { schema: schemas.Money },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const parts = (req.body as z.output<typeof moneySchema>).value.split(',').map(v => Number(v.trim() || 0));
    if (parts.some(n => !Number.isInteger(n) || n < 0)) throw badRequest('Money values must be non-negative integers.');
    const value = parts.join(',');
    const id = moneyItemId(ctx.username, ctx.campaignId);

    await withTransaction(ctx.pool, async connection => {
        const [rows]: any = await connection.execute('SELECT value FROM InventoryItems WHERE id = ? AND campaignId = ? FOR UPDATE', [id, ctx.campaignId]);
        if (rows[0]) {
            await connection.execute('UPDATE InventoryItems SET value = ? WHERE id = ? AND campaignId = ?', [value, id, ctx.campaignId]);
        } else {
            await connection.execute(
                `INSERT INTO InventoryItems (id, campaignId, userId, recipeId, name, description, quantity, value, isCustom,
                    inventoryName, slotNumber, isLocked, isTemporary, isCurrentBackpack, customMetadata)
                 VALUES (?, ?, ?, NULL, 'Money', '', 1, ?, 1, NULL, ?, 1, 0, 0, NULL)`,
                [id, ctx.campaignId, ctx.user.id, value, Number(MONEY_ITEM_PREFIX)],
            );
        }
        await customLogger({ level: 'info', message: `${userRef(ctx.user.id)}'s money: ${formatMoney(rows[0]?.value ?? '0,0,0')} -> ${formatMoney(value)}`, user: ctx.user, pool: connection, campaignId: ctx.campaignId });
    });
    res.json({ id, value });
});

// ============================================================================= Crafting

/** Spieler dürfen nur Rezepte herstellen, die sie vollständig kennen (Stufe `full`). Der DM immer. */
async function assertCanCraft(db: Queryable, ctx: CampaignContext, recipeId: string): Promise<void> {
    if (ctx.isDm) return;
    const permissions = await loadPlayerPermissions(db, ctx.user.id);
    const [categoryRows]: any = await db.execute('SELECT categoryId FROM RecipeCategories WHERE recipeId = ?', [recipeId]);
    if (recipePermission({ id: recipeId, categoryIds: categoryRows.map((row: any) => row.categoryId) }, permissions) !== 'full') {
        throw forbidden('You do not know this recipe well enough to craft it.');
    }
}

/** Stapel eines Rezept-Items in einem Container (gesperrt für die Transaktion), kleinste zuerst. */
async function lockStacks(db: Queryable, campaignId: string, container: Container, recipeId: string): Promise<{ id: string; quantity: number }[]> {
    const where = containerWhere(container);
    const [stacks]: any = await db.execute(
        `SELECT id, quantity FROM InventoryItems WHERE campaignId = ? AND ${where.sql} AND recipeId = ? AND isCurrentBackpack = 0
         ORDER BY quantity ASC FOR UPDATE`,
        [campaignId, ...where.params, recipeId],
    );
    return stacks.map((s: any) => ({ id: s.id, quantity: Number(s.quantity) }));
}

/** Nimmt `amount` aus den Stapeln (Stapel, die leer werden, werden gelöscht). */
async function takeFromStacks(db: Queryable, stacks: { id: string; quantity: number }[], amount: number): Promise<void> {
    let remaining = amount;
    for (const stack of stacks) {
        if (remaining <= 0) break;
        const take = Math.min(remaining, stack.quantity);
        remaining -= take;
        if (take >= stack.quantity) await db.execute('DELETE FROM InventoryItems WHERE id = ?', [stack.id]);
        else await db.execute('UPDATE InventoryItems SET quantity = quantity - ? WHERE id = ?', [take, stack.id]);
    }
}

const sumOf = (stacks: { quantity: number }[]) => stacks.reduce((sum, s) => sum + s.quantity, 0);

r.post('/inventory/craft', {
    live: 'inventory',
    summary: 'Rezept herstellen',
    description: 'Zieht die Zutaten (× `quantity`) aus dem eigenen Hauptinventar ab (auch über mehrere Stapel) und legt das Ergebnis dort ab. '
        + 'Fehlt eine Zutat im eigenen Inventar, kann der Rest über `sources` (Zutat-ID → Gruppeninventar) aus genau einem Gruppeninventar kommen; '
        + 'das eigene Inventar wird immer zuerst genutzt. Bruch-Mengen werden über alle Herstellungen summiert und aufgerundet. Spieler brauchen die Stufe `full`.',
    body: craftingSchema,
    response: { status: 201, schema: schemas.ItemId },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { recipeId, quantity: times, sources = {} } = req.body as z.output<typeof craftingSchema>;

    const itemId = await withTransaction(ctx.pool, async connection => {
        const [recipeRows]: any = await connection.execute('SELECT id, name, value FROM Recipes WHERE id = ?', [recipeId]);
        const recipe = recipeRows[0];
        if (!recipe) throw notFound('Recipe not found');
        await assertCanCraft(connection, ctx, recipeId);

        const ownContainer = playerContainer(ctx.user.id);
        const [components]: any = await connection.execute('SELECT componentRecipeId, quantity FROM RecipeComponents WHERE parentRecipeId = ?', [recipeId]);
        let settings: InventorySettings | null = null;
        const fromGroups: string[] = [];

        for (const component of components) {
            const ingredientId = String(component.componentRecipeId);
            const needed = ingredientTotal(component.quantity, times);
            const ownStacks = await lockStacks(connection, ctx.campaignId, ownContainer, ingredientId);
            const fromOwn = Math.min(needed, sumOf(ownStacks));
            const missing = needed - fromOwn;

            // Rest aus einem Gruppeninventar – nur wenn der Aufrufer es ausdrücklich gewählt hat
            let groupStacks: { id: string; quantity: number }[] = [];
            if (missing > 0) {
                const group = sources[ingredientId];
                if (!group) throw badRequest(`Insufficient components: ${ingredientId}`);
                settings ??= await loadInventorySettings(connection, ctx.campaignId);
                assertGroupInventoryExists(settings, group);
                groupStacks = await lockStacks(connection, ctx.campaignId, { kind: 'group', name: group }, ingredientId);
                if (sumOf(groupStacks) < missing) {
                    throw badRequest(`Insufficient components in group inventory "${group}": ${ingredientId}`);
                }
                fromGroups.push(`${missing}× from "${group}"`);
            }

            await takeFromStacks(connection, ownStacks, fromOwn);
            if (missing > 0) await takeFromStacks(connection, groupStacks, missing);
        }

        const own = containerWhere(ownContainer);
        const [existing]: any = await connection.execute(
            `SELECT id FROM InventoryItems WHERE campaignId = ? AND ${own.sql} AND recipeId = ? AND isCurrentBackpack = 0 LIMIT 1`,
            [ctx.campaignId, ...own.params, recipeId],
        );
        let id: string;
        if (existing[0]) {
            await connection.execute('UPDATE InventoryItems SET quantity = quantity + ? WHERE id = ?', [times, existing[0].id]);
            id = existing[0].id;
        } else {
            id = await saveItem(connection, ctx.campaignId, ctx.user.id, { recipeId, name: recipe.name, quantity: times, value: recipe.value || '', inventoryName: null });
        }
        const groupNote = fromGroups.length > 0 ? ` (ingredients: ${fromGroups.join(', ')})` : '';
        await customLogger({ level: 'info', message: `${userRef(ctx.user.id)} crafted ${times > 1 ? `${times}× ` : ''}item ${itemRef({ name: recipe.name, recipeId })}${groupNote}`, user: ctx.user, pool: connection, campaignId: ctx.campaignId });
        return id;
    });
    res.status(201).json({ itemId });
});

// ============================================================================= Items

r.post('/inventory/items', {
    live: 'inventory',
    summary: 'Item anlegen',
    description: 'Im eigenen Hauptinventar oder in einem Gruppeninventar (`inventoryName`). Mit `owner` (nur DM) ins Hauptinventar eines Spielers. Ohne `slotNumber` nächster freier Slot.',
    body: createInventoryItemSchema,
    response: { status: 201, schema: schemas.ItemId },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const input = req.body as z.output<typeof createInventoryItemSchema>;

    const itemId = await withTransaction(ctx.pool, async connection => {
        const settings = await loadInventorySettings(connection, ctx.campaignId);
        let ownerId = ctx.user.id;
        let data: Record<string, unknown> = input;
        let location: string;

        if (input.owner && input.owner !== ctx.username) {
            assertCampaignDm(ctx, 'Only the DM can give items to other players.');
            const owner = await getUserByName(connection, input.owner, ctx.campaignId);
            ownerId = owner.id;
            // Hauptinventar des Spielers; ein Wunsch-Slot wird übernommen, wenn er frei ist (saveItem prüft)
            data = { ...input, inventoryName: null };
            location = `${userRef(owner.id)}'s inventory`;
        } else {
            const group = normalizeInventoryName(input.inventoryName);
            if (group !== null) assertGroupInventoryExists(settings, group);
            location = group ?? `${userRef(ctx.user.id)}'s inventory`;
        }

        const id = await saveItem(connection, ctx.campaignId, ownerId, data, settings);
        await customLogger({ level: 'info', message: `Item ${itemRef({ name: input.name, recipeId: input.recipeId })} added by ${userRef(ctx.user.id)} in ${location}`, user: ctx.user, pool: connection, campaignId: ctx.campaignId });
        return id;
    });
    res.status(201).json({ itemId });
});

r.put('/inventory/items/:itemId', {
    live: 'inventory',
    summary: 'Item ändern',
    description: 'Besitzer, Gruppeninventar (alle Mitglieder) oder DM.',
    body: updateInventoryItemSchema,
    response: { schema: schemas.ItemId },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { itemId } = req.params as { itemId: string };
    const input = req.body as z.output<typeof updateInventoryItemSchema>;

    await withTransaction(ctx.pool, async connection => {
        const item = await loadItem(connection, ctx.campaignId, itemId, true);
        assertCanModifyItem(ctx, item);
        const inventoryName = normalizeInventoryName(input.inventoryName);
        if (inventoryName !== null && inventoryName !== item.inventoryName) {
            assertGroupInventoryExists(await loadInventorySettings(connection, ctx.campaignId), inventoryName);
        }
        const quantity = input.quantity ?? item.quantity;

        await connection.execute(
            `UPDATE InventoryItems SET name = ?, description = ?, quantity = ?, value = ?, isCustom = ?, inventoryName = ?,
                slotNumber = ?, isLocked = ?, isTemporary = ?, isCurrentBackpack = ?, customMetadata = ? WHERE id = ? AND campaignId = ?`,
            [
                // Rezept-Verknüpfung, Temporär-Status und Wert bleiben erhalten, wenn sie nicht mitkommen; den Rucksack ändert nur PUT …/backpack
                input.name, input.description || '', quantity, input.value === undefined ? (item.value ?? '') : (input.value ?? ''), item.recipeId ? 0 : 1, inventoryName,
                input.slotNumber ?? item.slotNumber ?? 0, (input.isLocked ?? Boolean(item.isLocked)) ? 1 : 0,
                (input.isTemporary ?? Boolean(item.isTemporary)) ? 1 : 0,
                item.isCurrentBackpack ? 1 : 0,
                input.metadata === undefined || input.metadata === null || input.metadata === ''
                    ? null : (typeof input.metadata === 'string' ? input.metadata : JSON.stringify(input.metadata)),
                item.id, ctx.campaignId,
            ],
        );
        await customLogger({ level: 'info', message: `Item ${itemRef({ name: input.name, recipeId: item.recipeId })} updated by ${userRef(ctx.user.id)}: ${item.quantity} -> ${quantity}`, user: ctx.user, pool: connection, campaignId: ctx.campaignId });
    });
    res.json({ itemId });
});

r.delete('/inventory/items/:itemId', {
    live: 'inventory',
    summary: 'Item löschen',
    description: 'Besitzer, Gruppeninventar (alle Mitglieder) oder DM.',
    response: { status: 204 },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { itemId } = req.params as { itemId: string };
    await withTransaction(ctx.pool, async connection => {
        const item = await loadItem(connection, ctx.campaignId, itemId, true);
        assertCanModifyItem(ctx, item);
        await connection.execute('DELETE FROM InventoryItems WHERE id = ? AND campaignId = ?', [item.id, ctx.campaignId]);
        const location = item.inventoryName ?? `${userRef(item.userId)}'s inventory`;
        await customLogger({ level: 'warn', message: `Item ${itemRef(item)} deleted by ${userRef(ctx.user.id)} in ${location}`, user: ctx.user, pool: connection, campaignId: ctx.campaignId });
    });
    res.status(204).end();
});

r.patch('/inventory/items/:itemId/quantity', {
    live: 'inventory',
    summary: 'Menge eines Stapels setzen',
    body: setQuantitySchema,
    response: { schema: schemas.ItemId },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { itemId } = req.params as { itemId: string };
    const { quantity } = req.body as z.output<typeof setQuantitySchema>;
    await withTransaction(ctx.pool, async connection => {
        const item = await loadItem(connection, ctx.campaignId, itemId, true);
        assertCanModifyItem(ctx, item);
        await connection.execute('UPDATE InventoryItems SET quantity = ? WHERE id = ?', [quantity, item.id]);
        await customLogger({ level: 'info', message: `Quantity of item ${itemRef(item)} changed from ${item.quantity} to ${quantity} by ${userRef(ctx.user.id)}`, user: ctx.user, pool: connection, campaignId: ctx.campaignId });
    });
    res.json({ itemId });
});

/** Verschieben in einen anderen Container: stapeln, sonst Gruppe: nächster freier Slot (403 wenn voll), Spieler: passender Beutel. */
async function transfer(connection: PoolConnection, ctx: CampaignContext, item: InventoryItemRow, container: Container, ownerUserId: string, label: string, settings: InventorySettings, wish: { bagId?: string | null; slot?: number | null } = {}) {
    if (item.isCurrentBackpack) throw badRequest('Unequip the backpack before moving it.');
    const where = containerWhere(container);
    const match = item.recipeId
        ? { sql: 'recipeId = ?', params: [item.recipeId] }
        : { sql: 'isCustom = 1 AND name = ? AND value = ?', params: [item.name, item.value] };
    const [stackRows]: any = await connection.execute(
        `SELECT id FROM InventoryItems WHERE campaignId = ? AND ${where.sql} AND ${match.sql} AND isCurrentBackpack = 0 AND slotNumber >= 0 LIMIT 1`,
        [ctx.campaignId, ...where.params, ...match.params],
    );
    const from = `[${userRef(item.userId)}, ${item.inventoryName ?? 'default'}]`;
    const log = () => customLogger({ level: 'info', message: `Item ${itemRef(item)} (${item.quantity}) moved by ${userRef(ctx.user.id)} from ${from} to ${label}`, user: ctx.user, pool: connection, campaignId: ctx.campaignId });

    if (stackRows[0]) {
        await connection.execute('DELETE FROM InventoryItems WHERE id = ?', [item.id]);
        await connection.execute('UPDATE InventoryItems SET quantity = quantity + ? WHERE id = ?', [item.quantity, stackRows[0].id]);
        await log();
        return { result: 'stacked' as const };
    }

    if (container.kind === 'player') {
        // Hauptinventar: in den passenden Beutel (Wunsch-Beutel/-Platz, wenn er passt); ist alles voll, ist es zu viel
        await connection.execute('UPDATE InventoryItems SET userId = ?, inventoryName = NULL, slotNumber = ?, bagId = NULL, isTemporary = 0, equipSlot = NULL WHERE id = ?',
            [ownerUserId, MAX_BAG_SLOTS, item.id]);
        const place = await placeItemInBag(connection, ctx.campaignId, ownerUserId, item.id, wish, settings);
        await log();
        return { result: 'transferred' as const, slot: place.slot, bagId: place.bagId };
    }
    const capacity = await getCapacity(connection, ctx.campaignId, container, settings);
    const slot = firstFreeSlot(await getOccupiedSlots(connection, ctx.campaignId, container), capacity);
    if (slot === undefined) throw new HttpError(403, 'Target inventory full.');
    await connection.execute('UPDATE InventoryItems SET userId = ?, inventoryName = ?, slotNumber = ?, bagId = NULL, isTemporary = 0, equipSlot = NULL WHERE id = ?',
        [ownerUserId, container.name, slot, item.id]);
    await log();
    return { result: 'transferred' as const, slot };
}

r.post('/inventory/items/:itemId/move', {
    live: 'inventory',
    summary: 'Item verschieben',
    description: [
        '`target`: `{ kind: "player", username }` (Hauptinventar, auch das eigene) oder `{ kind: "group", name }`.',
        'Gleicher Container: `slot` ist Pflicht (außer im Hauptinventar: ohne `slot` erster freier Platz im Beutel) – leerer Slot = verschieben, gleiches Item = stapeln, sonst tauschen.',
        'Hauptinventar eines Spielers: `bagId` = Beutel (Standard: der bisherige), `slot` = Platz im Beutel; 400, wenn der Beutel das Item nicht nimmt.',
        'Anderer Container: stapeln, sonst Gruppeninventar: nächster freier Slot (403 wenn voll), Hauptinventar: passender Beutel (ist alles voll, ist das Item zu viel).',
    ].join(' '),
    body: moveItemSchema,
    response: { schema: schemas.MoveResult },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { itemId } = req.params as { itemId: string };
    const { target, slot, bagId } = req.body as z.output<typeof moveItemSchema>;

    const result = await withTransaction(ctx.pool, async connection => {
        const item = await loadItem(connection, ctx.campaignId, itemId, true);
        assertCanModifyItem(ctx, item);
        const settings = await loadInventorySettings(connection, ctx.campaignId);
        const resolved = await resolveTarget(connection, ctx, target, settings, item.userId);

        if (!sameContainer(item, resolved.container)) {
            return transfer(connection, ctx, item, resolved.container, resolved.ownerUserId, resolved.label, settings, { bagId, slot });
        }

        if (resolved.container.kind === 'player') return moveInBags(connection, ctx, item, resolved.ownerUserId, settings, bagId ?? null, slot ?? null);
        if (slot === null || slot === undefined) throw badRequest('slot is required when moving within the same inventory.');

        const where = containerWhere(resolved.container);
        const [targetRows]: any = await connection.execute(
            `SELECT * FROM InventoryItems WHERE campaignId = ? AND ${where.sql} AND slotNumber = ? AND isCurrentBackpack = 0`,
            [ctx.campaignId, ...where.params, slot],
        );
        if (targetRows.some((row: InventoryItemRow) => row.id === item.id)) return { result: 'unchanged' as const };
        if (targetRows.length === 0) {
            await connection.execute('UPDATE InventoryItems SET slotNumber = ?, isTemporary = 0 WHERE id = ?', [slot, item.id]);
            return { result: 'moved' as const, slot };
        }
        const other = targetRows[0];
        if (sameKind(item, other)) {
            await connection.execute('DELETE FROM InventoryItems WHERE id = ?', [item.id]);
            await connection.execute('UPDATE InventoryItems SET quantity = quantity + ? WHERE id = ?', [item.quantity, other.id]);
            return { result: 'merged' as const };
        }
        if (item.isTemporary) throw new HttpError(403, 'Temporary items cannot swap.');
        await connection.execute('UPDATE InventoryItems SET slotNumber = ? WHERE id = ?', [item.slotNumber, other.id]);
        await connection.execute('UPDATE InventoryItems SET slotNumber = ?, isTemporary = 0 WHERE id = ?', [slot, item.id]);
        return { result: 'swapped' as const, slot };
    });
    res.json(result);
});

/** Gleiches Grimoire-Item bzw. gleiches freies Item (stapelbar). */
const sameKind = (a: Pick<InventoryItemRow, 'recipeId' | 'isCustom' | 'name' | 'value'>, b: Pick<InventoryItemRow, 'recipeId' | 'isCustom' | 'name' | 'value'>) =>
    (!!a.recipeId && b.recipeId === a.recipeId) || (!!a.isCustom && !!b.isCustom && b.name === a.name && b.value === a.value);

/**
 * Verschieben im Hauptinventar eines Spielers: in Beutel `bagId` (Standard: der eigene) auf Platz `slot`.
 * Leer = verschieben, gleiches Item = stapeln, sonst tauschen (beide müssen in den jeweils anderen Beutel passen).
 * Kommt das Item von einem Munitionsplatz, darf das getauschte Item nur Munition sein.
 */
async function moveInBags(connection: PoolConnection, ctx: CampaignContext, item: InventoryItemRow, userId: string, settings: InventorySettings, wishedBag: string | null, wishedSlot: number | null) {
    const pb = await ensureBags(connection, ctx.campaignId, userId, settings);
    const self = pb.items.find(i => i.id === item.id);
    const info = self ?? await bagItemInfo(connection, ctx.campaignId, item.id);
    // Ohne Beutel (z. B. vom Munitionsplatz): der passendste
    const bag = wishedBag ? pb.bags.find(b => b.id === wishedBag)
        : pb.bags.find(b => b.id === self?.bagId) ?? pickBag(pb.bags, pb.layout, info, pb.weight);
    if (!bag) throw badRequest('Unknown bag.');
    if (!bagAccepts(bag, info)) throw badRequest('This bag does not take this item.');
    // Ohne Platz (z. B. zurück vom Munitionsplatz): erster freier Platz im Beutel
    // Ausgerüstete Items zählen nicht, belegen aber einen Platz → der Beutel hat entsprechend mehr Plätze
    const others = pb.items.filter(i => i.id !== item.id);
    const equipped = equippedInBag(others, bag.id) + (self?.equipped ? 1 : 0);
    const slot = wishedSlot ?? freeBagSlot(bag, others.filter(i => i.bagId === bag.id).map(i => i.slot), pb.weight, equipped);
    if (slot >= MAX_BAG_SLOTS || (!pb.weight && slot >= bagSlotLimit(bag, equipped))) throw badRequest('This slot is outside the bag.');
    if (self && self.bagId === bag.id && self.slot === slot) return { result: 'unchanged' as const };

    const other = pb.items.find(i => i.id !== item.id && i.bagId === bag.id && i.slot === slot);
    if (!other) {
        await connection.execute('UPDATE InventoryItems SET bagId = ?, slotNumber = ?, isTemporary = 0 WHERE id = ?', [bag.id, slot, item.id]);
        return { result: 'moved' as const, slot, bagId: bag.id };
    }
    const otherRow = await loadItem(connection, ctx.campaignId, other.id, true);
    if (sameKind(item, otherRow)) {
        await connection.execute('DELETE FROM InventoryItems WHERE id = ?', [item.id]);
        await connection.execute('UPDATE InventoryItems SET quantity = quantity + ? WHERE id = ?', [item.quantity, other.id]);
        return { result: 'merged' as const };
    }
    if (ammoSlotIndex(item.slotNumber) !== null) {
        // Tausch mit einem Munitionsplatz: das andere Item landet im Köcher – nur Munition erlaubt
        await assertAmmoItem(connection, otherRow, settings);
        await connection.execute('UPDATE InventoryItems SET bagId = NULL, slotNumber = ? WHERE id = ?', [item.slotNumber, other.id]);
    } else {
        const back = pb.bags.find(b => b.id === self?.bagId);
        if (!self || !back || !bagAccepts(back, other)) throw badRequest('This bag does not take this item.');
        await connection.execute('UPDATE InventoryItems SET bagId = ?, slotNumber = ? WHERE id = ?', [back.id, self.slot, other.id]);
    }
    await connection.execute('UPDATE InventoryItems SET bagId = ?, slotNumber = ?, isTemporary = 0 WHERE id = ?', [bag.id, slot, item.id]);
    return { result: 'swapped' as const, slot, bagId: bag.id };
}

r.post('/inventory/items/:itemId/ammo', {
    live: 'inventory',
    summary: 'Item auf einen Munitionsplatz legen',
    description: [
        'Nur Grimoire-Items aus den Munitions-Kategorien (`inventorySettings.ammo.categoryIds`).',
        '`username`: wessen Plätze (Standard: der Aufrufer, fremde nur als DM). `slot` fehlt: Platz mit derselben Munition, sonst der erste freie (403, wenn alle belegt).',
        'Belegter Platz: gleiche Munition = stapeln; sonst tauschen, wenn das Item aus dem Hauptinventar desselben Spielers kommt (409 bei anderen Quellen).',
        'Zurück ins Inventar: normales `POST …/move` mit Ziel-Slot.',
    ].join(' '),
    body: ammoMoveSchema,
    response: { schema: schemas.MoveResult },
    errors: [403, 409],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { itemId } = req.params as { itemId: string };
    const input = req.body as z.output<typeof ammoMoveSchema>;
    const username = input.username ?? ctx.username;
    assertSelfOrDm(ctx, username);

    const result = await withTransaction(ctx.pool, async connection => {
        const item = await loadItem(connection, ctx.campaignId, itemId, true);
        assertCanModifyItem(ctx, item);
        if (item.isCurrentBackpack) throw badRequest('Unequip the backpack before moving it.');
        const settings = await loadInventorySettings(connection, ctx.campaignId);
        await assertAmmoItem(connection, item, settings);
        const count = ammoSlotsFor(ammoOf(settings), username, await templateAmmoDefault(connection, ctx.campaignId));
        if (count < 1) throw new HttpError(403, 'This player has no ammunition slots.');
        if (input.slot != null && input.slot >= count) throw badRequest(`Slot must be below ${count}.`);

        const owner = await userOf(connection, ctx, username);
        const placed = (await ammoItems(connection, ctx.campaignId, owner.id, true)).filter(row => row.index < count);
        const index = input.slot
            ?? placed.find(row => row.id !== item.id && !!item.recipeId && row.recipeId === item.recipeId)?.index
            ?? [...Array(count).keys()].find(i => !placed.some(row => row.index === i));
        if (index === undefined) throw new HttpError(403, 'All ammunition slots are full.');

        const target = placed.find(row => row.index === index);
        const label = `${userRef(owner.id)}'s ${String(ammoOf(settings)?.name || 'ammunition')}`;
        const log = () => customLogger({ level: 'info', message: `Item ${itemRef(item)} (${item.quantity}) moved by ${userRef(ctx.user.id)} to ${label}`, user: ctx.user, pool: connection, campaignId: ctx.campaignId });
        const slotNumber = ammoSlotNumber(index);

        if (target?.id === item.id) return { result: 'unchanged' as const };
        if (!target) {
            await connection.execute('UPDATE InventoryItems SET userId = ?, inventoryName = NULL, slotNumber = ?, bagId = NULL, isTemporary = 0 WHERE id = ?', [owner.id, slotNumber, item.id]);
            await log();
            return { result: 'moved' as const, slot: slotNumber };
        }
        if (item.recipeId && target.recipeId === item.recipeId) {
            await connection.execute('DELETE FROM InventoryItems WHERE id = ?', [item.id]);
            await connection.execute('UPDATE InventoryItems SET quantity = quantity + ? WHERE id = ?', [item.quantity, target.id]);
            await log();
            return { result: 'merged' as const };
        }
        // Tauschen nur innerhalb des Hauptinventars desselben Spielers (das verdrängte Item bekommt den alten Platz)
        if (item.inventoryName !== null || item.userId !== owner.id) throw new HttpError(409, 'This ammunition slot is occupied.');
        await connection.execute('UPDATE InventoryItems SET slotNumber = ?, bagId = ? WHERE id = ?', [item.slotNumber, item.bagId ?? null, target.id]);
        await connection.execute('UPDATE InventoryItems SET slotNumber = ?, bagId = NULL, isTemporary = 0 WHERE id = ?', [slotNumber, item.id]);
        // Passt die verdrängte Munition nicht in den Beutel, sortiert sie das nächste Lesen ein
        await log();
        return { result: 'swapped' as const, slot: slotNumber };
    });
    res.json(result);
});

r.post('/inventory/items/:itemId/split', {
    live: 'inventory',
    summary: 'Stapel teilen',
    description: 'Neuer Stapel mit `amount` Stück im Ziel (`target`, Standard: derselbe Container).',
    body: splitItemSchema,
    response: { status: 201, schema: schemas.SplitResult },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { itemId } = req.params as { itemId: string };
    const { amount, target } = req.body as z.output<typeof splitItemSchema>;

    const result = await withTransaction(ctx.pool, async connection => {
        const source = await loadItem(connection, ctx.campaignId, itemId, true);
        assertCanModifyItem(ctx, source);
        if (source.quantity <= amount) throw badRequest('Invalid split amount.');

        const settings = await loadInventorySettings(connection, ctx.campaignId);
        const resolved = target
            ? await resolveTarget(connection, ctx, target, settings, source.userId)
            : { container: containerOfItem(source), ownerUserId: source.userId };

        const toPlayer = resolved.container.kind === 'player';
        const sameBag = toPlayer && sameContainer(source, resolved.container) && source.slotNumber >= 0;
        const slot = toPlayer ? { slot: null, isTemporary: false } : await findSlot(connection, ctx.campaignId, resolved.container, settings);
        const newItemId = await saveItem(connection, ctx.campaignId, resolved.ownerUserId, {
            recipeId: source.recipeId,
            name: source.name,
            description: source.description,
            quantity: amount,
            value: source.value,
            inventoryName: resolved.container.kind === 'group' ? resolved.container.name : null,
            slotNumber: slot.slot,
            isTemporary: slot.isTemporary,
            isLocked: Boolean(source.isLocked),
            metadata: source.customMetadata,
            // Im selben Hauptinventar bleibt der neue Stapel im Beutel des alten (wenn dort Platz ist)
            bagId: sameBag ? source.bagId ?? null : null,
        }, settings);
        await connection.execute('UPDATE InventoryItems SET quantity = quantity - ? WHERE id = ?', [amount, source.id]);
        if (!toPlayer) return { newItemId, slot: slot.slot as number, isTemporary: slot.isTemporary };
        const pb = await loadPlayerBags(connection, ctx.campaignId, resolved.ownerUserId, settings);
        const created = pb.items.find(i => i.id === newItemId);
        return { newItemId, slot: created?.slot ?? 0, isTemporary: pb.layout.over.has(newItemId) };
    });
    res.status(201).json(result);
});

// ============================================================================= Rucksack

r.put('/inventory/players/:username/backpack', {
    live: 'inventory',
    summary: 'Rucksack anlegen, wechseln oder ablegen',
    description: 'Nur der Spieler selbst oder der DM. `itemId: null` legt den aktuellen Rucksack ab. Anlegen: 403, wenn der DM Rucksäcke abgeschaltet hat (`inventorySettings.backpack: false`). Ein abgelegter Rucksack kommt in einen Beutel; was danach zu viel ist, berechnet das Lesen.',
    body: backpackSchema,
    response: { status: 204 },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { username } = req.params as { username: string };
    assertSelfOrDm(ctx, username);
    const { itemId } = req.body as z.output<typeof backpackSchema>;

    await withTransaction(ctx.pool, async connection => {
        const owner = await userOf(connection, ctx, username);
        // Anlegen kann der DM für alle abschalten; ablegen geht immer
        if (itemId !== null && (await loadInventorySettings(connection, ctx.campaignId)).backpack === false) throw forbidden('Backpacks are disabled in this campaign.');
        await changeBackpack(connection, ctx.campaignId, owner.id, itemId);
    });
    res.status(204).end();
});

export default r.router;
