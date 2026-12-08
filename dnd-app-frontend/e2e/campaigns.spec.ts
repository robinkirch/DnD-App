import type { Page } from '@playwright/test';
import { test, expect, asUser } from './fixtures/test';
import { T } from './fixtures/i18n';
import { Api, storageStateFor } from './fixtures/api';
import { CAMPAIGN, PASSWORD, USERS } from './fixtures/seed-data';

/** Kampagnen anlegen, kopieren und löschen über das Dashboard. */

const card = (page: Page, name: string) =>
    page.getByTestId('campaign-table').filter({ has: page.getByText(name, { exact: true }) }).first();

test.describe('Kampagnen verwalten (DM)', () => {
    asUser('dm');

    test('legt eine Kampagne an, die Spielerin tritt über den Einladungslink bei', async ({ page, browser }) => {
        await page.goto('/');
        await page.getByRole('button', { name: T('Create Campaign') }).first().click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel(T('Campaign Name')).fill('E2E Neue Kampagne');
        await dialog.getByLabel(T('Description')).fill('Über den Dialog angelegt.');
        await dialog.getByRole('combobox', { name: T('Link Grimoire') }).click();
        await page.getByRole('option', { name: 'E2E Alchemiebuch' }).click();
        await dialog.getByRole('button', { name: T('Create Campaign') }).click();

        await expect(page.getByText(T('Campaign Created')).first()).toBeVisible();
        // Danach öffnet sich direkt der Einladungsdialog
        await page.getByTestId('invite-create').click();
        const link = (await page.getByTestId('invite-link').textContent())!;
        await page.keyboard.press('Escape');
        await expect(card(page, 'E2E Neue Kampagne')).toBeVisible();

        const ctx = await browser.newContext({ storageState: storageStateFor('anna') });
        const annaPage = await ctx.newPage();
        await annaPage.goto(link);
        await annaPage.getByTestId('join-campaign').click();
        await expect(annaPage).toHaveURL(/\/campaigns\//);
        await ctx.close();

        const anna = await Api.as('anna');
        const campaigns = await anna.get<any[]>('campaigns');
        expect(campaigns.some(c => c.name === 'E2E Neue Kampagne')).toBe(true);
        await anna.dispose();
    });

    test('ohne Grimoire und Beschreibung: Hinweise im Formular, Dialog bleibt offen', async ({ page }) => {
        await page.goto('/');
        await page.getByRole('button', { name: T('Create Campaign') }).first().click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel(T('Campaign Name')).fill('E2E Kampagne ohne Grimoire');
        await dialog.getByRole('button', { name: T('Create Campaign') }).click();

        await expect(dialog.getByText(T('Please enter a description.'))).toBeVisible();
        await expect(dialog.getByText(T('Please link a grimoire.'))).toBeVisible();
        await expect(dialog).toBeVisible();
        await dialog.getByRole('button', { name: T('Cancel') }).click();
        await expect(card(page, 'E2E Kampagne ohne Grimoire')).toHaveCount(0);
    });

    test('kopiert eine Kampagne und löscht die Kopie wieder', async ({ page }) => {
        await page.goto('/');
        const original = card(page, CAMPAIGN.name);
        await original.getByTestId('campaign-menu').click();
        await page.getByRole('menuitem', { name: T('Copy Campaign') }).click();
        await expect(page.getByText(T('Campaign Copied')).first()).toBeVisible();

        const copyName = `${CAMPAIGN.name} (Copy)`;
        const copy = card(page, copyName);
        await expect(copy).toBeVisible();

        await copy.getByTestId('campaign-menu').click();
        await page.getByRole('menuitem', { name: T('Remove Campaign') }).click();
        await page.getByRole('button', { name: T('Confirm') }).click();
        await expect(page.getByText(copyName, { exact: true })).toHaveCount(0);
    });
});

test('Einladung abgemeldet öffnen: anmelden, beitreten; ungültiger Link zeigt einen Hinweis', async ({ page, seed }) => {
    const dm = await Api.as('dm');
    const campaign = await dm.post<{ id: string }>('campaigns', { name: 'E2E Einladung', description: 'Per Link', grimoireId: seed.grimoireId });
    const { token } = await dm.post<{ token: string }>(`campaigns/${campaign.id}/invite`, { days: 1 });
    try {
        await page.goto(`/join?token=${token}`);
        await expect(page.getByTestId('invite-hint')).toBeVisible();
        await page.locator('#username').fill(USERS.carl.username);
        await page.locator('form button[type="submit"]').click();
        await page.locator('#password').fill(PASSWORD);
        await page.locator('form button[type="submit"]').click();
        await page.getByTestId('join-campaign').click();
        await expect(page).toHaveURL(new RegExp(`/campaigns/${campaign.id}`));

        await dm.delete(`campaigns/${campaign.id}/invite`);
        await page.goto(`/join?token=${token}`);
        await expect(page.getByText(T('This invitation is invalid or has expired. Ask your Dungeon Master for a new link.'))).toBeVisible();
    } finally {
        await dm.delete(`campaigns/${campaign.id}`);
        await dm.dispose();
    }
});

test.describe('Kampagnen verwalten (Spieler)', () => {
    asUser('anna');

    test('Spieler sehen keinen Button zum Anlegen und keine Kopieren/Löschen-Buttons', async ({ page }) => {
        await page.goto('/');
        await expect(page.getByTestId('dashboard-title')).toBeVisible();
        await expect(page.getByRole('button', { name: T('Create Campaign') })).toHaveCount(0);
        const own = card(page, CAMPAIGN.name);
        await expect(own).toBeVisible();
        await expect(own.getByTestId('campaign-menu')).toHaveCount(0);
    });

    test('Heller und dunkler Modus: folgt dem Gerät, die Wahl bleibt und gilt auch in der Kampagne', async ({ page, seed }) => {
        const html = page.locator('html');
        const toggle = page.getByTestId('theme-toggle');
        await page.emulateMedia({ colorScheme: 'light' });
        await page.goto('/');
        await expect(page.getByTestId('dashboard-title')).toBeVisible();
        await expect(html).toHaveAttribute('data-tavern', 'light');
        await page.emulateMedia({ colorScheme: 'dark' });
        await expect(html).toHaveAttribute('data-tavern', 'dark');

        // Ein Klick wechselt direkt, die Wahl gilt auch gegen das Gerät
        await toggle.click();
        await expect(html).toHaveAttribute('data-tavern', 'light');
        await page.reload();
        await expect(page.getByTestId('dashboard-title')).toBeVisible();
        await expect(html).toHaveAttribute('data-tavern', 'light');

        await card(page, CAMPAIGN.name).getByRole('link').first().click();
        await expect(page).toHaveURL(new RegExp(`/campaigns/${seed.campaignId}`));
        await expect(html).toHaveAttribute('data-room', 'tavern');
        await expect(html).toHaveAttribute('data-tavern', 'light');
        // Pergament ist in beiden Modi hell
        await expect(html).not.toHaveClass(/dark/);

        await page.goto('/');
        await expect(card(page, CAMPAIGN.name)).toBeVisible();
        await expect(html).not.toHaveAttribute('data-room', /.*/);
        await toggle.click();
        await expect(html).toHaveAttribute('data-tavern', 'dark');
    });

    test('Spieler dürfen per API keine Kampagne anlegen', async ({ seed }) => {
        const anna = await Api.as('anna');
        const res = await anna.raw('post', 'campaigns', { name: 'Verboten', description: 'nein', grimoireId: seed.grimoireId });
        expect(res.status()).toBe(403);
        await anna.dispose();
    });
});
