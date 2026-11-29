import type { Page } from '@playwright/test';
import { test, expect, asUser, openCampaign } from './fixtures/test';
import { T } from './fixtures/i18n';
import { Api } from './fixtures/api';
import { CATEGORIES, RARITIES, RECIPES } from './fixtures/seed-data';

const card = (page: Page, recipeId: string) => page.locator(`[id="${recipeId}"]`);

test.describe('Rezepte in der Kampagne', () => {
    test.describe('als DM', () => {
        asUser('dm');

        test('sieht alle Rezepte inklusive geheimer Beschreibung', async ({ page, seed }) => {
            await openCampaign(page, seed.campaignId);
            await expect(card(page, RECIPES.explosion.id)).toBeVisible();
            const steinhaut = card(page, RECIPES.steinhaut.id);
            await expect(steinhaut.getByText(T('Secret description (DM only)'))).toBeVisible();
            await expect(steinhaut.getByText(RECIPES.steinhaut.secretDescription!)).toBeVisible();
        });
    });

    test.describe('als Spieler mit eingeschränkten Rechten (e2e-ben)', () => {
        asUser('ben');

        test('sieht Schriftrollen nicht und Tränke nur teilweise', async ({ page, seed }) => {
            await openCampaign(page, seed.campaignId);
            await expect(card(page, RECIPES.quellwasser.id)).toBeVisible();
            await expect(card(page, RECIPES.explosion.id)).toHaveCount(0);

            const steinhaut = card(page, RECIPES.steinhaut.id);
            await expect(steinhaut.getByText(T('Your knowledge of this recipe is incomplete.'))).toBeVisible();
            await expect(steinhaut.getByText(RECIPES.steinhaut.description)).toHaveCount(0);
            await expect(steinhaut.getByText(T('Ingredients'))).toHaveCount(0);
            await expect(page.getByText(T('Secret description (DM only)'))).toHaveCount(0);
        });

        test('bekommt die gefilterten Daten auch direkt von der API', async ({ seed }) => {
            const ben = await Api.as('ben');
            const grimoire = await ben.get(`campaigns/${seed.campaignId}/grimoire`);
            const steinhaut = grimoire.recipes.find((r: any) => r.id === RECIPES.steinhaut.id);
            expect(steinhaut).toMatchObject({ permissionLevel: 'partial', description: '', components: [], secretDescription: null });
            await ben.dispose();
        });
    });

    test.describe('als Spielerin mit vollen Rechten (e2e-anna)', () => {
        asUser('anna');

        test('sieht Beschreibung und Zutaten, aber keine geheime Beschreibung', async ({ page, seed }) => {
            await openCampaign(page, seed.campaignId);
            const steinhaut = card(page, RECIPES.steinhaut.id);
            await expect(steinhaut.getByText(RECIPES.steinhaut.description)).toBeVisible();
            await steinhaut.getByText(T('Ingredients')).click();
            await expect(steinhaut.getByText(RECIPES.diamantstaub.name)).toBeVisible();
            await expect(page.getByText(T('Secret description (DM only)'))).toHaveCount(0);
        });

        test('Suche filtert nach Name und Alias', async ({ page, seed }) => {
            await openCampaign(page, seed.campaignId);
            const search = page.getByPlaceholder(T('Search recipes or ingredients...'));
            await search.fill('Feuerresistenz');
            await expect(card(page, RECIPES.feuerresistenz.id)).toBeVisible();
            await expect(card(page, RECIPES.omelett.id)).toHaveCount(0);

            await search.fill('Bombe'); // Alias der Schriftrolle der Explosion
            await expect(card(page, RECIPES.explosion.id)).toBeVisible();
        });

        test('Rezept-Modal bietet keine Lupe und keinen Bildklick (kein zweites, gleiches Fenster)', async ({ page, seed }) => {
            await openCampaign(page, seed.campaignId);
            await card(page, RECIPES.steinhaut.id).getByRole('button', { name: RECIPES.steinhaut.name }).click();
            const dialog = page.getByRole('dialog');
            await expect(dialog.getByText(RECIPES.steinhaut.name).first()).toBeVisible();
            await expect(dialog.getByRole('button', { name: RECIPES.steinhaut.name })).toHaveCount(0);
            await dialog.locator('img').first().click();
            await expect(page.getByRole('dialog')).toHaveCount(1);
        });

        test('Rezeptbilder werden als signierte URL geladen', async ({ page, seed }) => {
            await openCampaign(page, seed.campaignId);
            const img = card(page, RECIPES.quellwasser.id).locator('img').first();
            await expect(img).toBeVisible();
            const src = await img.getAttribute('src');
            expect(src).toMatch(/\/api\/images\/f\/grimoires\/.+\/recipes\/.+\.webp\?exp=\d+&sig=/);
            // Bilder werden lazy geladen (Firefox/WebKit später als Chromium) → warten, bis es wirklich da ist
            await img.scrollIntoViewIfNeeded();
            await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);

            // Beide Varianten (groß und Vorschau) kommen als WebP-Datei, ohne Token, mit Cache-Header
            for (const url of [src!, `${src}&size=thumb`]) {
                const res = await page.request.get(url);
                expect(res.status(), url).toBe(200);
                expect(res.headers()['content-type']).toBe('image/webp');
                expect(res.headers()['cache-control']).toContain('immutable');
            }
        });
    });
});

test.describe('Grimoire-Verwaltung (DM)', () => {
    asUser('dm');

    async function openGrimoireTab(page: Page) {
        await page.goto('/');
        await page.getByRole('tab', { name: T('Grimoires') }).click();
        await expect(page.getByRole('button', { name: T('Create New Recipe') }).first()).toBeVisible({ timeout: 20_000 });
    }

    async function fillRecipeForm(page: Page, name: string, quantity: string, aliases?: string) {
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel(T('Recipe/Component Name')).fill(name);
        if (aliases) await dialog.getByLabel(T('Aliases (For searching)')).fill(aliases);
        await dialog.getByLabel(T('Description (Player-facing)')).fill('Ein Testrezept aus dem E2E-Lauf.');
        await dialog.getByRole('checkbox', { name: CATEGORIES.trank.name }).click();
        await dialog.getByRole('combobox', { name: T('Rarity') }).click();
        await page.getByRole('option', { name: RARITIES.selten.name }).click();
        await dialog.getByRole('button', { name: T('Add Ingredient') }).click();
        await dialog.getByPlaceholder(T('1 cup')).fill(quantity);
        await dialog.getByRole('combobox', { name: T('Ingredient') }).click();
        await page.getByRole('option', { name: RECIPES.quellwasser.name, exact: true }).click();
        await dialog.getByRole('button', { name: T('Save Recipe') }).click();
    }

    test('legt ein Rezept ohne Aliase über das Formular an (Aliase sind optional)', async ({ page }) => {
        await openGrimoireTab(page);
        await page.getByRole('button', { name: T('Create New Recipe') }).first().click();
        await fillRecipeForm(page, 'E2E Heiltrank', '2');
        await expect(page.getByText('E2E Heiltrank').first()).toBeVisible();
    });

    test('legt ein Rezept mit Aliasen und Zutat über das Formular an', async ({ page }) => {
        await openGrimoireTab(page);
        await page.getByRole('button', { name: T('Create New Recipe') }).first().click();
        await fillRecipeForm(page, 'E2E Manatrank', '2', 'Mana, Blau');
        await expect(page.getByText('E2E Manatrank').first()).toBeVisible();
    });

    test('speichert ein Rezept mit Bruch-Menge wie in den echten Daten („1/2“)', async ({ page }) => {
        await openGrimoireTab(page);
        await page.getByRole('button', { name: T('Create New Recipe') }).first().click();
        await fillRecipeForm(page, 'E2E Halber Trank', '1/2', 'Test'); // Aliase ausgefüllt, um nur die Menge zu prüfen
        await expect(page.getByText('E2E Halber Trank').first()).toBeVisible();
        await expect(page.getByText(T('Failed to save recipe.'))).toHaveCount(0);
    });

    test('API: Rezept mit Menge „1/4“ speichern (Format der Live-Daten)', async ({ seed }) => {
        const dm = await Api.as('dm');
        const res = await dm.raw('put', `grimoires/${seed.grimoireId}/recipes/e2e-bruch`, {
            name: 'E2E Bruchrezept', description: 'Menge als Bruch', rarityId: RARITIES.gewoehnlich.id,
            categoryIds: [CATEGORIES.trank.id], components: [{ recipeId: RECIPES.quellwasser.id, quantity: '1/4' }],
        });
        expect(res.status(), `Antwort: ${await res.text()}`).toBeLessThan(300);
        await dm.dispose();
    });

    test('Spieler dürfen keine Rezepte anlegen (403)', async ({ seed }) => {
        const anna = await Api.as('anna');
        const res = await anna.raw('post', `grimoires/${seed.grimoireId}/recipes`, { name: 'Verboten', description: 'darf nicht gehen' });
        expect(res.status()).toBe(403);
        await anna.dispose();
    });
});
