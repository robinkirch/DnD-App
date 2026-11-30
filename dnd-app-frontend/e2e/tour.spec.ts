import type { Page } from '@playwright/test';
import { TOUR_IDS } from '@tavern/shared';
import { test, expect, asUser, openCampaign } from './fixtures/test';
import { T } from './fixtures/i18n';
import { Api } from './fixtures/api';

/**
 * Einführungs-Touren (driver.js) und „Was ist neu?“ (Changelog aus public/changelog/*.md).
 * Läuft nach den übrigen Specs (alphabetisch) und markiert am Ende alle Touren wieder als gesehen.
 */

const onboarding = async (patch?: Record<string, unknown>) => {
    const api = await Api.as('anna');
    const result = patch ? await api.patch<any>('me/onboarding', patch) : await api.get<any>('me/onboarding');
    await api.dispose();
    return result as { completedTours: string[]; lastSeenChangelog: string | null };
};

const popover = (page: Page) => page.locator('.driver-popover');
const title = (page: Page) => popover(page).locator('.driver-popover-title');
const progress = (current: number, total: number) => T('{{current}} of {{total}}').replace('{{current}}', String(current)).replace('{{total}}', String(total));

/**
 * driver.js baut das Popover bei jedem Schritt neu auf – „nicht sichtbar“ ist daher kein Beleg für das Ende.
 * Ende der Tour = `driver-active` am body ist weg.
 */
async function expectTourClosed(page: Page) {
    await expect(page.locator('body')).not.toHaveClass(/driver-active/);
}

async function closeTour(page: Page) {
    await popover(page).locator('.driver-popover-close-btn').click();
    await expectTourClosed(page);
}

/** Klickt sich anhand des Fortschritts („1 von 5“) bis zum Ende durch. */
async function finishTour(page: Page) {
    const text = (await popover(page).locator('.driver-popover-progress-text').textContent()) ?? '';
    const total = Number(text.match(/(\d+)\D+(\d+)/)?.[2] ?? 1);
    for (let step = 1; step < total; step++) {
        await expect(popover(page).locator('.driver-popover-progress-text')).toHaveText(progress(step, total));
        await popover(page).getByRole('button', { name: T('Next'), exact: true }).click();
    }
    await expect(popover(page).locator('.driver-popover-progress-text')).toHaveText(progress(total, total));
    await popover(page).getByRole('button', { name: T('Done'), exact: true }).click();
    await expectTourClosed(page);
}

test.describe('Einführungs-Touren', () => {
    asUser('anna');

    test.beforeEach(async () => { await onboarding({ resetTours: true }); });
    test.afterAll(async () => { await onboarding({ completedTours: [...TOUR_IDS] }); });

    test('Startseite: Tour startet beim ersten Besuch, gilt danach als gesehen, „?“ startet sie erneut', async ({ page }) => {
        await page.goto('/');
        await expect(title(page)).toHaveText(T('Help & tour'), { timeout: 15_000 });
        await finishTour(page);
        await expect.poll(async () => (await onboarding()).completedTours).toContain('dashboard');

        // Kein erneuter Auto-Start
        await page.reload();
        await expect(page.getByRole('button', { name: T('Start tour') })).toBeEnabled();
        await page.waitForTimeout(1500);
        await expectTourClosed(page);

        // „?“ startet die Tour der Seite erneut
        await page.getByRole('button', { name: T('Start tour') }).click();
        await expect(title(page)).toHaveText(T('Help & tour'));
        await closeTour(page);
    });

    test('Kampagne und Inventar: eigene Touren, Spieler sehen keine DM-Schritte', async ({ page, seed }) => {
        await onboarding({ completedTours: ['dashboard'] });
        await openCampaign(page, seed.campaignId);
        await expect(title(page)).toHaveText(T('Your campaign'), { timeout: 15_000 });
        await popover(page).getByRole('button', { name: T('Next'), exact: true }).click();
        // Anna ist Spielerin: nach dem Titel folgt der Tracker, nicht die Kampagnen-Einstellungen
        await expect(title(page)).toHaveText(T('Campaign tracker'));
        await closeTour(page);
        await expect.poll(async () => (await onboarding()).completedTours).toContain('campaign');

        // Charakter-Reiter öffnet zuerst den Bogen (eigene Tour), danach das Inventar
        await page.getByTestId('tab-character').click();
        await expect(title(page)).toHaveText(T('Sheet, inventory, workbench'), { timeout: 15_000 });
        await closeTour(page);
        await page.getByTestId('subtab-inventory').click();
        await expect(title(page)).toHaveText(T('Inventories'), { timeout: 15_000 });
        await closeTour(page);
        await expect.poll(async () => (await onboarding()).completedTours).toContain('inventory');
    });
});

test.describe('Was ist neu? (Changelog)', () => {
    asUser('anna');

    test('Punkt bei Neuigkeiten, neue Einträge markiert, nach dem Öffnen gelesen', async ({ page }) => {
        await onboarding({ completedTours: [...TOUR_IDS], lastSeenChangelog: '0.0.1' });
        await page.goto('/');
        const button = page.getByRole('button', { name: T("What's new") });
        await expect(button.getByTestId('changelog-unread')).toBeVisible();

        await button.click();
        const dialog = page.getByRole('dialog');
        const entries = dialog.getByTestId('changelog-entry');
        await expect(entries.first()).toBeVisible();
        const latest = await entries.first().getAttribute('data-version');
        await expect(entries.first().getByTestId('changelog-new')).toBeVisible();
        await expect.poll(async () => (await onboarding()).lastSeenChangelog).toBe(latest);

        await page.keyboard.press('Escape');
        await expect(button.getByTestId('changelog-unread')).toHaveCount(0);
    });
});
