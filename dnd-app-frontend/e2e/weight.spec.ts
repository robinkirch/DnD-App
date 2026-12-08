import { test, expect, asUser, openCampaign, openCharacterSection, selectSubject } from './fixtures/test';
import { T } from './fixtures/i18n';
import { Api, joinCampaign, storageStateFor } from './fixtures/api';
import { RECIPES, USERS } from './fixtures/seed-data';

/**
 * Gewichtsmodus: Die Spielvorlage D&D 5e begrenzt Inventare über das Gewicht. Eigene Kampagne (wird am Ende gelöscht),
 * damit die übrigen Specs die Seed-Kampagne mit Plätzen behalten. Läuft als letzte Spec (alphabetisch).
 */
test.describe('Tragegewicht (Spielvorlage D&D 5e)', () => {
    asUser('dm');

    test('DM setzt das Tragegewicht, die Spielerin sieht Gewicht statt Plätzen und überladene Items', async ({ page, seed, browser }) => {
        const dm = await Api.as('dm');
        const created = await dm.post<{ id: string }>('campaigns', {
            name: 'E2E Gewichtskampagne', description: 'Gewichtsmodus', grimoireId: seed.grimoireId,
            image: null, templateId: 'builtin-dnd5e',
        });
        await joinCampaign(dm, created.id, 'anna');
        // Steinhaut wiegt in D&D 25 kg (Systemwert), Pergament 1 kg
        await dm.put(`grimoires/${seed.grimoireId}/recipes/${RECIPES.steinhaut.id}/template-data/builtin-dnd5e`, { data: { fields: { gewicht: 25 } } });
        await dm.put(`grimoires/${seed.grimoireId}/recipes/${RECIPES.pergament.id}/template-data/builtin-dnd5e`, { data: { fields: { gewicht: 1 } } });
        for (const [recipe, slotNumber] of [[RECIPES.pergament, 0], [RECIPES.steinhaut, 1], [RECIPES.tasche, 2]] as const) {
            await dm.post(`campaigns/${created.id}/inventory/items`, { name: recipe.name, recipeId: recipe.id, quantity: 1, owner: USERS.anna.username, slotNumber });
        }

        try {
            // Einstellungen: Inventar-Reiter zeigt Tragegewicht statt Plätzen
            await openCampaign(page, created.id);
            await page.getByRole('button', { name: T('Edit Campaign') }).click();
            await page.getByRole('tab', { name: T('Inventory Settings') }).click();
            await expect(page.getByTestId('weight-settings')).toBeVisible();
            await expect(page.getByText(T('Default Player Inventory Slots'))).toHaveCount(0);
            await page.getByTestId('weight-default').fill('20');
            // Reiter „Spielvorlage“ gibt es in den Einstellungen
            await page.getByTestId('settings-tab-template').click();
            await expect(page.getByTestId('template-settings')).toBeVisible();
            await page.getByRole('button', { name: T('Save Changes') }).click();
            await expect.poll(async () => (await dm.get(`campaigns/${created.id}`)).inventorySettings.weightDefault).toBe(20);

            // Spielerin: 26 / 20 kg, Steinhaut ist zu schwer, bleibt aber am Platz
            const ctx = await browser.newContext({ storageState: storageStateFor('anna') });
            const anna = await ctx.newPage();
            await openCampaign(anna, created.id);
            await openCharacterSection(anna, 'inventory');
            await expect(anna.getByTestId('inventory-weight')).toHaveText(/26 \/ 20 kg/, { timeout: 20_000 });
            await expect(anna.locator(`[data-testid="inventory-item"][data-item-name="${RECIPES.steinhaut.name}"]`)).toBeVisible();
            await expect(anna.locator('[data-overweight="true"]')).toHaveCount(1);

            // Rucksack als Ausrüstungsplatz: mehr Tragegewicht, der DM legt ihn im Inventar der Spielerin ab und wieder an
            const slot = anna.getByTestId('equip-slot-backpack');
            await slot.getByRole('button').click();
            await anna.getByRole('menuitem', { name: new RegExp(RECIPES.tasche.name) }).click();
            await expect(anna.getByTestId('inventory-weight')).toHaveText(/26 \/ 30 kg/);
            await expect(slot).toContainText('+10 kg');
            await openCharacterSection(page, 'inventory');
            await selectSubject(page, USERS.anna.username);
            await expect(page.getByTestId('equip-slot-backpack')).toContainText(RECIPES.tasche.name);

            // Für alle abgeschaltet: Rucksack liegt wieder im Inventar, der Platz ist weg
            await page.getByRole('button', { name: T('Edit Campaign') }).click();
            await page.getByRole('tab', { name: T('Inventory Settings') }).click();
            await page.getByTestId('backpack-enabled').click();
            await page.getByRole('button', { name: T('Save Changes') }).click();
            await expect.poll(async () => (await dm.get(`campaigns/${created.id}`)).inventorySettings.backpack).toBe(false);
            await anna.reload();
            await openCharacterSection(anna, 'inventory');
            await expect(anna.getByTestId('inventory-weight')).toHaveText(/26 \/ 20 kg/, { timeout: 20_000 });
            await expect(anna.locator(`[data-testid="inventory-item"][data-item-name="${RECIPES.tasche.name}"]`)).toBeVisible();
            await expect(slot).toHaveCount(0);
            await expect(anna.locator('[data-tour="inventory-backpack"]')).toHaveCount(0);

            // Tragegewicht 0 und begrenzte Plätze: wieder belegte Plätze statt Gewicht
            await page.getByRole('button', { name: T('Edit Campaign') }).click();
            await page.getByRole('tab', { name: T('Inventory Settings') }).click();
            await page.getByTestId('weight-default').fill('0');
            await page.getByRole('combobox', { name: T('Inventory Type') }).click();
            await page.getByRole('option', { name: T('Limited (Fixed Slots)') }).click();
            await page.getByLabel(T('Default Player Inventory Slots')).fill('10');
            await page.getByRole('button', { name: T('Save Changes') }).click();
            await expect.poll(async () => (await dm.get(`campaigns/${created.id}`)).inventorySettings.defaultSize).toBe(10);
            await anna.reload();
            await openCharacterSection(anna, 'inventory');
            await expect(anna.getByTestId('inventory-capacity')).toHaveText('3 / 10', { timeout: 20_000 });
            await expect(anna.getByTestId('inventory-weight')).toHaveCount(0);
            await expect(anna.locator('[data-overweight="true"]')).toHaveCount(0);
            await ctx.close();
        } finally {
            await dm.delete(`grimoires/${seed.grimoireId}/recipes/${RECIPES.steinhaut.id}/template-data/builtin-dnd5e`);
            await dm.delete(`grimoires/${seed.grimoireId}/recipes/${RECIPES.pergament.id}/template-data/builtin-dnd5e`);
            await dm.delete(`campaigns/${created.id}`);
            await dm.dispose();
        }
    });
});
