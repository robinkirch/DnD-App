import type { Page } from '@playwright/test';
import { test, expect, asUser, openCampaign } from './fixtures/test';
import { T } from './fixtures/i18n';
import { Api } from './fixtures/api';
import { CAMPAIGN } from './fixtures/seed-data';

// Reihenfolge zählt (gemeinsamer DB-Stand, 1 Worker); ein Fehler soll die übrigen Tests nicht überspringen.
test.describe.configure({ mode: 'default' });

async function openTab(page: Page, campaignId: string, tab: string) {
    await openCampaign(page, campaignId);
    await page.getByRole('tab', { name: T(tab) }).click();
}

test.describe('Notizen', () => {
    asUser('anna');

    test('Spielerin legt eine Notiz an und löscht sie wieder', async ({ page, seed }) => {
        await openTab(page, seed.campaignId, 'Books & Notes');
        await page.getByRole('button', { name: T('Add Note') }).first().click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel(T('Title')).fill('E2E Brief mit Blutfleck');
        // Editor wie im Kampagnenprotokoll: fett, Verweis auf einen Spieler
        await dialog.locator('[contenteditable="true"]').click();
        await page.keyboard.press('Control+b');
        await page.keyboard.type('Mitternacht');
        await page.keyboard.press('Control+b');
        await page.keyboard.type(' an der alten Mühle, sagt ');
        await dialog.getByTestId('insert-ref').click();
        await page.getByTestId('ref-picker').getByTestId('ref-filter-user').click();
        await page.getByTestId('ref-picker-results').getByRole('button').first().click();
        await expect(page.getByTestId('ref-picker')).toHaveCount(0);
        await dialog.getByLabel(T('Location Found')).fill('Im Geheimfach des Schreibtischs');
        await dialog.getByRole('button', { name: T('Add Note') }).click();

        const note = page.locator('div.rounded-lg', { hasText: 'E2E Brief mit Blutfleck' }).last();
        await expect(note).toBeVisible();
        await expect(note.locator('strong')).toHaveText('Mitternacht');
        await expect(note.locator('[data-testid="ref-chip"][data-ref-type="user"]')).toBeVisible();
        await expect(note.getByText('Im Geheimfach des Schreibtischs')).toBeVisible();

        await note.getByRole('button').filter({ has: page.locator('svg.lucide-trash2, svg.lucide-trash-2') }).click();
        await page.getByRole('button', { name: T('Confirm') }).click();
        await expect(page.getByText('E2E Brief mit Blutfleck')).toHaveCount(0);
    });
});

test.describe('Bestiarium', () => {
    asUser('anna');

    test('Spielerin trägt eine Kreatur ein', async ({ page, seed }) => {
        await openTab(page, seed.campaignId, 'Bestiary');
        await page.getByRole('button', { name: T('Add Creature') }).first().click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel(T('Monster/NPC Name')).fill('E2E Höhlentroll');
        await dialog.locator('[contenteditable="true"]').click();
        await page.keyboard.type('Groß, grün und schlecht gelaunt.');
        await dialog.getByLabel(T('Hit Points (HP)')).fill('84');
        await dialog.getByRole('button', { name: T('Add Creature') }).click();

        await expect(page.getByText('E2E Höhlentroll')).toBeVisible();
        const anna = await Api.as('anna');
        const monsters = await anna.get<any[]>(`campaigns/${seed.campaignId}/monsters`);
        expect(monsters.find(m => m.name === 'E2E Höhlentroll')?.hitPoints).toBe(84);
        await anna.dispose();
    });
});

test.describe('Questboards (jedes Mitglied darf bearbeiten)', () => {
    asUser('ben');

    test('Spieler legt ein Board und eine Quest an', async ({ page, seed }) => {
        await openTab(page, seed.campaignId, 'Quests & Maps');
        await page.getByRole('button', { name: T('New Board') }).click();
        await page.getByPlaceholder(T('Name of the city or region (e.g. Waterdeep)...')).fill('E2E Tiefwasser');
        await page.getByRole('button', { name: T('Create') }).click();
        await expect(page.getByRole('heading', { name: 'E2E Tiefwasser' })).toBeVisible();
        await expect(page.getByRole('tab', { name: /E2E Tiefwasser/ })).toHaveAttribute('aria-selected', 'true');

        await page.getByRole('button', { name: T('New notice') }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel(T('Title')).fill('E2E Die Ratten im Keller');
        await dialog.getByRole('button', { name: T('main') }).click();
        await dialog.getByLabel(T('Description')).fill('Der Wirt zahlt gut.');
        await dialog.getByLabel(T('Reward')).fill('20 Gold');
        await dialog.getByRole('button', { name: T('Pin to board') }).click();
        await expect(dialog).toHaveCount(0);

        const note = page.locator('[data-testid="quest-note"][data-quest-name="E2E Die Ratten im Keller"]');
        await expect(note).toBeVisible();
        await expect(note).toContainText('20 Gold');
        await expect(note).toContainText(T('main'));
    });
});

test.describe('Session-Log', () => {
    test.describe('als Spielerin', () => {
        asUser('anna');

        test('kann keine Sessions anlegen und sieht ohne Sessions einen Hinweis (UI und API)', async ({ page, seed }) => {
            await openTab(page, seed.campaignId, "DM's Campaign Log");
            await expect(page.getByRole('button', { name: T('Create Session') })).toHaveCount(0);
            // Es gibt schon Aktions-Logs (nur für den DM sichtbar), aber keine Session → Hinweis statt leerer Seite
            await expect(page.getByText(T('The Dungeon Master has not recorded any sessions yet.'))).toBeVisible();

            const anna = await Api.as('anna');
            const res = await anna.raw('post', `campaigns/${seed.campaignId}/sessions`, { name: 'Verboten', date: '2026-11-14', number: 1 });
            expect(res.status()).toBe(403);
            await anna.dispose();
        });
    });

    test.describe('als DM', () => {
        asUser('dm');

        test('legt eine Session an; Aktions-Logs erscheinen im Protokoll', async ({ page, seed }) => {
            await openTab(page, seed.campaignId, "DM's Campaign Log");
            await page.getByRole('button', { name: T('Create Session') }).click();
            const dialog = page.getByRole('dialog');
            await dialog.getByLabel(T('Session Title')).fill('E2E Die Ankunft');
            await dialog.getByRole('button', { name: T('Create Session') }).click();

            await expect(page.getByText('E2E Die Ankunft').first()).toBeVisible();
            const dm = await Api.as('dm');
            const sessions = await dm.get<any[]>(`campaigns/${seed.campaignId}/sessions`);
            expect(sessions.some(s => s.name === 'E2E Die Ankunft')).toBe(true);
            await dm.dispose();
        });
    });
});

test.describe('Kampagnen-Einstellungen', () => {
    asUser('dm');

    test('DM benennt die Kampagne um und wieder zurück', async ({ page, seed }) => {
        await openCampaign(page, seed.campaignId);
        await page.getByRole('button', { name: T('Edit Campaign') }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel(T('Campaign Name')).fill(`${CAMPAIGN.name} (umbenannt)`);
        await dialog.getByRole('button', { name: T('Save Changes') }).click();
        await expect(page.getByRole('heading', { name: `${CAMPAIGN.name} (umbenannt)` })).toBeVisible();

        // Zurück, damit andere Tests den Namen finden
        await page.getByRole('button', { name: T('Edit Campaign') }).click();
        await page.getByRole('dialog').getByLabel(T('Campaign Name')).fill(CAMPAIGN.name);
        await page.getByRole('dialog').getByRole('button', { name: T('Save Changes') }).click();
        await expect(page.getByRole('heading', { name: CAMPAIGN.name, exact: true })).toBeVisible();
    });

    test('Spieler dürfen die Kampagne nicht ändern (API)', async ({ seed }) => {
        const anna = await Api.as('anna');
        const res = await anna.raw('put', `campaigns/${seed.campaignId}`, { name: 'Gekapert' });
        expect(res.status()).toBe(403);
        await anna.dispose();
    });
});
