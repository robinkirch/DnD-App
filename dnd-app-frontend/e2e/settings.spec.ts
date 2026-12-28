import type { Page } from '@playwright/test';
import { test, expect, asUser, openCampaign, openCharacterSection, selectSubject } from './fixtures/test';
import { T } from './fixtures/i18n';
import { Api, joinCampaign, storageStateFor } from './fixtures/api';
import { CATEGORIES, RECIPES, USERS } from './fixtures/seed-data';

/**
 * Einstellungsdialog der Kampagne (alle Reiter). Läuft nach den übrigen Kampagnen-Specs
 * (alphabetisch) und stellt geänderte Werte, die andere Tests brauchen, wieder her.
 */

async function openSettings(page: Page, campaignId: string, tab?: string) {
    await openCampaign(page, campaignId);
    await page.getByRole('button', { name: T('Edit Campaign') }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    if (tab) await dialog.getByRole('tab', { name: T(tab) }).click();
    return dialog;
}

async function save(page: Page) {
    await page.getByRole('dialog').getByRole('button', { name: T('Save Changes') }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
}

const campaignAs = async (user: 'dm' | 'anna' | 'ben', campaignId: string) => {
    const api = await Api.as(user);
    const campaign = await api.get(`campaigns/${campaignId}`);
    await api.dispose();
    return campaign;
};

test.describe('Kampagnen-Einstellungen (alle Reiter)', () => {
    asUser('dm');

    test('Allgemein: Beschreibung ändern', async ({ page, seed }) => {
        const dialog = await openSettings(page, seed.campaignId, 'General & Appearance');
        await dialog.getByLabel(T('Description')).fill('Neue Beschreibung aus dem E2E-Test.');
        await save(page);
        await expect(page.getByText('Neue Beschreibung aus dem E2E-Test.')).toBeVisible();
    });

    test('Rechte: Kategorie für einen Spieler sperren und wieder freigeben', async ({ page, seed }) => {
        const setTrankFor = async (level: 'No Access' | 'Partial Access') => {
            const dialog = await openSettings(page, seed.campaignId, 'Grimoire & Players');
            await dialog.getByRole('button', { name: new RegExp(USERS.ben.username), expanded: false }).click();
            const row = dialog.getByRole('row').filter({ has: page.getByRole('cell', { name: CATEGORIES.trank.name, exact: true }) });
            await row.getByRole('combobox').click();
            await page.getByRole('option', { name: T(level) }).click();
            await save(page);
        };

        await setTrankFor('No Access');
        const ben = await Api.as('ben');
        let recipes = (await ben.get(`campaigns/${seed.campaignId}/grimoire`)).recipes;
        expect(recipes.some((r: any) => r.id === RECIPES.steinhaut.id)).toBe(false);

        await setTrankFor('Partial Access');
        recipes = (await ben.get(`campaigns/${seed.campaignId}/grimoire`)).recipes;
        expect(recipes.find((r: any) => r.id === RECIPES.steinhaut.id)?.permissionLevel).toBe('partial');
        await ben.dispose();
    });

    test('Rechte: der DM wird nicht aufgeführt', async ({ page, seed }) => {
        const dialog = await openSettings(page, seed.campaignId, 'Grimoire & Players');
        await expect(dialog.getByRole('button', { name: new RegExp(USERS.ben.username), expanded: false })).toBeVisible();
        await expect(dialog.getByRole('button', { name: new RegExp(USERS.dm.username + '\b') })).toHaveCount(0);
    });

    test('Rechte: Ausnahme für ein einzelnes Rezept (Kategorie gesperrt, Rezept teilweise)', async ({ page, seed }) => {
        // Ben: Schriftrollen = kein Zugriff (Seed)
        const benRecipes = async () => {
            const ben = await Api.as('ben');
            const recipes = (await ben.get(`campaigns/${seed.campaignId}/grimoire`)).recipes as any[];
            await ben.dispose();
            return recipes;
        };
        expect((await benRecipes()).some(r => r.id === RECIPES.explosion.id)).toBe(false);

        // Assistent: Spieler → Einträge → Stufe
        const setException = async (level: string) => {
            const dialog = await openSettings(page, seed.campaignId, 'Grimoire & Players');
            await dialog.getByTestId('recipe-exceptions-open').click();
            const wizard = page.getByTestId('recipe-wizard');
            await wizard.getByTestId(`recipe-wizard-player-${USERS.ben.username}`).click();
            await wizard.getByTestId('recipe-wizard-next').click();
            await wizard.getByPlaceholder(T('Search recipes or ingredients...')).fill('Explosion');
            await wizard.getByTestId('recipe-wizard-select-shown').click();
            await expect(wizard.getByTestId('recipe-wizard-count')).toHaveText(T('{{recipes}} entries for {{players}} players').replace('{{recipes}}', '1').replace('{{players}}', '1'));
            await wizard.getByTestId('recipe-wizard-next').click();
            await wizard.getByTestId(`recipe-wizard-level-${level}`).click();
            await wizard.getByTestId('recipe-wizard-apply').click();
            await expect(wizard).toHaveCount(0);
            await save(page);
        };
        await setException('partial');
        expect((await benRecipes()).find(r => r.id === RECIPES.explosion.id)?.permissionLevel).toBe('partial');

        // Ausnahme wieder entfernen
        await setException('remove');
        expect((await benRecipes()).some(r => r.id === RECIPES.explosion.id)).toBe(false);
    });

    test('Rechte: Tracking bearbeiten erlaubt dem Spieler, die Zeit weiterzuschalten', async ({ page, browser, seed }) => {
        const toggle = async () => {
            const dialog = await openSettings(page, seed.campaignId, 'Grimoire & Players');
            await dialog.getByRole('button', { name: new RegExp(USERS.ben.username), expanded: false }).click();
            await dialog.getByRole('checkbox', { name: T('Can Edit Campaign Tracking (Date/Weather)') }).click();
            await save(page);
        };
        await toggle();
        expect((await campaignAs('dm', seed.campaignId)).userPermissions[USERS.ben.username].canEditTracking).toBe(true);

        const ctx = await browser.newContext({ storageState: storageStateFor('ben') });
        const benPage = await ctx.newPage();
        await openCampaign(benPage, seed.campaignId);
        const before = (await campaignAs('dm', seed.campaignId)).tracking;
        await benPage.getByRole('button', { name: T('Advance Time') }).click();
        await expect.poll(async () => (await campaignAs('dm', seed.campaignId)).tracking.currentTimeOfDay).not.toBe(before.currentTimeOfDay);
        // Sichtbarkeit bleibt unverändert (nur der DM)
        expect((await campaignAs('dm', seed.campaignId)).tracking.visibility).toEqual(before.visibility);
        await ctx.close();

        await toggle();
        expect((await campaignAs('dm', seed.campaignId)).userPermissions[USERS.ben.username].canEditTracking).toBe(false);
        const ben = await Api.as('ben');
        const denied = await ben.raw('patch', `campaigns/${seed.campaignId}/tracking`, { tracking: before });
        expect(denied.status()).toBe(403);
        await ben.dispose();
    });

    test('Rechte: Bestiarium bearbeiten erlaubt dem Spieler, fremde Einträge zu ändern und zu löschen', async ({ page, browser, seed }) => {
        const dm = await Api.as('dm');
        const troll = await dm.post<any>(`campaigns/${seed.campaignId}/monsters`, {
            name: 'E2E Troll des DM', description: 'Gehört dem DM.', behavior: 'aggressive', isNPC: false,
        });
        await dm.dispose();
        const path = `campaigns/${seed.campaignId}/monsters/${troll.id}`;
        const ben = await Api.as('ben');
        expect((await ben.raw('delete', path)).status()).toBe(403);

        const toggle = async () => {
            const dialog = await openSettings(page, seed.campaignId, 'Grimoire & Players');
            await dialog.getByRole('button', { name: new RegExp(USERS.ben.username), expanded: false }).click();
            await dialog.getByRole('checkbox', { name: T('Can Edit Bestiary & NPCs') }).click();
            await save(page);
        };
        await toggle();

        // UI: Ben sieht die Bearbeiten-Buttons am fremden Eintrag
        const ctx = await browser.newContext({ storageState: storageStateFor('ben') });
        const benPage = await ctx.newPage();
        await openCampaign(benPage, seed.campaignId);
        await benPage.getByRole('tab', { name: T('Bestiary') }).click();
        const card = benPage.locator('div.rounded-lg', { hasText: 'E2E Troll des DM' }).last();
        await expect(card.locator('button:has(svg[class*="pencil"])')).toHaveCount(1);
        await ctx.close();

        expect((await ben.raw('put', path, { name: 'E2E Troll (von Ben)', description: 'geändert' })).status()).toBe(200);
        expect((await ben.raw('delete', path)).status()).toBe(204);
        await ben.dispose();

        await toggle();
        expect((await campaignAs('dm', seed.campaignId)).userPermissions[USERS.ben.username].canEditBestiary).toBe(false);
    });

    test('Inventar: zusätzliches Gruppeninventar anlegen', async ({ page, seed }) => {
        const dialog = await openSettings(page, seed.campaignId, 'Inventory Settings');
        await dialog.getByRole('button', { name: T('Add Inventory') }).click();
        await dialog.getByLabel(T('Inventory Name')).last().fill('E2E Truhe');
        await dialog.getByLabel(T('Slots')).last().fill('5');
        await save(page);

        const campaign = await campaignAs('dm', seed.campaignId);
        expect(campaign.inventorySettings.additionalInventories).toEqual(
            expect.arrayContaining([expect.objectContaining({ name: 'E2E Truhe', size: 5 })]));

        await openCharacterSection(page, 'inventory');
        await selectSubject(page, T('Group inventories'));
        await expect(page.getByRole('tab', { name: 'E2E Truhe' })).toBeVisible({ timeout: 20_000 });
    });

    test('Kalender: Jahresname ändern erscheint im Tracker', async ({ page, seed }) => {
        const dialog = await openSettings(page, seed.campaignId, 'Calendar Settings');
        const yearName = dialog.getByLabel(T('Year'), { exact: true });
        await yearName.fill('Drachenzeit');
        await save(page);
        await expect(page.getByText(/Drachenzeit/).first()).toBeVisible();
    });

    test('Wetter: neue Wetterart wird gespeichert', async ({ page, seed }) => {
        const dialog = await openSettings(page, seed.campaignId, 'Weather Settings');
        // Erster Button = vordefinierte Wetterarten (der zweite gehört zu den Regionen)
        await dialog.getByRole('button', { name: T('Add Condition') }).first().click();
        const inputs = dialog.locator('input[name^="predefinedConditions"][name$=".name"]');
        await inputs.last().fill('E2E Nebel');
        await save(page);

        const campaign = await campaignAs('dm', seed.campaignId);
        expect(campaign.weatherSettings.predefinedConditions.map((c: any) => c.name)).toContain('E2E Nebel');
    });

    test('Sichtbarkeit: Wetter für Spieler ausblenden', async ({ page, browser, seed }) => {
        const dialog = await openSettings(page, seed.campaignId, 'DM Tracking Visibility');
        const weatherRow = dialog.locator('div.rounded-lg.border').filter({ hasText: T('Show Weather') });
        await weatherRow.getByRole('switch').click();
        await save(page);

        const campaign = await campaignAs('dm', seed.campaignId);
        expect(campaign.tracking.visibility.showWeather).toBe(false);

        // Spielerin sieht das Wetter nicht mehr
        const ctx = await browser.newContext({ storageState: storageStateFor('anna') });
        const annaPage = await ctx.newPage();
        await openCampaign(annaPage, seed.campaignId);
        await expect(annaPage.getByText(campaign.tracking.currentWeather, { exact: true })).toHaveCount(0);
        await ctx.close();
    });

    test('Reiter für Spieler: Bestiarium für alle aus, für Ben wieder ein', async ({ page, browser, seed }) => {
        const dialog = await openSettings(page, seed.campaignId, 'Sections for players');
        await dialog.getByTestId('tab-visibility-bestiary-all').click();
        await expect(dialog.getByTestId(`tab-visibility-bestiary-${USERS.anna.username}`)).not.toBeChecked();
        await dialog.getByTestId(`tab-visibility-bestiary-${USERS.ben.username}`).click();
        await save(page);

        const campaign = await campaignAs('dm', seed.campaignId);
        expect(campaign.tabSettings.bestiary).toEqual({ all: false, players: { [USERS.ben.username]: true } });
        // DM sieht den Reiter weiter, mit Hinweis
        await expect(page.getByTestId('tab-bestiary').getByTestId('tab-hidden-indicator')).toBeVisible();

        for (const [user, visible] of [['anna', false], ['ben', true]] as const) {
            const ctx = await browser.newContext({ storageState: storageStateFor(user) });
            const playerPage = await ctx.newPage();
            await openCampaign(playerPage, seed.campaignId);
            await expect(playerPage.getByTestId('tab-world')).toBeVisible();
            await expect(playerPage.getByTestId('tab-bestiary')).toHaveCount(visible ? 1 : 0);
            await ctx.close();
        }

        // Zurücksetzen
        const again = await openSettings(page, seed.campaignId, 'Sections for players');
        await again.getByTestId('tabs-show-all').click();
        await save(page);
        expect((await campaignAs('dm', seed.campaignId)).tabSettings).toEqual({});
    });

    test('Unterreiter für Spieler: Bogen und Questbretter aus, Inventar, Werkbank und Karten bleiben', async ({ page, browser, seed }) => {
        const dialog = await openSettings(page, seed.campaignId, 'Sections for players');
        // Reiter „Charakter“ schaltet alle Unterreiter, danach Inventar und Werkbank wieder ein
        await dialog.getByTestId('tab-visibility-character-all').click();
        await expect(dialog.getByTestId('tab-visibility-crafting-all')).not.toBeChecked();
        await dialog.getByTestId('tab-visibility-inventory-all').click();
        await dialog.getByTestId('tab-visibility-crafting-all').click();
        await expect(dialog.getByTestId('tab-visibility-character-all')).toHaveAttribute('data-state', 'indeterminate');
        await dialog.getByTestId('tab-visibility-quests-all').click();
        await save(page);
        expect((await campaignAs('dm', seed.campaignId)).tabSettings).toEqual({ sheet: { all: false }, quests: { all: false } });
        await expect(page.getByTestId('tab-character').getByTestId('tab-hidden-indicator')).toBeVisible();

        const ctx = await browser.newContext({ storageState: storageStateFor('anna') });
        const annaPage = await ctx.newPage();
        await openCampaign(annaPage, seed.campaignId);
        await annaPage.getByTestId('tab-character').click();
        await expect(annaPage.getByTestId('subtab-inventory')).toHaveAttribute('data-state', 'active');
        await expect(annaPage.getByTestId('inventory-capacity')).toBeVisible();
        await expect(annaPage.getByTestId('subtab-crafting')).toBeVisible();
        await expect(annaPage.getByTestId('subtab-sheet')).toHaveCount(0);
        await annaPage.getByTestId('tab-world').click();
        await expect(annaPage.getByTestId('tab-map')).toHaveAttribute('data-state', 'active');
        await expect(annaPage.getByTestId('tab-quest')).toHaveCount(0);
        await ctx.close();

        const again = await openSettings(page, seed.campaignId, 'Sections for players');
        await again.getByTestId('tabs-show-all').click();
        await save(page);
        expect((await campaignAs('dm', seed.campaignId)).tabSettings).toEqual({});
    });

    test('Spieler entfernen: Zugriff weg, Link ungültig, Eingaben bleiben, erneuter Beitritt möglich', async ({ page, seed }) => {
        const dm = await Api.as('dm');
        const carl = await Api.as('carl');
        await joinCampaign(dm, seed.campaignId, 'carl');
        for (const [item, quantity] of [['E2E Erbstück', 2], ['E2E Andenken', 1]] as const) {
            await dm.post(`campaigns/${seed.campaignId}/inventory/items`, { name: item, quantity, owner: USERS.carl.username });
        }
        const { token } = await dm.post<{ token: string }>(`campaigns/${seed.campaignId}/invite`, { days: 1 });

        const dialog = await openSettings(page, seed.campaignId, 'General & Appearance');
        const name = dialog.getByLabel(T('Campaign Name'));
        const original = await name.inputValue();
        await name.fill('E2E ungespeichert');
        await dialog.getByRole('tab', { name: T('Grimoire & Players') }).click();
        const row = dialog.locator(`[data-testid="campaign-player"][data-username="${USERS.carl.username}"]`);
        await row.getByRole('button').click();
        await page.getByRole('button', { name: T('Confirm') }).click();
        await expect(row).toHaveCount(0);
        await expect(dialog.getByTestId('invite-link')).toHaveCount(0);
        await dialog.getByRole('tab', { name: T('General & Appearance') }).click();
        await expect(name).toHaveValue('E2E ungespeichert');
        await name.fill(original);

        expect((await carl.raw('get', `campaigns/${seed.campaignId}`)).status()).toBe(404);
        expect((await carl.raw('post', 'invites/accept', { token })).status()).toBe(404);

        // Der DM sieht das Inventar weiter und gibt die Items weiter
        await openCampaign(page, seed.campaignId);
        await page.getByTestId('tab-character').click();
        await page.getByTestId('character-subject').click();
        await page.getByRole('option', { name: USERS.carl.username }).click();
        await expect(page.getByTestId('former-item')).toHaveCount(2);
        await expect(page.getByTestId('subtab-sheet')).toHaveCount(0);
        await page.locator('[data-testid="former-item"][data-item-name="E2E Erbstück"]').getByTestId('former-move').click();
        const groupName = (await campaignAs('dm', seed.campaignId)).inventorySettings.additionalInventories[0].name;
        await page.getByRole('menuitem', { name: groupName, exact: true }).click();
        await expect(page.getByTestId('former-item')).toHaveCount(1);
        const group = await dm.get<{ id: string; name: string; quantity: number }[]>(`campaigns/${seed.campaignId}/inventory/groups/${encodeURIComponent(groupName)}`);
        const heirloom = group.find(i => i.name === 'E2E Erbstück');
        expect(Number(heirloom?.quantity)).toBe(2);
        await dm.delete(`campaigns/${seed.campaignId}/inventory/items/${heirloom!.id}`);
        await joinCampaign(dm, seed.campaignId, 'carl');
        expect((await carl.raw('get', `campaigns/${seed.campaignId}`)).status()).toBe(200);
        await carl.dispose();
        await dm.dispose();
    });
});

test.describe('Kampagnen-Tracker', () => {
    test.describe('als DM', () => {
        asUser('dm');

        test('Zeit voranschreiten lassen ändert Tageszeit bzw. Datum', async ({ page, seed }) => {
            await openCampaign(page, seed.campaignId);
            const before = (await campaignAs('dm', seed.campaignId)).tracking;
            await page.getByRole('button', { name: T('Advance Time') }).click();
            await expect.poll(async () => JSON.stringify((await campaignAs('dm', seed.campaignId)).tracking.currentTimeOfDay))
                .not.toBe(JSON.stringify(before.currentTimeOfDay));
        });
    });

    test.describe('als Spielerin', () => {
        asUser('anna');

        test('sieht keine Steuerung des Trackers', async ({ page, seed }) => {
            await openCampaign(page, seed.campaignId);
            await expect(page.getByRole('region', { name: T('Campaign Tracker') })).toBeVisible();
            await expect(page.getByRole('button', { name: T('Advance Time') })).toHaveCount(0);
        });
    });
});
