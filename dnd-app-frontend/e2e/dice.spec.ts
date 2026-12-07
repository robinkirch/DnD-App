import { test, expect, asUser, openCampaign } from './fixtures/test';
import { storageStateFor } from './fixtures/api';
import { USERS } from './fixtures/seed-data';

/**
 * Würfel-Ebene: Der Server würfelt, der Würfelnde simuliert die 3D-Würfel mit den Server-Werten (Symmetrie-Drehung) und
 * lädt die Aufzeichnung hoch, alle anderen spielen sie ab. Verdeckte Würfe des DM sehen Spieler nicht.
 */
test.describe('Würfeln', () => {
    asUser('anna');

    test('Spielerin würfelt frei, der DM sieht denselben Wurf; verdeckte DM-Würfe bleiben verborgen', async ({ page, browser, seed }) => {
        test.setTimeout(90_000);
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
        await dmPage.getByTestId('dice-hidden').click();
        await dmPage.getByTestId('dice-submit').click();
        const dmRoll = dmPage.locator(`[data-testid="dice-roll"][data-roll-user="${USERS.dm.username}"]`);
        await expect(dmRoll).toHaveAttribute('data-phase', 'rest', { timeout: 20_000 });
        const hiddenId = await dmRoll.getAttribute('data-roll-id');
        await page.waitForTimeout(4_000);
        await expect(page.locator(`[data-testid="dice-roll"][data-roll-id="${hiddenId}"]`)).toHaveCount(0);

        // Ebene klickt durch
        await expect(page.getByTestId('dice-overlay')).toHaveCSS('pointer-events', 'none');
        await dmContext.close();
    });
});
