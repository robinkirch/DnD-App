import type { Page } from '@playwright/test';
import { T } from './fixtures/i18n';
import { test, expect, asUser, openCampaign } from './fixtures/test';
import { Api, storageStateFor } from './fixtures/api';
import { USERS } from './fixtures/seed-data';

const audience = async (page: Page, who: 'all' | 'private' | 'secret') => {
    await page.getByTestId('dice-panel').getByTestId('roll-audience').click();
    await page.getByTestId(`audience-${who}`).click();
};

/**
 * Würfel-Ebene: Der Server würfelt, der Würfelnde simuliert die 3D-Würfel mit den Server-Werten (Symmetrie-Drehung) und
 * lädt die Aufzeichnung hoch, alle anderen spielen sie ab. Verdeckte Würfe sehen nur der Würfelnde und der DM.
 */
test.describe('Würfeln', () => {
    asUser('anna');

    test('Spielerin würfelt frei, der DM sieht denselben Wurf; verdeckte DM-Würfe bleiben verborgen', async ({ page, browser, seed }) => {
        test.setTimeout(150_000);
        const dmContext = await browser.newContext({ storageState: storageStateFor('dm') });
        const dmPage = await dmContext.newPage();
        await openCampaign(dmPage, seed.campaignId);
        await openCampaign(page, seed.campaignId);
        // 3D-Würfel geladen (oder bewusst ohne 3D), Feed hat seinen Startstand
        for (const p of [page, dmPage]) await expect(p.getByTestId('dice-overlay')).not.toHaveAttribute('data-engine', 'loading', { timeout: 30_000 });
        await expect(page.getByTestId('dice-overlay')).toHaveAttribute('data-engine', 'ready');
        await page.waitForTimeout(2_000);

        await page.getByTestId('dice-toggle').press('Enter');
        await page.getByTestId('dice-add-d20').click();
        await page.getByTestId('dice-add-d20').click();
        await page.getByTestId('dice-add-d6').click();
        await expect(page.getByTestId('dice-notation')).toHaveValue('2d20+1d6');
        await page.getByTestId('dice-submit').click();

        // Eigener Wurf: Würfel rollen, danach das Ergebnis (Summe der Server-Werte)
        const own = page.locator(`[data-testid="dice-roll"][data-roll-user="${USERS.anna.username}"]`);
        await expect(own).toHaveAttribute('data-phase', 'rest', { timeout: 20_000 });
        await expect(own).toHaveAttribute('data-source', 'own');
        const total = Number(await own.getAttribute('data-roll-total'));
        const values = (await own.getAttribute('data-values'))!.split(',').map(Number);
        expect(values).toHaveLength(3);
        expect(values.reduce((a, b) => a + b, 0)).toBe(total);
        await expect(own.getByTestId('dice-total')).toHaveText(String(total));

        // Beim DM läuft derselbe Wurf aus Annas Aufzeichnung (nach Prüfung gegen die Server-Werte)
        const rollId = await own.getAttribute('data-roll-id');
        const mirrored = dmPage.locator(`[data-testid="dice-roll"][data-roll-id="${rollId}"]`);
        await expect(mirrored).toHaveAttribute('data-phase', 'rest', { timeout: 20_000 });
        await expect(mirrored).toHaveAttribute('data-source', 'recording');
        await expect(mirrored.getByTestId('dice-total')).toHaveText(String(total));

        // Verdeckter Wurf des DM: DM sieht ihn, Anna nicht
        await expect(own).toHaveCount(0, { timeout: 15_000 });
        await expect(mirrored).toHaveCount(0, { timeout: 15_000 });
        await dmPage.getByTestId('dice-toggle').press('Enter');
        await dmPage.getByTestId('dice-notation').fill('1d100');
        await audience(dmPage, 'private');
        await expect(dmPage.getByTestId('audience-secret')).toHaveCount(0);
        await dmPage.getByTestId('dice-submit').click();
        const dmRoll = dmPage.locator(`[data-testid="dice-roll"][data-roll-user="${USERS.dm.username}"]`);
        await expect(dmRoll).toHaveAttribute('data-phase', 'rest', { timeout: 20_000 });
        const hiddenId = await dmRoll.getAttribute('data-roll-id');
        await page.waitForTimeout(4_000);
        await expect(page.locator(`[data-testid="dice-roll"][data-roll-id="${hiddenId}"]`)).toHaveCount(0);

        // Ebene klickt durch
        // Würfelprotokoll am rechten Rand für alle: Anna sieht ihren Wurf, aber nicht den verdeckten des DM
        await page.getByTestId('dice-log-toggle').press('Enter');
        await expect(page.getByTestId('dice-log-entry').first()).toContainText(String(total));
        await expect(page.getByTestId('dice-log').getByText(T('Hidden roll'))).toHaveCount(0);
        await page.getByTestId('dice-log-toggle').press('Enter');
        await expect(page.getByTestId('dice-log')).toHaveCount(0);
        // DM: ein- und ausblendbar, bleibt nach dem Neuladen offen
        await dmPage.getByTestId('dice-log-toggle').click();
        await expect(dmPage.getByTestId('dice-log-entry').first()).toContainText(T('Hidden roll'));
        await dmPage.reload();
        // nach dem Neuladen lädt die Kampagne erst (unter Last > 10 s)
        await expect(dmPage.getByTestId('dice-log-entry').nth(1)).toContainText(String(total), { timeout: 30_000 });
        await dmPage.getByTestId('dice-log-toggle').click();
        await expect(dmPage.getByTestId('dice-log')).toHaveCount(0);

        await expect(page.getByTestId('dice-overlay')).toHaveCSS('pointer-events', 'none');

        // „?“-Wurf: Anna sieht nur Fragezeichen (auch die API verrät nichts), der DM hat das Ergebnis im Protokoll
        await expect(dmPage.getByTestId('dice-overlay')).not.toHaveAttribute('data-engine', 'loading', { timeout: 30_000 });
        await dmPage.waitForTimeout(2_000);
        await page.getByTestId('dice-notation').fill('1d20');
        await audience(page, 'secret');
        await expect(page.getByTestId('dice-audience-badge')).toBeVisible();
        const answer = page.waitForResponse(r => r.url().endsWith('/rolls') && r.request().method() === 'POST');
        await page.getByTestId('dice-submit').click();
        const secret = await (await answer).json();
        expect(secret).toMatchObject({ secret: true, total: null, detail: null, faces: [{ sides: 20, value: 0 }] });
        for (const [p, source] of [[page, 'own'], [dmPage, 'recording']] as const) {
            const shown = p.locator(`[data-testid="dice-roll"][data-roll-id="${secret.id}"]`);
            await expect(shown).toHaveAttribute('data-phase', 'rest', { timeout: 20_000 });
            await expect(shown).toHaveAttribute('data-source', source);
            await expect(shown.getByTestId('dice-total')).toHaveText('?');
        }
        await page.getByTestId('dice-log-toggle').press('Enter');
        await expect(page.getByTestId('dice-log-entry').first()).toContainText(T('"?" roll: only the DM'));
        await expect(page.getByTestId('dice-log-entry').first()).toContainText('?');
        await page.getByTestId('dice-log-toggle').press('Enter');
        await dmPage.getByTestId('dice-log-toggle').click();
        await expect(dmPage.getByTestId('dice-log-entry').first()).toContainText(T('Secret roll, only you see the result'));
        await expect(dmPage.getByTestId('dice-log-entry').first()).toContainText(/\d+ \(1d20\)/);

        // Würfelfenster: an der Leiste verschieben, an der Ecke vergrößern (bleibt gemerkt), schließen
        const win = page.getByTestId('dice-window');
        await expect(win).toHaveAttribute('data-open', 'true');
        const dragBy = async (testId: string, dx: number, dy: number) => {
            const box = (await page.getByTestId(testId).boundingBox())!;
            const [x, y] = testId === 'dice-window-bar' ? [box.x + 60, box.y + 20] : [box.x + 10, box.y + 10];
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(x + dx, y + dy, { steps: 4 });
            await page.mouse.up();
        };
        const start = (await win.boundingBox())!;
        await dragBy('dice-window-bar', -200, -100);
        const movedBox = (await win.boundingBox())!;
        expect(Math.round(movedBox.x - start.x)).toBe(-200);
        expect(Math.round(movedBox.y - start.y)).toBe(-100);
        await dragBy('dice-window-nw', -120, -40);
        const bigger = (await win.boundingBox())!;
        expect(Math.round(bigger.width - start.width)).toBe(120);
        expect(Math.round(bigger.x + bigger.width)).toBe(Math.round(movedBox.x + movedBox.width));
        await page.getByTestId('dice-window-close').click();
        await expect(win).toBeHidden();
        await page.reload();
        await expect.poll(async () => Math.round((await win.boundingBox())!.width)).toBe(Math.round(bigger.width));

        // Nur für sich und den DM: Anna und der DM sehen den Wurf samt Ergebnis, Ben bekommt ihn nicht
        await page.getByTestId('dice-toggle').press('Enter');
        await audience(page, 'private');
        await page.getByTestId('dice-notation').fill('1d20');
        await expect(page.getByTestId('dice-overlay')).toHaveAttribute('data-engine', 'ready', { timeout: 30_000 });
        const privateAnswer = page.waitForResponse(r => r.url().endsWith('/rolls') && r.request().method() === 'POST');
        await page.getByTestId('dice-submit').click();
        const own2 = await (await privateAnswer).json();
        expect(own2).toMatchObject({ hidden: true, secret: false, total: expect.any(Number) });
        await expect(dmPage.locator(`[data-testid="dice-roll"][data-roll-id="${own2.id}"]`).getByTestId('dice-total')).toHaveText(String(own2.total), { timeout: 20_000 });
        const ben = await Api.as('ben');
        const seen = await ben.get<{ id: string }[]>(`campaigns/${seed.campaignId}/rolls`);
        await ben.dispose();
        expect(seen.length).toBeGreaterThan(0);
        expect(seen.map(r => r.id)).not.toContain(own2.id);

        // Ganzer Bildschirm oder Fenster: jeder für sich, Kampagne und Kartentisch getrennt (auch im Profil), bleibt gemerkt
        await page.getByTestId('dice-view-campaign').click();
        await page.getByRole('option', { name: T('Whole screen') }).click();
        await expect(win).toHaveAttribute('data-view', 'screen');
        await expect(dmPage.getByTestId('dice-window')).toHaveAttribute('data-view', 'window');
        await expect(page.getByTestId('dice-view-table')).toHaveCount(0);
        await page.reload();
        await expect(win).toHaveAttribute('data-view', 'screen');
        await page.locator('[data-tour="header-profile"]').click();
        await expect(page.getByTestId('dice-view-campaign')).toHaveText(T('Whole screen'));
        await expect(page.getByTestId('dice-view-table')).toHaveText(T('Dice window'));
        await dmContext.close();
    });
    test('Mehrere würfeln gleichzeitig: alle Würfe rollen zur selben Zeit', async ({ page, seed }) => {
        test.setTimeout(90_000);
        await openCampaign(page, seed.campaignId);
        await expect(page.getByTestId('dice-overlay')).toHaveAttribute('data-engine', 'ready', { timeout: 30_000 });
        await page.waitForTimeout(2_000);
        const dm = await Api.as('dm');
        const ben = await Api.as('ben');
        try {
            const path = `campaigns/${seed.campaignId}/rolls`;
            const [a, b] = await Promise.all([
                dm.post<{ id: string }>(path, { source: { type: 'dice', dice: '2d6' } }),
                ben.post<{ id: string }>(path, { source: { type: 'dice', dice: '1d20' } }),
            ]);
            // Beide gleichzeitig sichtbar (früher lief der zweite erst nach dem ersten)
            const rolls = page.getByTestId('dice-roll');
            await expect.poll(async () => (await rolls.evaluateAll(els => els.map(el => el.getAttribute('data-roll-id')))).sort(), { timeout: 20_000 })
                .toEqual([a.id, b.id].sort());
            // Parallel prüfen: liegt einer früher, ist er nach kurzer Zeit schon wieder weg
            await Promise.all([a.id, b.id].map(id => expect(page.locator(`[data-testid="dice-roll"][data-roll-id="${id}"]`)).toHaveAttribute('data-phase', 'rest', { timeout: 20_000 })));
        } finally {
            await dm.dispose();
            await ben.dispose();
        }
    });
    test('Würfelfarbe: Anna wählt im Profil eine eigene Farbe je Kampagne, alle bekommen sie, „Automatisch“ setzt zurück', async ({ page, seed }) => {
        await openCampaign(page, seed.campaignId);
        const colorOfAnna = async () => {
            const api = await Api.as('dm');
            try {
                const campaign = await api.get<{ invitedUsernames: { username: string; diceColor?: string | null }[] }>(`campaigns/${seed.campaignId}`);
                return campaign.invitedUsernames.find(p => p.username === USERS.anna.username)?.diceColor ?? null;
            } finally { await api.dispose(); }
        };
        await page.locator('[data-tour="header-profile"]').click();
        const picker = page.getByTestId(`dice-color-${seed.campaignId}`);
        await expect(picker).toHaveAttribute('data-auto', 'true');
        await picker.fill('#12ab34');
        await expect.poll(colorOfAnna, { timeout: 10_000 }).toBe('#12ab34');
        await expect(picker).toHaveAttribute('data-auto', 'false');
        await page.getByTestId(`dice-color-reset-${seed.campaignId}`).click();
        await expect.poll(colorOfAnna, { timeout: 10_000 }).toBeNull();
        await expect(picker).toHaveAttribute('data-auto', 'true');
    });
});
