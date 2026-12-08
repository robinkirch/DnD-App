import type { Page } from '@playwright/test';
import { test, expect, asUser, openCampaign, openCharacterSection, selectSubject } from './fixtures/test';
import { T } from './fixtures/i18n';
import { Api } from './fixtures/api';
import { CAMPAIGN, RECIPES, USERS } from './fixtures/seed-data';

/**
 * Inventar von e2e-anna. Die Tests bauen aufeinander auf (gemeinsamer DB-Stand, 1 Worker, feste Reihenfolge).
 * Ein Fehler soll die übrigen Tests nicht überspringen, daher kein `serial`-Modus.
 * Startinventar: Quellwasser×3, Diamantstaub×1, Mondkraut×4, Feuerblüte×1, Honig×2, Omelett×1, Tasche, Schlüssel.
 */
test.describe.configure({ mode: 'default' });

async function openInventory(page: Page, campaignId: string) {
    await openCampaign(page, campaignId);
    await openCharacterSection(page, 'inventory');
    await expect(page.getByTestId('inventory-capacity')).toBeVisible({ timeout: 20_000 });
}

const item = (page: Page, name: string) => page.locator(`[data-testid="inventory-item"][data-item-name="${name}"]`);

/** Inventar über die API lesen (Quelle der Wahrheit für die Prüfungen). */
async function annaInventory(campaignId: string) {
    const anna = await Api.as('anna');
    const items = await anna.get<any[]>(`campaigns/${campaignId}/inventory`);
    await anna.dispose();
    return items;
}

test.describe('Inventar als Spielerin', () => {
    asUser('anna');
    // Hoher Viewport, damit Quelle und Ziel beim Drag & Drop gleichzeitig sichtbar sind
    test.use({ viewport: { width: 1280, height: 1600 } });

    test('zeigt Items und Nahrung', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        // Nahrung: Honig 2×3 + Omelett 10 = 16
        await expect(page.getByTestId('inventory-food')).toContainText('16');
        await expect(item(page, RECIPES.quellwasser.name)).toHaveAttribute('data-quantity', '3');
        // Ein einzelner Schlüssel liegt als eigener Slot im Grid
        await expect(item(page, RECIPES.schluessel.name)).toBeVisible();
        // Zwei Essens-Items → Sammel-Block „Nahrung“ im Grid, Items im Nahrungsbeutel
        await expect(item(page, T('Food'))).toBeVisible();
        await expect(item(page, RECIPES.honig.name)).toHaveCount(0);
        await page.getByRole('button', { name: new RegExp(T('Food') + '.*\\(2\\)') }).click();
        await expect(item(page, RECIPES.honig.name)).toBeVisible();
        await expect(item(page, RECIPES.omelett.name)).toBeVisible();
    });

    test('belegte Slots stimmen mit der Kapazität des Backends überein', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        const anna = await Api.as('anna');
        const cap = await anna.get(`campaigns/${seed.campaignId}/inventory/players/${USERS.anna.username}/capacity`);
        await anna.dispose();
        await expect(page.getByTestId('inventory-capacity')).toHaveText(`${cap.usedSlots} / ${cap.capacity}`);
    });

    test('Geld ändern wird verzögert gespeichert', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        const gold = page.getByLabel(T('GoldLabel'));
        await gold.fill('12');
        await expect(page.getByText(T('Money Added')).first()).toBeVisible({ timeout: 10_000 });

        const anna = await Api.as('anna');
        expect((await anna.get(`campaigns/${seed.campaignId}/inventory/money`)).value).toBe('12,0,0');
        await anna.dispose();

        await page.reload();
        await openCharacterSection(page, 'inventory');
        await expect(page.getByLabel(T('GoldLabel'))).toHaveValue('12');
    });

    test('Rucksack anlegen erhöht die Kapazität', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        await page.getByRole('button', { name: T('Backpack'), exact: true }).click();
        await page.getByRole('menuitem', { name: new RegExp(RECIPES.tasche.name) }).click();
        // Kapazität steigt um die 2 Slots der Tasche
        await expect(page.getByTestId('inventory-capacity')).toHaveText(/ \/ 12$/);
    });

    test('Crafting: herstellbares Rezept herstellen, fehlende Materialien sperren', async ({ page, seed }) => {
        await openCampaign(page, seed.campaignId);
        await openCharacterSection(page, 'crafting');

        const bench = page.getByTestId('crafting-bench');
        const row = (id: string) => bench.locator(`[data-testid="craft-recipe"][data-recipe-id="${id}"]`);

        // Filter „Herstellbar“: Steinhaut (1×), Feuerresistenz nicht
        await expect(row(RECIPES.steinhaut.id)).toHaveAttribute('data-state', 'ok');
        await expect(row(RECIPES.steinhaut.id)).toContainText('1×');
        await expect(row(RECIPES.feuerresistenz.id)).toHaveCount(0);

        // „Alle“: Feuerresistenz auswählbar, Herstellen gesperrt, fehlende Zutat rot
        await bench.getByRole('button', { name: new RegExp(`^${T('All')}`) }).click();
        await row(RECIPES.feuerresistenz.id).click();
        await expect(bench.getByRole('button', { name: T('Missing Materials') })).toBeDisabled();
        await expect(bench.locator('[data-testid="craft-part"][data-ok="false"]').first()).toBeVisible();

        // Steinhaut herstellen (Menge 1, mehr geht nicht)
        await row(RECIPES.steinhaut.id).click();
        await expect(bench.getByRole('button', { name: T('More') })).toBeDisabled();
        await bench.getByRole('button', { name: T('Craft {{count}}×').replace('{{count}}', '1') }).click();
        await expect(page.getByText(T('Item Crafted')).first()).toBeVisible();

        const items = await annaInventory(seed.campaignId);
        expect(items.find(i => i.recipeId === RECIPES.steinhaut.id)).toBeTruthy();
        expect(items.find(i => i.name === RECIPES.diamantstaub.name)).toBeUndefined(); // verbraucht
        expect(Number(items.find(i => i.name === RECIPES.mondkraut.name)?.quantity)).toBe(2);
    });

    test('Stapel teilen über das Kontextmenü', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        await item(page, RECIPES.quellwasser.name).click({ button: 'right' });
        await page.getByRole('menuitem', { name: T('Split stack') }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel(T('Amount to split')).fill('1');
        await dialog.getByRole('button', { name: T('Split') }).click();

        await expect(item(page, RECIPES.quellwasser.name)).toHaveCount(2);
        const water = (await annaInventory(seed.campaignId)).filter(i => i.name === RECIPES.quellwasser.name).map(i => Number(i.quantity)).sort();
        expect(water).toEqual([1, 1]); // 3 − 1 (Crafting) = 2 → geteilt in 1 + 1
    });

    test('Drag & Drop verschiebt ein Item in einen freien Slot', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        const source = item(page, RECIPES.feuerbluete.name);
        // Letzter freier Slot des Hauptinventars
        const freeSlots = page.locator('[data-testid^="inventory-slot-"]:not([data-testid="inventory-slot-temporary"])')
            .filter({ hasNot: page.getByTestId('inventory-item') });
        // Erst wenn die Kapazität vom Backend da ist, steht die endgültige Zahl der Slots fest
        await expect(page.getByTestId('inventory-capacity')).toHaveText(/ \/ 12$/);
        const targetSlot = Number((await freeSlots.last().getAttribute('data-testid'))!.replace('inventory-slot-', ''));
        const target = page.getByTestId(`inventory-slot-${targetSlot}`);
        await source.scrollIntoViewIfNeeded();

        const from = (await source.boundingBox())!;
        const to = (await target.boundingBox())!;
        await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
        await page.mouse.down();
        await page.waitForTimeout(100);
        await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2, { steps: 5 });
        await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 20 });
        // Kurz verweilen wie ein Mensch: WebKit verarbeitet das Loslassen sonst vor der letzten Bewegung
        await page.waitForTimeout(150);
        await page.mouse.up();

        await expect(page.getByText(T('Item moved')).first()).toBeVisible();
        const moved = (await annaInventory(seed.campaignId)).find(i => i.name === RECIPES.feuerbluete.name);
        expect(Number(moved?.slotNumber)).toBe(targetSlot);
    });

    test('Item ins Gruppeninventar verschieben', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        await item(page, RECIPES.mondkraut.name).click({ button: 'right' });
        await page.getByRole('menuitem', { name: T('Move to Inventory') }).hover();
        await page.getByRole('menuitem', { name: CAMPAIGN.groupInventory }).click();

        await page.getByRole('tab', { name: CAMPAIGN.groupInventory }).click();
        await expect(item(page, RECIPES.mondkraut.name)).toBeVisible();

        const anna = await Api.as('anna');
        const group = await anna.get<any[]>(`campaigns/${seed.campaignId}/inventory/groups/${encodeURIComponent(CAMPAIGN.groupInventory)}`);
        expect(group.some(i => i.name === RECIPES.mondkraut.name)).toBe(true);
        await anna.dispose();
    });

    test('Item löschen mit Bestätigung', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        await item(page, RECIPES.feuerbluete.name).click({ button: 'right' });
        await page.getByRole('menuitem', { name: T('Delete'), exact: true }).click();
        await expect(page.getByText(T('Are you sure you want to throw this item away?'))).toBeVisible();
        await page.getByRole('button', { name: T('Confirm') }).click();

        await expect(item(page, RECIPES.feuerbluete.name)).toHaveCount(0);
        expect((await annaInventory(seed.campaignId)).some(i => i.name === RECIPES.feuerbluete.name)).toBe(false);
    });

    test('fremdes Spielerinventar ist für Spieler gesperrt (API)', async ({ seed }) => {
        const ben = await Api.as('ben');
        const res = await ben.raw('get', `campaigns/${seed.campaignId}/inventory/players/${USERS.anna.username}`);
        expect(res.status()).toBe(403);
        await ben.dispose();
    });
});

test.describe('Essen & Schlüssel teilen sich einen Slot', () => {
    asUser('anna');
    test.use({ viewport: { width: 1280, height: 1600 } });

    const slotsOf = (items: any[], names: string[]) => items.filter(i => names.includes(i.name)).map(i => Number(i.slotNumber));

    test('Rechtsklick auf den Nahrungs-Block öffnet kein Browser-Menü', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        const block = item(page, T('Food'));
        await expect(block).toBeVisible();
        const prevented = await block.evaluate(el => {
            const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
            el.dispatchEvent(ev);
            return ev.defaultPrevented;
        });
        expect(prevented).toBe(true);
    });

    test('alle Essens-Items liegen im Backend auf demselben Slot', async ({ seed }) => {
        const items = await annaInventory(seed.campaignId);
        const foodSlots = slotsOf(items, [RECIPES.honig.name, RECIPES.omelett.name]);
        expect(foodSlots).toHaveLength(2);
        expect(new Set(foodSlots).size).toBe(1);
    });

    test('ein zweiter Schlüssel bildet einen Schlüsselbund und belegt keinen weiteren Slot', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        // Erst lesen, wenn Inventar und Kapazität geladen sind
        await expect(page.getByTestId('inventory-capacity')).toHaveText(/^[1-9]\d* \/ 12$/);
        const before = await page.getByTestId('inventory-capacity').textContent();

        const dm = await Api.as('dm');
        await dm.post(`campaigns/${seed.campaignId}/inventory/items`, {
            name: 'E2E Truhenschlüssel', quantity: 1, owner: USERS.anna.username, metadata: JSON.stringify({ isKey: true }),
        });
        await dm.dispose();

        await page.reload();
        await openCharacterSection(page, 'inventory');
        await expect(item(page, T('Key ring'))).toBeVisible({ timeout: 20_000 });
        await expect(page.getByTestId('inventory-capacity')).toHaveText(before!);

        const items = await annaInventory(seed.campaignId);
        expect(new Set(slotsOf(items, [RECIPES.schluessel.name, 'E2E Truhenschlüssel'])).size).toBe(1);

        const anna = await Api.as('anna');
        const cap = await anna.get(`campaigns/${seed.campaignId}/inventory/players/${USERS.anna.username}/capacity`);
        await anna.dispose();
        await expect(page.getByTestId('inventory-capacity')).toHaveText(`${cap.usedSlots} / ${cap.capacity}`);
    });

    test('den Nahrungs-Block verschieben bewegt alle Essens-Items', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        await expect(page.getByTestId('inventory-capacity')).toHaveText(/ \/ 12$/);
        const source = item(page, T('Food'));
        const freeSlots = page.locator('[data-testid^="inventory-slot-"]:not([data-testid="inventory-slot-temporary"])')
            .filter({ hasNot: page.getByTestId('inventory-item') });
        const targetSlot = Number((await freeSlots.first().getAttribute('data-testid'))!.replace('inventory-slot-', ''));
        const target = page.getByTestId(`inventory-slot-${targetSlot}`);

        const from = (await source.boundingBox())!;
        const to = (await target.boundingBox())!;
        await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
        await page.mouse.down();
        await page.waitForTimeout(100);
        await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2, { steps: 5 });
        await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 20 });
        // Kurz verweilen wie ein Mensch: WebKit verarbeitet das Loslassen sonst vor der letzten Bewegung
        await page.waitForTimeout(150);
        await page.mouse.up();

        await expect(page.getByText(T('Item moved')).first()).toBeVisible();
        const items = await annaInventory(seed.campaignId);
        expect(slotsOf(items, [RECIPES.honig.name, RECIPES.omelett.name])).toEqual([targetSlot, targetSlot]);
    });
});

test.describe('Inventar als DM', () => {
    asUser('dm');

    test('sieht Gruppeninventar und die Inventare beider Spieler', async ({ page, seed }) => {
        await openCampaign(page, seed.campaignId);
        await openCharacterSection(page, 'inventory');
        // Auswahl oben: beide Spielerinnen und die Gruppeninventare
        await page.getByTestId('character-subject').click();
        for (const name of [USERS.anna.username, USERS.ben.username, T('Group inventories')]) {
            await expect(page.getByRole('option', { name })).toBeVisible({ timeout: 20_000 });
        }
        await page.getByRole('option', { name: USERS.ben.username }).click();
        await expect(item(page, RECIPES.pergament.name)).toBeVisible({ timeout: 20_000 });
        await selectSubject(page, T('Group inventories'));
        await expect(page.getByRole('tab', { name: CAMPAIGN.groupInventory })).toBeVisible();
    });

    test('ein Item auf Platz 99999 legt den Browser nicht lahm', async ({ page, seed }) => {
        const dm = await Api.as('dm');
        const path = `campaigns/${seed.campaignId}/inventory/items`;
        const { itemId } = await dm.post(path, { owner: USERS.ben.username, name: 'E2E Weinamphore', quantity: 1 });
        await dm.put(`${path}/${itemId}`, { name: 'E2E Weinamphore', quantity: 1, inventoryName: null, slotNumber: 99_999 });
        await openCampaign(page, seed.campaignId);
        await openCharacterSection(page, 'inventory');
        await selectSubject(page, USERS.ben.username);
        await expect(item(page, 'E2E Weinamphore')).toBeVisible({ timeout: 20_000 });
        expect(await page.locator('[data-testid^="inventory-slot-"]').count()).toBeLessThan(100);
        await dm.raw('delete', `${path}/${itemId}`);
        await dm.dispose();
    });
});
