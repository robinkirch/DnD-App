import type { Page } from '@playwright/test';
import { test, expect, asUser } from './fixtures/test';
import { T } from './fixtures/i18n';
import { Api } from './fixtures/api';
import { CAMPAIGN, USERS } from './fixtures/seed-data';

/** Kampagnen anlegen, kopieren und löschen über das Dashboard. */

const card = (page: Page, name: string) =>
    page.locator('div.rounded-lg').filter({ has: page.getByText(name, { exact: true }) }).filter({ has: page.getByRole('link', { name: T('Open Campaign') }) }).first();

test.describe('Kampagnen verwalten (DM)', () => {
    asUser('dm');

    test('legt eine Kampagne mit Grimoire und Spieler über den Dialog an', async ({ page }) => {
        await page.goto('/');
        await page.getByRole('button', { name: T('Create Campaign') }).first().click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel(T('Campaign Name')).fill('E2E Neue Kampagne');
        await dialog.getByLabel(T('Description')).fill('Über den Dialog angelegt.');
        await dialog.getByRole('combobox', { name: T('Link Grimoire') }).click();
        await page.getByRole('option', { name: 'E2E Alchemiebuch' }).click();
        await dialog.getByLabel(T('Invite Players (Usernames)')).fill(USERS.anna.username);
        await dialog.getByRole('button', { name: T('Create Campaign') }).click();

        await expect(page.getByText(T('Campaign Created')).first()).toBeVisible();
        await expect(card(page, 'E2E Neue Kampagne')).toBeVisible();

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
        await original.locator('button:has(svg[class*="copy"])').click();
        await expect(page.getByText(T('Campaign Copied')).first()).toBeVisible();

        const copyName = `${CAMPAIGN.name} (Copy)`;
        const copy = card(page, copyName);
        await expect(copy).toBeVisible();

        await copy.locator('button:has(svg[class*="trash"])').click();
        await page.getByRole('button', { name: T('Confirm') }).click();
        await expect(page.getByText(copyName, { exact: true })).toHaveCount(0);
    });
});

test.describe('Kampagnen verwalten (Spieler)', () => {
    asUser('anna');

    test('Spieler sehen keinen Button zum Anlegen und keine Kopieren/Löschen-Buttons', async ({ page }) => {
        await page.goto('/');
        await expect(page.getByRole('heading', { name: T('Your Dashboard') })).toBeVisible();
        await expect(page.getByRole('button', { name: T('Create Campaign') })).toHaveCount(0);
        const own = card(page, CAMPAIGN.name);
        await expect(own.locator('button:has(svg[class*="copy"])')).toHaveCount(0);
        await expect(own.locator('button:has(svg[class*="trash"])')).toHaveCount(0);
    });

    test('Spieler dürfen per API keine Kampagne anlegen', async ({ seed }) => {
        const anna = await Api.as('anna');
        const res = await anna.raw('post', 'campaigns', { name: 'Verboten', description: 'nein', grimoireId: seed.grimoireId });
        expect(res.status()).toBe(403);
        await anna.dispose();
    });
});
