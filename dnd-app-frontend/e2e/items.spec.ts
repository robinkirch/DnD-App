import type { Page } from '@playwright/test';
import { test, expect, asUser, openCampaign, openCharacterSection, selectSubject } from './fixtures/test';
import { T } from './fixtures/i18n';
import { Api } from './fixtures/api';
import { CAMPAIGN, RECIPES, USERS } from './fixtures/seed-data';

/**
 * Weitere Inventar-Aktionen über die Oberfläche: Item anlegen (frei und aus dem Grimoire), bearbeiten,
 * Menge ändern, an Spieler senden, Gruppeninventar befüllen, DM vergibt Items, Überlauf (temporäre Items).
 * Läuft nach inventory.spec.ts (alphabetisch) und verändert danach erst den Stand.
 */

async function openInventory(page: Page, campaignId: string) {
    await openCampaign(page, campaignId);
    await openCharacterSection(page, 'inventory');
}

const item = (page: Page, name: string) => page.locator(`[data-testid="inventory-item"][data-item-name="${name}"]`);
const freeSlot = (page: Page) => page.locator('[data-testid^="inventory-slot-"]:not([data-testid="inventory-slot-temporary"])')
    .filter({ hasNot: page.getByTestId('inventory-item') }).first();

async function inventoryOf(user: 'anna' | 'ben', campaignId: string) {
    const api = await Api.as(user);
    const items = await api.get<any[]>(`campaigns/${campaignId}/inventory`);
    await api.dispose();
    return items;
}

test.describe('Items anlegen und bearbeiten (Spielerin)', () => {
    asUser('anna');
    test.use({ viewport: { width: 1280, height: 1600 } });

    test('freies Item über einen leeren Slot anlegen', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        await expect(page.getByTestId('inventory-capacity')).toHaveText(/ \/ 12$/);
        await freeSlot(page).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel(T('Item Name')).fill('E2E Seil (15 m)');
        // Das Mengenfeld hat kein verknüpftes Label (siehe Testbericht) → über die Rolle
        await dialog.getByRole('spinbutton').first().fill('2');
        await dialog.getByRole('button', { name: T('Add to Inventory') }).click();

        await expect(item(page, 'E2E Seil (15 m)')).toBeVisible();
        const seil = (await inventoryOf('anna', seed.campaignId)).find(i => i.name === 'E2E Seil (15 m)');
        expect(Number(seil?.quantity)).toBe(2);
        expect(Boolean(seil?.isCustom)).toBe(true);
    });

    test('Item aus dem Grimoire über die Vorschlagsliste anlegen', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        await expect(page.getByTestId('inventory-capacity')).toHaveText(/ \/ 12$/);
        await freeSlot(page).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel(T('Item Name')).fill('Arkan');
        await dialog.getByRole('button', { name: new RegExp(RECIPES.tinte.name) }).click();
        await dialog.getByRole('button', { name: T('Add to Inventory') }).click();

        await expect(item(page, RECIPES.tinte.name)).toBeVisible();
        const tinte = (await inventoryOf('anna', seed.campaignId)).find(i => i.name === RECIPES.tinte.name);
        expect(tinte?.recipeId).toBe(RECIPES.tinte.id);
    });

    test('Item bearbeiten (Name und Beschreibung eines freien Items)', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        await item(page, 'E2E Seil (15 m)').click({ button: 'right' });
        await page.getByRole('menuitem', { name: T('Edit'), exact: true }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel(T('Item Name')).fill('E2E Seil (30 m)');
        await dialog.getByLabel(T('Description')).fill('Geknotet, aber stabil.');
        await dialog.getByRole('button', { name: T('Edit Item') }).click();

        await expect(item(page, 'E2E Seil (30 m)')).toBeVisible();
        const seil = (await inventoryOf('anna', seed.campaignId)).find(i => i.name === 'E2E Seil (30 m)');
        expect(seil?.description).toBe('Geknotet, aber stabil.');
    });

    test('Item als Ware markieren (zum Verkauf) und wieder entfernen', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        const seil = item(page, 'E2E Seil (30 m)');
        const toggle = async () => {
            await seil.click({ button: 'right' });
            await page.getByRole('menuitem', { name: T('Edit'), exact: true }).click();
            const dialog = page.getByRole('dialog');
            await dialog.getByRole('checkbox', { name: T('ForSale') }).click();
            await dialog.getByRole('button', { name: T('Edit Item') }).click();
            await expect(dialog).toHaveCount(0);
        };

        await expect(seil.getByTestId('for-sale-badge')).toHaveCount(0);
        await toggle();
        await expect(seil).toHaveAttribute('data-for-sale', 'true');
        await expect(seil.getByTestId('for-sale-badge')).toBeVisible();
        const stored = (await inventoryOf('anna', seed.campaignId)).find(i => i.name === 'E2E Seil (30 m)');
        const meta = typeof stored?.customMetadata === 'string' ? JSON.parse(stored.customMetadata || '{}') : stored?.customMetadata;
        expect(meta?.isForSale).toBe(true);

        await toggle();
        await expect(seil.getByTestId('for-sale-badge')).toHaveCount(0);
    });

    test('Grimoire-Item bearbeiten: bleibt Rezept-Item, Rucksack wird nicht temporär', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        await expect(page.getByTestId('inventory-capacity')).toHaveText(/ \/ 12$/);
        // Arkane Tinte: Grimoire-Item, das nirgends Zutat ist → früher fälschlich als freies Item behandelt
        await item(page, RECIPES.tinte.name).click({ button: 'right' });
        await page.getByRole('menuitem', { name: T('Edit'), exact: true }).click();
        const dialog = page.getByRole('dialog');
        // Rezeptdaten (Beschreibung) sind bei Grimoire-Items schreibgeschützt; die Menge darf man ändern
        await expect(dialog.getByLabel(T('Description'))).toHaveAttribute('readonly', '');
        await dialog.getByRole('spinbutton').first().fill('3');
        await dialog.getByRole('button', { name: T('Edit Item') }).click();
        await expect(page.getByText(T('Item Edited')).first()).toBeVisible();

        const items = await inventoryOf('anna', seed.campaignId);
        const tinte = items.find(i => i.name === RECIPES.tinte.name);
        expect(tinte?.recipeId).toBe(RECIPES.tinte.id);
        expect(Number(tinte?.quantity)).toBe(3);
        expect(tinte?.isCustom).toBe(false);
        expect(tinte?.isTemporary).toBe(false);
        // Felder, die es nicht mehr gibt
        expect(tinte).not.toHaveProperty('recipeIds');
        expect(tinte).not.toHaveProperty('originalRecipeId');
    });

    test('Menge über den Dialog ändern', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        await item(page, 'E2E Seil (30 m)').click({ button: 'right' });
        await page.getByRole('menuitem', { name: T('Change Amount') }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog.getByLabel(T('New Amount'))).toHaveValue('2');
        await dialog.getByLabel(T('New Amount')).fill('5');
        await dialog.getByRole('button', { name: T('Change Amount') }).click();

        await expect(item(page, 'E2E Seil (30 m)')).toHaveAttribute('data-quantity', '5');
    });

    test('Item an einen anderen Spieler senden', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        await item(page, 'E2E Seil (30 m)').click({ button: 'right' });
        await page.getByRole('menuitem', { name: T('Send to Player') }).hover();
        await page.getByRole('menuitem', { name: USERS.ben.username }).click();

        await expect(item(page, 'E2E Seil (30 m)')).toHaveCount(0);
        expect((await inventoryOf('ben', seed.campaignId)).some(i => i.name === 'E2E Seil (30 m)')).toBe(true);
    });

    test('Item im Gruppeninventar über einen leeren Slot anlegen', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        await page.getByRole('tab', { name: CAMPAIGN.groupInventory }).click();
        // Erst wenn der Inhalt geladen ist, ist klar, welche Slots frei sind
        await expect(item(page, RECIPES.mondkraut.name)).toBeVisible();
        await freeSlot(page).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel(T('Item Name')).fill('E2E Proviantkiste');
        await dialog.getByRole('button', { name: T('Add to Inventory') }).click();

        await expect(item(page, 'E2E Proviantkiste')).toBeVisible();
        const anna = await Api.as('anna');
        const group = await anna.get<any[]>(`campaigns/${seed.campaignId}/inventory/groups/${encodeURIComponent(CAMPAIGN.groupInventory)}`);
        expect(group.some(i => i.name === 'E2E Proviantkiste')).toBe(true);
        await anna.dispose();
    });
});

test.describe('Slots', () => {
    test('Anlegen auf einem belegten Slot überschreibt nichts (API)', async ({ seed }) => {
        const anna = await Api.as('anna');
        const group = `campaigns/${seed.campaignId}/inventory/groups/${encodeURIComponent(CAMPAIGN.groupInventory)}`;
        const occupied = Number((await anna.get<any[]>(group))[0].slotNumber);
        await anna.post(`campaigns/${seed.campaignId}/inventory/items`, {
            name: 'E2E Kollision', quantity: 1, inventoryName: CAMPAIGN.groupInventory, slotNumber: occupied,
        });
        const items = await anna.get<any[]>(group);
        await anna.dispose();
        const slots = items.filter(i => !i.isTemporary).map(i => Number(i.slotNumber));
        expect(new Set(slots).size, 'zwei Items auf demselben Slot').toBe(slots.length);
    });
});

test.describe('DM vergibt Items', () => {
    asUser('dm');

    test('Item über den Dialog „Item hinzufügen“ an eine Spielerin vergeben', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        await page.getByRole('button', { name: T('Add Item') }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByRole('combobox').first().click();
        await page.getByRole('option', { name: USERS.anna.username }).click();
        await dialog.getByLabel(T('Item Name')).fill('E2E Brief des Königs');
        await dialog.getByRole('button', { name: T('Add to Inventory') }).click();

        await expect.poll(async () => (await inventoryOf('anna', seed.campaignId)).some(i => i.name === 'E2E Brief des Königs')).toBe(true);
    });
});

test.describe('Gruppeninventar (DM)', () => {
    asUser('dm');
    test.use({ viewport: { width: 1280, height: 1800 } });

    test('nach einem Eintrag im Gruppeninventar kann der DM auch in ein Spielerinventar einfügen', async ({ page, seed }) => {
        await openInventory(page, seed.campaignId);
        const addVia = async (subject: string, name: string) => {
            await selectSubject(page, subject);
            await expect(page.getByTestId('subtab-inventory')).toHaveAttribute('data-state', 'active');
            await expect(page.getByTestId('inventory-slot-0')).toBeVisible();
            await page.waitForLoadState('networkidle');
            await freeSlot(page).click();
            const dialog = page.getByRole('dialog');
            await dialog.getByLabel(T('Item Name')).fill(name);
            await dialog.getByRole('button', { name: T('Add to Inventory') }).click();
            await expect(item(page, name)).toBeVisible();
        };
        await addVia(T('Group inventories'), 'E2E DM-Kiste');
        await addVia(USERS.anna.username, 'E2E DM-Geschenk');

        expect((await inventoryOf('anna', seed.campaignId)).some(i => i.name === 'E2E DM-Geschenk')).toBe(true);
    });

    test('ein Item auf Platz 50 eines großen Gruppeninventars ist sichtbar', async ({ page, seed }) => {
        const dm = await Api.as('dm');
        const c = await dm.get(`campaigns/${seed.campaignId}`);
        const inventorySettings = { ...c.inventorySettings, additionalInventories: [...c.inventorySettings.additionalInventories, { name: 'E2E Lager', size: 60 }] };
        await dm.put(`campaigns/${seed.campaignId}`, {
            name: c.name, description: c.description, grimoireId: c.grimoireId, invitedUsernames: c.invitedUsernames,
            inventorySettings, userPermissions: c.userPermissions, calendarSettings: c.calendarSettings, weatherSettings: c.weatherSettings, tracking: c.tracking,
        });
        for (const [name, slotNumber] of [['E2E Lager-Kiste', 0], ['E2E Lager-Fass', 50]] as const) {
            await dm.post(`campaigns/${seed.campaignId}/inventory/items`, { name, quantity: 1, inventoryName: 'E2E Lager', slotNumber });
        }
        await dm.dispose();

        await openInventory(page, seed.campaignId);
        await selectSubject(page, T('Group inventories'));
        await page.getByRole('tab', { name: 'E2E Lager' }).click();
        await expect(item(page, 'E2E Lager-Fass')).toBeVisible();
        await expect(page.getByTestId('inventory-slot-50')).toBeVisible();
    });
});

test.describe('Überlauf: volles Inventar', () => {
    asUser('ben');
    test.use({ viewport: { width: 1280, height: 1600 } });

    test('Items über der Kapazität erscheinen als temporär', async ({ page, seed }) => {
        // ben: Kapazität 10, hat Pergament + Seil → 12 weitere freie Items vom DM erzeugen Überlauf
        const dm = await Api.as('dm');
        for (let i = 1; i <= 12; i++) {
            await dm.post(`campaigns/${seed.campaignId}/inventory/items`, { name: `E2E Ballast ${i}`, quantity: 1, owner: USERS.ben.username });
        }
        await dm.dispose();

        await openInventory(page, seed.campaignId);
        await expect(page.getByTestId('inventory-slot-temporary').first()).toBeVisible({ timeout: 20_000 });
        const temporary = (await inventoryOf('ben', seed.campaignId)).filter(i => i.isTemporary);
        expect(temporary.length).toBeGreaterThan(0);
        await expect(page.getByTestId('inventory-slot-temporary')).toHaveCount(temporary.length);
    });
});
