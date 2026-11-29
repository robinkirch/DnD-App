import { test, expect, asUser, openCampaign } from './fixtures/test';
import { T } from './fixtures/i18n';
import { CAMPAIGN, FOREIGN_CAMPAIGN, PASSWORD, USERS } from './fixtures/seed-data';

test.describe('Login & Sitzung', () => {
    test('Login über die Oberfläche führt zum Dashboard', async ({ page }) => {
        await page.goto('/login');
        await page.getByLabel(T('Username')).fill(USERS.anna.username);
        await page.getByRole('button', { name: T('Continue') }).click();
        await page.getByLabel(T('Password')).fill(PASSWORD);
        await page.getByRole('button', { name: T('Enter the Tavern') }).click();

        await expect(page).toHaveURL(/\/$/);
        await expect(page.getByRole('heading', { name: T('Your Dashboard') })).toBeVisible();
        await expect(page.getByText(CAMPAIGN.name)).toBeVisible();
    });

    test('Falsches Passwort zeigt eine Fehlermeldung und bleibt auf /login', async ({ page }) => {
        await page.goto('/login');
        await page.getByLabel(T('Username')).fill(USERS.anna.username);
        await page.getByRole('button', { name: T('Continue') }).click();
        await page.getByLabel(T('Password')).fill('falsch');
        await page.getByRole('button', { name: T('Enter the Tavern') }).click();

        await expect(page.getByText(T('Failed to log in or create account. Please try a different username or check your credentials.'))).toBeVisible();
        await expect(page).toHaveURL(/\/login/);
    });

    test('Ohne Anmeldung leitet die Kampagnenseite zum Login', async ({ page, seed }) => {
        await page.goto(`/campaigns/${seed.campaignId}`);
        await expect(page).toHaveURL(/\/login/);
    });
});

test.describe('Abgemeldet werden', () => {
    asUser('anna');

    test('Logout entfernt Token und Benutzer aus dem localStorage', async ({ page }) => {
        await page.goto('/');
        await expect(page.getByRole('heading', { name: T('Your Dashboard') })).toBeVisible();
        await page.getByRole('button', { name: T('Logout') }).click();

        await expect(page).toHaveURL(/\/login/);
        const stored = await page.evaluate(() => ({ token: localStorage.getItem('userToken'), user: localStorage.getItem('tavern-user') }));
        expect(stored).toEqual({ token: null, user: null });
    });

    test('Ungültiges Token (401) meldet automatisch ab', async ({ page }) => {
        await page.goto('/');
        await expect(page.getByRole('heading', { name: T('Your Dashboard') })).toBeVisible();
        await page.evaluate(() => localStorage.setItem('userToken', 'kaputt'));
        await page.reload();

        await expect(page).toHaveURL(/\/login/, { timeout: 15_000 });
        expect(await page.evaluate(() => localStorage.getItem('userToken'))).toBeNull();
    });
});

test.describe('Dashboard & Zugriff', () => {
    test.describe('als DM', () => {
        asUser('dm');

        test('sieht seine Kampagne als SL und den Grimoire-Tab', async ({ page }) => {
            await page.goto('/');
            const card = page.locator('.rounded-lg', { hasText: CAMPAIGN.name }).first();
            await expect(card).toBeVisible();
            await expect(card.locator('.absolute.top-4.right-4', { hasText: T('DM') })).toBeVisible();
            await expect(page.getByRole('tab', { name: T('Grimoires') })).toBeVisible();
            // Fremde Kampagne eines anderen DMs ist nicht sichtbar
            await expect(page.getByText(FOREIGN_CAMPAIGN.name)).toHaveCount(0);
        });
    });

    test.describe('als Spielerin', () => {
        asUser('anna');

        test('sieht die Kampagne als Spielerin, ohne Grimoire-Tab', async ({ page }) => {
            await page.goto('/');
            const card = page.locator('.rounded-lg', { hasText: CAMPAIGN.name }).first();
            await expect(card.locator('.absolute.top-4.right-4', { hasText: T('Player') })).toBeVisible();
            await expect(page.getByRole('tab', { name: T('Grimoires') })).toHaveCount(0);
        });

        test('öffnet die Kampagne über die Karte', async ({ page, seed }) => {
            await page.goto('/');
            await page.getByRole('link', { name: T('Open Campaign') }).first().click();
            await expect(page).toHaveURL(new RegExp(`/campaigns/${seed.campaignId}`));
            await expect(page.getByRole('heading', { name: CAMPAIGN.name })).toBeVisible();
        });

        test('wird von einer fremden Kampagne zum Dashboard umgeleitet', async ({ page, seed }) => {
            await page.goto(`/campaigns/${seed.foreignCampaignId}`);
            await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
        });
    });
});

test.describe('Kampagnenseite', () => {
    asUser('anna');

    test('zeigt alle Tabs für Spieler', async ({ page, seed }) => {
        await openCampaign(page, seed.campaignId);
        for (const tab of ['Grimoires', 'Bestiary', 'Books & Notes', 'Questboards', "DM's Campaign Log", 'Inventories']) {
            await expect(page.getByRole('tab', { name: T(tab) })).toBeVisible();
        }
    });
});
