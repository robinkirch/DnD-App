import {
    applyAdvancement, applyPhaseResults, computeSheet, itemChargeState, itemRechargeUsed, itemSpellCost, itemSpellLevel, knowsSpell, spellLevel, spellSlotsOf, evaluateFormula, formulaNumber, labelText, pendingStartItems,
    rollCheckmarkPhase, maskedFaces, rollFaces, sanitizeCharacterData, scopeFromSheet, trackStatus,
    type AdvancementChoice, type CharacterData, type DiceRng, type GameTemplate, type ItemTemplateData,
} from '@tavern/shared';
import {
    advanceSchema, approveAdvanceSchema, campaignDesignSchema, campaignDiceColorSchema, castSpellSchema, characterEventSchema, confirmPhaseSchema, equipItemSchema, itemChargesSchema, progressionAwardSchema,
    characterImportSchema, importSpellsPdfSchema, importSpellsSchema, saveSpellSchema, requestAdvanceSchema, rollAnimationSchema, undoAdvanceSchema, rollFeedQuerySchema, rollRequestSchema, rollsQuerySchema, saveCharacterSchema, saveItemTemplateDataSchema, startItemsSchema, startPhaseSchema,
    updateCampaignTemplateSchema, type z,
} from '@tavern/shared/schemas';
import { assertCampaignDm, ctxOf, requireCampaignDm, type CampaignContext } from '../../campaignAccess';
import { badRequest, forbidden, HttpError, notFound } from '../../httpError';
import { lastAdvanceOf, recordAdvance, replayRollsFor, undoLastAdvance } from '../../services/advancements';
import { applyCharacterImport, parseDndBeyond, planDndBeyondImport } from '../../services/characterImport';
import { deleteSpell, importSpells, saveSpell, spellDraftFromDdb } from '../../services/spells';
import { PdfFormError, readPdfFormFields } from '../../services/pdfForm';
import { customLogger, itemRef, loadPeople, userRef } from '../../logService';
import { baseUrlOf } from '../../services/images';
import { noteTurnUse } from '../../services/combat';
import { HIDDEN, SECRET, engine, performRoll } from '../../services/rolls';
import { getUserByName, getUsersByIds, parseJson, type User } from '../../util';
import { mainPool } from '../../grimoirePoolManager';
import { campaignMemberNames } from '../../services/campaignMembers';
import { documentedRouter } from '../../http/documentedRouter';
import { schemas } from '../../docs/openapi';
import { loadInventorySettings, loadItem, saveItem } from '../../services/inventory';
import { withTransaction } from '../../db';
import {
    assertCanUseTemplate, assertEquipPossible, characterDataOf, effectiveItemData, ensureSpellsImported, getCampaignTemplateInfo,
    latestVersionOf, listSpells, loadCampaignTemplate, loadChargedItems, loadEquipped, loadSpell, loadTemplateVersion, saveCampaignTemplateSettings, saveCharacterData,
    serverRng, slotsOccupiedBy, equipSlotsByRecipe, recipeCategoriesOf,
} from '../../services/templates';

/**
 * Charakterbogen einer Kampagne: Vorlage der Kampagne, Charaktere, Würfe (Server würfelt), Ereignisse (Rasten),
 * Fortschritt (EP, Meilensteine, Prüfphase), Aufstieg, Zauber, Systemwerte von Items, Ausrüsten.
 * Rechte: eigener Charakter oder DM; Fortschritt vergeben/Prüfphase/Freigabe/Vorlage ändern nur DM.
 * Berechnet wird mit der Engine aus `@tavern/shared` – nie Werte vom Client übernehmen.
 */
const r = documentedRouter('/campaigns/:campaignId', { tags: ['Characters'] });

const userOf = (ctx: CampaignContext, username: string): Promise<User> =>
    username === ctx.username ? Promise.resolve(ctx.user) : getUserByName(ctx.pool, username, ctx.campaignId);

function assertSelfOrDm(ctx: CampaignContext, user: User) {
    if (!ctx.isDm && user.id !== ctx.user.id) throw forbidden('You can only access your own character.');
}

const languageOf = (template: GameTemplate) => template.meta.locale ?? 'de';

async function characterNameOf(ctx: CampaignContext, userId: string): Promise<string | null> {
    const [rows]: any = await ctx.pool.execute('SELECT characterName FROM Users WHERE id = ?', [userId]);
    return rows[0]?.characterName ?? null;
}

async function characterResponse(ctx: CampaignContext, user: User, loaded?: { template: GameTemplate; templateId: string; version: number }) {
    const t = loaded ?? await loadCampaignTemplate(ctx);
    const { data, updatedAt } = await characterDataOf(ctx.pool, user.id, t.template);
    const equipped = await loadEquipped(ctx.pool, ctx.campaignId, user.id);
    return {
        username: user.name,
        userId: user.id,
        characterName: await characterNameOf(ctx, user.id),
        templateVersion: t.version,
        data,
        equipped,
        updatedAt,
        lastAdvance: await lastAdvanceOf(ctx.pool, user.id, t.template, updatedAt, languageOf(t.template)),
    };
}

// ============================================================================= Vorlage der Kampagne

async function templateResponse(ctx: CampaignContext) {
    const t = await loadCampaignTemplate(ctx);
    const [rows]: any = await mainPool.execute('SELECT name FROM Templates WHERE id = ?', [t.templateId]);
    const { pendingPhase: _pending, ...settings } = t.settings;
    return {
        templateId: t.templateId,
        version: t.version,
        name: rows[0]?.name ?? labelText(t.template.meta.name),
        latestVersion: await latestVersionOf(t.templateId),
        template: t.template,
        settings,
    };
}

r.get('/template', {
    summary: 'Spielvorlage der Kampagne (feste Version)',
    description: '`latestVersion` > `version` = Update verfügbar (nur der DM kann umstellen).',
    response: { schema: schemas.CampaignTemplate },
}, async (req, res) => {
    res.json(await templateResponse(ctxOf(req)));
});

r.patch('/template', {
    live: ['campaign', 'characters'],
    summary: 'Vorlage, Version oder Einstellungen ändern (nur DM)',
    description: 'Neue Vorlage: mitgeliefert oder eigene. Ohne `version` die neueste. Charakterdaten bleiben erhalten (Zuordnung über die Schlüssel).',
    body: updateCampaignTemplateSchema,
    response: { schema: schemas.CampaignTemplate },
    errors: [403],
    middleware: [requireCampaignDm],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const input = req.body as z.output<typeof updateCampaignTemplateSchema>;
    const info = await getCampaignTemplateInfo(ctx.pool, ctx.campaignId);
    if (input.templateId || input.version) {
        const templateId = input.templateId ?? info.templateId;
        if (templateId !== info.templateId) await assertCanUseTemplate(templateId, ctx.username);
        const { version } = await loadTemplateVersion(templateId, input.version ?? null);
        await ctx.pool.execute('UPDATE Campaigns SET templateId = ?, templateVersion = ? WHERE id = ?', [templateId, version, ctx.campaignId]);
        await customLogger({
            level: 'info', message: `Game template changed to ${templateId} v${version} by ${userRef(ctx.user.id)}`,
            user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId,
        });
    }
    if (input.settings) await saveCampaignTemplateSettings(ctx.pool, ctx.campaignId, { ...info.settings, ...input.settings });
    res.json(await templateResponse(ctx));
});

r.get('/spells', {
    summary: 'Zauber der Vorlage',
    description: 'Wird beim ersten Abruf je Vorlagenversion aus dem JSON-Block der Vorlage importiert (Abgleich über `key`).',
    response: { schema: schemas.Spell.array() },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const t = await loadCampaignTemplate(ctx);
    await ensureSpellsImported(ctx.pool, t.templateId, t.version, t.template);
    res.json(await listSpells(ctx.pool, t.templateId));
});

/** Formularfelder eines hochgeladenen PDF (Base64 oder Data-URI). */
function pdfFields(file: string): Record<string, string> {
    const buffer = Buffer.from(file.replace(/^data:[^,]*,/, '').replace(/\s+/g, ''), 'base64');
    if (buffer.length < 16) throw badRequest('The file is empty.');
    try {
        return readPdfFormFields(buffer);
    } catch (err) {
        if (err instanceof PdfFormError) throw badRequest(err.message);
        throw err;
    }
}

r.post('/spells/import', {
    live: 'spells',
    summary: 'Eigene Zauber aus einer Datei übernehmen (nur DM)',
    description: [
        'Zauber im Format der Vorlage (`key` optional, `label`, Felder der Zauberliste). Felder, die die Vorlage nicht kennt, fallen weg.',
        'Vorhandene (gleicher Schlüssel oder Name in einer Sprache) bleiben unverändert; nur eigene mit `data.incomplete` werden aufgefüllt und behalten ihren Schlüssel.',
        'Eigene Zauber gelten für alle Kampagnen dieses Grimoires mit derselben Vorlage.',
    ].join(' '),
    body: importSpellsSchema,
    response: { schema: schemas.SpellImportResult },
    errors: [400, 403],
    middleware: [requireCampaignDm],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const t = await loadCampaignTemplate(ctx);
    const drafts = (req.body as z.output<typeof importSpellsSchema>).spells.map(({ key, label, ...data }) => ({ key, label, data }));
    res.json(await withTransaction(ctx.pool, conn => importSpells(conn, t, drafts)));
});

r.post('/spells/import-pdf', {
    live: 'spells',
    summary: 'Zauber aus einem Charakter-PDF von D&D Beyond übernehmen (nur DM)',
    description: [
        'Liest alle Zauber des Bogens, auch die nicht vorbereiteten der Klassenliste. Der Charakter selbst wird nicht importiert.',
        'Der Export enthält Werte (Grad, Zeitaufwand, Reichweite …), aber keine Beschreibung: neue Zauber bekommen `data.incomplete`.',
    ].join(' '),
    body: importSpellsPdfSchema,
    response: { schema: schemas.SpellImportResult },
    errors: [400, 403],
    middleware: [requireCampaignDm],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const t = await loadCampaignTemplate(ctx);
    const { file } = req.body as z.output<typeof importSpellsPdfSchema>;
    const ddb = parseDndBeyond(pdfFields(file));
    if (!ddb.allSpells.length) throw badRequest('This character sheet contains no spells.');
    const mainClass = [...ddb.classes].sort((a, b) => b.level - a.level)[0]?.name ?? '';
    res.json(await withTransaction(ctx.pool, conn => importSpells(conn, t, ddb.allSpells.map(s => spellDraftFromDdb(t.template, s, mainClass)))));
});

r.post('/spells', {
    live: 'spells',
    summary: 'Eigenen Zauber anlegen (nur DM)',
    description: 'Der Server vergibt den Schlüssel. 409, wenn es einen Zauber mit diesem Namen schon gibt.',
    body: saveSpellSchema,
    response: { schema: schemas.Spell, status: 201 },
    errors: [400, 403, 409],
    middleware: [requireCampaignDm],
}, async (req, res) => {
    const ctx = ctxOf(req);
    res.status(201).json(await saveSpell(ctx.pool, await loadCampaignTemplate(ctx), null, req.body as z.output<typeof saveSpellSchema>));
});

r.put('/spells/:key', {
    live: 'spells',
    summary: 'Eigenen Zauber ändern (nur DM)',
    description: 'Zauber der Vorlage lassen sich nicht ändern (409).',
    body: saveSpellSchema,
    response: { schema: schemas.Spell },
    errors: [400, 403, 404, 409],
    middleware: [requireCampaignDm],
}, async (req, res) => {
    const ctx = ctxOf(req);
    res.json(await saveSpell(ctx.pool, await loadCampaignTemplate(ctx), (req.params as { key: string }).key, req.body as z.output<typeof saveSpellSchema>));
});

r.delete('/spells/:key', {
    live: 'spells',
    summary: 'Eigenen Zauber löschen (nur DM)',
    description: 'Charaktere, die ihn kennen, behalten nur den Schlüssel im Bogen.',
    response: { status: 204 },
    errors: [403, 404, 409],
    middleware: [requireCampaignDm],
}, async (req, res) => {
    const ctx = ctxOf(req);
    await deleteSpell(ctx.pool, (await loadCampaignTemplate(ctx)).templateId, (req.params as { key: string }).key);
    res.status(204).end();
});

// ============================================================================= Systemwerte von Items

r.get('/item-data', {
    summary: 'Systemwerte aller Items in dieser Kampagne',
    description: 'Werte am Item (gleich für jede Vorlage), feldweise überschrieben durch Ausnahmen der Kampagne. `equipSlots` = Plätze, auf die das Item darf (Zuordnung Kategorie → Platz aus Vorlage und Kampagne), `categories` = Namen seiner Grimoire-Kategorien; Items ohne Werte erscheinen nur, wenn sie einen Platz haben.',
    response: { schema: schemas.ItemTemplateDataMap },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const t = await loadCampaignTemplate(ctx);
    const categories = await recipeCategoriesOf(ctx.pool);
    const [data, slots] = await Promise.all([effectiveItemData(ctx.pool, ctx.campaignId), equipSlotsByRecipe(ctx.pool, ctx.campaignId, t.template, undefined, categories)]);
    const result: Record<string, ItemTemplateData> = {};
    const names = (recipeId: string) => (categories.get(recipeId) ?? []).map(c => c.name).sort((x, y) => x.localeCompare(y, 'de'));
    for (const [recipeId, values] of data) result[recipeId] = { ...values, equipSlots: slots.get(recipeId) ?? [], categories: names(recipeId) };
    for (const [recipeId, equipSlots] of slots) if (!result[recipeId] && equipSlots.length) result[recipeId] = { equipSlots, categories: names(recipeId) };
    res.json(result);
});

r.get('/item-overrides', {
    summary: 'Ausnahmen der Kampagne (nur DM)',
    response: { schema: schemas.ItemTemplateDataMap },
    errors: [403],
    middleware: [requireCampaignDm],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const [rows]: any = await ctx.pool.execute('SELECT recipeId, data FROM CampaignItemOverrides WHERE campaignId = ?', [ctx.campaignId]);
    res.json(Object.fromEntries(rows.map((row: any) => [row.recipeId, parseJson(row.data, {})])));
});

r.put('/item-overrides/:recipeId', {
    live: 'itemOverrides',
    summary: 'Ausnahme für ein Item speichern (nur DM)',
    body: saveItemTemplateDataSchema,
    response: { status: 204 },
    errors: [403],
    middleware: [requireCampaignDm],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { recipeId } = req.params as { recipeId: string };
    const [recipe]: any = await ctx.pool.execute('SELECT id FROM Recipes WHERE id = ?', [recipeId]);
    if (!recipe[0]) throw notFound('Recipe not found.');
    const { data } = req.body as z.output<typeof saveItemTemplateDataSchema>;
    await ctx.pool.execute(
        `INSERT INTO CampaignItemOverrides (campaignId, recipeId, data, updatedAt) VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE data = VALUES(data), updatedAt = VALUES(updatedAt)`,
        [ctx.campaignId, recipeId, JSON.stringify(data), Date.now()]);
    res.status(204).end();
});

r.delete('/item-overrides/:recipeId', {
    live: 'itemOverrides',
    summary: 'Ausnahme für ein Item entfernen (nur DM)',
    response: { status: 204 },
    errors: [403],
    middleware: [requireCampaignDm],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { recipeId } = req.params as { recipeId: string };
    await ctx.pool.execute('DELETE FROM CampaignItemOverrides WHERE campaignId = ? AND recipeId = ?', [ctx.campaignId, recipeId]);
    res.status(204).end();
});

// ============================================================================= Ausrüsten

r.post('/inventory/items/:itemId/equip', {
    live: ['inventory', 'characters'],
    summary: 'Item ausrüsten oder ablegen',
    description: '`slot: null` = ablegen. Nur Items im Hauptinventar (keine Köcherplätze). Der Platz muss laut Zuordnung Kategorie → Platz erlaubt sein (400) und frei sein (409). Besitzer oder DM.',
    body: equipItemSchema,
    response: { schema: schemas.EquippedItem.array() },
    errors: [403, 409],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { itemId } = req.params as { itemId: string };
    const { slot } = req.body as z.output<typeof equipItemSchema>;
    const item = await loadItem(ctx.pool, ctx.campaignId, itemId);
    if (!ctx.isDm && item.userId !== ctx.user.id) throw forbidden('You can only equip your own items.');
    if (item.inventoryName !== null || item.slotNumber < 0) throw badRequest('Only items in the main inventory can be equipped.');
    const t = await loadCampaignTemplate(ctx);
    if (slot === null) {
        await ctx.pool.execute('UPDATE InventoryItems SET equipSlot = NULL WHERE id = ?', [itemId]);
    } else {
        if (!item.recipeId) throw badRequest('Free items have no system values and cannot be equipped.');
        const data: ItemTemplateData = (await effectiveItemData(ctx.pool, ctx.campaignId, [item.recipeId])).get(item.recipeId) ?? {};
        const allowed = (await equipSlotsByRecipe(ctx.pool, ctx.campaignId, t.template, [item.recipeId])).get(item.recipeId) ?? [];
        const others = (await loadEquipped(ctx.pool, ctx.campaignId, item.userId)).filter(other => other.id !== itemId);
        assertEquipPossible(t.template, data, slot, allowed, others);
        await ctx.pool.execute('UPDATE InventoryItems SET equipSlot = ? WHERE id = ?', [slot, itemId]);
        await customLogger({
            level: 'info', message: `Item ${itemRef(item)} equipped (${slotsOccupiedBy(slot, data).join(', ')}) by ${userRef(ctx.user.id)}`,
            user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId,
        });
    }
    res.json(await loadEquipped(ctx.pool, ctx.campaignId, item.userId));
});

// ============================================================================= Charaktere

r.put('/design', {
    live: 'campaign',
    summary: 'Eigenes Design der Kampagnenseiten',
    description: 'Gilt nur für den angemeldeten User in dieser Kampagne. Der DM sieht den Charakter eines Spielers in dessen Design (`invitedUsernames[].design`).',
    body: campaignDesignSchema,
    response: { status: 204 },
}, async (req, res) => {
    const ctx = ctxOf(req);
    await ctx.pool.execute('UPDATE Users SET design = ? WHERE id = ?', [(req.body as z.output<typeof campaignDesignSchema>).design, ctx.user.id]);
    res.status(204).end();
});

r.put('/dice-color', {
    live: 'campaign',
    summary: 'Eigene Würfelfarbe',
    description: 'Gilt nur für den angemeldeten User in dieser Kampagne (Würfel, Würfelfenster, Würfelprotokoll, Spielerfigur auf der Karte). `null` = automatisch aus dem Username. Alle sehen sie in `invitedUsernames[].diceColor`.',
    body: campaignDiceColorSchema,
    response: { status: 204 },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { diceColor } = req.body as z.output<typeof campaignDiceColorSchema>;
    await ctx.pool.execute('UPDATE Users SET diceColor = ? WHERE id = ?', [diceColor ? diceColor.toLowerCase() : null, ctx.user.id]);
    res.status(204).end();
});

r.get('/characters', {
    summary: 'Charaktere der Kampagne',
    description: 'DM: alle Spieler (ohne DM). Spieler: nur der eigene.',
    response: { schema: schemas.Character.array() },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const t = await loadCampaignTemplate(ctx);
    if (!ctx.isDm) return res.json([await characterResponse(ctx, ctx.user, t)]);
    const [rows]: any = await ctx.pool.execute('SELECT id, username, campaignId FROM Users WHERE campaignId = ? AND id <> ? ORDER BY username', [ctx.campaignId, ctx.user.id]);
    // Entfernte Spieler behalten ihren Eintrag in der Grimoire-DB, gehören aber nicht mehr zur Runde
    const members = new Set(await campaignMemberNames(ctx.campaignId));
    const result = [];
    for (const row of rows) if (members.has(row.username)) result.push(await characterResponse(ctx, { id: row.id, name: row.username, campaign: row.campaignId }, t));
    res.json(result);
});

r.get('/characters/:username', {
    summary: 'Charakter eines Spielers',
    description: 'Eigener Charakter oder DM. Ohne gespeicherte Daten: Standardwerte der Vorlage.',
    response: { schema: schemas.Character },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const user = await userOf(ctx, (req.params as { username: string }).username);
    assertSelfOrDm(ctx, user);
    res.json(await characterResponse(ctx, user));
});

r.put('/characters/:username', {
    live: req => ({ topic: 'characters', id: (req.params as { username: string }).username }),
    summary: 'Charakter speichern',
    description: [
        'Eigener Charakter oder DM. Daten werden gegen die Vorlage bereinigt: Spieler können DM-Werte, DM-Boni sowie EP/Stufe (Fortschritt) nicht selbst ändern.',
        'Mit `baseUpdatedAt` (Stand, auf dem die Änderung beruht): wurde der Charakter inzwischen anders gespeichert, kommt **409**',
        '`{ error, conflict: true, current }` mit dem aktuellen Charakter, nichts wird gespeichert.',
    ].join(' '),
    body: saveCharacterSchema,
    response: { schema: schemas.Character },
    errors: [403, 409],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const user = await userOf(ctx, (req.params as { username: string }).username);
    assertSelfOrDm(ctx, user);
    const t = await loadCampaignTemplate(ctx);
    const input = req.body as z.output<typeof saveCharacterSchema>;
    const saved = await withTransaction(ctx.pool, async conn => {
        // Zeile sperren, damit zwei gleichzeitige Speicherungen nicht beide die Prüfung bestehen
        const [rows]: any = await conn.execute('SELECT updatedAt FROM Characters WHERE userId = ? FOR UPDATE', [user.id]);
        const current = rows[0]?.updatedAt == null ? null : Number(rows[0].updatedAt);
        if (input.baseUpdatedAt !== undefined && input.baseUpdatedAt !== current) return false;
        const previous = (await characterDataOf(conn, user.id, t.template)).data;
        const data = sanitizeCharacterData(t.template, input.data, previous, { isDm: ctx.isDm });
        await saveCharacterData(conn, ctx.campaignId, user.id, t.version, data);
        return true;
    });
    if (!saved) {
        return void res.status(409).json({
            error: 'The character was changed in the meantime.', conflict: true, requestId: req.requestId,
            current: await characterResponse(ctx, user, t),
        });
    }
    res.json(await characterResponse(ctx, user, t));
});

r.post('/characters/:username/events', {
    live: req => ({ topic: 'characters', id: (req.params as { username: string }).username }),
    summary: 'Ereignis anwenden (z. B. Rast)',
    description: [
        'Setzt Ressourcen nach den Regeln der Vorlage (`resources[].on`) und lädt Items im Hauptinventar nach ihren Systemwerten auf',
        '(`charges.recharge`, auch nicht ausgerüstete; Würfel würfelt der Server). Eigener Charakter oder DM. Steht im Protokoll.',
    ].join(' '),
    body: characterEventSchema,
    response: { schema: schemas.Character },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const user = await userOf(ctx, (req.params as { username: string }).username);
    assertSelfOrDm(ctx, user);
    const { event } = req.body as z.output<typeof characterEventSchema>;
    const t = await loadCampaignTemplate(ctx);
    const eventDef = (t.template.events ?? []).find(e => e.key === event);
    if (!eventDef) throw badRequest(`Unknown event "${event}".`);
    const { data } = await characterDataOf(ctx.pool, user.id, t.template);
    const equipped = await loadEquipped(ctx.pool, ctx.campaignId, user.id);
    const sheet = computeSheet(t.template, data, equipped, languageOf(t.template));
    const next: CharacterData = JSON.parse(JSON.stringify(data));
    next.resources ??= {};
    engine(() => {
        for (const resource of t.template.resources ?? []) {
            const formula = resource.on?.[event];
            if (!formula) continue;
            const state = sheet.resources[resource.key];
            const value = formulaNumber(evaluateFormula(formula, scopeFromSheet(t.template, sheet, { current: state.current, max: state.max })));
            next.resources[resource.key] = { ...(next.resources[resource.key] ?? {}), current: Math.max(0, Math.min(state.max, Math.round(value))) };
        }
    });
    await saveCharacterData(ctx.pool, ctx.campaignId, user.id, t.version, next);
    let recharged = false;
    for (const item of await loadChargedItems(ctx.pool, ctx.campaignId, user.id)) {
        const used = engine(() => itemRechargeUsed(t.template, sheet, item, event, serverRng));
        if (used === null || used === item.chargesUsed) continue;
        await ctx.pool.execute('UPDATE InventoryItems SET chargesUsed = ? WHERE id = ? AND campaignId = ?', [used, item.id, ctx.campaignId]);
        recharged = true;
    }
    if (recharged) res.locals.live = [{ topic: 'inventory' }];
    await customLogger({
        level: 'info', message: `${userRef(user.id)}: ${labelText(eventDef.label, languageOf(t.template))}`,
        user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId,
    });
    res.json(await characterResponse(ctx, user, t));
});

r.post('/characters/:username/cast', {
    live: req => ({ topic: 'characters', id: (req.params as { username: string }).username }),
    summary: 'Zauber wirken',
    description: [
        'Eigener Charakter oder DM. Der Zauber muss auf einer Zauberliste des Charakters stehen. `slot` = Ressource des Zauberplatzes (`combat.spells.slots` der Vorlage),',
        'davon geht einer ab; ohne `slot` kostet er nichts (Zaubertrick, Ritual, Merkmal). 409, wenn keiner mehr da ist, 400, wenn sein Grad zu niedrig ist.',
        'Mit `itemId`: Zauber eines ausgerüsteten Items (nicht auf der Zauberliste). Kosten laut Item: Ladungen (`level` = höherer Grad, wenn erlaubt; 409 ohne genug Ladungen),',
        'frei oder Zauberplatz wie oben.',
        'Im laufenden Kampf hakt der Server die Aktion laut Zeitaufwand ab. Gewürfelt wird extra (`POST /rolls`, `source.type = spell`). Steht im Protokoll.',
    ].join(' '),
    body: castSpellSchema,
    response: { schema: schemas.Character },
    errors: [400, 403, 404, 409],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const user = await userOf(ctx, (req.params as { username: string }).username);
    assertSelfOrDm(ctx, user);
    const input = req.body as z.output<typeof castSpellSchema>;
    const t = await loadCampaignTemplate(ctx);
    const language = languageOf(t.template);
    const spell = await loadSpell(ctx.pool, t.templateId, input.spell);
    if (!spell) throw notFound('Spell not found.');
    const equipped = await loadEquipped(ctx.pool, ctx.campaignId, user.id);
    let castLevel: number | null = null;
    await withTransaction(ctx.pool, async conn => {
        await conn.execute('SELECT userId FROM Characters WHERE userId = ? FOR UPDATE', [user.id]);
        const { data } = await characterDataOf(conn, user.id, t.template);
        const sheet = computeSheet(t.template, data, equipped, language);
        const item = input.itemId ? equipped.find(i => i.id === input.itemId) : undefined;
        const viaItem = item?.data?.spells?.find(x => x.spell === spell.key);
        if (input.itemId) {
            if (!item) throw badRequest('This item is not equipped.');
            if (!viaItem) throw badRequest('This item has no such spell.');
            const own = spellLevel(t.template, spell);
            if (viaItem.use === 'free') { castLevel = itemSpellLevel(viaItem, own); return; }
            if (viaItem.use === 'charges') {
                const state = itemChargeState(t.template, sheet, item);
                const cost = itemSpellCost(viaItem, own, input.level);
                if (!state || state.current < cost) throw new HttpError(409, 'Not enough charges left.');
                castLevel = itemSpellLevel(viaItem, own, input.level);
                // Zeile sperren, damit zwei Klicks nicht dieselbe Ladung verbrauchen
                const [rows]: any = await conn.execute('SELECT chargesUsed FROM InventoryItems WHERE id = ? AND campaignId = ? FOR UPDATE', [item.id, ctx.campaignId]);
                const used = Number(rows[0]?.chargesUsed ?? 0) || 0;
                if (state.max - used < cost) throw new HttpError(409, 'Not enough charges left.');
                await conn.execute('UPDATE InventoryItems SET chargesUsed = ? WHERE id = ? AND campaignId = ?', [used + cost, item.id, ctx.campaignId]);
                return;
            }
        } else if (!knowsSpell(t.template, sheet, spell.key)) throw badRequest('This spell is not on the spell list of the character.');
        if (!input.slot) return;
        const slot = spellSlotsOf(t.template, sheet, language).find(s => s.resource === input.slot);
        if (!slot) throw badRequest('Unknown spell slot.');
        if (slot.level < (spellLevel(t.template, spell) ?? 0)) throw badRequest('The level of this spell slot is too low.');
        if (slot.current <= 0) throw new HttpError(409, 'No spell slot left.');
        castLevel = slot.level;
        await saveCharacterData(conn, ctx.campaignId, user.id, t.version, {
            ...data, resources: { ...data.resources, [slot.resource]: { ...(data.resources?.[slot.resource] ?? {}), current: slot.current - 1 } },
        });
    });
    const live: { topic: 'combat' | 'inventory' }[] = [];
    if (await noteTurnUse(ctx, user.id, { cast: spell })) live.push({ topic: 'combat' });
    if (input.itemId) live.push({ topic: 'inventory' });
    if (live.length) res.locals.live = live;
    await customLogger({
        level: 'info', message: `${userRef(user.id)} cast ${spell.label}${castLevel === null ? '' : ` (level ${castLevel})`}`,
        user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId,
    });
    res.json(await characterResponse(ctx, user, t));
});

r.put('/characters/:username/items/:itemId/charges', {
    live: req => [{ topic: 'characters', id: (req.params as { username: string }).username }, { topic: 'inventory' }],
    summary: 'Ladungen eines Items setzen',
    description: 'Eigener Charakter oder DM. Setzt die verbleibenden Ladungen eines Items im Hauptinventar (höchstens die Höchstzahl). 400, wenn das Item keine Ladungen hat.',
    body: itemChargesSchema,
    response: { schema: schemas.Character },
    errors: [400, 403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { username, itemId } = req.params as { username: string; itemId: string };
    const user = await userOf(ctx, username);
    assertSelfOrDm(ctx, user);
    const { current } = req.body as z.output<typeof itemChargesSchema>;
    const t = await loadCampaignTemplate(ctx);
    const item = (await loadChargedItems(ctx.pool, ctx.campaignId, user.id)).find(i => i.id === itemId);
    if (!item) throw notFound('Item with charges not found.');
    const { data } = await characterDataOf(ctx.pool, user.id, t.template);
    const sheet = computeSheet(t.template, data, await loadEquipped(ctx.pool, ctx.campaignId, user.id), languageOf(t.template));
    const state = itemChargeState(t.template, sheet, item);
    if (!state) throw badRequest('This item has no charges.');
    await ctx.pool.execute('UPDATE InventoryItems SET chargesUsed = ? WHERE id = ? AND campaignId = ?', [state.max - Math.min(state.max, current), item.id, ctx.campaignId]);
    res.json(await characterResponse(ctx, user, t));
});

r.post('/characters/:username/start-items', {
    live: req => [{ topic: 'characters', id: (req.params as { username: string }).username }, { topic: 'inventory' }],
    summary: 'Startausrüstung übernehmen',
    description: [
        'Eigener Charakter oder DM. Legt die Startgegenstände des gewählten Katalog-Eintrags (`id` = `<katalog>:<eintrag>`, z. B. Klasse oder Hintergrund)',
        'einmal ins Hauptinventar: Grimoire-Item gleichen Namens (ohne Groß/klein), sonst freies Item. 400, wenn der Eintrag nicht gewählt ist,',
        'keine Startgegenstände hat oder schon übernommen wurde. Steht im Protokoll.',
    ].join(' '),
    body: startItemsSchema,
    response: { schema: schemas.Character },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const user = await userOf(ctx, (req.params as { username: string }).username);
    assertSelfOrDm(ctx, user);
    const { id } = req.body as z.output<typeof startItemsSchema>;
    const t = await loadCampaignTemplate(ctx);
    const language = languageOf(t.template);
    const added = await withTransaction(ctx.pool, async connection => {
        // Zeile sperren: doppelte Klicks legen nichts doppelt an
        await connection.execute('SELECT userId FROM Characters WHERE userId = ? FOR UPDATE', [user.id]);
        const { data } = await characterDataOf(connection, user.id, t.template);
        const pending = pendingStartItems(t.template, data, language).find(p => p.id === id);
        if (!pending) throw badRequest('This starting equipment is not available.');
        const settings = await loadInventorySettings(connection, ctx.campaignId);
        const names = [...new Set(pending.items.map(i => i.name.trim().toLowerCase()))];
        const [rows]: any = await connection.query('SELECT id, name, value FROM Recipes WHERE LOWER(name) IN (?)', [names]);
        const recipes = new Map<string, { id: string; name: string; value: string | number | null }>((rows as any[]).map(r => [String(r.name).trim().toLowerCase(), r]));
        const added: string[] = [];
        for (const item of pending.items) {
            const recipe = recipes.get(item.name.trim().toLowerCase());
            const quantity = Math.max(1, Math.min(999, Math.round(item.quantity ?? 1)));
            await saveItem(connection, ctx.campaignId, user.id, {
                name: recipe?.name ?? item.name.trim(), recipeId: recipe?.id ?? null, quantity, value: recipe?.value ?? 0,
            }, settings);
            added.push(`${quantity}× ${recipe ? itemRef({ name: recipe.name, recipeId: recipe.id }) : item.name.trim()}`);
        }
        await saveCharacterData(connection, ctx.campaignId, user.id, t.version, { ...data, startItems: [...(data.startItems ?? []), id] });
        return { source: pending.source, added };
    });
    await customLogger({
        level: 'info', message: `${userRef(user.id)} took the starting equipment of ${added.source}: ${added.added.join(', ')}`,
        user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId,
    });
    res.json(await characterResponse(ctx, user, t));
});

// ============================================================================= Fortschritt & Aufstieg

r.post('/characters/:username/advance', {
    live: req => ({ topic: 'characters', id: (req.params as { username: string }).username }),
    summary: 'Aufstieg durchführen',
    description: [
        'Eigener Charakter oder DM. `choices` je Schrittindex (`advancement[i]`): `rollOrAverage` `{ mode: "roll"|"average" }`,',
        '`points` `{ alloc: { key: n } }` oder mit `orCatalog` `{ feat: "<eintrag>" }` (Talent statt Punkte, Voraussetzungen geprüft; alt: `orList` `{ feat: "Name" }`),',
        '`choose` `{ entries: [...] }`, `addEntry` `{ label }`, `note` `{ text }`.',
        'Fällige Katalog-Auswahl (z. B. Unterklasse, siehe `advancementPreview`): `"catalog:<katalog>": { value: "<eintrag>" }`.',
        'Auswahlen an Merkmalen (Kampfstil, Expertise, Unterauswahl eines Talents …): `"choice:<auswahl-id>": { entries: [...] }`;',
        'mit dieser Stufe neu fällige Auswahlen sind Pflicht (400 `Missing choice`), ältere offene dürfen offen bleiben.',
        'Gewürfelt wird auf dem Server. 400, wenn kein Aufstieg möglich ist (oder die Freigabe fehlt).',
    ].join(' '),
    body: advanceSchema,
    response: { schema: schemas.Character },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const user = await userOf(ctx, (req.params as { username: string }).username);
    assertSelfOrDm(ctx, user);
    const { track, choices } = req.body as z.output<typeof advanceSchema>;
    const t = await loadCampaignTemplate(ctx);
    const { data } = await characterDataOf(ctx.pool, user.id, t.template);
    const equipped = await loadEquipped(ctx.pool, ctx.campaignId, user.id);
    const language = languageOf(t.template);
    // Würfel eines rückgängig gemachten Aufstiegs auf dieselbe Stufe wiederverwenden (kein Neu-Würfeln per Rückgängig)
    const advance = (queue: { sides: number; value: number }[]) => {
        const drawn: { sides: number; value: number }[] = [];
        const rng: DiceRng = sides => {
            const value = queue[0]?.sides === sides ? queue.shift()!.value : serverRng(sides);
            drawn.push({ sides, value });
            return value;
        };
        const result = engine(() => applyAdvancement(t.template, data, track, choices as Record<string, AdvancementChoice>, rng, t.settings, equipped, language));
        return { result, drawn };
    };
    let { result, drawn } = advance([]);
    // Würfel eines rückgängig gemachten Aufstiegs auf dieselbe Stufe wiederverwenden (kein Neu-Würfeln per Rückgängig);
    // die Engine rechnet rein, der erste Lauf liefert nur die Zielstufe
    const replay = await replayRollsFor(ctx.pool, user.id, track, result.newLevel);
    if (replay?.length) ({ result, drawn } = advance([...replay]));
    await withTransaction(ctx.pool, async conn => {
        await conn.execute('SELECT userId FROM Characters WHERE userId = ? FOR UPDATE', [user.id]);
        const updatedAt = await saveCharacterData(conn, ctx.campaignId, user.id, t.version, result.data);
        await recordAdvance(conn, {
            userId: user.id, campaignId: ctx.campaignId, track, fromLevel: result.newLevel - 1, toLevel: result.newLevel,
            dataBefore: data, templateVersion: t.version, rolls: drawn, createdBy: ctx.username, updatedAfter: updatedAt,
        });
    });
    const trackLabel = labelText((t.template.progression ?? []).find(p => p.key === track)?.label, language);
    await customLogger({
        level: 'info', message: `${userRef(user.id)} advanced: ${trackLabel} ${result.newLevel}${result.log.length ? ` – ${result.log.join('; ')}` : ''}`,
        user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId,
    });
    res.json(await characterResponse(ctx, user, t));
});

r.post('/characters/:username/undo-advance', {
    live: req => ({ topic: 'characters', id: (req.params as { username: string }).username }),
    summary: 'Letzten Aufstieg rückgängig machen',
    description: [
        'Eigener Charakter oder DM. Stellt den Bogen von vor dem letzten Aufstieg wieder her (`lastAdvance` in der Antwort von `GET /characters/:username`).',
        'Punkte (EP) und übernommene Startausrüstung bleiben; andere Änderungen am Bogen seit dem Aufstieg gehen verloren (`changedSince`).',
        'Mehrfach möglich (Stufe für Stufe). Gewürfelte Werte werden beim erneuten Aufstieg auf dieselbe Stufe wiederverwendet.',
        '409, wenn `id` nicht mehr der letzte Aufstieg ist.',
    ].join(' '),
    body: undoAdvanceSchema,
    response: { schema: schemas.Character },
    errors: [403, 404, 409],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const user = await userOf(ctx, (req.params as { username: string }).username);
    assertSelfOrDm(ctx, user);
    const { id } = req.body as z.output<typeof undoAdvanceSchema>;
    const t = await loadCampaignTemplate(ctx);
    const undone = await withTransaction(ctx.pool, conn => undoLastAdvance(conn, ctx.campaignId, user.id, id, t.template, t.version));
    const language = languageOf(t.template);
    const trackLabel = labelText((t.template.progression ?? []).find(p => p.key === undone.track)?.label, language);
    await customLogger({
        level: 'info', message: `${userRef(ctx.user.id)} undid the advancement of ${userRef(user.id)}: ${trackLabel} ${undone.toLevel} → ${undone.fromLevel}`,
        user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId,
    });
    res.json(await characterResponse(ctx, user, t));
});

r.post('/characters/:username/import', {
    live: req => ((req.body as { apply?: boolean } | undefined)?.apply
        ? [
            { topic: 'characters' as const, id: (req.params as { username: string }).username },
            { topic: 'spells' as const },
            ...((req.body as { inventory?: boolean }).inventory === false ? [] : [{ topic: 'inventory' as const }]),
        ]
        : []),
    summary: 'Charakter importieren (nur DM)',
    description: [
        'Importiert einen Charakter aus einer externen Quelle, vorerst `dndbeyond-pdf` (PDF-Export eines Charakters von D&D Beyond, Base64 oder Data-URI).',
        '`apply: false` liefert nur die Vorschau (`character: null`). `units` = Längeneinheit des Exports (`auto` erkennt sie, Ergebnis in `preview.units`). `preview.checks` = Abgleich mit der Vorlage (was fehlt danach?), `preview.openChoices` = danach noch offene Auswahlen.',
        '`apply: true` **ersetzt** Charakterbogen und Aufstiegs-Historie, mit `inventory: true` (Standard) auch das Hauptinventar (inkl. Geld, Köcher, Ausrüstung);',
        'mit `inventory: false` bleibt es unverändert, die Rüstungsklasse wird dann nicht angeglichen.',
        ' Gruppeninventare und Würfelprotokoll bleiben.',
        'Zauber, die es noch nicht gibt, werden als eigene Zauber ohne Beschreibung angelegt (`checks` mit `created`).',
        'Werte, die die Vorlage anders berechnet, werden als sichtbare Boni mit dem Grund „D&D Beyond“ angeglichen.',
        'Nur für Vorlagen im Stil von D&D 5e (Werte `klasse`, `stufe`, Attribute), sonst 400.',
    ].join(' '),
    body: characterImportSchema,
    response: { schema: schemas.CharacterImport },
    errors: [400, 403, 404],
    middleware: [requireCampaignDm],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const user = await userOf(ctx, (req.params as { username: string }).username);
    const { file, apply, units, inventory } = req.body as z.output<typeof characterImportSchema>;
    const fields = pdfFields(file);
    const t = await loadCampaignTemplate(ctx);
    const plan = await planDndBeyondImport(ctx.pool, ctx.campaignId, t.templateId, t.template, parseDndBeyond(fields), { units, inventory });
    if (!apply) {
        res.json({ preview: plan.preview, character: null });
        return;
    }
    const settings = await loadInventorySettings(ctx.pool, ctx.campaignId);
    await withTransaction(ctx.pool, conn => applyCharacterImport(conn, ctx.campaignId, { id: user.id, name: user.name }, t.version, plan, settings));
    await customLogger({
        level: 'info', message: `${userRef(ctx.user.id)} imported a character from D&D Beyond for ${userRef(user.id)}: ${plan.characterName}`,
        user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId,
    });
    res.json({ preview: plan.preview, character: await characterResponse(ctx, user, t) });
});

r.post('/characters/:username/request', {
    live: req => ({ topic: 'characters', id: (req.params as { username: string }).username }),
    summary: 'Freigabe eines Aufstiegs anfragen (Spieler)',
    description: 'Nur sinnvoll, wenn die Kampagne Freigaben verlangt. Setzt `progression[track].requested`.',
    body: requestAdvanceSchema,
    response: { schema: schemas.Character },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const user = await userOf(ctx, (req.params as { username: string }).username);
    assertSelfOrDm(ctx, user);
    const { track } = req.body as z.output<typeof requestAdvanceSchema>;
    const t = await loadCampaignTemplate(ctx);
    const { data } = await characterDataOf(ctx.pool, user.id, t.template);
    const status = engine(() => trackStatus(t.template, track, data, t.settings));
    if (!status.awaitingApproval) throw badRequest('No advancement is waiting for approval.');
    data.progression = { ...(data.progression ?? {}), [track]: { ...(data.progression?.[track] ?? {}), requested: true } };
    await saveCharacterData(ctx.pool, ctx.campaignId, user.id, t.version, data);
    await customLogger({ level: 'info', message: `${userRef(user.id)} asks for approval to advance`, user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId });
    res.json(await characterResponse(ctx, user, t));
});

r.post('/characters/:username/approve', {
    live: req => ({ topic: 'characters', id: (req.params as { username: string }).username }),
    summary: 'Aufstieg freigeben oder ablehnen (nur DM)',
    body: approveAdvanceSchema,
    response: { schema: schemas.Character },
    errors: [403],
    middleware: [requireCampaignDm],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const user = await userOf(ctx, (req.params as { username: string }).username);
    const { track, approve } = req.body as z.output<typeof approveAdvanceSchema>;
    const t = await loadCampaignTemplate(ctx);
    const { data } = await characterDataOf(ctx.pool, user.id, t.template);
    const status = engine(() => trackStatus(t.template, track, data, t.settings));
    data.progression = {
        ...(data.progression ?? {}),
        [track]: { ...(data.progression?.[track] ?? {}), requested: false, approved: approve ? status.available : 0 },
    };
    await saveCharacterData(ctx.pool, ctx.campaignId, user.id, t.version, data);
    await customLogger({
        level: 'info', message: `${userRef(ctx.user.id)} ${approve ? 'approved' : 'declined'} the advancement of ${userRef(user.id)}`,
        user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId,
    });
    res.json(await characterResponse(ctx, user, t));
});

r.post('/progression/award', {
    live: ['progression', 'characters'],
    summary: 'Punkte oder Meilenstein vergeben (nur DM)',
    description: '`xp`/`thresholds`: `amount` wird zum Punktewert addiert (nicht unter 0). `milestone`: ein Aufstieg je Spieler (ohne `amount`).',
    body: progressionAwardSchema,
    response: { schema: schemas.Character.array() },
    errors: [403],
    middleware: [requireCampaignDm],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const input = req.body as z.output<typeof progressionAwardSchema>;
    const t = await loadCampaignTemplate(ctx);
    const track = (t.template.progression ?? []).find(p => p.key === input.track);
    if (!track) throw badRequest(`Unknown track "${input.track}".`);
    if (!['xp', 'thresholds', 'milestone'].includes(track.mode)) throw badRequest('This track cannot be awarded.');
    if (track.mode !== 'milestone' && !input.amount) throw badRequest('amount is required.');
    const users: User[] = [];
    for (const username of [...new Set(input.usernames)]) users.push(await userOf(ctx, username));
    const result = [];
    for (const user of users) {
        const { data } = await characterDataOf(ctx.pool, user.id, t.template);
        if (track.mode === 'milestone') {
            const state = data.progression?.[track.key] ?? {};
            data.progression = { ...(data.progression ?? {}), [track.key]: { ...state, granted: (state.granted ?? 0) + 1 } };
        } else {
            data.values[track.value!] = Math.max(0, Number(data.values[track.value!] ?? 0) + (input.amount ?? 0));
        }
        await saveCharacterData(ctx.pool, ctx.campaignId, user.id, t.version, data);
        result.push(await characterResponse(ctx, user, t));
    }
    const label = labelText(track.label, languageOf(t.template));
    const what = track.mode === 'milestone' ? `a milestone (${label})` : `${input.amount} ${label}`;
    await customLogger({
        level: 'info',
        message: `${userRef(ctx.user.id)} awarded ${what} to ${users.map(u => userRef(u.id)).join(', ')}${input.reason ? `: ${input.reason}` : ''}`,
        user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId,
    });
    res.json(result);
});

async function progressionState(ctx: CampaignContext) {
    const info = await getCampaignTemplateInfo(ctx.pool, ctx.campaignId);
    const phase = info.settings.pendingPhase;
    if (!phase) return { phase: null };
    const users = await getUsersByIds(ctx.pool, Object.keys(phase.results));
    const [names]: any = await ctx.pool.execute('SELECT id, characterName FROM Users WHERE campaignId = ?', [ctx.campaignId]);
    const characterNames = new Map<string, string | null>(names.map((row: any) => [row.id, row.characterName ?? null]));
    const characters = Object.entries(phase.results)
        .filter(([userId]) => ctx.isDm || userId === ctx.user.id)
        .map(([userId, results]) => ({ username: users.get(userId)?.name ?? userId, characterName: characterNames.get(userId) ?? null, results }));
    return { phase: { track: phase.track, startedAt: phase.startedAt, characters } };
}

r.get('/progression', {
    summary: 'Laufende Prüfphase',
    description: 'Spieler sehen nur ihre eigenen Ergebnisse.',
    response: { schema: schemas.ProgressionState },
}, async (req, res) => {
    res.json(await progressionState(ctxOf(req)));
});

r.post('/progression/phase', {
    live: ['progression', 'characters'],
    summary: 'Prüfphase starten (nur DM)',
    description: 'Für eine Spur `checkmarks` (z. B. Winterphase): Der Server würfelt alle Häkchen aller Charaktere. Die Ergebnisse warten auf `…/phase/confirm`.',
    body: startPhaseSchema,
    response: { schema: schemas.ProgressionState },
    errors: [403, 409],
    middleware: [requireCampaignDm],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { track } = req.body as z.output<typeof startPhaseSchema>;
    const t = await loadCampaignTemplate(ctx);
    if (t.settings.pendingPhase) throw new HttpError(409, 'A phase is already running.');
    const [rows]: any = await ctx.pool.execute('SELECT userId FROM Characters WHERE campaignId = ?', [ctx.campaignId]);
    const [members, users] = await Promise.all([campaignMemberNames(ctx.campaignId), getUsersByIds(ctx.pool, rows.map((row: any) => row.userId))]);
    const results: Record<string, any[]> = {};
    for (const row of rows) {
        if (!members.includes(users.get(row.userId)?.name ?? '')) continue; // entfernte Spieler
        const { data } = await characterDataOf(ctx.pool, row.userId, t.template);
        const rolled = engine(() => rollCheckmarkPhase(t.template, track, data, serverRng, languageOf(t.template)));
        if (rolled.length) results[row.userId] = rolled;
    }
    await saveCampaignTemplateSettings(ctx.pool, ctx.campaignId, { ...t.settings, pendingPhase: { track, startedAt: Date.now(), results } });
    const label = labelText((t.template.progression ?? []).find(p => p.key === track)?.label, languageOf(t.template));
    await customLogger({ level: 'info', message: `${userRef(ctx.user.id)} started: ${label}`, user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId });
    res.json(await progressionState(ctx));
});

r.post('/progression/phase/confirm', {
    live: ['progression', 'characters'],
    summary: 'Prüfphase abschließen (nur DM)',
    description: '`apply: true` übernimmt die Ergebnisse und löscht die Häkchen, `false` verwirft die Würfe (Häkchen bleiben).',
    body: confirmPhaseSchema,
    response: { schema: schemas.ProgressionState },
    errors: [403, 409],
    middleware: [requireCampaignDm],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { apply } = req.body as z.output<typeof confirmPhaseSchema>;
    const t = await loadCampaignTemplate(ctx);
    const phase = t.settings.pendingPhase;
    if (!phase) throw new HttpError(409, 'No phase is running.');
    if (apply) {
        const language = languageOf(t.template);
        for (const [userId, results] of Object.entries(phase.results)) {
            const { data } = await characterDataOf(ctx.pool, userId, t.template);
            await saveCharacterData(ctx.pool, ctx.campaignId, userId, t.version, applyPhaseResults(t.template, phase.track, data, results));
            const improved = results.filter(r => r.success && r.to > r.from).map(r => `${r.label} ${r.from}→${r.to}`);
            await customLogger({
                level: 'info', message: `${userRef(userId)}: ${improved.length ? improved.join(', ') : '—'}`,
                user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId,
            });
            void language;
        }
    }
    const { pendingPhase: _done, ...rest } = t.settings;
    await saveCampaignTemplateSettings(ctx.pool, ctx.campaignId, { ...rest, pendingPhase: null });
    res.json({ phase: null });
});

// ============================================================================= Würfe

/**
 * Würfe der Kampagne für den Betrachter (verdeckte nur DM und Würfelnder, „?“-Würfe ohne Ergebnis außer für den DM). Standard: neueste zuerst;
 * mit `after` (laufende Nummer) die neueren in Wurfreihenfolge (Würfel-Warteschlange).
 */
async function rollsFor(ctx: CampaignContext, limit: number, id?: string, opts: { after?: number; upTo?: number; baseUrl?: string } = {}) {
    const after = opts.after;
    const upTo = after !== undefined ? opts.upTo : undefined;
    const [rows]: any = await ctx.pool.execute(
        `SELECT r.*, u.username, COALESCE(cu.characterName, u.characterName) AS characterName
         FROM Rolls r JOIN Users u ON u.id = r.userId LEFT JOIN Users cu ON cu.id = r.characterUserId
         WHERE r.campaignId = ? ${id ? 'AND r.id = ?' : ''} ${after !== undefined ? 'AND r.seq > ?' : ''} ${upTo !== undefined ? 'AND r.seq <= ?' : ''} ${ctx.isDm ? '' : `AND (r.hidden <> ${HIDDEN} OR r.userId = ?)`}
         ORDER BY ${after !== undefined ? 'r.seq ASC' : 'r.createdAt DESC'} LIMIT ${Math.max(1, Math.min(100, Math.floor(limit)))}`,
        [ctx.campaignId, ...(id ? [id] : []), ...(after !== undefined ? [after] : []), ...(upTo !== undefined ? [upTo] : []), ...(ctx.isDm ? [] : [ctx.user.id])],
    );
    const people = opts.baseUrl
        ? await loadPeople(ctx.pool, rows.map((row: any) => row.characterUserId ?? row.userId), opts.baseUrl)
        : new Map<string, { image: string | null }>();
    return rows.map((row: any) => {
      const secret = Number(row.hidden) === SECRET;
      const masked = secret && !ctx.isDm;
      const roll = parseJson<{ roll?: any }>(row.detail, {})?.roll;
      return {
        id: row.id,
        username: row.username,
        characterName: row.characterName ?? null,
        label: row.label,
        dice: row.dice,
        total: masked ? null : Number(row.total),
        outcome: row.outcome && !masked ? { label: row.outcome, tone: row.tone ?? 'neutral' } : null,
        detail: masked ? null : parseJson(row.detail, null),
        hidden: Number(row.hidden) === HIDDEN,
        secret,
        createdAt: Number(row.createdAt),
        seq: Number(row.seq ?? 0),
        seed: row.seed === null || row.seed === undefined ? null : Number(row.seed),
        faces: masked ? maskedFaces(roll) : rollFaces(roll),
        image: people.get(row.characterUserId ?? row.userId)?.image ?? null,
      };
    });
}

r.get('/rolls', {
    summary: 'Letzte Würfe der Kampagne',
    description: 'Verdeckte Würfe sehen nur der DM und der Würfelnde. „?“-Würfe (`secret`) sehen alle, das Ergebnis (`total`, `outcome`, `detail`) nur der DM.',
    query: rollsQuerySchema,
    response: { schema: schemas.Roll.array() },
}, async (req, res) => {
    const { limit } = req.query as z.output<typeof rollsQuerySchema>;
    res.json(await rollsFor(ctxOf(req), limit ?? 20, undefined, { baseUrl: baseUrlOf(req) }));
});

r.get('/rolls/feed', {
    summary: 'Neue Würfe (Würfel-Warteschlange)',
    description: [
        'Für die Würfel-Ebene aller Clients: Würfe mit laufender Nummer > `after` in Wurfreihenfolge (höchstens 50), verdeckte nur für DM und Würfelnden.',
        'Ohne `after` nur der aktuelle Stand (`cursor`, keine alten Würfe). `cursor` bei der nächsten Abfrage als `after` mitschicken.',
        '`now` = Serverzeit (ms), damit der Client das Alter der Würfe auch bei falsch gehender Geräteuhr richtig rechnet.',
    ].join(' '),
    query: rollFeedQuerySchema,
    response: { schema: schemas.RollFeed },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { after } = req.query as z.output<typeof rollFeedQuerySchema>;
    if (after === undefined) {
        const [rows]: any = await ctx.pool.execute('SELECT COALESCE(MAX(seq), 0) AS seq FROM Rolls WHERE campaignId = ?', [ctx.campaignId]);
        res.json({ cursor: Number(rows[0]?.seq ?? 0), rolls: [], now: Date.now() });
        return;
    }
    // Erst den Höchststand, dann nur bis dorthin lesen – sonst könnte ein Wurf dazwischen übersprungen werden.
    // Der Cursor wandert auch über verdeckte (für den Betrachter unsichtbare) Würfe.
    const [rows]: any = await ctx.pool.execute('SELECT COALESCE(MAX(seq), 0) AS seq FROM Rolls WHERE campaignId = ?', [ctx.campaignId]);
    const max = Math.max(after, Number(rows[0]?.seq ?? 0));
    const rolls = await rollsFor(ctx, 50, undefined, { after, upTo: max, baseUrl: baseUrlOf(req) });
    res.json({ cursor: rolls.length === 50 ? rolls[rolls.length - 1].seq : max, rolls, now: Date.now() });
});

/** Wurf dieser Kampagne für den Betrachter (verdeckte nur DM und Würfelnder), sonst 404. */
async function visibleRoll(ctx: CampaignContext, rollId: string) {
    const [rows]: any = await ctx.pool.execute('SELECT id, userId, hidden, animation IS NOT NULL AS hasAnimation FROM Rolls WHERE id = ? AND campaignId = ?', [rollId, ctx.campaignId]);
    const row = rows[0];
    if (!row || (Number(row.hidden) === HIDDEN && !ctx.isDm && row.userId !== ctx.user.id)) throw notFound('Roll not found.');
    return { userId: String(row.userId), hasAnimation: Boolean(row.hasAnimation) };
}

r.put('/rolls/:rollId/animation', {
    live: req => ({ topic: 'rollAnimation', id: (req.params as { rollId: string }).rollId }),
    summary: 'Würfel-Animation hochladen',
    description: 'Nur der Würfelnde, einmalig (danach 409). Aufzeichnung von `@robinkirch/dice-box` (`encodeRecording`) mit den Server-Werten; andere Clients prüfen sie gegen `faces`.',
    body: rollAnimationSchema,
    response: { status: 204 },
    errors: [403, 404, 409],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { rollId } = req.params as { rollId: string };
    const roll = await visibleRoll(ctx, rollId);
    if (roll.userId !== ctx.user.id) throw forbidden('Only the roller can upload the animation.');
    if (roll.hasAnimation) throw new HttpError(409, 'Animation already uploaded.');
    const { recording } = req.body as z.output<typeof rollAnimationSchema>;
    await ctx.pool.execute('UPDATE Rolls SET animation = ? WHERE id = ? AND campaignId = ? AND animation IS NULL', [recording, rollId, ctx.campaignId]);
    res.status(204).end();
});

r.get('/rolls/:rollId/animation', {
    summary: 'Würfel-Animation abrufen',
    description: 'Aufzeichnung des Wurfs (`recording: null`, solange der Würfelnde sie nicht hochgeladen hat). Verdeckte Würfe nur DM und Würfelnder (sonst 404).',
    response: { schema: schemas.RollAnimation },
    errors: [404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { rollId } = req.params as { rollId: string };
    await visibleRoll(ctx, rollId);
    const [rows]: any = await ctx.pool.execute('SELECT animation FROM Rolls WHERE id = ? AND campaignId = ?', [rollId, ctx.campaignId]);
    res.json({ recording: rows[0]?.animation ? String(rows[0].animation) : null });
});

r.post('/rolls', {
    live: (_req, res) => ({ topic: 'rolls', id: res.locals.rollId }),
    summary: 'Würfeln (Server)',
    description: [
        '`source`: Wert, Listeneintrag, Item-Aktion (Angriff/Schaden), Zauber (`part` attack/effect, `level` = Grad des Zauberplatzes, `cast` = gehört zu einem schon gewirkten Zauber und verbraucht keine Aktion) oder freie Würfelnotation. Im laufenden Kampf hakt ein Waffenangriff oder Zaubertrick die passende Aktion ab (Signal `combat`). Bonus und Probe berechnet der Server aus dem Charakter.',
        '`username`: für wessen Charakter (Standard: eigener; fremde nur DM). `hidden` (verdeckt): nur der Würfelnde und der DM sehen den Wurf, kein Protokolleintrag.',
        '`secret` („?“-Wurf): alle sehen die Würfel, das Ergebnis nur der DM – auch die Antwort enthält es für Spieler nicht; kein Protokolleintrag. Schließt `hidden` aus.',
    ].join(' '),
    body: rollRequestSchema,
    response: { status: 201, schema: schemas.Roll },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const input = req.body as z.output<typeof rollRequestSchema>;
    if (input.hidden && input.secret) throw badRequest('A roll is either hidden or secret.');
    const character = await userOf(ctx, input.username ?? ctx.username);
    assertSelfOrDm(ctx, character);

    const { id } = await performRoll(ctx, character, input);
    res.locals.rollId = id;
    if (await noteTurnUse(ctx, character.id, { source: input.source })) res.locals.live = [{ topic: 'combat' }];
    res.status(201).json((await rollsFor(ctx, 1, id, { baseUrl: baseUrlOf(req) }))[0]);
});

void assertCampaignDm;
export default r.router;
