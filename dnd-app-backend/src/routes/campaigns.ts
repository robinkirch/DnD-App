import { baseUrlOf } from '../services/images';
import { characterOf, loadCharacters } from '../services/characters';
import { Router } from 'express';
import { campaignDesign, campaignDmUsername, DEFAULT_TEMPLATE_ID, isCampaignDm, normalizeRole, sanitizeTabSettings, type CampaignDesign, type PlayerPermissions, type TabSettings } from '@tavern/shared';
import { assertCanUseTemplate, loadTemplateVersion, templateAmmoDefault } from '../services/templates';
import { createCampaignSchema, createInviteSchema, trackingSchema, updateCampaignSchema, type z } from '@tavern/shared/schemas';
import logger from '../logger';
import { dropAllBackpacks, releaseAmmoOverflow, sanitizeInventorySettings } from '../services/inventory';
import { generateId, getUserByName, parseJson } from '../util';
import { getGrimoirePoolUnchecked, mainPool } from '../grimoirePoolManager';
import { withTransaction, placeholders } from '../db';
import { addUsersToGrimoire, campaignMemberNames, createInvite, getInvite } from '../services/campaignMembers';
import { requireDmRole } from '../middleware/auth';
import { campaignContext, getCampaignForDm, getCampaignForMember } from '../campaignAccess';
import { loadCampaignPermissions, loadPlayerPermissions, saveCampaignPermissions } from '../services/permissions';
import { badRequest, forbidden, HttpError, notFound } from '../httpError';
import bcrypt from 'bcryptjs';
import { accountRateLimit, isLoginLocked, resetLoginLock } from '../middleware/rateLimit';
import { generateTemporaryPassword } from '../services/accountRecovery';
import { customLogger, userRef } from '../logService';
import { config } from '../config';
import { cleanupReplacedImage, copyImage, imageKeyPrefix, imageUrlFactory, processImageField, removeImage } from '../services/images';
import { documentedRouter } from '../http/documentedRouter';
import { schemas } from '../docs/openapi';
import campaignGrimoireRouter from './campaign/grimoire';
import monstersRouter from './campaign/monsters';
import notesRouter from './campaign/notes';
import questboardsRouter from './campaign/questboards';
import sessionsRouter from './campaign/sessions';
import inventoryRouter from './campaign/inventory';
import charactersRouter from './campaign/characters';
import mapsRouter from './campaign/maps';
import soundsRouter from './campaign/sounds';
import combatRouter from './campaign/combat';
import creaturesRouter from './campaign/creatures';
import liveRouter from './campaign/live';
import documentsRouter from './campaign/documents';
import { kick } from '../services/liveBus';

/**
 * Kampagnen: CRUD, Kopieren, Tracking. Inhalte (Grimoire-Sicht, Monster, Notizen, Questboards,
 * Sessions, Inventar) hängen als Unter-Router unter /campaigns/:campaignId/… (mit `campaignContext()`).
 */
const r = documentedRouter('/campaigns', { tags: ['Campaigns'] });

/** Grimoire muss dem User gehören (Kampagnen nutzen nur eigene Grimoires). */
async function assertOwnGrimoire(grimoireId: string, username: string) {
    const [rows]: any = await mainPool.execute('SELECT 1 FROM Grimoires WHERE id = ? AND creatorUsername = ?', [grimoireId, username]);
    if (rows.length === 0) throw forbidden('Grimoire not found or not owned by you.');
}

type Player = { username: string; role: string; avatar: string | null; characterName: string | null; characterImage: string | null; design: CampaignDesign; diceColor: string | null };

/** Spieler je Kampagne (Main-DB) samt Charaktername und -bild dieser Kampagne (Grimoire-DB). */
async function getPlayers(campaigns: { id: string; grimoireId: string | null }[], baseUrl: string): Promise<Map<string, Player[]>> {
    const result = new Map<string, Player[]>();
    const campaignIds = campaigns.map(c => c.id);
    if (campaignIds.length === 0) return result;
    const characters = await loadCharacters(campaigns, baseUrl);
    const avatarUrl = imageUrlFactory(baseUrl);
    const [rows]: any = await mainPool.execute(
        `SELECT cp.campaignId, u.username, u.role, u.avatarKey FROM CampaignPlayers cp JOIN Users u ON u.username = cp.username
         WHERE cp.campaignId IN (${placeholders(campaignIds)})`,
        campaignIds,
    );
    for (const row of rows) {
        const character = characterOf(characters, row.campaignId, row.username);
        result.set(row.campaignId, [...(result.get(row.campaignId) ?? []), {
            username: row.username, role: row.role, avatar: avatarUrl(row.avatarKey),
            characterName: character?.characterName ?? null, characterImage: character?.characterImage ?? null,
            design: campaignDesign(character?.design),
            diceColor: character?.diceColor ?? null,
        }]);
    }
    return result;
}

const DEFAULT_SETTINGS = () => ({
    inventorySettings: { type: 'free' } as Record<string, unknown>,
    calendarSettings: { daysPerMonth: 30, monthsPerYear: 12, yearName: '' } as Record<string, unknown>,
    weatherSettings: { predefinedConditions: [], regions: [] } as Record<string, unknown>,
    userPermissions: {} as Record<string, PlayerPermissions>,
    tabSettings: {} as TabSettings,
    tracking: {
        currentDate: { day: 1, month: 1, year: 1 },
        visibility: { showDate: true, showTimeOfDay: true, showWeather: true, showRegion: true },
        currentTimeOfDay: 'morning',
        currentRegionId: null,
        currentWeather: null,
    } as Record<string, any>,
});

/** Einstellungen aus der Grimoire-DB (mit Defaults). */
async function getSettings(campaignId: string, grimoireId: string | null) {
    const data = DEFAULT_SETTINGS();
    if (!grimoireId) return data;
    try {
        const pool = await getGrimoirePoolUnchecked(grimoireId);
        const [rows]: any = await pool.execute(
            'SELECT inventorySettings, calendarSettings, weatherSettings, tracking, templateId, templateVersion, tabSettings FROM Campaigns WHERE id = ?', [campaignId]);
        const row = rows[0];
        if (!row) {
            logger.warn('Campaign missing in grimoire DB', { campaignId, grimoireId });
            return data;
        }
        const tracking = parseJson<any>(row.tracking, {});
        return {
            inventorySettings: parseJson(row.inventorySettings, data.inventorySettings),
            calendarSettings: parseJson(row.calendarSettings, data.calendarSettings),
            weatherSettings: parseJson(row.weatherSettings, data.weatherSettings),
            userPermissions: await loadCampaignPermissions(pool, campaignId),
            templateId: (row.templateId ?? null) as string | null,
            templateVersion: (row.templateVersion ?? null) as number | null,
            tabSettings: sanitizeTabSettings(parseJson(row.tabSettings, {})),
            tracking: {
                currentDate: { ...data.tracking.currentDate, ...(tracking.currentDate || {}) },
                visibility: { ...data.tracking.visibility, ...(tracking.visibility || {}) },
                currentTimeOfDay: tracking.currentTimeOfDay || 'morning',
                currentRegionId: tracking.currentRegionId || null,
                currentWeather: tracking.currentWeather || null,
            },
        };
    } catch (error) {
        logger.error('Failed to load campaign settings from grimoire', { campaignId, grimoireId, error });
        return data;
    }
}

/** Vollständige Kampagne (Main + Grimoire-Einstellungen + Spieler). */
async function loadCampaign(campaignId: string, baseUrl: string) {
    const [rows]: any = await mainPool.execute(
        'SELECT id, name, description, creatorUsername, imageKey, grimoireId FROM Campaigns WHERE id = ?', [campaignId]);
    if (!rows[0]) throw notFound('Campaign not found.');
    const { imageKey, ...base } = rows[0];
    base.image = imageUrlFactory(baseUrl)(imageKey);
    const [settings, players] = await Promise.all([getSettings(campaignId, base.grimoireId), getPlayers([{ id: campaignId, grimoireId: base.grimoireId }], baseUrl)]);
    return { ...base, dmUsername: campaignDmUsername(base), ...settings, invitedUsernames: players.get(campaignId) ?? [] };
}

// ----------------------------------------------------------------------------- Liste / Anlegen

r.get('/', {
    summary: 'Eigene Kampagnen',
    description: 'Alle Kampagnen, in denen der User Spieler oder DM ist (mit Spielern, Tracking und Kalender).',
    response: { schema: schemas.Campaign.array() },
}, async (req, res) => {
    const [campaigns]: any = await mainPool.execute(
        `SELECT c.id, c.name, c.description, c.creatorUsername, c.imageKey, c.grimoireId
         FROM Campaigns c JOIN CampaignPlayers cp ON c.id = cp.campaignId WHERE cp.username = ?`,
        [req.user!.username],
    );
    if (campaigns.length === 0) return res.json([]);

    const players = await getPlayers(campaigns, baseUrlOf(req));

    // Tracking/Kalender je Grimoire gebündelt laden
    const byGrimoire = new Map<string, string[]>();
    for (const c of campaigns) if (c.grimoireId) byGrimoire.set(c.grimoireId, [...(byGrimoire.get(c.grimoireId) ?? []), c.id]);
    const settings = new Map<string, { tracking: unknown; calendarSettings: unknown }>();
    for (const [grimoireId, ids] of byGrimoire) {
        try {
            const pool = await getGrimoirePoolUnchecked(grimoireId);
            const [rows]: any = await pool.execute(`SELECT id, tracking, calendarSettings FROM Campaigns WHERE id IN (${placeholders(ids)})`, ids);
            for (const row of rows) settings.set(row.id, { tracking: parseJson(row.tracking, null), calendarSettings: parseJson(row.calendarSettings, null) });
        } catch (error) {
            logger.warn('Could not load campaign settings from grimoire', { grimoireId, error, requestId: req.requestId });
        }
    }

    const coverUrl = imageUrlFactory(baseUrlOf(req));
    res.json(campaigns.map(({ imageKey, ...c }: any) => ({
        ...c,
        image: coverUrl(imageKey),
        dmUsername: campaignDmUsername(c),
        invitedUsernames: players.get(c.id) ?? [],
        tracking: settings.get(c.id)?.tracking ?? null,
        calendarSettings: settings.get(c.id)?.calendarSettings ?? null,
    })));
});

r.post('/', {
    live: null,
    summary: 'Kampagne anlegen',
    description: 'Nur Accounts mit globaler Rolle `dm`, mit eigenem Grimoire. Der Ersteller wird DM der Kampagne. Spieler kommen per Einladungslink dazu.',
    body: createCampaignSchema,
    response: { status: 201, schema: schemas.Campaign },
    errors: [403],
    middleware: [requireDmRole],
}, async (req, res) => {
    const input = req.body as z.output<typeof createCampaignSchema>;
    const creator = req.user!.username;
    await assertOwnGrimoire(input.grimoireId, creator);
    // Spielvorlage: mitgeliefert oder eigene, neueste veröffentlichte Version (Standard: D&D 5e)
    const templateId = input.templateId || DEFAULT_TEMPLATE_ID;
    await assertCanUseTemplate(templateId, creator);
    const { version: templateVersion } = await loadTemplateVersion(templateId);

    const campaignId = await generateId();
    const image = await processImageField(input.image, imageKeyPrefix.campaign(campaignId), 'campaign');

    // 1) Main-DB
    await withTransaction(mainPool, async connection => {
        await connection.execute(
            'INSERT INTO Campaigns (id, name, description, creatorUsername, imageKey, grimoireId) VALUES (?, ?, ?, ?, ?, ?)',
            [campaignId, input.name, input.description, creator, image.action === 'set' ? image.key : null, input.grimoireId],
        );
        await connection.execute('INSERT INTO CampaignPlayers (campaignId, username) VALUES (?, ?)', [campaignId, creator]);
    });

    // 2) Grimoire-DB – bei Fehler Main-Einträge wieder entfernen
    try {
        const pool = await getGrimoirePoolUnchecked(input.grimoireId);
        await addUsersToGrimoire(pool, campaignId, [creator], creator);
        const dm = await getUserByName(pool, creator, campaignId);
        await pool.execute(
            // Das Kampagnenbild steht nur noch in der Main-DB (imageKey)
            `INSERT INTO Campaigns (id, name, description, creatorId, templateId, templateVersion) VALUES (?, ?, ?, ?, ?, ?)`,
            [campaignId, input.name, input.description, dm.id, templateId, templateVersion],
        );
    } catch (error) {
        await mainPool.execute('DELETE FROM Campaigns WHERE id = ?', [campaignId]).catch(() => undefined);
        if (image.action === 'set') await removeImage(image.key);
        throw error;
    }

    logger.info('Campaign created', { campaignId, creator });
    res.status(201).json(await loadCampaign(campaignId, baseUrlOf(req)));
});

// ----------------------------------------------------------------------------- Einzelne Kampagne

r.get('/:campaignId', {
    summary: 'Kampagne mit allen Einstellungen',
    response: { schema: schemas.Campaign },
}, async (req, res) => {
    const { campaignId } = req.params as { campaignId: string };
    await getCampaignForMember(campaignId, req.user!.username);
    res.json(await loadCampaign(campaignId, baseUrlOf(req)));
});

r.put('/:campaignId', {
    live: ['campaign', 'grimoire', 'members'],
    summary: 'Kampagne ändern (alle Einstellungen)',
    description: [
        'Nur der DM. Ersetzt Name, Beschreibung, Bild,',
        'Rechte, Inventar-, Kalender-, Wetter-Einstellungen und Tracking. Ein anderes Grimoire muss dem DM gehören.',
        'Die Spielerliste bleibt unverändert (Einladungslink bzw. `DELETE /campaigns/:campaignId/players/:username`).',
    ].join(' '),
    body: updateCampaignSchema,
    response: { schema: schemas.Campaign },
    errors: [403],
}, async (req, res) => {
    const { campaignId } = req.params as { campaignId: string };
    const input = req.body as z.output<typeof updateCampaignSchema>;
    const username = req.user!.username;

    const campaign = await getCampaignForDm(campaignId, username);
    const grimoireId: string = input.grimoireId || campaign.grimoireId;
    if (grimoireId !== campaign.grimoireId) await assertOwnGrimoire(grimoireId, username);

    const image = await processImageField(input.image, imageKeyPrefix.campaign(campaignId), 'campaign');
    const players = [...new Set([username, ...await campaignMemberNames(campaignId)])];

    await withTransaction(mainPool, async connection => {
        if (image.action === 'set') {
            await connection.execute('UPDATE Campaigns SET name = ?, description = ?, grimoireId = ?, imageKey = ?, image = NULL WHERE id = ?',
                [input.name, input.description ?? '', grimoireId, image.key, campaignId]);
        } else {
            await connection.execute('UPDATE Campaigns SET name = ?, description = ?, grimoireId = ? WHERE id = ?',
                [input.name, input.description ?? '', grimoireId, campaignId]);
        }
    });

    const pool = await getGrimoirePoolUnchecked(grimoireId);
    await addUsersToGrimoire(pool, campaignId, players, username);
    const inventorySettings = sanitizeInventorySettings(input.inventorySettings);
    const settings = [
        input.name, input.description ?? '',
        JSON.stringify(inventorySettings),
        JSON.stringify(input.calendarSettings ?? {}),
        JSON.stringify(input.weatherSettings ?? {}),
        JSON.stringify(input.tracking ?? {}),
    ];
    await pool.execute(
        `UPDATE Campaigns SET name = ?, description = ?, inventorySettings = ?,
            calendarSettings = ?, weatherSettings = ?, tracking = ? WHERE id = ?`,
        [...settings, campaignId],
    );
    if (inventorySettings.backpack === false) await withTransaction(pool, connection => dropAllBackpacks(connection, campaignId));
    // Munition auf weggefallenen Plätzen zurück ins Inventar
    await releaseAmmoOverflow(pool, campaignId, inventorySettings, await templateAmmoDefault(pool, campaignId));
    // Reiter für Spieler: nur aktuelle Spieler (ohne DM) dürfen Abweichungen haben; fehlt das Feld, bleibt es unverändert.
    if (input.tabSettings !== undefined) {
        const tabSettings = sanitizeTabSettings(input.tabSettings, players.filter(p => p !== username));
        await pool.execute('UPDATE Campaigns SET tabSettings = ? WHERE id = ?', [JSON.stringify(tabSettings), campaignId]);
    }
    // Rechte stehen in eigenen Tabellen (Migration 008); fehlt das Feld, bleiben sie unverändert.
    if (input.userPermissions) await saveCampaignPermissions(pool, campaignId, input.userPermissions);
    await cleanupReplacedImage(campaign.imageKey, image);

    logger.info('Campaign updated', { campaignId, username });
    res.json(await loadCampaign(campaignId, baseUrlOf(req)));
});

r.delete('/:campaignId', {
    live: null,
    summary: 'Kampagne löschen',
    description: 'Nur der DM. Entfernt die Kampagne aus der Main-DB; die Daten in der Grimoire-DB bleiben (bewusst) erhalten.',
    response: { status: 204 },
    errors: [403],
}, async (req, res) => {
    const { campaignId } = req.params as { campaignId: string };
    const campaign = await getCampaignForDm(campaignId, req.user!.username);
    await mainPool.execute('DELETE FROM Campaigns WHERE id = ?', [campaignId]); // CampaignPlayers per Kaskade
    await removeImage(campaign.imageKey);
    logger.info('Campaign deleted', { campaignId, username: req.user!.username });
    kick(campaignId, 'deleted');
    res.status(204).end();
});

r.post('/:campaignId/copy', {
    live: null,
    summary: 'Kampagne kopieren',
    description: 'Nur der DM. Kopiert Einstellungen (ohne Spieler, Rechte und Inhalte) als „Name (Copy)“.',
    response: { status: 201, schema: schemas.Campaign },
    errors: [403],
}, async (req, res) => {
    const { campaignId } = req.params as { campaignId: string };
    const username = req.user!.username;
    const original = await getCampaignForDm(campaignId, username);
    const newId = await generateId();
    const newName = `${original.name} (Copy)`;

    // Eigene Bilddatei für die Kopie, damit das Löschen einer Kampagne die andere nicht trifft
    const copiedImageKey = await copyImage(original.imageKey, imageKeyPrefix.campaign(newId));
    await withTransaction(mainPool, async connection => {
        await connection.execute(
            'INSERT INTO Campaigns (id, name, description, creatorUsername, imageKey, grimoireId) VALUES (?, ?, ?, ?, ?, ?)',
            [newId, newName, original.description, username, copiedImageKey, original.grimoireId],
        );
        await connection.execute('INSERT INTO CampaignPlayers (campaignId, username) VALUES (?, ?)', [newId, username]);
    });

    try {
        if (original.grimoireId) {
            const pool = await getGrimoirePoolUnchecked(original.grimoireId);
            await addUsersToGrimoire(pool, newId, [username], username);
            const dm = await getUserByName(pool, username, newId);
            const [metaRows]: any = await pool.execute(
                'SELECT inventorySettings, calendarSettings, weatherSettings, tracking, templateId, templateVersion, templateSettings, tabSettings FROM Campaigns WHERE id = ?', [campaignId]);
            const meta = metaRows[0] ?? {};
            // Vorlage und Einstellungen übernehmen, laufende Prüfphase nicht
            const templateSettings = parseJson<Record<string, unknown>>(meta.templateSettings, {});
            delete templateSettings.pendingPhase;
            // Reiter: nur „für alle“, die Kopie hat noch keine Spieler
            const tabSettings = sanitizeTabSettings(parseJson(meta.tabSettings, {}), []);
            await pool.execute(
                `INSERT INTO Campaigns (id, name, description, creatorId, inventorySettings, userPermissions, calendarSettings, weatherSettings, tracking,
                    templateId, templateVersion, templateSettings, tabSettings)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [newId, newName, original.description, dm.id, meta.inventorySettings ?? null,
                    JSON.stringify({}), meta.calendarSettings ?? null, meta.weatherSettings ?? null, meta.tracking ?? null,
                    meta.templateId ?? DEFAULT_TEMPLATE_ID, meta.templateVersion ?? 1, JSON.stringify(templateSettings), JSON.stringify(tabSettings)],
            );
        }
    } catch (error) {
        await mainPool.execute('DELETE FROM Campaigns WHERE id = ?', [newId]).catch(() => undefined);
        throw error;
    }

    logger.info('Campaign copied', { from: campaignId, to: newId, username });
    res.status(201).json(await loadCampaign(newId, baseUrlOf(req)));
});

r.patch('/:campaignId/tracking', {
    live: 'campaign',
    summary: 'Tracking ändern (Datum, Tageszeit, Wetter, Region)',
    description: 'DM oder Spieler mit `canEditTracking`. Spieler können die Sichtbarkeit (`visibility`) nicht ändern.',
    body: trackingSchema,
    response: { schema: trackingSchema },
    errors: [403],
}, async (req, res) => {
    const { campaignId } = req.params as { campaignId: string };
    const { tracking } = req.body as z.output<typeof trackingSchema>;
    const username = req.user!.username;
    const campaign = await getCampaignForMember(campaignId, username);
    if (!campaign.grimoireId) throw notFound('Campaign has no grimoire.');

    const pool = await getGrimoirePoolUnchecked(campaign.grimoireId);
    let saved = tracking;
    if (!isCampaignDm(campaign, username)) {
        const user = await getUserByName(pool, username, campaignId);
        if (!(await loadPlayerPermissions(pool, user.id)).canEditTracking) throw forbidden('You are not allowed to change the tracking.');
        // Sichtbarkeit bleibt Sache des DM
        const [rows]: any = await pool.execute('SELECT tracking FROM Campaigns WHERE id = ?', [campaignId]);
        const current = parseJson<Record<string, unknown>>(rows[0]?.tracking, {});
        saved = { ...tracking, visibility: current.visibility ?? tracking.visibility };
    }
    await pool.execute('UPDATE Campaigns SET tracking = ? WHERE id = ?', [JSON.stringify(saved), campaignId]);
    logger.info('Tracking updated', { campaignId, username });
    res.json({ tracking: saved });
});

// ----------------------------------------------------------------------------- Einladungslink und Spieler entfernen

r.get('/:campaignId/invite', {
    summary: 'Aktiver Einladungslink (nur DM)',
    response: { schema: schemas.CampaignInviteState },
}, async (req, res) => {
    const { campaignId } = req.params as { campaignId: string };
    await getCampaignForDm(campaignId, req.user!.username);
    res.json({ invite: await getInvite(campaignId) });
});

r.post('/:campaignId/invite', {
    live: null,
    summary: 'Einladungslink erzeugen (nur DM)',
    description: 'Mehrfach nutzbar bis zum Ablauf. Ein bisheriger Link wird ungültig. Einlösen: `POST /invites/accept`.',
    body: createInviteSchema,
    response: { status: 201, schema: schemas.CampaignInvite },
}, async (req, res) => {
    const { campaignId } = req.params as { campaignId: string };
    await getCampaignForDm(campaignId, req.user!.username);
    const invite = await createInvite(campaignId, (req.body as z.output<typeof createInviteSchema>).days);
    logger.info('Campaign invite created', { campaignId, username: req.user!.username, expiresAt: invite.expiresAt });
    res.status(201).json(invite);
});

r.delete('/:campaignId/invite', {
    live: null,
    summary: 'Einladungslink zurückziehen (nur DM)',
    response: { status: 204 },
}, async (req, res) => {
    const { campaignId } = req.params as { campaignId: string };
    await getCampaignForDm(campaignId, req.user!.username);
    await mainPool.execute('DELETE FROM CampaignInvites WHERE campaignId = ?', [campaignId]);
    res.status(204).end();
});

r.delete('/:campaignId/players/:username', {
    live: ['members', 'inventory'],
    summary: 'Spieler aus der Kampagne entfernen (nur DM)',
    description: [
        'Der Spieler verliert sofort den Zugriff, ein aktiver Einladungslink wird ungültig. Charakter, Inventar und Rechte bleiben',
        'in der Grimoire-DB und sind nach einem erneuten Beitritt wieder da. Steht im Kampagnenprotokoll.',
    ].join(' '),
    response: { status: 204 },
    errors: [400],
}, async (req, res) => {
    const { campaignId, username: target } = req.params as { campaignId: string; username: string };
    const dm = req.user!.username;
    const campaign = await getCampaignForDm(campaignId, dm);
    const member = (await campaignMemberNames(campaignId)).find(name => name.toLowerCase() === target.toLowerCase());
    if (!member) throw notFound('Player not found in this campaign.');
    if (isCampaignDm(campaign, member)) throw badRequest('The DM cannot be removed.');

    await withTransaction(mainPool, async connection => {
        // Zuerst der Link: damit kommt der Spieler nicht gleich wieder herein
        await connection.execute('DELETE FROM CampaignInvites WHERE campaignId = ?', [campaignId]);
        await connection.execute('DELETE FROM CampaignPlayers WHERE campaignId = ? AND username = ?', [campaignId, member]);
    });

    logger.info('Player removed from campaign', { campaignId, by: dm, player: member, requestId: req.requestId });
    kick(campaignId, 'removed', member);
    if (campaign.grimoireId) {
        try {
            const pool = await getGrimoirePoolUnchecked(campaign.grimoireId);
            const [dmUser, targetUser] = await Promise.all([getUserByName(pool, dm, campaignId), getUserByName(pool, member, campaignId)]);
            await customLogger({ level: 'info', message: `${userRef(dmUser.id)} removed ${userRef(targetUser.id)} from the campaign`, campaignId, user: dmUser, pool });
        } catch (error) {
            logger.warn('Could not write removed player to campaign log', { campaignId, error, requestId: req.requestId });
        }
    }
    res.status(204).end();
});

// ----------------------------------------------------------------------------- Passwort-Wiederherstellung durch den DM

/** Spieler einer Kampagne (ohne DM) mit Rolle, Methode und aktivem Einmal-Passwort. */
async function recoveryPlayers(campaignId: string, dm: string) {
    const [rows]: any = await mainPool.execute(
        `SELECT u.username, u.role, u.recoveryMethod, u.tempPasswordExpiresAt
         FROM CampaignPlayers cp JOIN Users u ON u.username = cp.username
         WHERE cp.campaignId = ? AND cp.username <> ? ORDER BY u.username`,
        [campaignId, dm],
    );
    return rows.map((row: any) => ({
        username: row.username as string,
        method: (row.recoveryMethod === 'email' ? 'email' : 'dm') as 'dm' | 'email',
        canReset: row.recoveryMethod !== 'email' && normalizeRole(row.role) !== 'dm',
        temporaryPasswordExpiresAt: Number(row.tempPasswordExpiresAt) > Date.now() ? Number(row.tempPasswordExpiresAt) : null,
    }));
}

/** Spieler dieser Kampagne für den DM (sonst 404). */
async function recoveryPlayer(campaignId: string, dm: string, target: string) {
    const campaign = await getCampaignForDm(campaignId, dm);
    const player = (await recoveryPlayers(campaignId, campaignDmUsername(campaign))).find((p: { username: string }) => p.username === target);
    if (!player) throw notFound('Player not found in this campaign.');
    return { campaign, player };
}

r.get('/:campaignId/account-recovery', {
    summary: 'Passwort-Wiederherstellung der Spieler (nur DM)',
    description: 'Spieler der Kampagne mit ihrer Methode. `canReset`: der DM kann ein Einmal-Passwort erzeugen (Methode "dm"). `loginLocked`: nach zu vielen Fehlversuchen gesperrt.',
    response: { schema: schemas.CampaignRecoveryList },
}, async (req, res) => {
    const { campaignId } = req.params as { campaignId: string };
    const campaign = await getCampaignForDm(campaignId, req.user!.username);
    const players = await recoveryPlayers(campaignId, campaignDmUsername(campaign));
    const characters = await loadCharacters([campaign], baseUrlOf(req));
    const locked = await Promise.all(players.map((player: { username: string }) => isLoginLocked(player.username)));
    res.json(players.map((player: { username: string }, index: number) => ({
        ...player,
        loginLocked: locked[index],
        characterName: characterOf(characters, campaignId, player.username)?.characterName ?? null,
    })));
});

r.post('/:campaignId/players/:username/temporary-password', {
    live: null,
    summary: 'Einmal-Passwort für einen Spieler erzeugen (nur DM)',
    description: [
        'Nur für Spieler mit Methode "dm" (nicht für Accounts mit Rolle "dm"). Das Passwort wird **nur in dieser Antwort** gezeigt,',
        `gilt einmal und läuft nach ${config.recovery.temporaryPasswordHours} h ab. Das bisherige Passwort bleibt gültig.`,
        'Nach der Anmeldung damit muss der Spieler ein neues Passwort setzen. Eine Login-Sperre wegen Fehlversuchen wird aufgehoben. Der Vorgang steht im Kampagnenprotokoll.',
    ].join(' '),
    response: { status: 201, schema: schemas.TemporaryPassword },
    errors: [409, 429],
    middleware: [accountRateLimit('temporary-password', 10)],
}, async (req, res) => {
    const { campaignId, username: target } = req.params as { campaignId: string; username: string };
    const dm = req.user!.username;
    const { campaign, player } = await recoveryPlayer(campaignId, dm, target);
    if (!player.canReset) throw new HttpError(409, 'This player resets the password by email.');

    const password = generateTemporaryPassword();
    const expiresAt = Date.now() + config.recovery.temporaryPasswordHours * 3_600_000;
    await mainPool.execute(
        'UPDATE Users SET tempPasswordHash = ?, tempPasswordExpiresAt = ?, tempPasswordCreatedBy = ? WHERE username = ?',
        [await bcrypt.hash(password, 10), expiresAt, dm, player.username]);

    await resetLoginLock(player.username);
    logger.info('Temporary password created', { campaignId, by: dm, for: player.username, requestId: req.requestId });
    if (campaign.grimoireId) {
        try {
            const pool = await getGrimoirePoolUnchecked(campaign.grimoireId);
            const [dmUser, targetUser] = await Promise.all([getUserByName(pool, dm, campaignId), getUserByName(pool, player.username, campaignId)]);
            await customLogger({
                level: 'info',
                message: `${userRef(dmUser.id)} created a one-time password for ${userRef(targetUser.id)}`,
                campaignId,
                user: dmUser,
                pool,
            });
        } catch (error) {
            logger.warn('Could not write temporary password to campaign log', { campaignId, error, requestId: req.requestId });
        }
    }
    res.status(201).json({ password, expiresAt });
});

r.delete('/:campaignId/players/:username/login-lock', {
    live: null,
    summary: 'Login-Sperre eines Spielers aufheben (nur DM)',
    description: 'Nach zu vielen falschen Anmeldungen ist ein Spieler für einige Minuten gesperrt (je IP). Der DM hebt das auf; Passwörter bleiben unverändert.',
    response: { status: 204 },
    errors: [404, 429],
    middleware: [accountRateLimit('login-unlock', 20)],
}, async (req, res) => {
    const { campaignId, username: target } = req.params as { campaignId: string; username: string };
    const { player } = await recoveryPlayer(campaignId, req.user!.username, target);
    await resetLoginLock(player.username);
    logger.info('Login lock reset', { campaignId, by: req.user!.username, for: player.username, requestId: req.requestId });
    res.status(204).end();
});

// ----------------------------------------------------------------------------- Inhalte der Kampagne

// Alle Unter-Router definieren ihre Pfade relativ zu /campaigns/:campaignId (siehe routes/campaign/*).
const content = Router({ mergeParams: true });
content.use(campaignGrimoireRouter, monstersRouter, notesRouter, questboardsRouter, sessionsRouter, inventoryRouter, charactersRouter, mapsRouter, soundsRouter, combatRouter, creaturesRouter, liveRouter, documentsRouter);

r.router.use('/:campaignId', campaignContext(), content);

export default r.router;
