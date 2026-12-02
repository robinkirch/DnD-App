import type { Page } from '@playwright/test';
import { test, expect, asUser, openCampaign } from './fixtures/test';
import { T } from './fixtures/i18n';
import { Api, storageStateFor } from './fixtures/api';
import { PASSWORD, USERS } from './fixtures/seed-data';

/**
 * Weitere Abläufe in Bestiarium, Notizen, Questboards und Session-Log:
 * bearbeiten, löschen, filtern, Quest-Status, Session-Notizen.
 * (Name „journal“, damit die Datei nach content.spec.ts läuft und auf deren Daten aufbauen kann.)
 */

async function openTab(page: Page, campaignId: string, tab: string) {
    await openCampaign(page, campaignId);
    await page.getByRole('tab', { name: T(tab) }).click();
}

const api = async <T>(user: 'dm' | 'anna' | 'ben', fn: (a: Api) => Promise<T>) => {
    const a = await Api.as(user);
    try { return await fn(a); } finally { await a.dispose(); }
};

test.describe('Bestiarium', () => {
    asUser('anna');

    test('NPC anlegen, nach Typ filtern, bearbeiten und löschen', async ({ page, seed }) => {
        await openTab(page, seed.campaignId, 'Bestiary');
        await page.getByRole('button', { name: T('Add Creature') }).first().click();
        let dialog = page.getByRole('dialog');
        await dialog.getByLabel(T('Monster/NPC Name')).fill('E2E Wirtin Mirella');
        await dialog.getByLabel(T('Description')).fill('Führt den Gasthof „Zum Grünen Drachen“.');
        await dialog.getByRole('switch').first().click(); // NPC
        await dialog.getByRole('button', { name: T('Add Creature') }).click();
        const npc = page.locator('div.rounded-lg', { hasText: 'E2E Wirtin Mirella' }).last();
        await expect(npc).toBeVisible();

        // Filter: nur Monster → NPC verschwindet, Höhlentroll (aus content.spec) bleibt
        await page.getByRole('combobox').filter({ hasText: T('All Entries') }).click();
        await page.getByRole('option', { name: T('Monsters Only') }).click();
        await expect(page.getByText('E2E Wirtin Mirella')).toHaveCount(0);
        await expect(page.getByText('E2E Höhlentroll')).toBeVisible();
        await page.getByRole('combobox').filter({ hasText: T('Monsters Only') }).click();
        await page.getByRole('option', { name: T('All Entries') }).click();

        // Bearbeiten
        await npc.locator('button:has(svg[class*="pencil"])').click();
        dialog = page.getByRole('dialog');
        await dialog.getByLabel(T('Monster/NPC Name')).fill('E2E Wirtin Mirella (verheiratet)');
        await dialog.getByRole('button', { name: T('Save Changes') }).click();
        await expect(page.getByText('E2E Wirtin Mirella (verheiratet)')).toBeVisible();

        // Löschen
        await page.locator('div.rounded-lg', { hasText: 'E2E Wirtin Mirella (verheiratet)' }).last()
            .locator('button:has(svg[class*="trash"])').click();
        await page.getByRole('button', { name: T('Confirm') }).click();
        await expect(page.getByText('E2E Wirtin Mirella (verheiratet)')).toHaveCount(0);
    });

    test('fremde Kreatur: Spieler sieht keine Bearbeiten-Buttons', async ({ page, seed }) => {
        await api('dm', a => a.post(`campaigns/${seed.campaignId}/monsters`, {
            name: 'E2E Drache des DM', description: 'Gehört dem DM.', behavior: 'aggressive', isNPC: false,
        }));
        await openTab(page, seed.campaignId, 'Bestiary');
        const dragon = page.locator('div.rounded-lg', { hasText: 'E2E Drache des DM' }).last();
        await expect(dragon).toBeVisible();
        await expect(dragon.locator('button:has(svg[class*="pencil"])')).toHaveCount(0);
    });
});

test.describe('Bestiarium: Rechte über die API', () => {
    test('fremde Kreatur: Spieler dürfen sie weder ändern noch löschen (403), der DM darf', async ({ seed }) => {
        const dragon = await api('dm', a => a.post<any>(`campaigns/${seed.campaignId}/monsters`, {
            name: 'E2E Rechte-Drache', description: 'Nur DM/Ersteller.', behavior: 'aggressive', isNPC: false,
        }));
        const path = `campaigns/${seed.campaignId}/monsters/${dragon.id}`;

        for (const user of ['anna', 'ben'] as const) {
            const del = await api(user, a => a.raw('delete', path));
            expect(del.status(), `${user} DELETE`).toBe(403);
            const put = await api(user, a => a.raw('put', path, { name: 'Gekapert', description: 'x' }));
            expect(put.status(), `${user} PUT`).toBe(403);
        }
        const monsters = await api('anna', a => a.get<any[]>(`campaigns/${seed.campaignId}/monsters`));
        expect(monsters.find(m => m.id === dragon.id)?.name).toBe('E2E Rechte-Drache');

        const del = await api('dm', a => a.raw('delete', path));
        expect(del.status()).toBe(204);
    });

    test('eigene Kreatur: Ersteller darf sie löschen', async ({ seed }) => {
        const own = await api('ben', a => a.post<any>(`campaigns/${seed.campaignId}/monsters`, {
            name: 'E2E Bens Ratte', description: 'Klein.', behavior: 'neutral', isNPC: false,
        }));
        const del = await api('ben', a => a.raw('delete', `campaigns/${seed.campaignId}/monsters/${own.id}`));
        expect(del.status()).toBe(204);
    });
});

test.describe('Aktions-Logs zeigen Charakternamen', () => {
    test('mit Charaktername erscheint dieser, ohne der Username', async ({ seed }) => {
        // e2e-anna bekommt einen Charakternamen, e2e-ben nicht
        await api('anna', a => a.patch('me', { currentPassword: PASSWORD, characterNames: { [seed.campaignId]: 'Elandra Sturmwind' } }));
        await api('anna', a => a.post(`campaigns/${seed.campaignId}/notes`, { title: 'E2E Log-Notiz Anna' }));
        await api('ben', a => a.post(`campaigns/${seed.campaignId}/notes`, { title: 'E2E Log-Notiz Ben' }));

        const logs = await api('dm', a => a.get<any[]>(`campaigns/${seed.campaignId}/logs/unassigned`));
        const annaLog = logs.find(l => String(l.message).includes('E2E Log-Notiz Anna'));
        const benLog = logs.find(l => String(l.message).includes('E2E Log-Notiz Ben'));
        expect(annaLog?.message).toContain('by Elandra Sturmwind');
        expect(annaLog?.message).not.toContain(USERS.anna.username);
        expect(benLog?.message).toContain(`by ${USERS.ben.username}`);
        expect(logs.some(l => /\{\{user:/.test(String(l.message))), 'keine ungelösten Platzhalter').toBe(false);
    });

    test('eine spätere Änderung des Charakternamens gilt auch für ältere Einträge', async ({ seed }) => {
        await api('anna', a => a.patch('me', { currentPassword: PASSWORD, characterNames: { [seed.campaignId]: 'Elandra die Weise' } }));
        const logs = await api('dm', a => a.get<any[]>(`campaigns/${seed.campaignId}/logs/unassigned`));
        expect(logs.find(l => String(l.message).includes('E2E Log-Notiz Anna'))?.message).toContain('by Elandra die Weise');
    });
});

test.describe('Notizen', () => {
    asUser('anna');

    test('Notiz bearbeiten und über die Suche finden', async ({ page, seed }) => {
        await api('anna', a => a.post(`campaigns/${seed.campaignId}/notes`, {
            title: 'E2E Tagebuch', content: 'Tag 1: Ankunft in Tiefwasser.', location: 'Gasthof', tags: ['reise'],
        }));
        await openTab(page, seed.campaignId, 'Books & Notes');
        const note = page.locator('div.rounded-lg', { hasText: 'E2E Tagebuch' }).last();
        await note.locator('button:has(svg[class*="pencil"])').click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel(T('Title')).fill('E2E Tagebuch (Band 1)');
        await dialog.getByRole('button', { name: T('Save Changes') }).click();
        await expect(page.getByText('E2E Tagebuch (Band 1)')).toBeVisible();

        const search = page.getByPlaceholder(T('Search by title, content, location, or tag...'));
        await search.fill('Tiefwasser');
        await expect(page.getByText('E2E Tagebuch (Band 1)')).toBeVisible();
        await search.fill('gibt es nicht');
        await expect(page.getByText('E2E Tagebuch (Band 1)')).toHaveCount(0);
        await expect(page.getByText(T('No notes match your search.'))).toBeVisible();
    });

    test('DM darf fremde Notizen löschen', async ({ browser, seed }) => {
        const ctx = await browser.newContext({ storageState: storageStateFor('dm') });
        const page = await ctx.newPage();
        await openTab(page, seed.campaignId, 'Books & Notes');
        const note = page.locator('div.rounded-lg', { hasText: 'E2E Tagebuch (Band 1)' }).last();
        await note.locator('button:has(svg[class*="trash"])').click();
        await page.getByRole('button', { name: T('Confirm') }).click();
        await expect(page.getByText('E2E Tagebuch (Band 1)')).toHaveCount(0);
        await ctx.close();
    });
});

test.describe('Questboards', () => {
    asUser('ben');

    const quest = (page: Page, name: string) => page.locator(`[data-testid="quest-note"][data-quest-name="${name}"]`);
    const openBoard = async (page: Page, seed: { campaignId: string }) => {
        await openTab(page, seed.campaignId, 'Quests & Maps');
        await page.getByRole('tab', { name: /E2E Tiefwasser/ }).click();
    };

    test('Quest annehmen (mit Annehmer und „Meine Aufträge“), erledigen und löschen', async ({ page, seed }) => {
        await openBoard(page, seed);
        const q = quest(page, 'E2E Die Ratten im Keller');
        await expect(q).toBeVisible();

        await q.click();
        const dialog = page.getByRole('dialog');
        await dialog.getByRole('button', { name: T('Accept') }).click();
        await expect(dialog.getByTestId('quest-status')).toContainText(T('Accepted'));
        await expect(dialog.getByTestId('quest-status')).toContainText(USERS.ben.username);
        await page.keyboard.press('Escape');
        await expect(q).toHaveAttribute('data-status', 'accepted');
        await expect(page.getByTestId('my-quests')).toContainText('E2E Die Ratten im Keller');

        await q.click();
        await dialog.getByRole('button', { name: T('Mark as done') }).click();
        await expect(dialog.getByTestId('quest-status')).toContainText(T('Done'));

        const boards = await api('ben', a => a.get<any[]>(`campaigns/${seed.campaignId}/questboards`));
        const stored = boards.flatMap(b => b.quests).find((x: any) => x.name === 'E2E Die Ratten im Keller');
        expect(stored?.status).toBe('done');
        expect(stored?.acceptedBy?.username).toBe(USERS.ben.username);

        await dialog.getByRole('button', { name: T('Delete'), exact: true }).click();
        await dialog.getByRole('button', { name: T('Yes, delete') }).click();
        await expect(quest(page, 'E2E Die Ratten im Keller')).toHaveCount(0);
    });

    test('Quest ablehnen', async ({ page, seed }) => {
        const boards = await api('ben', a => a.get<any[]>(`campaigns/${seed.campaignId}/questboards`));
        const board = boards.find(b => b.cityName === 'E2E Tiefwasser');
        await api('ben', a => a.post(`campaigns/${seed.campaignId}/questboards/${board.id}/quests`, {
            name: 'E2E Drachenjagd', description: 'Zu gefährlich.', type: 'main', reward: '1000 Gold', status: 'none',
        }));
        await openBoard(page, seed);
        const q = quest(page, 'E2E Drachenjagd');
        await q.click();
        await page.getByRole('dialog').getByRole('button', { name: T('Decline') }).click();
        await page.keyboard.press('Escape');
        await expect(q).toHaveAttribute('data-status', 'declined');
        await expect(q).toContainText(T('Declined'));
    });

    test('Board löschen entfernt es samt Quests', async ({ page, seed }) => {
        await openBoard(page, seed);
        await page.getByRole('button', { name: `${T('Delete Questboard')}: E2E Tiefwasser` }).click();
        await page.getByRole('button', { name: T('Confirm') }).click();
        await expect(page.getByRole('heading', { name: 'E2E Tiefwasser' })).toHaveCount(0);
    });
});

test.describe('Session-Log', () => {
    asUser('dm');

    test('Session-Notiz schreiben; Spielerin sieht sie; Session löschen', async ({ page, browser, seed }) => {
        await openTab(page, seed.campaignId, "DM's Campaign Log");
        const editor = page.locator('[contenteditable="true"]').first();
        await expect(editor).toBeVisible({ timeout: 20_000 });
        await editor.click();
        await page.keyboard.type('Die Gruppe hat den Troll besiegt.');
        await expect(page.getByText(T('Note Saved')).first()).toBeVisible({ timeout: 15_000 });

        const ctx = await browser.newContext({ storageState: storageStateFor('anna') });
        const annaPage = await ctx.newPage();
        await openTab(annaPage, seed.campaignId, "DM's Campaign Log");
        await expect(annaPage.getByText('Die Gruppe hat den Troll besiegt.')).toBeVisible();
        await ctx.close();

        await page.getByRole('button', { name: T('Delete Session') }).first().click();
        await page.getByRole('button', { name: T('Confirm') }).click();
        await expect(page.getByText('E2E Die Ankunft')).toHaveCount(0);
    });
});
