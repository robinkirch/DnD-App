import type { Page } from '@playwright/test';
import { test, expect, asUser } from './fixtures/test';
import { T } from './fixtures/i18n';
import { Api } from './fixtures/api';
import { RECIPES } from './fixtures/seed-data';

/**
 * Grimoire-Verwaltung im Dashboard (DM): Grimoire anlegen, umbenennen, Kategorien, Seltenheiten,
 * Rezepte bearbeiten/löschen. Keine Traces/Screenshots: der Verwaltungsdialog zeigt den Connection-String.
 */
test.use({ trace: 'off', screenshot: 'off' });

const GRIMOIRE = 'E2E Alchemiebuch';

async function openGrimoireTab(page: Page) {
    await page.goto('/');
    await page.getByRole('tab', { name: T('Grimoires') }).click();
    await expect(page.getByText(GRIMOIRE).first()).toBeVisible({ timeout: 20_000 });
}

const grimoireCard = (page: Page) =>
    page.getByTestId('grimoire-book').filter({ has: page.getByRole('heading', { name: GRIMOIRE, exact: true }) });

async function openManage(page: Page) {
    await openGrimoireTab(page);
    await grimoireCard(page).getByTestId('manage-grimoire').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(T('Categories'), { exact: true })).toBeVisible({ timeout: 20_000 });
    return dialog;
}

test.describe('Grimoire-Verwaltung', () => {
    asUser('dm');

    test('Kategorie anlegen und löschen', async ({ page, seed }) => {
        const dialog = await openManage(page);
        await dialog.locator('#new-category').fill('E2E Kräuter');
        await dialog.getByRole('button', { name: T('Add'), exact: true }).first().click();
        const row = dialog.getByRole('row').filter({ hasText: 'E2E Kräuter' });
        await expect(row).toBeVisible();

        await row.getByRole('button').click();
        await page.getByRole('button', { name: T('Confirm') }).click();
        await expect(dialog.getByRole('row').filter({ hasText: 'E2E Kräuter' })).toHaveCount(0);

        const dm = await Api.as('dm');
        // Die Zeile verschwindet sofort, der DELETE kann noch unterwegs sein
        await expect.poll(async () => (await dm.get(`grimoires/${seed.grimoireId}`)).categories.some((c: any) => c.name === 'E2E Kräuter')).toBe(false);
        await dm.dispose();
    });

    test('Seltenheit anlegen und löschen', async ({ page }) => {
        const dialog = await openManage(page);
        await dialog.locator('#new-rarity-name').fill('E2E Uralt');
        await dialog.getByRole('button', { name: T('Add'), exact: true }).last().click();
        const row = dialog.getByRole('row').filter({ hasText: 'E2E Uralt' });
        await expect(row).toBeVisible();

        await row.getByRole('button').click();
        await page.getByRole('button', { name: T('Confirm') }).click();
        await expect(dialog.getByRole('row').filter({ hasText: 'E2E Uralt' })).toHaveCount(0);
    });

    test('„Alle löschen“ fragt nach und lässt sich abbrechen', async ({ page, seed }) => {
        const dialog = await openManage(page);
        await dialog.getByRole('button', { name: T('Delete All') }).first().click();
        await expect(page.getByText(T('Are you sure you want to delete all categories?'))).toBeVisible();
        await page.getByRole('button', { name: T('Cancel') }).click();

        const dm = await Api.as('dm');
        expect((await dm.get(`grimoires/${seed.grimoireId}`)).categories.length).toBeGreaterThan(5);
        await dm.dispose();
    });

    test('Grimoire umbenennen und zurück', async ({ page, seed }) => {
        const dialog = await openManage(page);
        await dialog.locator('#grimoire-name').fill('E2E Alchemiebuch (neu)');
        await dialog.getByRole('button', { name: T('Save Changes') }).click();
        await expect(page.getByText(T('Grimoire Updated')).first()).toBeVisible();

        const dm = await Api.as('dm');
        expect((await dm.get(`grimoires/${seed.grimoireId}`)).name).toBe('E2E Alchemiebuch (neu)');
        await dm.put(`grimoires/${seed.grimoireId}`, { name: GRIMOIRE });
        await dm.dispose();
    });

    test('Einband: Farbe, Symbol und Text werden gespeichert', async ({ page, seed }) => {
        const dialog = await openManage(page);
        await dialog.locator('#grimoire-description').fill('Rezepte aus dem E2E-Lauf.');
        const colors = dialog.locator('input[type="radio"][name$="-color"]');
        const symbols = dialog.locator('input[type="radio"][name$="-symbol"]');
        await colors.last().check({ force: true });
        await symbols.last().check({ force: true });
        const preview = dialog.getByTestId('cover-preview');
        const color = await preview.getAttribute('data-color');
        const symbol = await preview.getAttribute('data-symbol');
        await dialog.getByRole('button', { name: T('Save Changes') }).click();
        await expect(page.getByText(T('Grimoire Updated')).first()).toBeVisible();

        const dm = await Api.as('dm');
        expect(await dm.get(`grimoires/${seed.grimoireId}`)).toMatchObject({ color, symbol, description: 'Rezepte aus dem E2E-Lauf.' });
        await dm.dispose();
    });

    test('Rezept bearbeiten', async ({ page, seed }) => {
        await openGrimoireTab(page);
        const card = grimoireCard(page).locator(`[id="${RECIPES.pfeil.id}"]`);
        await card.locator('button:has(svg[class*="pencil"])').click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel(T('Description (Player-facing)')).fill('Ein Pfeil, im E2E-Test gesegnet.');
        await dialog.getByRole('button', { name: T('Save Recipe') }).click();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        // Einzelansicht zeigt die neue Beschreibung
        await card.getByRole('button').first().click();
        await expect(page.getByRole('dialog').getByText('Ein Pfeil, im E2E-Test gesegnet.')).toBeVisible();

        const dm = await Api.as('dm');
        const recipe = (await dm.get(`grimoires/${seed.grimoireId}`)).recipes.find((r: any) => r.id === RECIPES.pfeil.id);
        expect(recipe.description).toBe('Ein Pfeil, im E2E-Test gesegnet.');
        await dm.dispose();
    });

    test('Rezept löschen', async ({ page, seed }) => {
        await openGrimoireTab(page);
        const card = grimoireCard(page).locator(`[id="${RECIPES.pfeil.id}"]`);
        await card.locator('button:has(svg[class*="trash"])').click();
        await page.getByRole('button', { name: T('Confirm') }).click();
        // Solange der Bestätigungsdialog offen ist, ist der Seiteninhalt aria-hidden → erst das Schließen abwarten
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(grimoireCard(page).locator(`[id="${RECIPES.pfeil.id}"]`)).toHaveCount(0);

        const dm = await Api.as('dm');
        expect((await dm.get(`grimoires/${seed.grimoireId}`)).recipes.some((r: any) => r.id === RECIPES.pfeil.id)).toBe(false);
        await dm.dispose();
    });

    test('Grimoire mit nicht erlaubtem Host: Fehlermeldung statt Absturz', async ({ page }) => {
        await openGrimoireTab(page);
        await page.getByRole('button', { name: T('Add Grimoire') }).first().click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel(T('Grimoire Name')).fill('E2E Falscher Host');
        await dialog.getByLabel(T('Data Source ID')).fill('Server=evil.example.com;Port=3306;User Id=x;Password=x;Database=x');
        await dialog.getByRole('button', { name: T('Create Grimoire') }).click();

        // Meldung des Backends im Dialog, Dialog bleibt offen
        await expect(dialog.getByTestId('grimoire-form-error')).toBeVisible({ timeout: 30_000 });
        await expect(dialog).toBeVisible();
        await dialog.getByRole('button', { name: T('Cancel') }).click();
        await expect(page.getByText('E2E Falscher Host', { exact: true })).toHaveCount(0);
    });

    test('Item-Paket importieren: Vorschau, vorhandene Seltenheit, erneuter Import überspringt', async ({ page, seed }) => {
        const dm = await Api.as('dm');
        try {
            await openGrimoireTab(page);
            await grimoireCard(page).getByTestId('import-items-button').click();
            const dialog = page.getByTestId('import-items-dialog');
            await dialog.locator('[data-testid="item-package"][data-package-key="ruestungen-dnd5e"]').click();

            // Vorschau: Anzahl, Kategorien, Liste; „Gewöhnlich“ gibt es im Grimoire schon → vorausgewählt
            await expect(dialog.getByTestId('import-item-count')).toHaveText(T('{{count}} items').replace('{{count}}', '260'));
            await expect(dialog.getByTestId('import-category-map')).toContainText('Schwere Rüstungen (84)');
            await expect(dialog.getByTestId('import-item-list')).toContainText('Plattenpanzer');
            await expect(dialog.getByTestId('import-rarity-gewoehnlich').getByRole('combobox')).toHaveText('Gewöhnlich');

            // Nur die 13 nicht magischen behalten: Filter „Magische Rüstungen“ → angezeigte abwählen, Filter zurück
            await dialog.getByTestId('import-filter-category').click();
            await page.getByRole('option', { name: 'Magische Rüstungen', exact: true }).click();
            await expect(dialog.getByTestId('import-item-row')).toHaveCount(247);
            await dialog.getByTestId('import-deselect-shown').click();
            await dialog.getByTestId('import-filter-category').click();
            await page.getByRole('option', { name: T('All categories'), exact: true }).click();
            await expect(dialog.getByTestId('import-item-row')).toHaveCount(260);

            // Suche nach Alias findet die Variante, Grundform steht in der Tabelle
            await dialog.getByTestId('import-search').fill('chain mail +1');
            await expect(dialog.locator('[data-testid="import-item-row"][data-item-key="chain_mail_1"]')).toContainText('Kettenpanzer');
            await dialog.getByTestId('import-search').fill('');

            // Ein Item abwählen → wird nicht importiert
            await expect(dialog.getByTestId('import-selected-count')).toContainText(T('{{selected}} of {{count}} selected').replace('{{selected}}', '13').replace('{{count}}', '260'));
            const ringMail = dialog.locator('[data-testid="import-item-row"][data-item-key="ring_mail"]');
            await ringMail.getByRole('checkbox').click();
            await expect(ringMail).toHaveAttribute('data-selected', 'false');
            await expect(dialog.getByTestId('import-selected-count')).toContainText(T('{{selected}} of {{count}} selected').replace('{{selected}}', '12').replace('{{count}}', '260'));

            await dialog.getByTestId('import-submit').click();
            await expect(dialog.getByTestId('import-result')).toBeVisible({ timeout: 20_000 });
            const grimoire = await dm.get(`grimoires/${seed.grimoireId}`);
            const plate = grimoire.recipes.find((r: any) => r.id === 'ruestungen-dnd5e--plate_armor');
            expect(plate?.rarityId).toBe('rarity-gewoehnlich');
            expect(grimoire.recipes.some((r: any) => r.id === 'ruestungen-dnd5e--ring_mail')).toBe(false);
            const data = await dm.get(`grimoires/${seed.grimoireId}/template-data?templateId=builtin-dnd5e`);
            expect(data['ruestungen-dnd5e--shield'].modifiers[0]).toMatchObject({ target: 'rk_bonus', value: '2' });

            await dialog.getByRole('button', { name: T('Close') }).first().click();
            await grimoireCard(page).getByTestId('import-items-button').click();
            await dialog.locator('[data-testid="item-package"][data-package-key="ruestungen-dnd5e"]').click();
            // Erneut öffnen: 12 schon vorhanden (gesperrt), alle übrigen (das abgewählte + 247 magische) sind angehakt
            await expect(dialog.getByTestId('import-present')).toContainText('12');
            await expect(dialog.getByTestId('import-selected-count')).toContainText(T('{{selected}} of {{count}} selected').replace('{{selected}}', '248').replace('{{count}}', '260'));
            await expect(dialog.locator('[data-testid="import-item-row"][data-item-key="plate_armor"]').getByRole('checkbox')).toBeDisabled();
        } finally {
            // Aufräumen, damit spätere Specs (Rezepte, Filter) den Seed-Stand sehen
            const grimoire = await dm.get(`grimoires/${seed.grimoireId}`);
            for (const r of grimoire.recipes.filter((r: any) => String(r.id).startsWith('ruestungen-dnd5e--'))) {
                await dm.delete(`grimoires/${seed.grimoireId}/recipes/${r.id}`);
            }
            for (const c of grimoire.categories.filter((c: any) => ['Rüstungen', 'Leichte Rüstungen', 'Mittelschwere Rüstungen', 'Schwere Rüstungen', 'Schilde', 'Magische Rüstungen'].includes(c.name))) {
                await dm.delete(`grimoires/${seed.grimoireId}/categories/${c.id}`);
            }
            await dm.dispose();
        }
    });

    test('Spieler sehen keine Grimoire-Verwaltung und dürfen keine Grimoires anlegen', async () => {
        const anna = await Api.as('anna');
        const res = await anna.raw('post', 'grimoires', { name: 'Verboten', connectionString: 'Server=x;Database=y' });
        expect(res.status()).toBe(403);
        await anna.dispose();
    });
});
