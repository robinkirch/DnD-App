import type { Page } from '@playwright/test';
import { test, expect, asUser, openCampaign } from './fixtures/test';
import { T } from './fixtures/i18n';
import { Api, writeStorageState } from './fixtures/api';
import { countMails, waitForMail } from './fixtures/mail';
import { PASSWORD, USERS } from './fixtures/seed-data';
import { TOUR_IDS } from '@tavern/shared';

/**
 * Passwort-Wiederherstellung: Registrierung mit E-Mail, Bestätigungslink, „Passwort vergessen“ per Mail,
 * Einmal-Passwort vom DM mit Pflicht-Passwortwechsel, Methode im Profil.
 * Mails kommen aus dem Postausgang des Test-Backends (MAIL_TRANSPORT=outbox).
 * Läuft vor `settings` (alphabetisch) und stellt e2e-ben am Ende wieder her.
 */

const NEW_USER = 'e2e-erik';
const NEW_EMAIL = 'e2e-erik@example.test';

async function startLogin(page: Page, username: string) {
    if (!/\/login/.test(page.url())) await page.goto('/login');
    await page.getByLabel(T('Username')).fill(username);
    await page.getByRole('button', { name: T('Continue') }).click();
}

async function login(page: Page, username: string, password: string) {
    await startLogin(page, username);
    await page.getByLabel(T('Password'), { exact: true }).fill(password);
    await page.getByRole('button', { name: T('Enter the Tavern') }).click();
}

test.describe('Registrierung und Reset per E-Mail', () => {
    test('neuer Spieler wählt E-Mail, bestätigt die Adresse und setzt das Passwort per Link zurück', async ({ page }) => {
        const since = Date.now();

        // --- Registrieren mit E-Mail-Methode
        await startLogin(page, NEW_USER);
        await expect(page.getByText(T('New Traveler'))).toBeVisible();
        await page.getByLabel(T('Password'), { exact: true }).fill('Erik-Passwort-1');
        const choice = page.getByTestId('recovery-choice');
        await expect(choice.getByText(T('No email needed. If you forget your password, the DM of one of your campaigns can create a one-time password for you.'))).toBeVisible();
        await choice.getByLabel(T('Via email')).check();
        await choice.locator('input[type="email"]').fill(NEW_EMAIL);
        await page.getByRole('button', { name: T('Join the Journey') }).click();
        await expect(page.getByTestId('dashboard-title')).toBeVisible();
        await expect(page.getByTestId('pending-email-banner')).toContainText(NEW_EMAIL);
        // Einführungstour für den neuen Account überspringen (würde Klicks abfangen)
        const erik = await Api.login(NEW_USER, 'Erik-Passwort-1');
        await erik.patch('me/onboarding', { completedTours: [...TOUR_IDS] });
        await erik.dispose();
        await page.reload();

        // --- Bestätigungslink aus der Mail
        const verify = await waitForMail({ to: NEW_EMAIL, purpose: 'verify_email', since });
        expect(verify.link).toContain('/verify-email?token=');
        await page.goto(verify.link.replace(/^https?:\/\/[^/]+/, ''));
        await expect(page.getByTestId('email-verified')).toContainText(NEW_EMAIL);
        await page.getByRole('link', { name: T('Back to the tavern') }).click();
        await expect(page.getByTestId('dashboard-title')).toBeVisible();
        await expect(page.getByTestId('pending-email-banner')).toHaveCount(0);

        // Derselbe Link funktioniert kein zweites Mal
        await page.goto(verify.link.replace(/^https?:\/\/[^/]+/, ''));
        await expect(page.getByText(T('This link is invalid or has expired. You can request a new one in your profile.'))).toBeVisible();

        // --- Passwort vergessen
        await page.goto('/');
        await page.getByRole('button', { name: T('Logout') }).click();
        await expect(page).toHaveURL(/\/login/);
        await startLogin(page, NEW_USER);
        await page.getByRole('link', { name: T('Forgot your password?') }).click();
        await expect(page).toHaveURL(/\/forgot-password\?username=e2e-erik/);
        await expect(page.getByLabel(T('Username or email'))).toHaveValue(NEW_USER);
        const resetSince = Date.now();
        await page.getByRole('button', { name: T('Send reset link') }).click();
        await expect(page.getByTestId('reset-requested')).toBeVisible();

        const reset = await waitForMail({ to: NEW_EMAIL, purpose: 'reset_password', since: resetSince });
        await page.goto(reset.link.replace(/^https?:\/\/[^/]+/, ''));
        await page.getByLabel(T('New Password'), { exact: true }).fill('Erik-Neu-2');
        await page.getByLabel(T('Confirm New Password')).fill('Erik-Neu-2');
        await page.getByRole('button', { name: T('Save password') }).click();
        await page.getByTestId('reset-done').click();
        await expect(page).toHaveURL(/\/login/);

        // Altes Passwort gilt nicht mehr, neues schon
        await login(page, NEW_USER, 'Erik-Passwort-1');
        await expect(page.getByText(T('Failed to log in or create account. Please try a different username or check your credentials.'))).toBeVisible();
        await page.getByLabel(T('Password'), { exact: true }).fill('Erik-Neu-2');
        await page.getByRole('button', { name: T('Enter the Tavern') }).click();
        await expect(page.getByTestId('dashboard-title')).toBeVisible();
    });

    test('Passwort vergessen für unbekannte Accounts und DM-Methode: gleiche Antwort, keine Mail', async ({ page }) => {
        const since = Date.now();
        await page.goto('/forgot-password');
        await page.getByLabel(T('Username or email')).fill(USERS.anna.username);
        await page.getByRole('button', { name: T('Send reset link') }).click();
        await expect(page.getByTestId('reset-requested')).toBeVisible();
        await expect(page.getByText(T('Ask the DM of one of your campaigns. In the campaign settings they can create a one-time password for you. Sign in with it and choose a new password.'))).toBeVisible();
        await page.waitForTimeout(500);
        expect(countMails(`${USERS.anna.username}@example.test`, since)).toBe(0);
    });
});

test.describe('Einmal-Passwort vom DM', () => {
    asUser('dm');

    test('DM erstellt ein Einmal-Passwort, der Spieler muss danach ein eigenes wählen', async ({ page, browser, seed }) => {
        await openCampaign(page, seed.campaignId);
        await page.getByRole('button', { name: T('Edit Campaign') }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByRole('tab', { name: T('Grimoire & Players') }).click();

        const panel = dialog.getByTestId('player-password-reset');
        const ben = panel.locator(`[data-testid="recovery-player"][data-username="${USERS.ben.username}"]`);
        await ben.getByRole('button', { name: T('Create one-time password') }).click();
        await page.getByRole('button', { name: T('Confirm') }).click();
        const value = page.getByTestId('temporary-password-value');
        await expect(value).toHaveText(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
        const temporary = (await value.textContent())!.trim();
        await page.getByTestId('temporary-password').getByRole('button', { name: T('Close') }).last().click();
        await expect(ben).toContainText(T('One-time password active until {{time}}').split('{{')[0].trim());

        // --- Spieler meldet sich in einem frischen Browser mit dem Einmal-Passwort an
        // Ohne gespeicherten Login (die Test-Optionen würden sonst den DM-Login übernehmen)
        const context = await browser.newContext({ locale: 'de-DE', storageState: { cookies: [], origins: [] } });
        const player = await context.newPage();
        await player.goto('/login');
        await login(player, USERS.ben.username, temporary);
        const forced = player.getByTestId('forced-password-change');
        await expect(forced).toBeVisible();
        await forced.getByLabel(T('New Password'), { exact: true }).fill('Ben-Neu-123');
        await forced.getByLabel(T('Confirm New Password')).fill('Ben-Neu-123');
        await forced.getByRole('button', { name: T('Save password') }).click();
        await expect(player.getByTestId('dashboard-title')).toBeVisible();

        // Einmal-Passwort ist verbraucht
        const anon = await Api.anonymous();
        const again = await anon.raw('post', 'auth/login', { username: USERS.ben.username, password: temporary });
        expect(again.status()).toBe(401);
        await anon.dispose();
        await context.close();

        // --- Zurücksetzen: Standardpasswort und frischer gespeicherter Login für spätere Specs
        const benApi = await Api.login(USERS.ben.username, 'Ben-Neu-123');
        await benApi.patch('me', { currentPassword: 'Ben-Neu-123', newPassword: PASSWORD });
        await benApi.dispose();
        await writeStorageState('ben');
    });

    test('Spieler mit E-Mail-Methode und DMs bekommen kein Einmal-Passwort (API)', async ({ seed }) => {
        const dm = await Api.as('dm');
        const list = await dm.get<any[]>(`campaigns/${seed.campaignId}/account-recovery`);
        expect(list.every(p => p.canReset === (p.method === 'dm'))).toBe(true);
        const anna = await Api.as('anna');
        const res = await anna.raw('post', `campaigns/${seed.campaignId}/players/${USERS.ben.username}/temporary-password`);
        expect(res.status()).toBe(403);
        await anna.dispose();
        await dm.dispose();
    });
});

test.describe('Methode im Profil', () => {
    asUser('anna');

    test('auf E-Mail wechseln (wartet auf Bestätigung) und zurück auf den DM', async ({ page }) => {
        const email = `${USERS.anna.username}@example.test`;
        const since = Date.now();
        await page.goto('/');
        await page.locator('header').getByText(USERS.anna.username, { exact: true }).click();
        const settings = page.getByRole('dialog').getByTestId('recovery-settings');
        await settings.getByLabel(T('Via email')).check();
        await settings.locator('input[type="email"]').fill(email);
        await settings.getByLabel(T('Current Password')).fill(PASSWORD);
        await settings.getByRole('button', { name: T('Save password recovery') }).click();
        await expect(settings).toContainText(email);
        await waitForMail({ to: email, purpose: 'verify_email', since });

        await settings.getByLabel(T('Via my DM')).check();
        await settings.getByLabel(T('Current Password')).fill(PASSWORD);
        await settings.getByRole('button', { name: T('Save password recovery') }).click();
        await expect(page.getByText(T('Password recovery saved')).first()).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('pending-email-banner')).toHaveCount(0);
    });
});
