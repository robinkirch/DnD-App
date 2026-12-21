import type { NextFunction, Request, Response } from 'express';
import type { Pool } from 'mysql2/promise';
import { VIEW_AS_HEADER, isCampaignDm } from '@tavern/shared';
import { getGrimoirePoolUnchecked, mainPool } from './grimoirePoolManager';
import { getUserByName, type User } from './util';
import { badRequest, forbidden, HttpError, notFound } from './httpError';

/**
 * Zugriff auf Kampagnen: Wer ist Mitglied, wer ist DM?
 *
 * DM-Regel: Der DM einer Kampagne ist (noch) ihr Ersteller (`Campaigns.creatorUsername`),
 * siehe `isCampaignDm()` in `@tavern/shared`. Die globale Rolle `dm` entscheidet nur noch,
 * wer Kampagnen und Grimoires anlegen darf. Wird die DM-Rolle übertragbar, müssen
 * `isCampaignDm()` und die mit „DM-Regel“ markierten SQL-Abfragen angepasst werden.
 */

export interface CampaignRecord {
    id: string;
    name: string;
    description: string;
    creatorUsername: string;
    imageKey: string | null;
    grimoireId: string | null;
}

export interface CampaignContext {
    campaign: CampaignRecord;
    campaignId: string;
    grimoireId: string;
    /** Pool der Grimoire-DB (Zugriff ist geprüft). */
    pool: Pool;
    /** User-Eintrag in der Grimoire-DB (Users.id ist die ID für InventoryItems, Logs usw.). */
    user: User;
    username: string;
    isDm: boolean;
    /** Der DM schaut mit den Augen eines Spielers (`isDm` ist dann false), nur lesend. */
    playerView?: boolean;
}

declare global {
    namespace Express {
        interface Request {
            campaignCtx?: CampaignContext;
        }
    }
}

/** Main-DB: Kampagne laden, wenn der User Mitglied oder DM ist. Sonst 404. */
export async function getCampaignForMember(campaignId: string, username: string): Promise<CampaignRecord> {
    const [rows]: any = await mainPool.execute(
        // DM-Regel: creatorUsername
        `SELECT c.id, c.name, c.description, c.creatorUsername, c.imageKey, c.grimoireId
         FROM Campaigns c
         WHERE c.id = ? AND (c.creatorUsername = ?
            OR EXISTS (SELECT 1 FROM CampaignPlayers cp WHERE cp.campaignId = c.id AND cp.username = ?))`,
        [campaignId, username, username],
    );
    if (rows.length === 0) throw notFound('Campaign not found or access denied.');
    return rows[0];
}

/** Main-DB: komplette Kampagne laden, wenn der User ihr DM ist. Andere Mitglieder 403, Fremde 404. */
export async function getCampaignForDm(campaignId: string, username: string): Promise<any> {
    const [rows]: any = await mainPool.execute(
        'SELECT id, name, description, creatorUsername, imageKey, grimoireId FROM Campaigns WHERE id = ?', [campaignId]);
    const campaign = rows[0];
    if (campaign && isCampaignDm(campaign, username)) return campaign;
    if (campaign) {
        const [members]: any = await mainPool.execute('SELECT 1 FROM CampaignPlayers WHERE campaignId = ? AND username = ?', [campaignId, username]);
        if (members.length > 0) throw forbidden('Only the DM of this campaign can do this.');
    }
    throw notFound('Campaign not found or access denied.');
}

/**
 * Löst Kampagne, Grimoire, Grimoire-User und DM-Status in einem Schritt auf.
 * `expectedGrimoireId` (aus der URL) muss zur Kampagne passen.
 */
export async function getCampaignContext(username: string, campaignId: string, expectedGrimoireId?: string): Promise<CampaignContext> {
    const campaign = await getCampaignForMember(campaignId, username);
    if (!campaign.grimoireId) throw notFound('Campaign has no grimoire.');
    if (expectedGrimoireId && expectedGrimoireId !== campaign.grimoireId) {
        throw forbidden('Campaign does not belong to this grimoire.');
    }

    const pool = await getGrimoirePoolUnchecked(campaign.grimoireId);
    const user = await getUserByName(pool, username, campaignId);

    return {
        campaign,
        campaignId,
        grimoireId: campaign.grimoireId,
        pool,
        user,
        username,
        isDm: isCampaignDm(campaign, username),
    };
}

/**
 * Middleware: setzt `req.campaignCtx` aus den URL-Parametern
 * (Standard: `:campaignId` und `:grimoireId`).
 */
export function campaignContext(options: { campaignParam?: string; grimoireParam?: string } = {}) {
    const campaignParam = options.campaignParam ?? 'campaignId';
    const grimoireParam = options.grimoireParam ?? 'grimoireId';

    return async (req: Request, _res: Response, next: NextFunction) => {
        const params = req.params as Record<string, string | undefined>;
        const campaignId = params[campaignParam];
        if (!campaignId) throw badRequest('Campaign id is required.');
        const ctx = await getCampaignContext(req.user!.username, campaignId, params[grimoireParam]);
        if (ctx.isDm && req.get(VIEW_AS_HEADER) === 'player') {
            // Nur herabstufen, nie erhöhen. Schreiben geht nicht: Es geschähe sonst im Namen des DMs mit den Regeln eines Spielers
            if (req.method !== 'GET' && req.method !== 'HEAD' && req.path !== '/live/presence') throw forbidden('The player view is read-only.');
            ctx.isDm = false;
            ctx.playerView = true;
        }
        req.campaignCtx = ctx;
        next();
    };
}

/** Kontext aus `req` (gesetzt durch `campaignContext()`). */
export function ctxOf(req: Request): CampaignContext {
    if (!req.campaignCtx) throw new HttpError(500, 'Campaign context missing (campaignContext middleware not applied).');
    return req.campaignCtx;
}

export function assertCampaignDm(ctx: CampaignContext, message = 'Only the DM of this campaign can do this.'): void {
    if (!ctx.isDm) throw forbidden(message);
}

/**
 * Einträge mit Ersteller (Notizen, Monster): ändern/löschen dürfen der Ersteller und der DM,
 * mit `mayEditOthers` (z. B. Spielerrecht `canEditBestiary`) auch alle anderen.
 * Der Eintrag muss zur Kampagne des Kontexts gehören.
 */
export function assertCanEditEntry(ctx: CampaignContext, entry: { campaignId: string; creatorId: string | null }, mayEditOthers = false): void {
    if (entry.campaignId !== ctx.campaignId) throw forbidden('Entry belongs to another campaign.');
    if (!ctx.isDm && !mayEditOthers && entry.creatorId !== ctx.user.id) throw forbidden('Only the creator or the DM can change this entry.');
}

/** Middleware: nur der DM der Kampagne (nach `campaignContext()`). */
export function requireCampaignDm(req: Request, _res: Response, next: NextFunction) {
    assertCampaignDm(ctxOf(req));
    next();
}

/**
 * Darf der User die Inhalte eines Grimoires (Rezepte, Kategorien, Seltenheiten) bearbeiten?
 * Erlaubt: Ersteller des Grimoires oder DM einer Kampagne, die das Grimoire nutzt.
 * Editoren sehen Rezepte vollständig (inkl. `secretDescription`).
 */
export async function isGrimoireEditor(grimoireId: string, username: string): Promise<boolean> {
    const [rows]: any = await mainPool.execute(
        `SELECT 1 FROM Grimoires WHERE id = ? AND creatorUsername = ?
         UNION
         SELECT 1 FROM Campaigns WHERE grimoireId = ? AND creatorUsername = ? -- DM-Regel
         LIMIT 1`,
        [grimoireId, username, grimoireId, username],
    );
    return rows.length > 0;
}

export async function assertGrimoireEditor(grimoireId: string, username: string): Promise<void> {
    if (!(await isGrimoireEditor(grimoireId, username))) {
        throw forbidden('Only the owner or a DM of this grimoire can change its content.');
    }
}

/** Middleware-Variante von `assertGrimoireEditor` (Parameter `:grimoireId`). */
export async function requireGrimoireEditor(req: Request, _res: Response, next: NextFunction) {
    const { grimoireId } = req.params as { grimoireId?: string };
    if (!grimoireId) throw badRequest('Grimoire id is required.');
    await assertGrimoireEditor(grimoireId, req.user!.username);
    next();
}
