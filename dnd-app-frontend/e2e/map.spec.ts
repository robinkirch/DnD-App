import type { Page } from '@playwright/test';
import { test, expect, asUser, openCampaign } from './fixtures/test';
import { T } from './fixtures/i18n';
import { Api } from './fixtures/api';

// Reihenfolge zählt (gemeinsamer DB-Stand, 1 Worker): DM legt die Karte an, danach sieht die Spielerin sie.
test.describe.configure({ mode: 'default' });

/** Kleines PNG (8×6 Pixel) als Kartenbild. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAEUlEQVR4nGPQiHLDihgGUgIA+AwlgfLWetcAAAAASUVORK5CYII=', 'base64');
const MAP_NAME = 'E2E Nebelküste';
const BOARD_NAME = 'E2E Hafenstadt';
const QUEST_NAME = 'E2E Schmuggler im Leuchtturm';

async function openMapTab(page: Page, campaignId: string) {
    await openCampaign(page, campaignId);
    await page.getByTestId('tab-world').click();
    await page.getByTestId('tab-map').click();
}

async function dragStampToCanvas(page: Page, stamp: string) {
    // Maus-Koordinaten gelten nur im sichtbaren Bereich: Karte (und damit die Stempelleiste daneben) mittig ins Bild holen
    await page.getByTestId('map-canvas').evaluate(el => el.scrollIntoView({ block: 'center' }));
    const source = await page.getByTestId(`map-stamp-${stamp}`).boundingBox();
    const target = await page.getByTestId('map-canvas').boundingBox();
    if (!source || !target) throw new Error('Stempel oder Karte nicht sichtbar');
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + target.width * 0.3, target.y + target.height * 0.4, { steps: 12 });
    await page.mouse.up();
}

test.describe('Karte (DM)', () => {
    asUser('dm');

    test('DM lädt eine Karte hoch, zeigt sie allen und setzt Markierungen', async ({ page, seed }) => {
        await openMapTab(page, seed.campaignId);
        await expect(page.getByTestId('map-empty')).toBeVisible();
        await page.getByTestId('map-add').click();
        const dialog = page.getByTestId('map-form-dialog');
        await dialog.getByTestId('map-name').fill(MAP_NAME);
        await dialog.getByTestId('map-file').setInputFiles({ name: 'karte.png', mimeType: 'image/png', buffer: PNG });
        await dialog.getByTestId('map-form-submit').click();
        await expect(dialog).toBeHidden({ timeout: 20_000 });
        await expect(page.getByTestId('map-card').filter({ hasText: MAP_NAME })).toBeVisible();

        // Allen zeigen
        await page.getByTestId('map-highlight').click();
        await expect(page.getByTestId('map-highlighted')).toBeVisible();

        // Stempel per Tastatur (Mitte) und per Ziehen
        await page.getByTestId('map-stamp-city').press('Enter');
        const panel = page.getByTestId('marker-panel');
        await panel.getByTestId('marker-label').fill('Velmar');
        await panel.getByTestId('marker-label').press('Enter');
        await expect(page.locator('[data-testid="map-marker"][data-marker-label="Velmar"]')).toBeVisible();

        await dragStampToCanvas(page, 'battle');
        await expect(page.locator('[data-testid="map-marker"][data-marker-type="battle"]')).toBeVisible();
        await panel.getByTestId('marker-label').fill('Kultistenversteck');
        await panel.getByTestId('marker-label').press('Enter');
        await panel.getByTestId('marker-visibility').click();
        await page.getByRole('option', { name: T('DM only') }).click();
        await expect(page.locator('[data-testid="map-marker"][data-marker-label="Kultistenversteck"]')).toHaveAttribute('data-visibility', 'dm');

        const dm = await Api.as('dm');
        const maps = await dm.get<any>(`campaigns/${seed.campaignId}/maps`);
        const map = maps.maps.find((m: any) => m.name === MAP_NAME);
        expect(maps.highlightedMapId).toBe(map.id);
        const markers = await dm.get<any[]>(`campaigns/${seed.campaignId}/maps/${map.id}/markers`);
        expect(markers.map(m => m.label).sort()).toEqual(['Kultistenversteck', 'Velmar']);
        await dm.dispose();
    });

    test('DM verknüpft ein Questbrett, markiert einen Auftrag und springt vom Brett zur Karte', async ({ page, seed }) => {
        const dm = await Api.as('dm');
        const board = await dm.post<any>(`campaigns/${seed.campaignId}/questboards`, { cityName: BOARD_NAME });
        await dm.post(`campaigns/${seed.campaignId}/questboards/${board.id}/quests`, { name: QUEST_NAME, description: '', type: 'guild', status: 'none' });
        await dm.dispose();

        await openMapTab(page, seed.campaignId);
        await page.getByTestId('map-card').filter({ hasText: MAP_NAME }).click();
        await page.getByTestId('map-edit').click();
        const dialog = page.getByTestId('map-form-dialog');
        await dialog.locator('label').filter({ hasText: BOARD_NAME }).getByTestId('map-board-option').click();
        await dialog.getByTestId('map-form-submit').click();
        await expect(dialog).toBeHidden();

        // Auftragsliste unter der Karte: Auftrag auf die Karte ziehen (unteren Kartenrand, nicht auf „Velmar“ in der Mitte)
        const quest = page.locator(`[data-testid="map-quest"][data-quest-name="${QUEST_NAME}"]`);
        await expect(quest).toHaveAttribute('data-placed', 'false');
        const handle = quest.getByTestId('map-quest-place');
        await handle.evaluate(el => el.scrollIntoView({ block: 'end' }));
        const source = await handle.boundingBox();
        const target = await page.getByTestId('map-canvas').boundingBox();
        if (!source || !target) throw new Error('Auftrag oder Karte nicht sichtbar');
        await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
        await page.mouse.down();
        await page.mouse.move(target.x + target.width * 0.7, target.y + target.height - 40, { steps: 12 });
        await page.mouse.up();
        await expect(page.locator(`[data-testid="map-marker"][data-marker-label="${QUEST_NAME}"]`)).toBeVisible();
        await expect(quest).toHaveAttribute('data-placed', 'true');

        // Vom Questbrett zurück zur Karte
        await page.getByTestId('tab-quest').click();
        await page.getByRole('tab', { name: new RegExp(BOARD_NAME) }).click();
        await expect(page.locator(`[data-testid="qb-map-link"][data-map-name="${MAP_NAME}"]`)).toBeVisible();
        await page.getByTestId('quest-note').filter({ hasText: QUEST_NAME }).click();
        await page.getByTestId('quest-show-on-map').click();
        await expect(page.getByTestId('map-title')).toHaveText(MAP_NAME);
        await expect(page.getByTestId('marker-panel').getByTestId('marker-label')).toHaveValue(QUEST_NAME);
    });
});

test.describe('Karte (Spielerin)', () => {
    asUser('anna');

    test('Spielerin sieht die gezeigte Karte, keine DM-Markierung und setzt eine eigene Fahne', async ({ page, seed }) => {
        await openMapTab(page, seed.campaignId);
        await expect(page.getByTestId('map-title')).toHaveText(MAP_NAME);
        await expect(page.locator('[data-testid="map-marker"][data-marker-label="Velmar"]')).toBeVisible();
        await expect(page.locator('[data-testid="map-marker"][data-marker-label="Kultistenversteck"]')).toHaveCount(0);
        await expect(page.getByTestId('map-dm-tools')).toHaveCount(0);

        // Spieler dürfen anfangs nur Fahne und Rätsel
        await expect(page.getByTestId('map-stamp-battle')).toHaveCount(0);
        await dragStampToCanvas(page, 'flag');
        const flag = page.locator('[data-testid="map-marker"][data-marker-type="flag"]');
        await expect(flag).toBeVisible();

        // Fremde Markierung: nur ansehen
        await page.locator('[data-testid="map-marker"][data-marker-label="Velmar"]').click();
        await expect(page.getByTestId('marker-panel').getByTestId('marker-label')).toBeDisabled();
        await expect(page.getByTestId('marker-delete')).toHaveCount(0);

        // Präsenz: Anna ist auf der Karte
        await expect(page.locator('[data-testid="map-presence-avatar"][data-username="e2e-anna"]').first()).toBeVisible({ timeout: 15_000 });
    });

    test.afterAll(async ({ seed }) => {
        // Aufräumen: spätere Specs erwarten keinen Karten-Stand
        const dm = await Api.as('dm');
        const maps = await dm.get<any>(`campaigns/${seed.campaignId}/maps`);
        for (const map of maps.maps.filter((m: any) => m.name === MAP_NAME)) await dm.delete(`campaigns/${seed.campaignId}/maps/${map.id}`);
        const boards = await dm.get<any[]>(`campaigns/${seed.campaignId}/questboards`);
        for (const board of boards.filter(b => b.cityName === BOARD_NAME)) await dm.delete(`campaigns/${seed.campaignId}/questboards/${board.id}`);
        await dm.dispose();
    });
});
