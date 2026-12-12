import type { Browser, Page } from '@playwright/test';
import { test, expect, asUser, openCampaign, openCharacterSection } from './fixtures/test';
import { Api, storageStateFor } from './fixtures/api';
import { T } from './fixtures/i18n';
import { USERS } from './fixtures/seed-data';

/**
 * Live-Updates (docs/live-updates.md): Änderungen anderer erscheinen ohne Neuladen.
 * Im Test-Build ist das Rückfall-Polling abgeschaltet (`NEXT_PUBLIC_LIVE_FALLBACK=off`),
 * bei stehendem Stream kommt die Änderung also nur über das Signal.
 */
const LIVE_TIMEOUT = 5000;

const api = async <T>(user: 'dm' | 'anna', fn: (a: Api) => Promise<T>) => {
    const client = await Api.as(user);
    try { return await fn(client); } finally { await client.dispose(); }
};

async function expectLive(page: Page) {
    await expect(page.getByTestId('live-status')).toHaveAttribute('data-status', 'live', { timeout: 10_000 });
    // Verbindungs-ID aus dem hello (= Request-ID des Streams) als Attribut, Sitzungs-ID beim Hover sichtbar
    await expect(page.getByTestId('live-status')).toHaveAttribute('data-connection-id', /.+/);
    await expect(page.getByTestId('live-status')).toHaveAttribute('data-session-id', /^[0-9a-f]{8}$/);
}

/** Kleines PNG (8×6 Pixel) als Kartenbild. */
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAEUlEQVR4nGPQiHLDihgGUgIA+AwlgfLWetcAAAAASUVORK5CYII=';

/** Karte mit einer Markierung des DM anlegen (für alle sichtbar, ohne Nebel); gibt eine Aufräum-Funktion zurück. */
async function withMap(campaignId: string, name: string) {
    const map = await api('dm', a => a.post<{ id: string }>(`campaigns/${campaignId}/maps`, { name, image: PNG }));
    const marker = await api('dm', a => a.post<{ id: string }>(`campaigns/${campaignId}/maps/${map.id}/markers`, { type: 'city', x: 0.3, y: 0.5, label: 'E2E Live-Stadt' }));
    return { mapId: map.id, markerId: marker.id, remove: () => api('dm', a => a.delete(`campaigns/${campaignId}/maps/${map.id}`)) };
}

async function openMap(page: Page, campaignId: string) {
    await openCampaign(page, campaignId);
    await page.getByTestId('tab-world').click();
    await page.getByTestId('tab-map').click();
    await expect(page.getByTestId('map-canvas')).toBeVisible();
}

async function pageAs(browser: Browser, user: 'dm' | 'anna') {
    const context = await browser.newContext({ storageState: storageStateFor(user) });
    return { page: await context.newPage(), close: () => context.close() };
}

test.describe('Live-Updates', () => {
    asUser('dm');

    test('Notiz einer Spielerin erscheint beim DM sofort und verschwindet beim Löschen', async ({ page, seed }) => {
        await openCampaign(page, seed.campaignId);
        await expectLive(page);
        await page.getByTestId('live-status').hover();
        await expect(page.getByTestId('live-status-id').first()).toContainText(await page.getByTestId('live-status').getAttribute('data-session-id') ?? '');
        await page.getByTestId('tab-notes').click();
        await expect(page.getByText('E2E Live-Notiz')).toHaveCount(0);

        const note = await api('anna', a => a.post<{ id: string }>(`campaigns/${seed.campaignId}/notes`, { title: 'E2E Live-Notiz' }));
        await expect(page.getByText('E2E Live-Notiz').first()).toBeVisible({ timeout: LIVE_TIMEOUT });

        await api('anna', a => a.delete(`campaigns/${seed.campaignId}/notes/${note.id}`));
        await expect(page.getByText('E2E Live-Notiz')).toHaveCount(0, { timeout: LIVE_TIMEOUT });
    });

    test('neues Questbrett des DM erscheint bei der Spielerin sofort', async ({ browser, seed }) => {
        const anna = await pageAs(browser, 'anna');
        try {
            await openCampaign(anna.page, seed.campaignId);
            await expectLive(anna.page);
            await anna.page.getByTestId('tab-world').click();
            await anna.page.getByTestId('tab-quest').click();
            await expect(anna.page.getByText('E2E Live-Brett')).toHaveCount(0);

            const board = await api('dm', a => a.post<{ id: string }>(`campaigns/${seed.campaignId}/questboards`, { cityName: 'E2E Live-Brett' }));
            await expect(anna.page.getByText('E2E Live-Brett').first()).toBeVisible({ timeout: LIVE_TIMEOUT });
            await api('dm', a => a.delete(`campaigns/${seed.campaignId}/questboards/${board.id}`));
            await expect(anna.page.getByText('E2E Live-Brett')).toHaveCount(0, { timeout: LIVE_TIMEOUT });
        } finally {
            await anna.close();
        }
    });

    test('Tracker-Änderung des DM lädt die Kampagne am Kartentisch der Spielerin sofort neu', async ({ browser, seed }) => {
        const anna = await pageAs(browser, 'anna');
        try {
            await anna.page.goto(`/campaigns/${seed.campaignId}/map`);
            await expectLive(anna.page);
            const campaign = await api('dm', a => a.get<any>(`campaigns/${seed.campaignId}`));
            // Das Signal „campaign“ lädt die Kampagne bei der Spielerin neu (Tracker, Tageszeit …)
            const reload = anna.page.waitForResponse(r => /\/campaigns\/[^/]+$/.test(new URL(r.url()).pathname) && r.request().method() === 'GET', { timeout: LIVE_TIMEOUT });
            await api('dm', a => a.patch(`campaigns/${seed.campaignId}/tracking`, { tracking: campaign.tracking ?? {} }));
            await reload;
        } finally {
            await anna.close();
        }
    });

    test('Präsenz: DM sieht, wer da ist und auf welcher Karte; Spieler sehen vom DM nur „online“', async ({ page, browser, seed }) => {
        const map = await withMap(seed.campaignId, 'E2E Live-Präsenz');
        const anna = await pageAs(browser, 'anna');
        try {
            await openCampaign(page, seed.campaignId);
            await expectLive(page);
            await page.getByTestId('tab-notes').click();
            const annaAvatar = page.locator(`[data-testid="presence-avatar"][data-username="${USERS.anna.username}"]`);
            await expect(annaAvatar).toHaveCount(0);

            await openMap(anna.page, seed.campaignId);
            await expectLive(anna.page);
            // Gleiche Kampagne = gleiche Sitzung, aber eigene Verbindungen
            const status = (p: Page) => p.getByTestId('live-status');
            expect(await status(anna.page).getAttribute('data-session-id')).toBe(await status(page).getAttribute('data-session-id'));
            expect(await status(anna.page).getAttribute('data-connection-id')).not.toBe(await status(page).getAttribute('data-connection-id'));
            await expect(annaAvatar).toBeVisible({ timeout: LIVE_TIMEOUT });
            await expect(annaAvatar).toHaveAttribute('data-map', map.mapId, { timeout: LIVE_TIMEOUT });
            await annaAvatar.hover();
            await expect(page.getByTestId('presence-tooltip').first()).toContainText(T('Map: {{name}}').replace('{{name}}', 'E2E Live-Präsenz'));
            await expect(page.getByTestId('presence-tooltip').first()).toContainText(T('Quests & Maps'));

            // Spielerin sieht den DM nur als „online“ (kein Reiter)
            const dmAvatar = anna.page.locator(`[data-testid="presence-avatar"][data-username="${USERS.dm.username}"]`);
            await expect(dmAvatar).toHaveAttribute('data-map', '');
            await dmAvatar.hover();
            await expect(anna.page.getByTestId('presence-tooltip').first()).toContainText(T('Online'));
            await expect(anna.page.getByTestId('presence-tooltip').first()).not.toContainText(T('Books & Notes'));

            await anna.close();
            await expect(annaAvatar).toHaveCount(0, { timeout: LIVE_TIMEOUT });
        } finally {
            await anna.close().catch(() => undefined);
            await map.remove();
        }
    });

    test('Markierung ziehen: die Spielerin sieht sie wandern, bevor der DM loslässt', async ({ page, browser, seed }) => {
        const map = await withMap(seed.campaignId, 'E2E Live-Ziehen');
        const anna = await pageAs(browser, 'anna');
        try {
            await openMap(page, seed.campaignId);
            await openMap(anna.page, seed.campaignId);
            await expectLive(page);
            await expectLive(anna.page);
            const marker = (p: Page) => p.locator('[data-testid="map-marker"][data-marker-label="E2E Live-Stadt"]');
            await expect(marker(anna.page)).toBeVisible();
            const before = await marker(anna.page).boundingBox();

            // hover() scrollt und fährt die Maus auf die Mitte; Koordinaten erst danach lesen
            await marker(page).hover();
            const box = (await marker(page).boundingBox())!;
            const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
            await page.mouse.move(start.x, start.y);
            await page.mouse.down();
            await expect(page.getByTestId('marker-panel')).toBeVisible();
            for (let i = 1; i <= 10; i++) {
                await page.mouse.move(start.x + i * 15, start.y + i * 4);
                await page.waitForTimeout(120);
            }
            // noch nicht losgelassen: bei der Spielerin bewegt sie sich schon
            await expect(anna.page.locator('[data-remote-drag="true"]')).toHaveCount(1, { timeout: LIVE_TIMEOUT });
            await expect.poll(async () => ((await marker(anna.page).boundingBox())?.x ?? 0) - (before?.x ?? 0), { timeout: LIVE_TIMEOUT }).toBeGreaterThan(20);
            await page.mouse.up();

            // gespeichert: Zwischenstand entfällt, die Markierung bleibt an der neuen Stelle
            await expect(anna.page.locator('[data-remote-drag="true"]')).toHaveCount(0, { timeout: LIVE_TIMEOUT });
            const markers = await api('dm', a => a.get<any[]>(`campaigns/${seed.campaignId}/maps/${map.mapId}/markers`));
            expect(markers.find(m => m.id === map.markerId).x).toBeGreaterThan(0.3);
        } finally {
            await anna.close();
            await map.remove();
        }
    });

    test('Bogen gleichzeitig geändert: Auswahl-Dialog, eigene Werte behalten', async ({ browser, seed }) => {
        const anna = await pageAs(browser, 'anna');
        const path = `campaigns/${seed.campaignId}/characters/${USERS.anna.username}`;
        const original = await api('anna', a => a.get<{ data: any }>(path));
        try {
            // Ohne Live-Verbindung bekommt die Spielerin die Änderung des DM nicht mit (sonst gäbe es keinen Konflikt)
            await anna.page.route(/\/campaigns\/[^/]+\/live$/, route => route.abort());
            await openCampaign(anna.page, seed.campaignId);
            await openCharacterSection(anna.page, 'sheet');
            await anna.page.getByTestId('toggle-edit').click();
            await expect(anna.page.getByTestId('sheet-value-ges').getByRole('spinbutton')).toBeVisible();

            const changed = structuredClone(original.data);
            changed.values.ges = 11;
            await api('dm', a => a.put(path, { data: changed }));

            await anna.page.getByTestId('sheet-value-ges').getByRole('spinbutton').fill('17');
            const dialog = anna.page.getByTestId('character-conflict');
            await expect(dialog).toBeVisible({ timeout: 15_000 });
            await expect(dialog.locator('[data-testid="conflict-field"][data-path="values.ges"]')).toBeVisible();
            await expect(dialog.getByTestId('conflict-mine')).toHaveText('17');
            await expect(dialog.getByTestId('conflict-theirs')).toHaveText('11');
            await dialog.getByTestId('conflict-mine-button').click();
            await expect(dialog).toHaveCount(0);
            await expect.poll(async () => (await api('anna', a => a.get<{ data: any }>(path))).data.values.ges, { timeout: 15_000 }).toBe(17);
        } finally {
            await anna.close();
            await api('dm', a => a.put(path, { data: original.data }));
        }
    });
});
