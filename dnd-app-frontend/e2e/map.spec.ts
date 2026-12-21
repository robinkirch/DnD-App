import type { Page } from '@playwright/test';
import { TOUR_IDS } from '@tavern/shared';
import { test, expect, asUser, openCampaign } from './fixtures/test';
import { T } from './fixtures/i18n';
import { Api, storageStateFor } from './fixtures/api';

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

/** Karte über die Auswahl öffnen; die Suche klappt alle Ordner auf (eine Karte kann in mehreren stehen). */
async function openMap(page: Page, name: string) {
    await page.getByTestId('map-picker').click();
    await page.getByTestId('map-search').fill(name);
    await page.getByTestId('map-card').filter({ hasText: name }).first().click();
    await expect(page.getByTestId('map-picker-panel')).toHaveCount(0);
    await expect(page.getByTestId('map-title')).toHaveText(name);
}

const RAIL_BUTTON = { figures: 'map-rail-figures', pen: 'map-tool-pen', eraser: 'map-tool-eraser', fog: 'map-rail-fog' } as const;

/** Fächer der Werkzeugleiste öffnen (ein Klick auf einen offenen würde ihn schließen). */
async function openRail(page: Page, panel: keyof typeof RAIL_BUTTON, tab?: 'monsters' | 'players' | 'symbols') {
    const flyout = page.locator(`[data-testid="map-rail-panel"][data-rail-panel="${panel}"]`);
    if (!(await flyout.isVisible())) await page.getByTestId(RAIL_BUTTON[panel]).click();
    await expect(flyout).toBeVisible();
    if (tab) await page.getByTestId(`map-figures-${tab}`).click();
}

/** Fächer schließen, das Werkzeug bleibt gewählt (der Fächer verdeckt den linken Teil der Karte). */
async function closeRail(page: Page) {
    await page.getByTestId('map-rail-close').click();
    await expect(page.getByTestId('map-rail-panel')).toHaveCount(0);
}

async function dragStampToCanvas(page: Page, stamp: string) {
    // Maus-Koordinaten gelten nur im sichtbaren Bereich: Karte (und damit die Werkzeugleiste daneben) mittig ins Bild holen
    await page.getByTestId('map-canvas').evaluate(el => el.scrollIntoView({ block: 'center' }));
    const source = await page.getByTestId(`map-stamp-${stamp}`).boundingBox();
    const target = await page.getByTestId('map-canvas').boundingBox();
    if (!source || !target) throw new Error('Stempel oder Karte nicht sichtbar');
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + target.width * 0.75, target.y + target.height * 0.4, { steps: 12 });
    await page.mouse.up();
}

/** Linie auf der Karte ziehen (Anteile der Kartengröße), z. B. mit Stift oder Radierer. */
async function dragOnCanvas(page: Page, from: [number, number], to: [number, number]) {
    await page.getByTestId('map-canvas').evaluate(el => el.scrollIntoView({ block: 'center' }));
    const box = await page.getByTestId('map-canvas').boundingBox();
    if (!box) throw new Error('Karte nicht sichtbar');
    await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1]);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 15 });
    await page.mouse.up();
}

const strokesOf = async (campaignId: string) => {
    const dm = await Api.as('dm');
    const maps = await dm.get<any>(`campaigns/${campaignId}/maps`);
    const map = maps.maps.find((m: any) => m.name === MAP_NAME);
    const strokes = await dm.get<any[]>(`campaigns/${campaignId}/maps/${map.id}/strokes`);
    await dm.dispose();
    return strokes;
};

test.describe('Karte (DM)', () => {
    asUser('dm');

    test('DM lädt eine Karte hoch, sperrt sie und nimmt Spieler mit und setzt Markierungen', async ({ page, seed }) => {
        await openMapTab(page, seed.campaignId);
        await expect(page.getByTestId('map-empty')).toBeVisible();
        await page.getByTestId('map-add').click();
        const dialog = page.getByTestId('map-form-dialog');
        await dialog.getByTestId('map-name').fill(MAP_NAME);
        await dialog.getByTestId('map-file').setInputFiles({ name: 'karte.png', mimeType: 'image/png', buffer: PNG });

        // Stempelgröße: Muster-Stempel an der Ecke größer ziehen, danach genau 10 Stempel in der Breite
        const sample = dialog.getByTestId('map-sample');
        await expect(sample).toBeVisible();
        await dialog.getByTestId('map-sample-handle').evaluate(el => el.scrollIntoView({ block: 'center' }));
        const before = (await sample.boundingBox())!;
        const grip = (await dialog.getByTestId('map-sample-handle').boundingBox())!;
        await page.mouse.move(grip.x + 12, grip.y + 12);
        await page.mouse.down();
        await page.mouse.move(grip.x + 52, grip.y + 52, { steps: 6 });
        await page.mouse.up();
        const after = (await sample.boundingBox())!;
        expect(after.width - before.width).toBeGreaterThan(30);
        expect(Math.abs(after.x - before.x)).toBeLessThan(2);
        await dialog.getByTestId('map-stamps-across').fill('10');
        // Neue Karten öffnen danach den Karteneditor (Haken ist gesetzt); ohne Änderung schließt er sofort
        await expect(dialog.getByTestId('map-open-editor')).toBeChecked();
        await dialog.getByTestId('map-form-submit').click();
        await expect(dialog).toBeHidden({ timeout: 20_000 });
        await expect(page.getByTestId('map-editor')).toBeVisible();
        await page.getByTestId('editor-close').click();
        await expect(page.getByTestId('map-editor')).toBeHidden();
        await expect(page.getByTestId('map-title')).toHaveText(MAP_NAME);

        // Sperren und wieder freigeben; gesperrt lässt sich niemand mitnehmen
        await page.getByTestId('map-lock').click();
        await expect(page.getByTestId('map-lock')).toHaveAttribute('data-state', 'checked');
        await expect(page.getByTestId('map-bring')).toBeDisabled();
        await page.getByTestId('map-lock').click();
        await expect(page.getByTestId('map-bring')).toBeEnabled();

        // Stempel per Tastatur (Mitte) und per Ziehen
        await openRail(page, 'figures', 'symbols');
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
        expect(map.locked).toBe(false);
        expect(map.stampSize).toBeCloseTo(0.1, 5);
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
        await openMap(page, MAP_NAME);
        await page.getByTestId('map-more').click();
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

    test('DM stellt eine Spielerfigur auf die Karte, sie springt beim Verschieben nicht zurück', async ({ page, seed }) => {
        await openMapTab(page, seed.campaignId);
        await openMap(page, MAP_NAME);
        await page.getByTestId('map-canvas').evaluate(el => el.scrollIntoView({ block: 'center' }));
        await openRail(page, 'figures', 'players');
        const anna = page.locator('[data-testid="map-player"][data-username="e2e-anna"]');
        const target = (await page.getByTestId('map-canvas').boundingBox())!;
        const dragAnna = async (x: number, y: number) => {
            const source = (await anna.boundingBox())!;
            await page.mouse.move(source.x + 20, source.y + source.height / 2);
            await page.mouse.down();
            await page.mouse.move(target.x + target.width * x, target.y + target.height * y, { steps: 10 });
            await page.mouse.up();
        };
        await dragAnna(0.55, 0.7);
        const token = page.locator('[data-testid="map-marker"][data-marker-type="player"]');
        await expect(token).toHaveCount(1);

        // Langsame Antwort: nach dem Loslassen darf kein einziges Bild die alte Stelle zeigen
        await page.route('**/markers/*', async route => { await new Promise(r => setTimeout(r, 800)); await route.continue(); });
        const box = (await token.boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 - 60, { steps: 8 });
        await token.evaluate(el => {
            const holder = el.parentElement!;
            const seen = ((window as any).seenLeft = new Set<string>());
            const watch = () => { seen.add(holder.style.left); requestAnimationFrame(watch); };
            watch();
        });
        const saved = page.waitForResponse(r => r.request().method() === 'PATCH' && r.url().includes('/markers/'));
        await page.mouse.up();
        await saved;
        await page.waitForTimeout(500);
        expect(await page.evaluate(() => (window as any).seenLeft.size)).toBe(1);
        const moved = (await token.boundingBox())!;
        expect(Math.abs(moved.x - box.x - 120)).toBeLessThan(3);
        await page.unroute('**/markers/*');

        // Erneut aus der Leiste ziehen setzt eine zweite Figur desselben Spielers
        await dragAnna(0.85, 0.75);
        await expect(token).toHaveCount(2);
    });

    test('Karte im eigenen Tab: Stempel, Zeichnen und Sprung zum Questbrett', async ({ page, seed, context }) => {
        await openMapTab(page, seed.campaignId);
        await openMap(page, MAP_NAME);
        const popupPromise = context.waitForEvent('page');
        await page.getByTestId('map-open-tab').click();
        const popup = await popupPromise;
        await expect(popup.getByTestId('map-page')).toBeVisible();
        await expect(popup.getByTestId('map-title')).toHaveText(MAP_NAME);
        await expect(popup.getByTestId('map-tool-rail')).toBeVisible();
        await expect(popup.locator('[data-testid="map-marker"][data-marker-type="player"]')).toHaveCount(2);
        await expect(popup.getByTestId('app-footer')).toHaveCount(0);

        // Die Karte liegt auf dem Tisch: ganz herauszoomen und zurück, hell/dunkel, Werkzeuge ausblenden
        const canvas = popup.getByTestId('map-canvas');
        await expect(canvas).toHaveAttribute('data-table', 'true');
        await expect(canvas).toHaveAttribute('data-zoom', '1.000');
        await popup.getByRole('button', { name: T('Show whole table') }).click();
        await expect.poll(async () => Number(await canvas.getAttribute('data-zoom'))).toBeLessThan(0.7);
        // Tageszeit/Wetter/Datum in der Kopfleiste, Charakterbogen als Blatt auf dem Tisch öffnet ein Fenster
        await expect(popup.getByTestId('tracker-now-time')).toBeVisible();
        await expect(popup.getByTestId('tracker-now-date')).toBeVisible();
        await popup.getByTestId('map-table-sheet').click();
        // Bogen-Fenster: ein Bereich je Seite, Pfeile blättern, Knopf oben rechts trennt den Bereich ab, Lage bleibt nach dem Neuladen
        await expect(popup.getByTestId('sheet-section')).toBeVisible();
        const firstSection = await popup.getByTestId('sheet-window-body').getAttribute('data-section');
        await popup.getByTestId('sheet-window-next').click();
        await expect(popup.getByTestId('sheet-window-body')).not.toHaveAttribute('data-section', firstSection ?? '');
        const detachedSection = await popup.getByTestId('sheet-window-body').getAttribute('data-section');
        await popup.getByTestId('sheet-window-detach').click();
        await expect(popup.getByTestId('sheet-part')).toHaveCount(1);
        await expect(popup.getByTestId('sheet-window-detach')).toBeDisabled();
        await popup.reload();
        await expect(popup.getByTestId('sheet-window')).toBeVisible();
        await expect(popup.getByTestId('sheet-part')).toHaveCount(1);
        await expect(popup.getByTestId('sheet-window-body')).toHaveAttribute('data-section', detachedSection ?? '');
        await popup.getByTestId('sheet-part-close').click();
        await expect(popup.getByTestId('sheet-part')).toHaveCount(0);
        await popup.getByTestId('sheet-window-close').click();
        await expect(popup.getByTestId('sheet-window')).toHaveCount(0);
        await expect(popup.getByTestId('map-table-sheet')).toHaveAttribute('data-phase', 'sealed');

        // Bücher auf den Beistelltischen: Notizen & Bücher, NPCs & Monster – Liste, Eintrag öffnen, zurück, schließen
        for (const kind of ['notes', 'bestiary']) {
            await popup.locator(`[data-testid="map-table-book"][data-book="${kind}"]`).click();
            const bookWindow = popup.getByTestId('book-window').filter({ has: popup.locator(`[data-testid="book-window-body"][data-book="${kind}"]`) });
            await expect(bookWindow).toBeVisible();
            await expect(bookWindow.getByTestId('book-entry').first().or(bookWindow.getByTestId('book-empty'))).toBeVisible();
            if (await bookWindow.getByTestId('book-entry').count()) {
                const name = await bookWindow.getByTestId('book-entry').first().getAttribute('data-name');
                await bookWindow.getByTestId('book-search').fill(name ?? '');
                await bookWindow.getByTestId('book-entry').first().click();
                await expect(bookWindow.getByTestId('book-detail')).toContainText(name ?? '');
                await bookWindow.getByTestId('book-back').click();
                await expect(bookWindow.getByTestId('book-entry').first()).toBeVisible();
            }
            await bookWindow.getByTestId('book-window-close').click();
            await expect(bookWindow).toHaveCount(0);
        }

        // Eigenes Symbol: suchen, Farbe wählen, landet als Siegel in der Kartenmitte
        await popup.getByRole('button', { name: T('Show whole map') }).click();
        await openRail(popup, 'figures', 'symbols');
        await popup.getByTestId('map-stamp-icon').click();
        await popup.getByTestId('icon-search').fill('Drache');
        await popup.locator('[data-testid="icon-option"][data-icon="dragon-head"]').click();
        await popup.getByTestId('icon-color-2f6fb8').click();
        await expect(popup.getByTestId('icon-selected')).toHaveText('Drache');
        await popup.getByTestId('icon-confirm').click();
        await expect(popup.locator('[data-testid="map-marker"][data-marker-type="icon"]')).toHaveCount(1);
        await expect(popup.getByTestId('marker-label')).toHaveValue('Drache');
        await expect(popup.getByTestId('marker-change-icon')).toBeVisible();
        await popup.getByTestId('marker-delete').click();
        await popup.getByRole('button', { name: T('Confirm') }).click();
        await expect(popup.locator('[data-testid="map-marker"][data-marker-type="icon"]')).toHaveCount(0);
        await popup.getByRole('button', { name: T('Show whole map') }).click();
        await expect(canvas).toHaveAttribute('data-zoom', '1.000');
        const mode = await popup.locator('html').getAttribute('data-tavern');
        await popup.getByTestId('theme-toggle').click();
        await expect(popup.locator('html')).toHaveAttribute('data-tavern', mode === 'dark' ? 'light' : 'dark');
        await popup.getByTestId('map-toggle-tools').click();
        await expect(popup.getByTestId('map-tool-rail')).toBeHidden();
        await popup.getByTestId('map-toggle-tools').click();
        const boardPromise = context.waitForEvent('page');
        await popup.getByTestId('map-quests-board').filter({ hasText: BOARD_NAME }).click();
        const board = await boardPromise;
        await expect(board.getByRole('tab', { name: new RegExp(BOARD_NAME) })).toHaveAttribute('aria-selected', 'true');
        await board.close();
        await popup.close();
    });

    test('DM malt auf der Karte und nimmt den letzten Strich zurück', async ({ page, seed }) => {
        await openMapTab(page, seed.campaignId);
        await openMap(page, MAP_NAME);
        await openRail(page, 'pen');
        await page.getByTestId('map-pen-color-2f6fb8').click();
        await page.getByTestId('map-pen-width').fill('80');
        await closeRail(page);
        await dragOnCanvas(page, [0.15, 0.2], [0.85, 0.22]);
        await expect(page.getByTestId('map-stroke')).toHaveCount(1);
        await dragOnCanvas(page, [0.2, 0.85], [0.4, 0.9]);
        await expect(page.getByTestId('map-stroke')).toHaveCount(2);
        await openRail(page, 'pen');
        await expect(page.getByTestId('map-draw-undo')).toBeEnabled();
        await page.getByTestId('map-draw-undo').click();
        await expect(page.getByTestId('map-stroke')).toHaveCount(1);

        await expect.poll(async () => (await strokesOf(seed.campaignId)).map(s => [s.color, s.width])).toEqual([['#2f6fb8', 'thick']]);
        // Bewegen-Werkzeug: Markierungen sind wieder anklickbar
        await page.getByTestId('map-tool-move').click();
        await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-tool', 'move');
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
        // Spielerfiguren sieht sie, setzen darf sie nur der DM
        await expect(page.locator('[data-testid="map-marker"][data-marker-type="player"]')).toHaveCount(2);
        await openRail(page, 'figures');
        await expect(page.getByTestId('map-player')).toHaveCount(0);
        await expect(page.getByTestId('map-figures-monsters')).toHaveCount(0);

        // Spieler dürfen anfangs nur Fahne und Rätsel
        await expect(page.getByTestId('map-stamp-battle')).toHaveCount(0);
        await expect(page.getByTestId('map-stamp-icon')).toHaveCount(0);
        await dragStampToCanvas(page, 'flag');
        const flag = page.locator('[data-testid="map-marker"][data-marker-type="flag"]');
        await expect(flag).toBeVisible();

        await closeRail(page);

        // Fremde Markierung: nur ansehen
        await page.locator('[data-testid="map-marker"][data-marker-label="Velmar"]').click();
        await expect(page.getByTestId('marker-panel').getByTestId('marker-label')).toBeDisabled();
        await expect(page.getByTestId('marker-delete')).toHaveCount(0);

        // Zeichnungen: Anna sieht den Strich des DM, malt selbst und radiert den fremden Strich weg
        await expect(page.locator('[data-testid="map-stroke"][data-stroke-mine="false"]')).toHaveCount(1);
        await openRail(page, 'pen');
        await expect(page.getByTestId('map-draw-clear')).toHaveCount(0);
        await closeRail(page);
        await dragOnCanvas(page, [0.15, 0.85], [0.45, 0.8]);
        await expect(page.locator('[data-testid="map-stroke"][data-stroke-mine="true"]')).toHaveCount(1);
        await openRail(page, 'eraser');
        await closeRail(page);
        await dragOnCanvas(page, [0.5, 0.08], [0.5, 0.35]);
        await expect(page.locator('[data-testid="map-stroke"][data-stroke-mine="false"]')).toHaveCount(0);
        await expect(page.locator('[data-testid="map-stroke"][data-stroke-mine="true"]')).toHaveCount(1);
        await expect.poll(async () => (await strokesOf(seed.campaignId)).length).toBe(1);
        await page.getByTestId('map-tool-move').click();

        // Präsenz: Anna ist auf der Karte
        await expect(page.locator('[data-testid="map-presence-avatar"][data-username="e2e-anna"]').first()).toBeVisible({ timeout: 15_000 });
    });

    test('Kriegsnebel: Spielerin sieht nur Aufgedecktes, der DM wischt Stellen frei', async ({ page, browser, seed }) => {
        const context = await browser.newContext({ storageState: storageStateFor('dm') });
        const dmPage = await context.newPage();
        await openMapTab(dmPage, seed.campaignId);
        await openMap(dmPage, MAP_NAME);
        await openRail(dmPage, 'fog');
        await dmPage.getByTestId('map-fog-mode-dm').click();
        await expect(dmPage.getByTestId('map-fog')).toHaveAttribute('data-ready', 'true');

        // Aussehen für die Spieler ändern
        await dmPage.getByTestId('map-fog-style').click();
        await dmPage.getByTestId('fog-style-hue').fill('150');
        await dmPage.getByTestId('fog-style-direction').selectOption('90');

        // Alles verdeckt: Markierung des DM und Spielerfiguren fehlen, die eigene Fahne bleibt; Bild mit eingerechnetem Nebel, darüber die Animation
        await openMapTab(page, seed.campaignId);
        const velmar = page.locator('[data-testid="map-marker"][data-marker-label="Velmar"]');
        await expect(page.locator('[data-testid="map-marker"][data-marker-type="flag"]')).toBeVisible();
        await expect(page.locator('[data-testid="map-marker"][data-marker-type="player"]')).toHaveCount(0);
        await expect(page.getByTestId('map-player-fog')).toBeVisible();
        await expect.poll(async () => { const dm = await Api.as('dm'); const { maps } = await dm.get<any>(`campaigns/${seed.campaignId}/maps`); await dm.dispose(); return maps.find((m: any) => m.name === MAP_NAME).fogStyle; }).toMatchObject({ hue: 150, saturation: 45, direction: 90 });
        await expect(velmar).toHaveCount(0);
        await expect(page.getByTestId('map-fog-toolbar')).toHaveCount(0);
        // Kacheln mit geprüftem Nebel (`/t/f/`), nie das ganze Bild; nach dem Freiwischen kommen neue
        await expect(page.getByTestId('map-tiles')).toBeVisible({ timeout: 15_000 });
        const freshTile = page.waitForResponse(r => r.url().includes('/images/t/f/') && r.ok(), { timeout: 30_000 });

        // Mitte freiwischen (dort steht „Velmar“) → Spielerin sieht die Markierung und ein neues Bild
        await dmPage.getByTestId('map-fog-reveal').click();
        await dmPage.getByTestId('map-fog-brush').fill('20');
        await closeRail(dmPage);
        await dragOnCanvas(dmPage, [0.45, 0.5], [0.55, 0.5]);
        await expect(velmar).toBeVisible({ timeout: 15_000 });
        await freshTile;

        // Wieder verdecken
        await openRail(dmPage, 'fog');
        await dmPage.getByTestId('map-fog-cover').click();
        await closeRail(dmPage);
        await dragOnCanvas(dmPage, [0.4, 0.5], [0.6, 0.5]);
        await expect(velmar).toHaveCount(0, { timeout: 15_000 });
        await context.close();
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

test.describe('Karteneditor', () => {
    const EDITOR_MAP = 'E2E Gewölbe';
    asUser('dm');

    /** Punkt im Editor (Anteile der Zeichenfläche). */
    const editorPoint = async (page: Page, fx: number, fy: number): Promise<[number, number]> => {
        const box = (await page.getByTestId('editor-canvas').boundingBox())!;
        return [box.x + box.width * fx, box.y + box.height * fy];
    };
    const sceneOf = async (campaignId: string, as: 'dm' | 'anna' = 'dm') => {
        const api = await Api.as(as);
        const maps = await api.get<any>(`campaigns/${campaignId}/maps`);
        const map = maps.maps.find((m: any) => m.name === EDITOR_MAP);
        const scene = as === 'dm' ? await api.get<any>(`campaigns/${campaignId}/maps/${map.id}/scene`) : null;
        const denied = as === 'anna' ? await api.raw('get', `campaigns/${campaignId}/maps/${map.id}/scene`) : null;
        await api.dispose();
        return { map, scene, deniedStatus: denied?.status() ?? null };
    };

    test('DM lädt eine Karte hoch, misst den Maßstab, stellt ein Raster ein und zeichnet Wände, Tür und Raum', async ({ page, seed }) => {
        await openMapTab(page, seed.campaignId);
        // Ohne Karten steht der Knopf direkt da, sonst unten in der Kartenauswahl
        await expect(page.getByTestId('map-picker').or(page.getByTestId('map-empty'))).toBeVisible();
        if (await page.getByTestId('map-picker').isVisible()) await page.getByTestId('map-picker').click();
        await page.getByTestId('map-add').click();
        const dialog = page.getByTestId('map-form-dialog');
        await dialog.getByTestId('map-name').fill(EDITOR_MAP);
        await dialog.getByTestId('map-file').setInputFiles({ name: 'gewoelbe.png', mimeType: 'image/png', buffer: PNG });
        await dialog.getByTestId('map-form-submit').click();
        const editor = page.getByTestId('map-editor');
        await expect(editor).toBeVisible({ timeout: 20_000 });
        await expect(editor.getByTestId('editor-wall-count')).toBeVisible();

        // Maßstab: Strecke ziehen, Länge eingeben → danach Breite der Karte direkt auf 30 m setzen
        await editor.getByTestId('editor-tool-measure').click();
        await page.mouse.move(...await editorPoint(page, 0.3, 0.8));
        await page.mouse.down();
        await page.mouse.move(...await editorPoint(page, 0.5, 0.8), { steps: 6 });
        await page.mouse.up();
        await editor.getByTestId('editor-measure-length').fill('6');
        await editor.getByTestId('editor-measure-apply').click();
        await expect(editor.getByTestId('editor-width-units')).not.toHaveValue('');
        await editor.getByTestId('editor-width-units').fill('30');

        // Raster: 1,5-m-Felder, für alle sichtbar
        await editor.getByTestId('editor-grid-show').click();
        await editor.getByTestId('editor-grid-size').fill('1.5');
        await expect(editor.getByTestId('editor-grid-cells')).toHaveValue('20');
        await expect(editor.getByTestId('map-grid')).toBeVisible();

        // Linienzug mit zwei Wänden, dann eine Tür in die erste Wand (teilt sie)
        await editor.getByTestId('editor-tool-line').click();
        await page.mouse.click(...await editorPoint(page, 0.3, 0.4));
        await page.mouse.click(...await editorPoint(page, 0.7, 0.4));
        await page.mouse.click(...await editorPoint(page, 0.7, 0.7));
        await page.keyboard.press('Enter');
        await expect(editor.getByTestId('editor-wall')).toHaveCount(2);
        await editor.getByTestId('editor-kind-door').click();
        await page.mouse.move(...await editorPoint(page, 0.45, 0.4));
        await expect(editor.getByTestId('editor-snap')).toHaveAttribute('data-snap', 'wall');
        await page.mouse.click(...await editorPoint(page, 0.45, 0.4));
        await page.mouse.click(...await editorPoint(page, 0.5, 0.4));
        await page.keyboard.press('Enter');
        await expect(editor.locator('[data-testid="editor-wall"][data-kind="door"]')).toHaveCount(1);
        await expect(editor.getByTestId('editor-wall')).toHaveCount(4);

        // Raum (vier Wände), Rückgängig und Wiederholen
        await editor.getByTestId('editor-kind-wall').click();
        await editor.getByTestId('editor-tool-room').click();
        await page.mouse.move(...await editorPoint(page, 0.15, 0.55));
        await page.mouse.down();
        await page.mouse.move(...await editorPoint(page, 0.25, 0.7), { steps: 6 });
        await page.mouse.up();
        await expect(editor.getByTestId('editor-wall')).toHaveCount(8);
        await editor.getByTestId('editor-undo').click();
        await expect(editor.getByTestId('editor-wall')).toHaveCount(4);
        await editor.getByTestId('editor-redo').click();
        await expect(editor.getByTestId('editor-wall')).toHaveCount(8);

        // Tür auswählen und verschließen
        await editor.getByTestId('editor-tool-select').click();
        await page.mouse.click(...await editorPoint(page, 0.475, 0.4));
        await expect(editor.getByTestId('editor-selection')).toContainText(T('Selected wall'));
        await editor.getByTestId('editor-door-locked').click();

        await editor.getByTestId('editor-save').click();
        await expect(editor).toHaveAttribute('data-dirty', 'false', { timeout: 15_000 });
        await expect(editor).toHaveAttribute('data-saving', 'false');
        await editor.getByTestId('editor-close').click();
        await expect(editor).toBeHidden();
        await expect(page.getByTestId('map-canvas').getByTestId('map-grid')).toBeVisible();

        const { scene } = await sceneOf(seed.campaignId);
        expect(scene.scale).toMatchObject({ unit: 'm', widthUnits: 30 });
        expect(scene.grid).toMatchObject({ show: true, size: 1.5 });
        expect(scene.walls.map((w: any) => w.kind).sort()).toEqual(['door', 'wall', 'wall', 'wall', 'wall', 'wall', 'wall', 'wall']);
        expect(scene.walls.find((w: any) => w.kind === 'door').door).toEqual({ state: 'locked', secret: false });
    });

    test('Ungespeicherte Änderungen: Schließen fragt nach', async ({ page, seed }) => {
        await openMapTab(page, seed.campaignId);
        await openMap(page, EDITOR_MAP);
        await page.getByTestId('map-more').click();
        await page.getByTestId('map-editor-open').click();
        const editor = page.getByTestId('map-editor');
        await expect(editor.getByTestId('editor-wall')).toHaveCount(8);
        await editor.getByTestId('editor-tool-select').click();
        await page.mouse.click(...await editorPoint(page, 0.475, 0.4));
        await page.keyboard.press('Delete');
        await expect(editor.getByTestId('editor-wall')).toHaveCount(7);
        await editor.getByTestId('editor-close').click();
        await page.getByRole('button', { name: T('Confirm') }).click();
        await expect(editor).toBeHidden();
        expect((await sceneOf(seed.campaignId)).scene.walls).toHaveLength(8);
    });

    test('Touren: Karte und Karteneditor starten beim ersten Besuch, optionale Schritte tragen ein Abzeichen', async ({ page, seed }) => {
        const dm = await Api.as('dm');
        const others = TOUR_IDS.filter(id => id !== 'map' && id !== 'mapEditor');
        await dm.patch('me/onboarding', { resetTours: true });
        await dm.patch('me/onboarding', { completedTours: others });
        const popover = page.locator('.driver-popover');
        const closeTour = async () => {
            await popover.locator('.driver-popover-close-btn').click();
            await expect(page.locator('body')).not.toHaveClass(/driver-active/);
        };
        try {
            await openMapTab(page, seed.campaignId);
            await expect(popover.locator('.driver-popover-title')).toHaveText(T('Maps'), { timeout: 15_000 });
            await closeTour();

            await openMap(page, EDITOR_MAP);
            await page.getByTestId('map-more').click();
            await page.getByTestId('map-editor-open').click();
            const editor = page.getByTestId('map-editor');
            await expect(editor.getByTestId('editor-section-badge').first()).toHaveAttribute('data-badge', 'recommended');
            await expect(popover.locator('.driver-popover-title')).toHaveText(T('Map editor'), { timeout: 15_000 });
            await popover.getByRole('button', { name: T('Next'), exact: true }).click();
            await expect(popover.locator('.tavern-tour-badge')).toHaveAttribute('data-badge', 'recommended');
            await popover.getByRole('button', { name: T('Next'), exact: true }).click();
            await expect(popover.locator('.tavern-tour-badge')).toHaveAttribute('data-badge', 'optional');
            await expect(popover.locator('.driver-popover-title')).toContainText(T('Grid'));
            await closeTour();
            await expect.poll(async () => (await dm.get<any>('me/onboarding')).completedTours).toEqual(expect.arrayContaining(['map', 'mapEditor']));

            // „?“ im Editor startet die Tour erneut, danach bleibt der Editor bedienbar
            await editor.getByTestId('editor-help').click();
            await expect(popover.locator('.driver-popover-title')).toHaveText(T('Map editor'));
            await closeTour();
            await editor.getByTestId('editor-tool-room').click();
            await expect(editor.getByTestId('editor-canvas')).toHaveAttribute('data-tool', 'room');
            await editor.getByTestId('editor-close').click();
            await expect(editor).toBeHidden();
        } finally {
            await dm.patch('me/onboarding', { completedTours: [...TOUR_IDS] });
            await dm.dispose();
        }
    });

    test.describe('Spielerin', () => {
        asUser('anna');
        test('sieht das Raster, aber keine Wände', async ({ page, seed }) => {
            await openMapTab(page, seed.campaignId);
            await openMap(page, EDITOR_MAP);
            await expect(page.getByTestId('map-canvas').getByTestId('map-grid')).toBeVisible();
            await expect(page.getByTestId('map-more')).toHaveCount(0);
            const { map, deniedStatus } = await sceneOf(seed.campaignId, 'anna');
            expect(map.wallCount).toBe(0);
            expect(map.grid).toMatchObject({ show: true });
            expect(deniedStatus).toBe(403);
        });
    });

    test.afterAll(async ({ seed }) => {
        const dm = await Api.as('dm');
        const maps = await dm.get<any>(`campaigns/${seed.campaignId}/maps`);
        for (const map of maps.maps.filter((m: any) => m.name === EDITOR_MAP)) await dm.delete(`campaigns/${seed.campaignId}/maps/${map.id}`);
        await dm.dispose();
    });
});

test.describe('Soundboard', () => {
    const SOUND_MAP = 'E2E Wasserfall';
    asUser('dm');

    /** Kleinste gültige WAV-Datei (1 s Stille). */
    const wav = () => {
        const data = Buffer.alloc(16000);
        const header = Buffer.alloc(44);
        header.write('RIFF', 0); header.writeUInt32LE(36 + data.length, 4); header.write('WAVE', 8);
        header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
        header.writeUInt32LE(8000, 24); header.writeUInt32LE(16000, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
        header.write('data', 36); header.writeUInt32LE(data.length, 40);
        return Buffer.concat([header, data]);
    };

    test('DM lädt einen Sound hoch, legt ihn auf die Karte, die Spielerin sieht die Schallwellen', async ({ page, browser, seed }) => {
        const dm = await Api.as('dm');
        await dm.post(`campaigns/${seed.campaignId}/maps`, { name: SOUND_MAP, image: `data:image/png;base64,${PNG.toString('base64')}` });
        await dm.dispose();

        await openMapTab(page, seed.campaignId);
        await openMap(page, SOUND_MAP);
        await page.getByTestId('soundboard-toggle').click();
        await page.getByTestId('soundboard-file').setInputFiles({ name: 'wasserfall.wav', mimeType: 'audio/wav', buffer: wav() });
        const row = page.locator('[data-testid="soundboard-sound"][data-sound-name="wasserfall"]');
        await expect(row).toBeVisible({ timeout: 20_000 });

        // Auf die Karte ziehen → Quelle läuft sofort
        // Liste mittig ins Bild holen (oben liegt die Kopfzeile), abgelegt wird im sichtbaren Teil der Karte darunter
        await row.getByTestId('soundboard-drag').evaluate(el => el.scrollIntoView({ block: 'center' }));
        const source = await row.getByTestId('soundboard-drag').boundingBox();
        const target = await page.getByTestId('map-canvas').boundingBox();
        const viewport = page.viewportSize();
        if (!source || !target || !viewport) throw new Error('Sound oder Karte nicht sichtbar');
        const dropY = Math.min(target.y + target.height * 0.6, viewport.height - 40);
        await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
        await page.mouse.down();
        await page.mouse.move(target.x + target.width * 0.75, dropY, { steps: 12 });
        await page.mouse.up();
        const sound = page.getByTestId('map-sound');
        await expect(sound).toHaveAttribute('data-playing', 'true');

        // Beschriftung setzen
        await page.getByTestId('map-sound-icon').click();
        const panel = page.getByTestId('sound-emitter-panel');
        await panel.getByTestId('sound-emitter-label').fill('Wasserfall');
        await panel.getByTestId('sound-emitter-label').press('Enter');
        await expect(sound).toHaveAttribute('data-sound-label', 'Wasserfall');

        // Spielerin sieht die laufende Quelle mit Wellen
        const context = await browser.newContext({ storageState: storageStateFor('anna') });
        const anna = await context.newPage();
        await openMapTab(anna, seed.campaignId);
        await openMap(anna, SOUND_MAP);
        await expect(anna.getByTestId('map-sound-waves')).toHaveCount(1, { timeout: 15_000 });
        await expect(anna.getByTestId('map-sound')).toHaveAttribute('data-sound-label', 'Wasserfall');
        await expect(anna.getByTestId('soundboard')).toHaveCount(0);

        // DM stoppt → bei der Spielerin verschwindet die Quelle
        await panel.getByTestId('sound-emitter-toggle').click();
        await expect(sound).toHaveAttribute('data-playing', 'false');
        await expect(anna.getByTestId('map-sound')).toHaveCount(0, { timeout: 15_000 });

        // Soundboard für alle: Spielerin hört etwas (Lautstärke-Knopf erscheint)
        await row.getByTestId('soundboard-play').click();
        await expect(anna.getByTestId('sound-control')).toHaveAttribute('data-audible', 'true', { timeout: 15_000 });
        await page.getByTestId('soundboard-stop-all').click();
        await expect(anna.getByTestId('sound-control')).toHaveCount(0, { timeout: 15_000 });
        await context.close();
    });

    test.afterAll(async ({ seed }) => {
        const dm = await Api.as('dm');
        const maps = await dm.get<any>(`campaigns/${seed.campaignId}/maps`);
        for (const map of maps.maps.filter((m: any) => m.name === SOUND_MAP)) await dm.delete(`campaigns/${seed.campaignId}/maps/${map.id}`);
        const state = await dm.get<any>(`campaigns/${seed.campaignId}/sounds`);
        for (const sound of state.sounds) await dm.delete(`campaigns/${seed.campaignId}/sounds/${sound.id}`);
        await dm.dispose();
    });
});
