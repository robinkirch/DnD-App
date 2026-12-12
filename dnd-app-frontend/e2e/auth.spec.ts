import { test, expect, asUser, openCampaign } from './fixtures/test';
import { T } from './fixtures/i18n';
import { CAMPAIGN, FOREIGN_CAMPAIGN, PASSWORD, USERS } from './fixtures/seed-data';

test.describe('Login & Sitzung', () => {
    test('Login über die Oberfläche führt zum Dashboard', async ({ page }) => {
        await page.goto('/login');
        await expect(page.getByTestId('camp-scene')).toBeVisible();
        await page.getByTestId('camp-hotspot-dice').hover();
        await expect(page.getByTestId('camp-card')).toContainText(T('Dice'));
        await page.getByLabel(T('Username')).fill(USERS.anna.username);
        await page.getByRole('button', { name: T('Continue') }).click();
        await page.getByLabel(T('Password')).fill(PASSWORD);
        await page.getByRole('button', { name: T('Enter the Tavern') }).click();

        // Zoom durch die Tavernentür, danach das Dashboard ohne Reste der Licht-Ebene
        await expect(page.getByTestId('tavern-light')).toBeAttached();
        await expect(page).toHaveURL(/\/$/);
        await expect(page.getByTestId('tavern-light')).toHaveCount(0);
        await expect(page.getByTestId('dashboard-title')).toBeVisible();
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
        await expect(page.getByTestId('tavern-light')).toHaveCount(0);
    });

    test('Reduzierte Animationen: Anmeldung ohne Zoom', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.goto('/login');
        await expect(page.getByTestId('camp-scene')).toBeVisible();
        await page.evaluate(() => {
            new MutationObserver(() => { if (document.querySelector('.tavern-light')) (window as any).sawLight = true; }).observe(document.body, { childList: true });
        });
        await page.getByLabel(T('Username')).fill(USERS.anna.username);
        await page.getByRole('button', { name: T('Continue') }).click();
        await page.getByLabel(T('Password')).fill(PASSWORD);
        await page.getByRole('button', { name: T('Enter the Tavern') }).click();
        await expect(page.getByTestId('dashboard-title')).toBeVisible();
        expect(await page.evaluate(() => (window as any).sawLight)).toBeUndefined();
    });

    test('Ohne Anmeldung leitet die Kampagnenseite zum Login', async ({ page, seed }) => {
        await page.goto(`/campaigns/${seed.campaignId}`);
        await expect(page).toHaveURL(/\/login/);
    });
});

test.describe('Rechtliche Seiten', () => {
    test('sind ohne Anmeldung über den Footer der Login-Seite erreichbar', async ({ page }) => {
        await page.goto('/login');
        await page.getByTestId('legal-hint').click();
        const footer = page.getByTestId('earth-footer');
        await expect(footer.getByRole('link', { name: T('Legal notice') })).toBeInViewport();
        await footer.getByRole('link', { name: T('Privacy policy') }).click();
        await expect(page).toHaveURL(/\/legal\/privacy$/);
        await expect(page.getByRole('heading', { name: T('Privacy policy') })).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-tavern', /light|dark/);
        await expect(page.getByTestId('legal-text')).toContainText('DSGVO');
        await expect(page.getByRole('img', { name: T("A rogue steals a merchant's purse from behind") })).toBeVisible();
        await page.locator('.lg-nav').getByRole('link', { name: T('Licenses and sources') }).click();
        await expect(page).toHaveURL(/\/legal\/licenses$/);
        await expect(page.getByTestId('legal-text')).toContainText('SRD 5.2.1');
    });
});

test.describe('Abgemeldet werden', () => {
    asUser('anna');

    test('Logout entfernt Token und Benutzer aus dem localStorage', async ({ page }) => {
        await page.goto('/');
        await expect(page.getByTestId('dashboard-title')).toBeVisible();
        await page.getByRole('button', { name: T('Logout') }).click();

        await expect(page).toHaveURL(/\/login/);
        const stored = await page.evaluate(() => ({ token: localStorage.getItem('userToken'), user: localStorage.getItem('tavern-user') }));
        expect(stored).toEqual({ token: null, user: null });
    });

    test('Ungültiges Token (401) meldet automatisch ab', async ({ page }) => {
        await page.goto('/');
        await expect(page.getByTestId('dashboard-title')).toBeVisible();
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
            const card = page.getByTestId('campaign-table').filter({ hasText: CAMPAIGN.name }).first();
            await expect(card).toBeVisible();
            await expect(card.getByTestId('campaign-role')).toHaveText(T('Dungeon Master'));
            await expect(page.getByRole('tab', { name: T('Grimoires') })).toBeVisible();
            // Fremde Kampagne eines anderen DMs ist nicht sichtbar
            await expect(page.getByText(FOREIGN_CAMPAIGN.name)).toHaveCount(0);
        });
    });

    test.describe('als Spielerin', () => {
        asUser('anna');

        test('sieht die Kampagne als Spielerin, ohne Grimoire-Tab', async ({ page }) => {
            await page.goto('/');
            const card = page.getByTestId('campaign-table').filter({ hasText: CAMPAIGN.name }).first();
            await expect(card.getByTestId('campaign-role')).toHaveText(T('Player'));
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
        for (const tab of ['Grimoires', 'Bestiary', 'Books & Notes', 'Quests & Maps', "DM's Campaign Log", 'Character']) {
            await expect(page.getByRole('tab', { name: T(tab) })).toBeVisible();
        }
    });
});
