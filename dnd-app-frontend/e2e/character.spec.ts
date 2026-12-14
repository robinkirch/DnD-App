import type { Page } from '@playwright/test';
import { test, expect, asUser, openCampaign, openCharacterSection, selectSubject } from './fixtures/test';
import { T } from './fixtures/i18n';
import { Api } from './fixtures/api';
import { RECIPES, USERS } from './fixtures/seed-data';

/**
 * Charakterbogen (Vorlage D&D 5e, Standard für neue Kampagnen): Werte eintragen, würfeln (Server), Rast,
 * EP vergeben (DM) und Stufenaufstieg, Ausrüstung mit Modifikator.
 * Läuft vor `content`/`inventory`; das Ausrüstungs-Item wird am Ende wieder gelöscht.
 */
test.describe.configure({ mode: 'default' });

async function openCharacter(page: Page, campaignId: string) {
    await openCampaign(page, campaignId);
    await openCharacterSection(page, 'sheet');
    await expect(page.getByTestId('character-sheet')).toBeVisible({ timeout: 30_000 });
}

const annaCharacter = async (campaignId: string) => {
    const anna = await Api.as('anna');
    const character = await anna.get<{ data: { values: Record<string, unknown>; choices?: Record<string, string[]> }; equipped: { name: string; slot: string }[] }>(`campaigns/${campaignId}/characters/${USERS.anna.username}`);
    await anna.dispose();
    return character;
};

test.describe('Charakterbogen (Spielerin)', () => {
    asUser('anna');

    test('Werte eintragen werden gespeichert und neu berechnet', async ({ page, seed }) => {
        await openCharacter(page, seed.campaignId);
        await page.getByTestId('toggle-edit').click();
        const ges = page.getByTestId('sheet-value-ges');
        await ges.getByRole('spinbutton').fill('16');
        await expect(page.getByTestId('save-status')).toContainText(T('Saved'), { timeout: 15_000 });
        // Modifikator groß: (16 − 10) / 2 = +3
        await expect(ges).toContainText('+3');
        expect((await annaCharacter(seed.campaignId)).data.values.ges).toBe(16);
        await page.getByTestId('toggle-edit').click();
    });

    test('Klassen-Medaillon auf der Flagge und neben der Klasse, kein Kontextmenü auf Bildern', async ({ page, seed }) => {
        await openCharacter(page, seed.campaignId);
        const klasse = String((await annaCharacter(seed.campaignId)).data.values.klasse ?? 'barbar');
        const expected: Record<string, string> = { barbar: 'barbarian', magier: 'wizard', schurke: 'rogue', kaempfer: 'fighter' };
        const emblem = page.getByTestId('sheet-portrait').getByTestId('sheet-flag').getByTestId('sheet-emblem');
        await expect(emblem).toBeVisible();
        if (expected[klasse]) await expect(emblem).toHaveAttribute('data-emblem', expected[klasse]);
        await expect(page.getByTestId('sheet-value-klasse').getByTestId('sheet-emblem-inline')).toBeVisible();
        // Bild ist geladen (Datei liegt unter /classes)
        await expect.poll(() => emblem.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
        // Rechtsklick auf ein Bild: Browser-Menü wird unterdrückt
        const prevented = await emblem.evaluate(img => !img.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
        expect(prevented).toBe(true);
    });

    test('Klasse, Unterklasse und Spezies aus Katalogen: Auswahl, Details, Startausrüstung', async ({ page, seed }) => {
        const anna = await Api.as('anna');
        const before = (await annaCharacter(seed.campaignId)).data.values;
        const itemsBefore = new Set((await anna.get<{ id: string }[]>(`campaigns/${seed.campaignId}/inventory`)).map(i => i.id));
        try {
            await openCharacter(page, seed.campaignId);
            await page.getByTestId('toggle-edit').click();
            await page.getByTestId('choice-klasse').click();
            await page.getByRole('option', { name: 'Kämpfer' }).click();
            // Unterklassen passen zur Klasse
            await page.getByTestId('choice-unterklasse').click();
            await expect(page.getByRole('option', { name: 'Champion' })).toBeVisible();
            await expect(page.getByRole('option', { name: 'Pfad des Berserkers' })).toHaveCount(0);
            await page.getByRole('option', { name: 'Champion' }).click();
            await page.getByTestId('choice-spezies').click();
            await page.getByRole('option', { name: 'Zwerg' }).click();
            await expect(page.getByTestId('save-status')).toContainText(T('Saved'), { timeout: 15_000 });
            expect((await annaCharacter(seed.campaignId)).data.values).toMatchObject({ klasse: 'kaempfer', unterklasse: 'champion', spezies: 'zwerg' });
            await page.getByTestId('toggle-edit').click();

            // Merkmale der Spezies erscheinen als Chips, Resistenz aus dem Katalog
            await expect(page.getByTestId('character-sheet')).toContainText('Zwergische Widerstandskraft');
            // Details der Klasse mit Merkmalen und Startausrüstung
            await page.getByTestId('catalog-value-klasse').click();
            const detail = page.getByTestId('catalog-detail');
            await expect(detail).toHaveAttribute('data-entry', 'kaempfer');
            await expect(detail.locator('[data-testid=catalog-feature][data-active=true]').first()).toBeVisible();
            await expect(detail.locator('[data-testid=catalog-feature][data-active=false]').first()).toBeVisible();
            await detail.getByTestId('catalog-take-items').click();
            await expect(detail).toBeHidden();
            await expect.poll(async () => (await anna.get<{ name: string }[]>(`campaigns/${seed.campaignId}/inventory`)).map(i => i.name)).toContain('Kettenpanzer');
            // ein zweites Mal geht nicht
            await page.getByTestId('catalog-value-klasse').click();
            await expect(page.getByTestId('catalog-items-taken')).toBeVisible();
            await expect(page.getByTestId('catalog-take-items')).toHaveCount(0);
            await page.keyboard.press('Escape');
        } finally {
            const added = (await anna.get<{ id: string }[]>(`campaigns/${seed.campaignId}/inventory`)).filter(i => !itemsBefore.has(i.id));
            for (const item of added) await anna.delete(`campaigns/${seed.campaignId}/inventory/items/${item.id}`);
            await anna.put(`campaigns/${seed.campaignId}/characters/${USERS.anna.username}`, {
                data: { values: { klasse: before.klasse, unterklasse: before.unterklasse ?? '', spezies: before.spezies ?? '' } },
            });
            await anna.dispose();
        }
    });

    test('Design wählen: gilt sofort und nach dem Neuladen', async ({ page, seed }) => {
        await openCharacter(page, seed.campaignId);
        await page.getByTestId('design-picker').click();
        await page.getByTestId('design-ranger').click();
        const html = page.locator('html');
        await expect(html).toHaveAttribute('data-room', 'ranger');
        await expect(page.getByTestId('campaign-scene').locator('svg').first()).toBeAttached();
        await expect.poll(async () => {
            const anna = await Api.as('anna');
            const campaign = await anna.get<{ invitedUsernames: { username: string; design: string }[] }>(`campaigns/${seed.campaignId}`);
            await anna.dispose();
            return campaign.invitedUsernames.map(u => u.design).filter(d => d !== 'tavern');
        }).toEqual(['ranger']);
        await page.reload();
        await expect(page.getByTestId('design-picker').or(page.getByTestId('tab-character')).first()).toBeVisible();
        await expect(html).toHaveAttribute('data-room', 'ranger');
    });

    test('Klick auf einen Wert würfelt auf dem Server', async ({ page, seed }) => {
        await openCharacter(page, seed.campaignId);
        await page.getByTestId('sheet-value-ges').getByRole('button').first().click();
        await expect(page.getByTestId('roll-log').getByTestId('roll-entry').first()).toContainText('Geschicklichkeit', { timeout: 15_000 });

        const anna = await Api.as('anna');
        const rolls = await anna.get<{ label: string; dice: string; total: number }[]>(`campaigns/${seed.campaignId}/rolls`);
        await anna.dispose();
        expect(rolls[0].label).toBe('Geschicklichkeit');
        expect(rolls[0].dice).toBe('1d20');
        expect(rolls[0].total).toBeGreaterThanOrEqual(4);
        expect(rolls[0].total).toBeLessThanOrEqual(23);
    });

    test('Schaden und lange Rast', async ({ page, seed }) => {
        await openCharacter(page, seed.campaignId);
        const bar = page.getByTestId('sheet-bar-tp');
        const full = (await bar.getByTestId('bar-value').textContent())?.trim() ?? '';
        await bar.getByRole('button', { name: T('Damage') }).click();
        await expect(bar.getByTestId('bar-value')).not.toHaveText(full);
        await page.getByTestId('event-lange_rast').click();
        await expect(bar.getByTestId('bar-value')).toHaveText(full, { timeout: 15_000 });
    });
});

test.describe('EP und Stufenaufstieg', () => {
    test.describe('DM vergibt EP', () => {
        asUser('dm');

        test('DM vergibt 300 EP an die Gruppe', async ({ page, seed }) => {
            await openCharacter(page, seed.campaignId);
            await page.getByTestId('open-award').click();
            const dialog = page.getByTestId('award-dialog');
            await dialog.getByLabel(T('Amount per character')).fill('300');
            await dialog.getByLabel(T('Reason (for the log)')).fill('E2E Goblins vertrieben');
            await dialog.getByTestId('award-submit').click();
            await expect(dialog).toBeHidden();
            await expect.poll(async () => (await annaCharacter(seed.campaignId)).data.values.ep).toBe(300);
        });

        test('DM: die Auswahl oben gilt für Bogen und Inventar', async ({ page, seed }) => {
            await openCampaign(page, seed.campaignId);
            await openCharacterSection(page, 'sheet');
            await selectSubject(page, USERS.ben.username);
            await expect(page.getByTestId('character-sheet')).toBeVisible({ timeout: 30_000 });
            await expect(page.getByTestId('character-toolbar')).toContainText(USERS.ben.username);
            // Werkbank gibt es für den DM nicht, das Inventar zeigt die gewählte Spielerin samt Ausrüstung
            await expect(page.getByTestId('subtab-crafting')).toHaveCount(0);
            await page.getByTestId('subtab-inventory').click();
            await expect(page.getByRole('tab', { name: USERS.ben.username })).toBeVisible({ timeout: 20_000 });
            await expect(page.getByTestId('equipment-panel')).toBeVisible();
            // Gruppeninventare: nur der Unterreiter Inventar
            await selectSubject(page, T('Group inventories'));
            await expect(page.getByTestId('subtab-sheet')).toHaveCount(0);
        });
    });

    test.describe('Spielerin steigt auf', () => {
        asUser('anna');

        test('Aufstieg auf Stufe 2 mit Durchschnitts-TP', async ({ page, seed }) => {
            const before = await annaCharacter(seed.campaignId);
            await openCharacter(page, seed.campaignId);
            await page.getByTestId('advance-button').click();
            const dialog = page.getByTestId('advance-dialog');
            await expect(dialog).toBeVisible();
            await dialog.getByTestId('advance-submit').click();
            await expect(dialog).toBeHidden();
            const after = await annaCharacter(seed.campaignId);
            expect(after.data.values.stufe).toBe(2);
            // Kämpfer: Ø W10 = 6, KON 10 → +0
            expect(Number(after.data.values.tp_basis)).toBe(Number(before.data.values.tp_basis ?? 10) + 6);
            await expect(page.getByTestId('advance-button')).toHaveCount(0);
        });

        test('Merkmale: Kampfstil wählen, Wirkung im Bogen, Details am Chip', async ({ page, seed }) => {
            await openCharacter(page, seed.campaignId);
            const button = page.getByTestId('sheet-choices');
            await expect(button).toBeVisible();
            const pending = Number(await button.getAttribute('data-pending'));
            expect(pending).toBeGreaterThan(0);
            await button.click();
            const dialog = page.getByTestId('choices-dialog');
            const style = dialog.locator('[data-testid="choice"][data-choice="klasse:kaempfer:kampfstil"]');
            await style.getByTestId('choice-select').click();
            // Paladin-Option ist für Kämpfer gesperrt
            await expect(page.locator('[data-testid="choice-option"][data-key="gesegneter_krieger"]')).toHaveAttribute('data-available', 'false');
            await page.locator('[data-testid="choice-option"][data-key="verteidigung"]').click();
            // erledigt: verschwindet aus „Offen“, steht unter „Alle“ als gewählt
            await expect(style).toHaveCount(0);
            await page.getByTestId('choices-all').click();
            await expect(style.getByTestId('choice-picked')).toHaveAttribute('data-key', 'verteidigung');
            await page.keyboard.press('Escape');
            await expect(button).toHaveAttribute('data-pending', String(pending - 1));
            // gespeichert und als Chip mit Wirkung „wird berechnet“
            await expect.poll(async () => (await annaCharacter(seed.campaignId)).data.choices?.['klasse:kaempfer:kampfstil']).toEqual(['verteidigung']);
            const chip = page.locator('[data-testid="sheet-chip"][data-key="verteidigung"]');
            await expect(chip).toHaveAttribute('data-effect', 'auto');
            // Details als aufklappbare Zeile, „Alle aufklappen“ schaltet alle Zeilen um
            await chip.getByTestId('sheet-chip-toggle').click();
            await expect(chip).toHaveAttribute('data-expanded', 'true');
            await expect(chip.getByTestId('feature-detail')).toContainText(T('Calculated'));
            await chip.getByTestId('sheet-chip-toggle').click();
            await expect(chip.getByTestId('feature-detail')).toHaveCount(0);
            const toggleAll = page.getByTestId('sheet-chips-toggle-all').first();
            await toggleAll.click();
            const rows = page.locator('[data-testid="sheet-chip"][data-expanded]');
            await expect(rows.first()).toBeVisible();
            await expect(page.locator('[data-testid="sheet-chip"][data-expanded="false"]')).toHaveCount(0);
            await toggleAll.click();
            await expect(page.locator('[data-testid="sheet-chip"][data-expanded="true"]')).toHaveCount(0);
        });

        test('Letzten Aufstieg rückgängig, erneuter Aufstieg mit denselben Werten', async ({ page, seed }) => {
            const before = await annaCharacter(seed.campaignId);
            expect(before.data.values.stufe).toBe(2);
            await openCharacter(page, seed.campaignId);
            await page.getByTestId('undo-advance').click();
            const confirm = page.getByRole('dialog').filter({ hasText: T('Undo last advancement?') });
            // Kampfstil wurde nach dem Aufstieg gewählt → Hinweis, dass Änderungen verloren gehen
            await expect(confirm).toContainText(T('The sheet was changed after this advancement – those changes will be lost.'));
            await confirm.getByRole('button', { name: T('Confirm') }).click();
            await expect.poll(async () => (await annaCharacter(seed.campaignId)).data.values.stufe).toBe(1);
            await expect(page.getByTestId('undo-advance')).toHaveCount(0);
            // EP bleiben, Aufstieg wieder möglich
            const undone = await annaCharacter(seed.campaignId);
            expect(undone.data.values.ep).toBe(before.data.values.ep);
            await page.getByTestId('advance-button').click();
            const dialog = page.getByTestId('advance-dialog');
            await dialog.getByTestId('advance-submit').click();
            await expect(dialog).toBeHidden();
            const after = await annaCharacter(seed.campaignId);
            expect(after.data.values.stufe).toBe(2);
            expect(after.data.values.tp_basis).toBe(before.data.values.tp_basis);
            await expect(page.getByTestId('undo-advance')).toBeVisible();
        });
    });
});

test.describe('Ausrüstung', () => {
    asUser('anna');

    test('Item mit Systemwerten anlegen erhöht die RK', async ({ page, seed }) => {
        // Vorbereitung per API: Systemwerte für den Trank der Steinhaut (als Amulett) und ein Exemplar für e2e-anna
        const dm = await Api.as('dm');
        await dm.put(`grimoires/${seed.grimoireId}/recipes/${RECIPES.steinhaut.id}/template-data/${seed.templateId}`, {
            data: { slot: 'hals', modifiers: [{ target: 'rk_bonus', op: 'add', value: '1' }] },
        });
        const { itemId } = await dm.post<{ itemId: string }>(`campaigns/${seed.campaignId}/inventory/items`, {
            name: RECIPES.steinhaut.name, recipeId: RECIPES.steinhaut.id, quantity: 1, owner: USERS.anna.username,
        });

        try {
            await openCharacter(page, seed.campaignId);
            const rkBefore = Number((await page.getByTestId('sheet-value-rk').textContent())?.match(/\d+/)?.[0]);
            const slot = page.getByTestId('equip-slot-hals');
            await slot.getByRole('button', { name: T('Equip…') }).click();
            await page.getByTestId('equip-dialog').getByRole('button', { name: RECIPES.steinhaut.name }).click();
            await expect(slot).toContainText(RECIPES.steinhaut.name);
            await expect(page.getByTestId('sheet-value-rk')).toContainText(String(rkBefore + 1));
            const character = await annaCharacter(seed.campaignId);
            expect(character.equipped.map(e => e.slot)).toContain('hals');

            // Ablegen
            await slot.getByRole('button', { name: T('Unequip') }).click();
            await expect(page.getByTestId('sheet-value-rk')).toContainText(String(rkBefore));
        } finally {
            await dm.delete(`campaigns/${seed.campaignId}/inventory/items/${itemId}`);
            await dm.delete(`grimoires/${seed.grimoireId}/recipes/${RECIPES.steinhaut.id}/template-data/${seed.templateId}`);
            await dm.dispose();
        }
    });

    test('fremden Charakter sieht eine Spielerin nicht', async ({ seed }) => {
        const anna = await Api.as('anna');
        const res = await anna.raw('get', `campaigns/${seed.campaignId}/characters/${USERS.ben.username}`);
        expect(res.status()).toBe(403);
        await anna.dispose();
    });
});
