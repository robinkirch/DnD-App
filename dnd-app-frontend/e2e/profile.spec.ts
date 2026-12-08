import type { Page } from '@playwright/test';
import { TOUR_IDS } from '@tavern/shared';
import { test, expect, asUser, openCharacterSection } from './fixtures/test';
import { T } from './fixtures/i18n';
import { Api, storageStateFor } from './fixtures/api';
import { CAMPAIGN, PASSWORD, TINY_PNG, USERS } from './fixtures/seed-data';

/** Profil (Charaktername, Passwort, Username) und Sprachwahl. */

async function openProfile(page: Page, username: string) {
    await page.goto('/');
    await expect(page.getByTestId('dashboard-title')).toBeVisible();
    await page.locator('header').getByText(username, { exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(T('Edit Profile'))).toBeVisible();
    return dialog;
}

async function loginViaUi(page: Page, username: string, password: string) {
    // Nach dem Logout navigiert die App selbst zu /login; ein zweites goto bricht das in Firefox ab
    if (!/\/login/.test(page.url())) await page.goto('/login');
    await expect(page).toHaveURL(/\/login/);
    await page.getByLabel(T('Username')).fill(username);
    await page.getByRole('button', { name: T('Continue') }).click();
    await page.getByLabel(T('Password')).fill(password);
    await page.getByRole('button', { name: T('Enter the Tavern') }).click();
}

test.describe('Sprache', () => {
    asUser('anna');

    test('Umschalten auf Englisch und zurück', async ({ page }) => {
        await page.goto('/');
        await expect(page.getByTestId('dashboard-title')).toBeVisible();
        await page.getByRole('button', { name: T('Change language') }).click();
        await page.getByRole('menuitemradio', { name: 'English' }).click();
        await expect(page.getByTestId('dashboard-title')).toContainText("It's good to have you here");
        expect(await page.evaluate(() => localStorage.getItem('tavern-lang'))).toBe('en');

        await page.getByRole('button', { name: 'Change language' }).click();
        await page.getByRole('menuitemradio', { name: 'Deutsch' }).click();
        await expect(page.getByTestId('dashboard-title')).toBeVisible();
    });
});

test.describe('Profil', () => {
    test.describe('Charaktername', () => {
        asUser('anna');

        test('Charaktername für die Kampagne setzen', async ({ page, seed }) => {
            const dialog = await openProfile(page, USERS.anna.username);
            const row = dialog.locator('div.flex.items-center.gap-3').filter({ hasText: CAMPAIGN.name });
            await row.getByPlaceholder(T('Character Name')).fill('Elandra Sturmwind');
            await dialog.getByPlaceholder(T('Required to save any changes')).fill(PASSWORD);
            await dialog.getByRole('button', { name: T('Save Settings') }).click();
            await expect(page.getByText(T('Profile updated')).first()).toBeVisible();

            const anna = await Api.as('anna');
            const characters = await anna.get('me/characters');
            expect(characters[seed.campaignId]?.characterName).toBe('Elandra Sturmwind');
            await anna.dispose();
        });

        test('Charakterbild pro Kampagne: Profil, Header, Karte, DM-Inventar und Protokoll', async ({ page, browser, seed }) => {
            const dialog = await openProfile(page, USERS.anna.username);
            const png = Buffer.from(TINY_PNG.split(',')[1], 'base64');
            await dialog.getByTestId(`character-image-input-${seed.campaignId}`).setInputFiles({ name: 'charakter.png', mimeType: 'image/png', buffer: png });
            await dialog.getByPlaceholder(T('Required to save any changes')).fill(PASSWORD);
            await dialog.getByRole('button', { name: T('Save Settings') }).click();
            await expect(page.getByText(T('Profile updated')).first()).toBeVisible();

            // API: Bild als signierte URL
            const anna = await Api.as('anna');
            const characters = await anna.get('me/characters');
            expect(characters[seed.campaignId]?.characterImage).toMatch(/\/api\/images\/f\/grimoires\/.+\/characters\/.+\.webp\?exp=\d+&sig=/);
            // Notiz anlegen → Log mit Annas Charakter
            await anna.post(`campaigns/${seed.campaignId}/notes`, { title: 'E2E Notiz mit Charakterbild' });
            await anna.dispose();
            const characterName = characters[seed.campaignId].characterName;
            expect(characterName).toBeTruthy();

            // Kampagnenkarte im Dashboard
            await page.goto('/');
            const card = page.getByTestId('campaign-table').filter({ hasText: CAMPAIGN.name }).first();
            await expect(card.locator('img[src*="/characters/"]').first()).toBeVisible();

            // Header in der Kampagne: Charaktername statt Username
            await page.goto(`/campaigns/${seed.campaignId}`);
            await expect(page.getByTestId('header-user-name')).toHaveText(characterName);
            await expect(page.locator('header img[src*="/characters/"]')).toBeVisible();

            // DM: Inventar-Reiter und Protokoll zeigen den Charakter
            const ctx = await browser.newContext({ storageState: storageStateFor('dm') });
            const dmPage = await ctx.newPage();
            await dmPage.goto(`/campaigns/${seed.campaignId}`);
            await openCharacterSection(dmPage, 'inventory');
            await dmPage.getByTestId('character-subject').click();
            const option = dmPage.getByRole('option', { name: characterName });
            await expect(option).toBeVisible({ timeout: 20_000 });
            await expect(option.locator('img[src*="/characters/"]')).toBeVisible();
            await option.click();
            const tab = dmPage.getByRole('tab', { name: characterName });
            await expect(tab.locator('img[src*="/characters/"]')).toBeVisible({ timeout: 20_000 });

            await dmPage.getByRole('tab', { name: T("DM's Campaign Log") }).click();
            const entry = dmPage.getByTestId('log-entry').filter({ hasText: 'E2E Notiz mit Charakterbild' }).last();
            await expect(entry.getByTestId('log-creator')).toHaveText(characterName);
            // Verfasser-Bild und Bild im Spieler-Verweis → mindestens eines sichtbar
            await expect(entry.locator('img[src*="/characters/"]').first()).toBeVisible();
            await ctx.close();
        });

        test('falsches aktuelles Passwort wird abgelehnt', async ({ page }) => {
            const dialog = await openProfile(page, USERS.anna.username);
            await dialog.getByPlaceholder(T('Required to save any changes')).fill('falsch');
            await dialog.getByRole('button', { name: T('Save Settings') }).click();
            await expect(dialog.getByText(T('The password is not correct.'))).toBeVisible();
            // weiterhin angemeldet
            await expect(page).not.toHaveURL(/\/login/);
            await expect(dialog).toBeVisible();
        });
    });

    test.describe('Passwort und Username (e2e-carl)', () => {
        asUser('carl');

        test('Passwort ändern, danach mit neuem Passwort anmelden', async ({ page }) => {
            const dialog = await openProfile(page, USERS.carl.username);
            await dialog.getByPlaceholder(T('New Password (Optional)')).fill('Neu-Passwort-456');
            await dialog.getByPlaceholder(T('Confirm New Password')).fill('Neu-Passwort-456');
            await dialog.getByPlaceholder(T('Required to save any changes')).fill(PASSWORD);
            await dialog.getByRole('button', { name: T('Save Settings') }).click();
            await expect(page.getByText(T('Profile updated')).first()).toBeVisible();

            await page.getByRole('button', { name: T('Logout') }).click();
            await expect(page).toHaveURL(/\/login/);
            await loginViaUi(page, USERS.carl.username, 'Neu-Passwort-456');
            await expect(page.getByTestId('dashboard-title')).toBeVisible();
        });

        test('Username ändern; die Sitzung bleibt gültig und der neue Name kann sich anmelden', async ({ page }) => {
            // Die gespeicherte Sitzung ist seit der Passwortänderung ungültig (alle Sitzungen werden abgemeldet)
            await page.goto('/');
            await expect(page).toHaveURL(/\/login/);
            await loginViaUi(page, USERS.carl.username, 'Neu-Passwort-456');
            await expect(page.getByTestId('dashboard-title')).toBeVisible();
            const dialog = await openProfile(page, USERS.carl.username);
            await dialog.getByLabel(T('Username')).fill('e2e-carl-neu');
            await dialog.getByPlaceholder(T('Required to save any changes')).fill('Neu-Passwort-456');
            await dialog.getByRole('button', { name: T('Save Settings') }).click();
            await expect(page.getByText(T('Profile updated')).first()).toBeVisible();
            await expect(page.locator('header').getByText('e2e-carl-neu', { exact: true })).toBeVisible();

            // Token wurde übernommen: weitere Aufrufe funktionieren ohne neues Login
            await page.reload();
            await expect(page.getByTestId('dashboard-title')).toBeVisible();

            await page.getByRole('button', { name: T('Logout') }).click();
            await expect(page).toHaveURL(/\/login/);
            await loginViaUi(page, 'e2e-carl-neu', 'Neu-Passwort-456');
            await expect(page.getByTestId('dashboard-title')).toBeVisible();

            // Zurücksetzen, damit spätere Specs e2e-carl mit dem Standardpasswort nutzen können
            const carl = await Api.login('e2e-carl-neu', 'Neu-Passwort-456');
            await carl.patch('me', { currentPassword: 'Neu-Passwort-456', username: USERS.carl.username, newPassword: PASSWORD });
            await carl.dispose();
        });
    });
});

test.describe('Konto löschen', () => {
    test('fragt nach dem Passwort, meldet danach ab, Anmelden geht nicht mehr', async ({ page }) => {
        const name = 'e2e-loeschmich';
        const anonymous = await Api.anonymous();
        await anonymous.post('auth/register', { username: name, password: PASSWORD, role: 'player' });
        await anonymous.dispose();
        const self = await Api.login(name, PASSWORD);
        await self.patch('me/onboarding', { completedTours: [...TOUR_IDS] });
        await self.dispose();
        await loginViaUi(page, name, PASSWORD);
        await expect(page.getByTestId('dashboard-title')).toBeVisible({ timeout: 20_000 });
        await openProfile(page, name);
        await page.getByTestId('delete-account').click();
        const dialog = page.getByTestId('delete-account-dialog');
        await expect(dialog.getByTestId('delete-account-confirm')).toBeDisabled();
        await dialog.getByLabel(T('Enter your password to confirm')).fill(PASSWORD);
        await dialog.getByTestId('delete-account-confirm').click();
        await expect(page).toHaveURL(/\/login/);
        await expect(page.getByText(T('Your account has been deleted')).first()).toBeVisible();

        const api = await Api.anonymous();
        expect((await api.get('auth/username-exists?username=' + name)).exists).toBe(false);
        await api.dispose();
    });
});
