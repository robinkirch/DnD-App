import { test, expect, asUser } from './fixtures/test';
import { T } from './fixtures/i18n';

/** Tarif & Preise (Vorschau): Weg über das Kontomenü, Rechnung, Rabatt für eigene Datenbanken. */

test.describe('Tarif & Preise als DM', () => {
    asUser('dm');

    test('Baukasten rechnet, eigene Datenbank bekommt Rabatt', async ({ page }) => {
        await page.goto('/');
        await page.getByTestId('header-user-name').click();
        await expect(page.getByRole('menuitem', { name: T('Edit Profile') })).toBeVisible();
        await page.getByRole('menuitem', { name: T('Plan & prices') }).click();
        await expect(page.getByRole('heading', { name: T('Plan & prices') })).toBeVisible({ timeout: 30_000 });

        const total = page.getByTestId('plan-total');
        const press = (key: string) => page.getByRole('button', { name: T(key), exact: true }).click();
        await expect(total).toHaveText(/^5\s€$/);

        await press('Own database');
        await expect(page.getByTestId('plan-hosted')).toHaveText('0');
        await expect(page.getByText(T('Own database discount'))).toBeVisible();
        await expect(total).toHaveText(/^2\s€$/);

        // Ein Grimoire bei uns → kein Rabatt mehr
        await press('One grimoire more');
        await expect(page.getByText(T('Own database discount'))).toHaveCount(0);
        await expect(total).toHaveText(/^3\s€$/);

        await press('Many maps');
        await press('Yearly');
        await expect(total).toHaveText(/^70\s€$/);
        await press('Free plan');
        await expect(total).toHaveText(/^0\s€$/);
        await expect(page.getByRole('button', { name: T('Booking coming soon') })).toBeDisabled();
    });
});

test.describe('Tarif & Preise als Spielerin', () => {
    asUser('anna');

    test('Spieler sehen die Seite nicht', async ({ page }) => {
        await page.goto('/account/plan');
        await expect(page).toHaveURL(/\/$/);
        await expect(page.getByTestId('dashboard-title')).toBeVisible();
    });
});
