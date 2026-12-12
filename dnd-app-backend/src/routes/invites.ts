import { campaignDmUsername } from '@tavern/shared';
import { inviteTokenSchema, type z } from '@tavern/shared/schemas';
import type { CampaignRecord } from '../campaignAccess';
import { schemas } from '../docs/openapi';
import { getGrimoirePoolUnchecked, mainPool } from '../grimoirePoolManager';
import { documentedRouter } from '../http/documentedRouter';
import { notFound } from '../httpError';
import { customLogger, userRef } from '../logService';
import logger from '../logger';
import { accountRateLimit } from '../middleware/rateLimit';
import { addUsersToGrimoire, campaignMemberNames } from '../services/campaignMembers';
import { publish } from '../services/liveBus';
import { getUserByName } from '../util';

/**
 * Einladungslinks einlösen (jeder angemeldete User). Das Token steht im Body, damit es nicht im Request-Log landet.
 * Anlegen und Zurückziehen: `/campaigns/:campaignId/invite`.
 */
const r = documentedRouter('/invites', { tags: ['Invites'] });

const inviteRateLimit = accountRateLimit('invite', 60);

async function campaignOfInvite(token: string): Promise<CampaignRecord> {
    const [rows]: any = await mainPool.execute(
        `SELECT c.id, c.name, c.description, c.creatorUsername, c.imageKey, c.grimoireId
         FROM CampaignInvites i JOIN Campaigns c ON c.id = i.campaignId WHERE i.token = ? AND i.expiresAt > ?`,
        [token, Date.now()],
    );
    if (!rows[0]) throw notFound('This invitation is invalid or has expired.');
    return rows[0];
}

r.post('/lookup', {
    summary: 'Einladung ansehen',
    description: 'Name und DM der Kampagne zu einem Einladungslink. Ungültig oder abgelaufen → 404.',
    body: inviteTokenSchema,
    response: { schema: schemas.InvitePreview },
    errors: [404, 429],
    middleware: [inviteRateLimit],
}, async (req, res) => {
    const campaign = await campaignOfInvite((req.body as z.output<typeof inviteTokenSchema>).token);
    const dmUsername = campaignDmUsername(campaign);
    const members = await campaignMemberNames(campaign.id);
    const username = req.user!.username;
    res.json({ campaignId: campaign.id, name: campaign.name, description: campaign.description, dmUsername, member: username === dmUsername || members.includes(username) });
});

r.post('/accept', {
    summary: 'Kampagne über eine Einladung beitreten',
    description: 'Der Link bleibt für weitere Spieler gültig. Wer schon Mitglied ist, bekommt dieselbe Antwort. Der Beitritt steht im Kampagnenprotokoll.',
    body: inviteTokenSchema,
    response: { schema: schemas.InviteAccepted },
    errors: [404, 429],
    middleware: [inviteRateLimit],
}, async (req, res) => {
    const { token } = req.body as z.output<typeof inviteTokenSchema>;
    const username = req.user!.username;
    const campaign = await campaignOfInvite(token);

    // Zuerst die Grimoire-DB: Ist sie nicht erreichbar, entsteht keine halbe Mitgliedschaft
    const pool = campaign.grimoireId ? await getGrimoirePoolUnchecked(campaign.grimoireId) : null;
    if (pool) await addUsersToGrimoire(pool, campaign.id, [username], campaignDmUsername(campaign));
    // Nur solange der Link noch gilt (der DM kann ihn gerade zurückgezogen haben)
    const [result]: any = await mainPool.execute(
        'INSERT IGNORE INTO CampaignPlayers (campaignId, username) SELECT campaignId, ? FROM CampaignInvites WHERE token = ? AND expiresAt > ?',
        [username, token, Date.now()],
    );
    if (result.affectedRows > 0) {
        logger.info('Player joined campaign by invite', { campaignId: campaign.id, username, requestId: req.requestId });
        if (pool) {
            const user = await getUserByName(pool, username, campaign.id);
            await customLogger({ level: 'info', message: `${userRef(user.id)} joined the campaign`, campaignId: campaign.id, user, pool });
        }
    } else if (!(await campaignMemberNames(campaign.id)).includes(username)) {
        throw notFound('This invitation is invalid or has expired.');
    }
    publish(campaign.id, { topic: 'members' }, username);
    res.json({ campaignId: campaign.id });
});

export default r.router;
