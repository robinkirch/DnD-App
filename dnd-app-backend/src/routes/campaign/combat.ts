import type { Request, Response } from 'express';
import {
    changeExtraAction, creatureIcon, creatureIconForPlayers, freeTurnAction, isMapClosed, spendTurnAction, turnUse, MAX_COMBAT_PARTICIPANTS, PLAYER_MARKER, creatureHitPoints, applyHpDelta, combatHealth, currentTurn, initiativeDiceOf, initiativeValueOf, moveTurn, rollDice, turnRulesOf, TURN_MOVE,
} from '@tavern/shared';
import { combatAddSchema, combatParticipantUpdateSchema, combatSpendSchema, combatStartSchema, combatTurnSchema, type z } from '@tavern/shared/schemas';
import { assertCampaignDm, ctxOf, type CampaignContext } from '../../campaignAccess';
import { placeholders, withTransaction } from '../../db';
import { schemas } from '../../docs/openapi';
import { documentedRouter } from '../../http/documentedRouter';
import { HttpError, badRequest, forbidden, notFound } from '../../httpError';
import { customLogger, loadPeople, userRef } from '../../logService';
import {
    changeCharacterHp, changeSpent, convertLength, loadCombat, loadParticipants, loadSheetCombat, moveStart, removeParticipants, resetTurn, sceneScale, type CombatRow, type ParticipantRow,
} from '../../services/combat';
import { loadCreatures } from '../../services/creatures';
import { baseUrlOf, imageUrlFactory } from '../../services/images';
import { engine, performRoll } from '../../services/rolls';
import { loadCampaignTemplate, serverRng } from '../../services/templates';
import { generateId, getUsersByIds, parseJson } from '../../util';
import { fogRules, getMap, returnMarker } from './maps';

/**
 * Kampf auf einer Karte (Regeln: `@tavern/shared` → `combat.ts`, Datenbank: `services/combat.ts`).
 * - Starten, Teilnehmer ändern, weiterschalten und beenden: der DM. Spieler würfeln ihre Initiative und beenden ihren eigenen Zug.
 * - Schreibende Routen antworten mit dem ganzen Stand für den Aufrufer (`combatState`).
 * - Spieler bekommen von Gegnern keine Zahlen: Trefferpunkte nur als Wort, Initiative erst ab Kampfbeginn, Nummern gleicher Namen
 *   gar nicht. Im Nebel stehende Gegner sind „unbekannt“ (`known: false`), „nur DM“-Markierungen fehlen ganz. Kämpfe auf
 *   verborgenen Karten gibt es für sie nicht.
 * - Protokoll (sehen alle): nur Beginn und Ende auf sichtbaren Karten, dazu die offenen Initiative-Würfe der Spieler.
 */
const r = documentedRouter('/campaigns/:campaignId', { tags: ['Combat'] });

interface MarkerRow {
    id: string; type: string; x: number; y: number; label: string | null; color: string | null; icon: string | null; size: string | null;
    refType: string | null; refId: string | null; visibility: string; creatorId: string | null; hitPoints?: number | null;
}
interface MonsterRow { name: string; hitPoints: unknown; imageKey: string | null }

async function loadMarkerRows(ctx: CampaignContext, mapId: string, ids: string[]): Promise<Map<string, MarkerRow>> {
    if (ids.length === 0) return new Map();
    const [rows]: any = await ctx.pool.execute(
        `SELECT id, type, x, y, label, color, icon, size, refType, refId, visibility, creatorId, hitPoints
         FROM MapMarkers WHERE mapId = ? AND campaignId = ? AND id IN (${placeholders(ids)})`, [mapId, ctx.campaignId, ...ids]);
    return new Map((rows as MarkerRow[]).map(row => [String(row.id), row]));
}

async function loadMonsterRows(ctx: CampaignContext, markers: Iterable<MarkerRow>): Promise<Map<string, MonsterRow>> {
    const ids = [...new Set([...markers].filter(m => m.refType === 'monster' && m.refId).map(m => String(m.refId)))];
    if (ids.length === 0) return new Map();
    const [rows]: any = await ctx.pool.execute(
        `SELECT id, name, hitPoints, imageKey FROM Monsters WHERE campaignId = ? AND id IN (${placeholders(ids)})`, [ctx.campaignId, ...ids]);
    return new Map((rows as any[]).map(row => [String(row.id), row as MonsterRow]));
}

const loadMarkerCreatures = (ctx: CampaignContext, markers: Iterable<MarkerRow>) =>
    loadCreatures(ctx.pool, [...markers].filter(m => m.refType === 'creature' && m.refId).map(m => String(m.refId)));

/** Kampf mit Karte; für Spieler gibt es ihn auf verborgenen und gesperrten Karten nicht. */
async function findCombat(ctx: CampaignContext) {
    const combat = await loadCombat(ctx.pool, ctx.campaignId);
    if (!combat) return null;
    const [rows]: any = await ctx.pool.execute('SELECT name, hidden, locked, scene FROM Maps WHERE id = ? AND campaignId = ?', [combat.mapId, ctx.campaignId]);
    const map = rows[0] as { name: string; hidden: number; locked: number; scene: unknown } | undefined;
    return map && (ctx.isDm || !isMapClosed(map)) ? { combat, map } : null;
}

async function requireCombat(ctx: CampaignContext, res: Response) {
    const found = await findCombat(ctx);
    if (!found) throw notFound('There is no combat.');
    if (isMapClosed(found.map)) res.locals.liveDmOnly = true;
    return found;
}

async function requireParticipant(ctx: CampaignContext, combat: CombatRow, participantId: string): Promise<ParticipantRow> {
    const participant = (await loadParticipants(ctx.pool, combat.id)).find(p => p.id === participantId);
    if (!participant) throw notFound('Participant not found.');
    return participant;
}

async function combatState(req: Request, ctx: CampaignContext) {
    const found = await findCombat(ctx);
    if (!found) return { combat: null };
    const { combat, map } = found;
    const order = await loadParticipants(ctx.pool, combat.id);
    const turn = combat.phase === 'running' ? currentTurn(order, combat) : { currentId: null, round: combat.round };
    const currentIndex = order.findIndex(p => p.id === turn.currentId);
    const markers = await loadMarkerRows(ctx, combat.mapId, order.map(p => p.markerId));
    const [monsters, creatures] = await Promise.all([loadMonsterRows(ctx, markers.values()), loadMarkerCreatures(ctx, markers.values())]);
    const userIds = order.flatMap(p => (p.userId ? [p.userId] : []));
    const [people, sheets] = await Promise.all([loadPeople(ctx.pool, userIds, baseUrlOf(req)), loadSheetCombat(ctx, userIds)]);
    const rules = ctx.isDm ? null : await fogRules(ctx, await getMap(ctx, combat.mapId));
    const toUrl = imageUrlFactory(baseUrlOf(req));
    const { actions } = turnRulesOf((await loadCampaignTemplate(ctx)).template);
    const scale = sceneScale(map.scene);
    const budgetOf = (p: ParticipantRow, speed: { distance: number; unit: 'm' | 'ft' } | null, attacks: number) => {
        const uses = actions.map((a, i) => turnUse(p.spent, a.key, i === 0 ? attacks : 1));
        const unit = scale?.unit ?? speed?.unit ?? 'm';
        const round = (value: number) => Math.round(value * 10) / 10;
        return {
            moved: scale ? round(convertLength(p.moved, 'm', unit)) : null, speed: speed ? round(convertLength(speed.distance, speed.unit, unit)) : null, unit,
            used: [...uses.filter(u => u.used >= u.max).map(u => u.key), ...(!scale && p.spent.includes(TURN_MOVE) ? [TURN_MOVE] : [])],
            uses,
        };
    };

    const list = order.flatMap((p, index) => {
        const marker = markers.get(p.markerId);
        const hidden = marker?.visibility === 'dm';
        if (!marker || (hidden && !ctx.isDm)) return [];
        const person = p.userId ? people.get(p.userId) : undefined;
        const sheet = p.userId ? sheets.get(p.userId) : undefined;
        const mine = p.userId === ctx.user.id;
        const full = ctx.isDm || mine;
        const seen = !rules || rules.sees(marker);
        const friend = !!p.userId || p.side === 'party';
        const known = ctx.isDm || friend || seen;
        const hp = p.userId ? sheet?.hp ?? null : p.hpMax ? { current: p.hp ?? p.hpMax, max: p.hpMax, temp: 0 } : null;
        const name = person?.name ?? p.name;
        const creature = marker.refType === 'creature' ? creatures.get(String(marker.refId)) : undefined;
        const image = person ? person.image : toUrl(creature?.imageKey ?? (marker.refType === 'monster' ? monsters.get(String(marker.refId))?.imageKey : null));
        // Werte der Gegner erst, wenn die Reihenfolge steht
        const showInitiative = full || friend || (known && combat.phase === 'running');
        return [{
            id: p.id,
            markerId: full || seen ? p.markerId : null,
            known,
            name: !known ? '' : ctx.isDm && p.number ? `${name} ${p.number}` : name,
            side: p.side,
            username: person?.username ?? null,
            mine,
            image: known ? image : null,
            markerType: known ? marker.type : null,
            color: known ? marker.color : null,
            icon: !known ? null : marker.type === 'icon' ? marker.icon : marker.type !== 'monster' || image ? null
                : ctx.isDm ? creatureIcon(creature?.name ?? name, creature?.kind) : creatureIconForPlayers(name, creature),
            initiative: showInitiative ? p.initiative : null,
            ready: p.initiative !== null,
            bonus: full ? p.bonus ?? sheet?.bonus ?? null : null,
            rolled: ctx.isDm && p.rolled,
            hp: full ? hp : null,
            creature: ctx.isDm && creature ? { id: creature.id, name: creature.name } : null,
            health: !known ? null : p.defeated ? 'down' as const : combatHealth(hp),
            defeated: known && p.defeated,
            conditions: known ? p.conditions : [],
            budget: combat.phase === 'running' && (full || friend) ? budgetOf(p, sheet?.speed ?? (ctx.isDm ? creature?.speed : null) ?? null, sheet?.attacks ?? 1) : null,
            turn: currentIndex < 0 || index > currentIndex ? 'waiting' as const : index === currentIndex ? 'current' as const : 'done' as const,
            hidden,
            sortOrder: p.sortOrder,
        }];
    });
    // Vor dem Beginn verrät die Reihenfolge den Spielern nichts über die Würfe der Gegner
    if (!ctx.isDm && combat.phase === 'initiative') list.sort((a, b) => a.sortOrder - b.sortOrder);
    return {
        combat: {
            id: combat.id, mapId: combat.mapId, mapName: map.name, phase: combat.phase, round: turn.round,
            currentId: list.some(p => p.id === turn.currentId) ? turn.currentId : null,
            dice: combat.dice, startedAt: combat.startedAt,
            actions: actions.map(a => ({ key: a.key, label: a.label, icon: a.icon ?? null, anytime: !!a.anytime })),
            participants: list.map(({ sortOrder: _sortOrder, ...p }) => p),
        },
    };
}

// ----------------------------------------------------------------------------- Teilnehmer anlegen, Initiative

type NewParticipants = z.output<typeof combatAddSchema>['participants'];

/** Markierungen als Teilnehmer vorbereiten (Name, Spieler, Werte aus Monstersammlung oder Bestiarium, Nummern bei gleichen Namen). */
async function prepareParticipants(ctx: CampaignContext, mapId: string, input: NewParticipants, existing: ParticipantRow[], rollHitPoints: boolean) {
    const ids = input.map(p => p.markerId);
    if (new Set(ids).size !== ids.length) throw badRequest('Each marker can take part only once.');
    if (existing.some(p => ids.includes(p.markerId))) throw badRequest('This marker already takes part in the combat.');
    if (existing.length + ids.length > MAX_COMBAT_PARTICIPANTS) throw badRequest(`A combat can have at most ${MAX_COMBAT_PARTICIPANTS} participants.`);
    const markers = await loadMarkerRows(ctx, mapId, ids);
    if (ids.some(id => !markers.has(id))) throw badRequest('Unknown marker.');
    const [monsters, creatures] = await Promise.all([loadMonsterRows(ctx, markers.values()), loadMarkerCreatures(ctx, markers.values())]);
    const usernames = [...new Set([...markers.values()].filter(m => m.type === PLAYER_MARKER && m.refId).map(m => String(m.refId)))];
    const users = new Map<string, string>();
    if (usernames.length > 0) {
        const [rows]: any = await ctx.pool.execute(
            `SELECT id, username FROM Users WHERE campaignId = ? AND username IN (${placeholders(usernames)})`, [ctx.campaignId, ...usernames]);
        for (const row of rows as any[]) users.set(String(row.username), String(row.id));
    }
    // Ein Spieler zählt nur einmal als er selbst; weitere Figuren von ihm (Begleiter) sind eigene Teilnehmer ohne Bogen
    const taken = new Set(existing.flatMap(p => (p.userId ? [p.userId] : [])));
    let sortOrder = existing.reduce((max, p) => Math.max(max, p.sortOrder), -1);
    const added: ParticipantRow[] = [];
    for (const p of input) {
        const marker = markers.get(p.markerId)!;
        const monster = marker.refType === 'monster' ? monsters.get(String(marker.refId)) : undefined;
        const creature = marker.refType === 'creature' ? creatures.get(String(marker.refId)) : undefined;
        const user = marker.type === PLAYER_MARKER ? users.get(String(marker.refId)) ?? null : null;
        const userId = user && !taken.has(user) ? user : null;
        if (userId) taken.add(userId);
        const fromBestiary = Number.parseInt(String(monster?.hitPoints ?? ''), 10);
        // Vorrang: Eingabe, eigene Trefferpunkte der Figur, Monstersammlung (auf Wunsch gewürfelt), Bestiarium
        const ownHp = marker.hitPoints ?? (creature && (rollHitPoints && creature.hitDice ? Math.max(1, rollWithoutSheet(creature.hitDice, 0)) : creatureHitPoints(creature)))
            ?? (fromBestiary > 0 ? fromBestiary : null);
        const hpMax = userId ? null : p.hpMax === undefined ? ownHp : p.hpMax || null;
        added.push({
            id: await generateId(), markerId: p.markerId, userId, name: (marker.label || monster?.name || marker.type).slice(0, 60), number: null, side: p.side,
            initiative: null, bonus: userId ? null : p.bonus ?? creature?.initiativeBonus ?? null, rolled: false, hp: hpMax, hpMax, conditions: [], defeated: false, sortOrder: ++sortOrder, moved: 0, spent: [],
        });
    }
    // Gleiche Namen durchnummerieren; vergebene Nummern bleiben
    const renumbered: ParticipantRow[] = [];
    const all = [...existing, ...added].filter(p => !p.userId);
    for (const p of all) {
        const same = all.filter(other => other.name === p.name);
        if (p.number !== null || same.length < 2) continue;
        p.number = Math.max(0, ...same.map(other => other.number ?? 0)) + 1;
        if (existing.includes(p)) renumbered.push(p);
    }
    return { added, renumbered };
}

const insertParticipant = (db: Pick<CampaignContext['pool'], 'execute'>, combatId: string, p: ParticipantRow) => db.execute(
    `INSERT INTO CombatParticipants (id, combatId, markerId, userId, name, number, side, initiative, bonus, rolled, hp, hpMax, conditions, defeated, sortOrder)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [p.id, combatId, p.markerId, p.userId, p.name, p.number, p.side, p.initiative, p.bonus, p.rolled ? 1 : 0, p.hp, p.hpMax, JSON.stringify(p.conditions), p.defeated ? 1 : 0, p.sortOrder]);

/** Verdeckter Wurf für Figuren ohne Bogen (nicht im Würfelprotokoll). */
const rollWithoutSheet = (dice: string, bonus: number | null) => engine(() => rollDice(dice, serverRng)).total + (bonus ?? 0);

/** Offener Wurf aus dem Charakterbogen; kennt die Vorlage Initiative nur als festen Wert, zählt dieser ohne Würfel. */
async function rollFromSheet(ctx: CampaignContext, res: Response, dice: string, userId: string): Promise<{ initiative: number; bonus: number | null; rolled: boolean }> {
    const user = (await getUsersByIds(ctx.pool, [userId])).get(userId);
    if (!user) throw notFound('Player not found.');
    const initiative = initiativeValueOf((await loadCampaignTemplate(ctx)).template);
    if (initiative && !initiative.check) {
        return { initiative: (await loadSheetCombat(ctx, [userId])).get(userId)?.bonus ?? 0, bonus: null, rolled: false };
    }
    const roll = await performRoll(ctx, user, { source: initiative ? { type: 'value', key: initiative.key } : { type: 'dice', dice, label: 'Initiative' } });
    res.locals.live = [...(res.locals.live ?? []), { topic: 'rolls', id: roll.id }];
    return { initiative: roll.total, bonus: roll.bonus, rolled: true };
}

async function rollInitiative(ctx: CampaignContext, res: Response, combat: CombatRow, p: ParticipantRow) {
    const value = p.userId
        ? await rollFromSheet(ctx, res, combat.dice, p.userId)
        : { initiative: rollWithoutSheet(combat.dice, p.bonus), bonus: p.bonus, rolled: true };
    await ctx.pool.execute('UPDATE CombatParticipants SET initiative = ?, bonus = ?, rolled = ? WHERE id = ?', [value.initiative, value.bonus, value.rolled ? 1 : 0, p.id]);
}

const combatLog = (ctx: CampaignContext, message: string) =>
    customLogger({ level: 'info', message, user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId });

// ----------------------------------------------------------------------------- Routen

r.get('/combat', {
    summary: 'Laufender Kampf',
    description: 'Höchstens einer je Kampagne, `combat: null` = keiner (Spieler: auch bei einer verborgenen Karte). Teilnehmer in Zugreihenfolge. Spieler sehen Trefferpunkte nur bei sich, sonst `health`; Gegner im Nebel mit `known: false` ohne Name, Bild und Werte; „nur DM“-Markierungen fehlen. In der Phase `initiative` ist der Wert der Gegner für Spieler `null`.',
    response: { schema: schemas.CombatState },
}, async (req, res) => {
    res.json(await combatState(req, ctxOf(req)));
});

r.post('/combat', {
    live: 'combat',
    summary: 'Kampf starten (Initiative würfeln lassen)',
    description: 'Nur der DM. Markierungen der Karte mit Seite. Spielerfiguren nutzen den Charakterbogen (Initiative, Trefferpunkte), andere `bonus` und `hpMax` (ohne Angabe von der Figur, aus der Monstersammlung oder dem Bestiarium; `rollHitPoints`: Trefferwürfel der Sammlung würfeln). `rollFoes`: Server würfelt sofort verdeckt für alle ohne Spieler, `groupFoes`: gleichnamige teilen sich einen Wurf, `playersRoll: false`: auch für die Spieler (offen). 409, wenn schon ein Kampf läuft.',
    body: combatStartSchema,
    response: { status: 201, schema: schemas.CombatState },
    errors: [400, 403, 404, 409],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const input = req.body as z.output<typeof combatStartSchema>;
    const map = await getMap(ctx, input.mapId);
    if (isMapClosed(map)) res.locals.liveDmOnly = true;
    if (await loadCombat(ctx.pool, ctx.campaignId)) throw new HttpError(409, 'There is already a combat in this campaign.');
    const { added } = await prepareParticipants(ctx, map.id, input.participants, [], input.rollHitPoints);
    const dice = input.dice ?? initiativeDiceOf((await loadCampaignTemplate(ctx)).template);
    const combat: CombatRow = { id: await generateId(), mapId: map.id, phase: 'initiative', round: 1, currentId: null, dice, startedAt: Date.now() };
    if (input.rollFoes) {
        const groups = new Map<string, number>();
        for (const p of added.filter(a => !a.userId)) {
            const key = `${p.side}|${p.name}|${p.bonus ?? 0}`;
            p.initiative = input.groupFoes && groups.has(key) ? groups.get(key)! : rollWithoutSheet(dice, p.bonus);
            p.rolled = true;
            groups.set(key, p.initiative);
        }
    }
    await withTransaction(ctx.pool, async conn => {
        await conn.execute('INSERT INTO Combats (id, campaignId, mapId, phase, round, currentId, dice, startedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [combat.id, ctx.campaignId, combat.mapId, combat.phase, combat.round, null, dice, combat.startedAt]);
        for (const p of added) await insertParticipant(conn, combat.id, p);
    });
    if (!isMapClosed(map)) await combatLog(ctx, `Combat started on map "${map.name}" by ${userRef(ctx.user.id)}`);
    if (!input.playersRoll) for (const p of added.filter(a => a.userId)) await rollInitiative(ctx, res, combat, p);
    res.status(201).json(await combatState(req, ctx));
});

r.post('/combat/participants', {
    live: 'combat',
    summary: 'Teilnehmer hinzufügen',
    description: 'Nur der DM, auch während des Kampfs. Für Figuren ohne Spieler würfelt der Server sofort, Spieler würfeln selbst (bis dahin stehen sie am Ende).',
    body: combatAddSchema,
    response: { status: 201, schema: schemas.CombatState },
    errors: [400, 403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const { combat } = await requireCombat(ctx, res);
    const { participants, rollHitPoints } = req.body as z.output<typeof combatAddSchema>;
    const { added, renumbered } = await prepareParticipants(ctx, combat.mapId, participants, await loadParticipants(ctx.pool, combat.id), rollHitPoints);
    for (const p of added.filter(a => !a.userId)) { p.initiative = rollWithoutSheet(combat.dice, p.bonus); p.rolled = true; }
    await withTransaction(ctx.pool, async conn => {
        for (const p of renumbered) await conn.execute('UPDATE CombatParticipants SET number = ? WHERE id = ?', [p.number, p.id]);
        for (const p of added) await insertParticipant(conn, combat.id, p);
    });
    res.status(201).json(await combatState(req, ctx));
});

r.patch('/combat/participants/:participantId', {
    live: 'combat',
    summary: 'Teilnehmer ändern',
    description: 'Nur der DM. `hpDelta`: Schaden (negativ) oder Heilung; bei Spielerfiguren direkt im Charakterbogen (zuerst temporäre Punkte). Figuren ohne Spieler gelten bei 0 als besiegt, mit Heilung wieder als dabei. `initiative` von Hand ändert die Reihenfolge. `hpMax` und `name` nicht bei Spielerfiguren (400).',
    body: combatParticipantUpdateSchema,
    response: { schema: schemas.CombatState },
    errors: [400, 403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const { combat } = await requireCombat(ctx, res);
    const p = await requireParticipant(ctx, combat, (req.params as { participantId: string }).participantId);
    const input = req.body as z.output<typeof combatParticipantUpdateSchema>;
    if (p.userId && (input.hpMax !== undefined || input.name !== undefined)) throw badRequest('Name and hit points of a player come from the character.');
    const sets: string[] = [];
    const params: any[] = [];
    const set = (column: string, value: unknown) => { sets.push(`${column} = ?`); params.push(value); };
    let defeated = input.defeated;
    if (input.name !== undefined) set('name', input.name);
    if (input.side !== undefined) set('side', input.side);
    if (input.initiative !== undefined) { set('initiative', input.initiative); set('rolled', 0); }
    if (input.bonus !== undefined) set('bonus', input.bonus);
    if (input.conditions !== undefined) set('conditions', JSON.stringify([...new Set(input.conditions)]));
    if (p.userId) {
        if (input.hpDelta) {
            await changeCharacterHp(ctx, p.userId, input.hpDelta);
            res.locals.live = [{ topic: 'characters', id: (await getUsersByIds(ctx.pool, [p.userId])).get(p.userId)?.name }];
        }
    } else if (input.hpMax !== undefined || input.hpDelta) {
        const max = input.hpMax !== undefined ? input.hpMax || null : p.hpMax;
        if (max === null && input.hpDelta) throw badRequest('This participant has no hit points.');
        // Neuer Höchstwert: unverletzt bleibt unverletzt
        const before = max === null ? null : p.hp === null || p.hp === p.hpMax ? max : Math.min(p.hp, max);
        const hp = max === null || before === null ? null : applyHpDelta({ current: before, max }, input.hpDelta ?? 0).current;
        set('hpMax', max);
        set('hp', hp);
        if (defeated === undefined && (hp === 0) !== (p.hp === 0)) defeated = hp === 0;
    }
    if (defeated !== undefined) set('defeated', defeated ? 1 : 0);
    if (sets.length) await ctx.pool.execute(`UPDATE CombatParticipants SET ${sets.join(', ')} WHERE id = ?`, [...params, p.id]);
    res.json(await combatState(req, ctx));
});

r.delete('/combat/participants/:participantId', {
    live: 'combat',
    summary: 'Teilnehmer aus dem Kampf nehmen',
    description: 'Nur der DM. Die Markierung bleibt auf der Karte. War er am Zug, ist der Nächste dran. Mit dem letzten Teilnehmer endet der Kampf.',
    response: { schema: schemas.CombatState },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const { combat } = await requireCombat(ctx, res);
    const p = await requireParticipant(ctx, combat, (req.params as { participantId: string }).participantId);
    await withTransaction(ctx.pool, conn => removeParticipants(conn, combat, [p.id]));
    res.json(await combatState(req, ctx));
});

r.post('/combat/participants/:participantId/roll', {
    live: 'combat',
    summary: 'Initiative würfeln',
    description: 'Spieler einmal für die eigene Figur (danach 409), der DM für alle und auch neu. Spielerfiguren würfeln offen mit dem Wert „Initiative“ aus dem Bogen, andere verdeckt mit `dice` + Bonus.',
    response: { schema: schemas.CombatState },
    errors: [403, 404, 409],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { combat } = await requireCombat(ctx, res);
    const p = await requireParticipant(ctx, combat, (req.params as { participantId: string }).participantId);
    if (!ctx.isDm && p.userId !== ctx.user.id) throw forbidden('You can only roll for your own character.');
    if (!ctx.isDm && p.initiative !== null) throw new HttpError(409, 'You have already rolled your initiative.');
    await rollInitiative(ctx, res, combat, p);
    res.json(await combatState(req, ctx));
});

r.patch('/combat/participants/:participantId/turn', {
    live: 'combat',
    summary: 'Aktion abhaken oder Bewegung zurücksetzen',
    description: 'Spieler nur für die eigene Figur (auch außerhalb ihres Zugs, z. B. Reaktion), der DM für alle. `action` = Schlüssel aus `combat.actions` mit `used`, auf Karten ohne Maßstab auch `move` (`used: false` = ganz frei). `extra` gibt (1) oder nimmt (-1) eine zusätzliche Aktion in diesem Zug. Waffenangriffe und gewirkte Zauber hakt der Server beim Würfeln selbst ab. `resetMovement` setzt den gemessenen Weg auf 0 und stellt die Figur an die Stelle zurück, an der ihr Weg in diesem Zug begann (Sicht wird neu gerechnet). Mit dem nächsten eigenen Zug ist alles wieder frei. Den Weg zählt der Server selbst, wenn die Figur im eigenen Zug verschoben wird.',
    body: combatSpendSchema,
    response: { schema: schemas.CombatState },
    errors: [400, 403, 404, 409],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { combat } = await requireCombat(ctx, res);
    const p = await requireParticipant(ctx, combat, (req.params as { participantId: string }).participantId);
    if (!ctx.isDm && p.userId !== ctx.user.id) throw forbidden('You can only change your own turn.');
    if (combat.phase !== 'running') throw new HttpError(409, 'The combat has not begun yet.');
    const { action, used, extra, resetMovement } = req.body as z.output<typeof combatSpendSchema>;
    if (resetMovement) {
        // Figur zurück an die Stelle, an der ihr Weg in diesem Zug begann (Wunsch des Users)
        const start = combat.mapId ? await moveStart(ctx.pool, p.id) : null;
        await ctx.pool.execute('UPDATE CombatParticipants SET moved = ?, startX = NULL, startY = NULL WHERE id = ?', [0, p.id]);
        if (start && combat.mapId) await returnMarker(ctx, combat.mapId, p.markerId, start.x, start.y, res.locals);
    } else {
        const { actions } = turnRulesOf((await loadCampaignTemplate(ctx)).template);
        if (action !== TURN_MOVE && !actions.some(a => a.key === action)) throw badRequest('Unknown action.');
        if (extra && action === TURN_MOVE) throw badRequest('Movement has no extra action.');
        await changeSpent(ctx, p.id, spent => (extra ? changeExtraAction(spent, action!, extra) : used ? spendTurnAction(spent, action!) : freeTurnAction(spent, action!)));
    }
    res.json(await combatState(req, ctx));
});

r.post('/combat/begin', {
    live: 'combat',
    summary: 'Kampf beginnen (Runde 1)',
    description: 'Nur der DM. Fehlende Initiative würfelt der Server vorher aus. 409, wenn er schon läuft.',
    response: { schema: schemas.CombatState },
    errors: [403, 404, 409],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const { combat } = await requireCombat(ctx, res);
    if (combat.phase !== 'initiative') throw new HttpError(409, 'The combat has already begun.');
    for (const p of (await loadParticipants(ctx.pool, combat.id)).filter(row => row.initiative === null)) await rollInitiative(ctx, res, combat, p);
    const first = currentTurn(await loadParticipants(ctx.pool, combat.id), { currentId: null, round: 1 });
    await ctx.pool.execute("UPDATE Combats SET phase = 'running', round = 1, currentId = ? WHERE id = ?", [first.currentId, combat.id]);
    res.json(await combatState(req, ctx));
});

r.post('/combat/turn', {
    live: 'combat',
    summary: 'Nächster oder vorheriger Zug',
    description: 'Der DM immer, Spieler nur `next`, solange sie selbst am Zug sind (sonst 403). Besiegte werden übersprungen, nach dem Letzten beginnt die nächste Runde. Passt `currentId`/`round` nicht mehr zum Stand, ändert sich nichts (Schutz vor doppeltem Klick).',
    body: combatTurnSchema,
    response: { schema: schemas.CombatState },
    errors: [403, 404, 409],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { combat } = await requireCombat(ctx, res);
    if (combat.phase !== 'running') throw new HttpError(409, 'The combat has not begun yet.');
    const input = req.body as z.output<typeof combatTurnSchema>;
    const order = await loadParticipants(ctx.pool, combat.id);
    const now = currentTurn(order, combat);
    const stale = (input.currentId && input.currentId !== now.currentId) || (input.round !== undefined && input.round !== now.round);
    if (!stale) {
        if (!ctx.isDm && (input.direction !== 'next' || order.find(p => p.id === now.currentId)?.userId !== ctx.user.id)) {
            throw forbidden('You can only end your own turn.');
        }
        const next = moveTurn(order, combat, input.direction);
        const [done]: any = await ctx.pool.execute('UPDATE Combats SET currentId = ?, round = ? WHERE id = ? AND currentId <=> ? AND round = ?',
            [next.currentId, next.round, combat.id, combat.currentId, combat.round]);
        // Ein Schritt zurück lässt stehen, was schon verbraucht war
        if (input.direction === 'next' && next.currentId && done.affectedRows) await resetTurn(ctx.pool, next.currentId);
    }
    res.json(await combatState(req, ctx));
});

r.delete('/combat', {
    live: 'combat',
    summary: 'Kampf beenden',
    description: 'Nur der DM. Markierungen und Charakterbögen bleiben, wie sie sind.',
    response: { status: 204 },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const { combat, map } = await requireCombat(ctx, res);
    await ctx.pool.execute('DELETE FROM Combats WHERE id = ?', [combat.id]);
    if (!isMapClosed(map)) {
        await combatLog(ctx, `Combat on map "${map.name}" ended by ${userRef(ctx.user.id)}${combat.phase === 'running' ? ` in round ${combat.round}` : ''}`);
    }
    res.status(204).end();
});

export default r.router;
