import type { Page } from '@playwright/test';
import { test, expect, asUser } from './fixtures/test';
import { T } from './fixtures/i18n';
import { Api } from './fixtures/api';

/**
 * Spielvorlagen (DM): Übersicht, neue Vorlage, Builder (Werte, Layout mit Fehlermarkierung, Drag & Drop),
 * Veröffentlichen, mitgelieferte Vorlagen schreibgeschützt.
 */
test.describe.configure({ mode: 'default' });

const TEMPLATE_NAME = 'E2E Hausregeln';

async function openTemplatesTab(page: Page) {
    await page.goto('/');
    await page.getByTestId('templates-tab').click();
    await expect(page.getByTestId('templates-list')).toBeVisible({ timeout: 30_000 });
}

/** Eigene Vorlage per API finden (Name aus diesem Test). */
async function ownTemplate() {
    const dm = await Api.as('dm');
    const list = await dm.get<{ id: string; name: string; latestVersion: number | null }[]>('templates');
    await dm.dispose();
    return list.find(t => t.name === TEMPLATE_NAME);
}

test.describe('Spielvorlagen', () => {
    asUser('dm');

    test('Übersicht zeigt die mitgelieferten Vorlagen', async ({ page }) => {
        await openTemplatesTab(page);
        const cards = page.getByTestId('template-card');
        await expect(cards.filter({ hasText: 'D&D 5e' }).first()).toBeVisible();
        // Pendragon (neuere Ausgaben) und Pendragon (dt. Ausgabe 1988)
        await expect(cards.filter({ hasText: 'Pendragon' })).toHaveCount(2);
        await expect(cards.filter({ hasText: 'Basic Roleplaying (BRP)' })).toHaveCount(1);
    });

    test('Mitgelieferte Vorlage ist schreibgeschützt', async ({ page }) => {
        await page.goto('/templates/builtin-dnd5e');
        await expect(page.getByTestId('template-builder')).toBeVisible({ timeout: 30_000 });
        await expect(page.getByRole('button', { name: T('Create copy') })).toBeVisible();
        await expect(page.getByTestId('builder-save')).toHaveCount(0);
    });

    test('Neue Vorlage anlegen, Wert hinzufügen, Standardbogen erzeugen und veröffentlichen', async ({ page }) => {
        await openTemplatesTab(page);
        await page.getByTestId('template-new').click();
        const dialog = page.getByTestId('template-create-dialog');
        await dialog.getByLabel(T('Name')).fill(TEMPLATE_NAME);
        await dialog.getByTestId('template-create').click();
        await expect(page).toHaveURL(/\/templates\/t[0-9a-f]+/, { timeout: 30_000 });
        await expect(page.getByTestId('template-builder')).toBeVisible();

        // Grundwerte: neuer Wert "Mut"
        await page.getByTestId('builder-step-values').click();
        await page.getByTestId('input-values-add').click();
        const row = page.getByTestId('input-values').getByTestId('builder-row').last();
        await row.getByLabel(T('Key')).fill('mut');
        await row.getByLabel(T('Label')).fill('Mut');

        // Bogen-Layout: Standardbogen erzeugen (enthält den neuen Wert)
        await page.getByTestId('builder-step-layout').click();
        await page.getByRole('button', { name: T('Generate default sheet') }).click();
        await page.getByRole('button', { name: T('Confirm') }).click();
        await expect(page.getByTestId('layout-column-0').getByTestId('layout-block').first()).toBeVisible();
        await expect(page.locator('[data-testid="layout-block"][data-invalid]')).toHaveCount(0);

        await page.getByTestId('builder-save').click();
        await expect(page.getByTestId('builder-save')).toBeDisabled({ timeout: 15_000 });
        await page.getByTestId('builder-publish').click();
        await expect.poll(async () => (await ownTemplate())?.latestVersion).toBe(1);
    });

    test('Gelöschter Wert markiert den Layout-Block rot und verhindert das Veröffentlichen', async ({ page }) => {
        const own = await ownTemplate();
        expect(own).toBeTruthy();
        await page.goto(`/templates/${own!.id}`);
        await expect(page.getByTestId('template-builder')).toBeVisible({ timeout: 30_000 });

        await page.getByTestId('builder-step-values').click();
        const row = page.getByTestId('input-values').getByTestId('builder-row').filter({ hasText: 'mut' }).first();
        await row.getByRole('button', { name: T('Remove') }).click();

        await page.getByTestId('builder-step-layout').click();
        const invalid = page.locator('[data-testid="layout-block"][data-invalid]');
        await expect(invalid).toHaveCount(1);
        await expect(invalid.getByTestId('layout-invalid-source')).toHaveText('mut');
        await expect(page.getByTestId('builder-publish')).toBeDisabled();

        // Über das × aus dem Block entfernen → Fehler weg
        await invalid.getByTestId('layout-invalid-source').getByRole('button').click();
        await expect(page.locator('[data-testid="layout-block"][data-invalid]')).toHaveCount(0);
    });

    test('Blöcke per Drag & Drop in eine andere Spalte verschieben', async ({ page }) => {
        const own = await ownTemplate();
        await page.goto(`/templates/${own!.id}`);
        await expect(page.getByTestId('template-builder')).toBeVisible({ timeout: 30_000 });
        await page.getByTestId('builder-step-layout').click();

        const col0 = page.getByTestId('layout-column-0').getByTestId('layout-block');
        const col1 = page.getByTestId('layout-column-1').getByTestId('layout-block');
        const before0 = await col0.count();
        const before1 = await col1.count();
        expect(before0).toBeGreaterThan(0);

        const handle = col0.first().getByTestId('layout-drag-handle');
        const target = page.getByTestId('layout-column-1').getByTestId('layout-drop-end');
        const from = (await handle.boundingBox())!;
        const to = (await target.boundingBox())!;
        await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
        await page.mouse.down();
        await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2 + 10, { steps: 5 });
        await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 15 });
        await expect(page.getByTestId('layout-drop-marker')).toBeVisible();
        await page.mouse.up();

        await expect(col0).toHaveCount(before0 - 1);
        await expect(col1).toHaveCount(before1 + 1);
    });

    test('Mitgelieferte Kataloge: D&D mit Klassen bis Hintergründen, Pendragon mit Kultur und Religion', async ({ page }) => {
        await page.goto('/templates/builtin-dnd5e');
        await page.getByTestId('builder-step-catalogs').click();
        const cards = page.getByTestId('catalog-card');
        // 5 Kataloge mit Werten + 4 Auswahl-Kataloge (Talente, Anrufungen, Metamagie, Waffenmeisterschaften)
        await expect(cards).toHaveCount(9);
        await expect(cards.first()).toHaveAttribute('data-catalog', 'klasse');
        await expect(cards.first().getByTestId('catalog-entry')).toHaveCount(12);
        await expect(page.locator('[data-testid=catalog-card][data-catalog=unterklasse] [data-testid=catalog-entry]')).toHaveCount(52);
        await expect(page.locator('[data-testid=catalog-card][data-catalog=abstammung]')).toHaveCount(1);
        await expect(page.locator('[data-testid=catalog-card][data-catalog=talente] [data-testid=catalog-pool]')).toHaveCount(1);
        await page.goto('/templates/builtin-pendragon');
        await page.getByTestId('builder-step-catalogs').click();
        await expect(page.locator('[data-testid=catalog-card]')).toHaveCount(2);
        await expect(page.locator('[data-testid=catalog-card][data-catalog=spezies]')).toHaveCount(0);
    });

    test('Eigener Katalog mit Eintrag und Symbol, Block-Symbol im Layout', async ({ page }) => {
        const own = await ownTemplate();
        await page.goto(`/templates/${own!.id}`);
        await expect(page.getByTestId('template-builder')).toBeVisible({ timeout: 30_000 });
        // Textwert „Herkunft“ anlegen
        await page.getByTestId('builder-step-values').click();
        await page.getByTestId('input-values-add').click();
        const row = page.getByTestId('input-values').getByTestId('builder-row').last();
        await row.getByLabel(T('Key')).fill('herkunft');
        await row.getByLabel(T('Label')).fill('Herkunft');
        await row.getByLabel(T('Type')).click();
        await page.getByRole('option', { name: T('valueType_text') }).click();

        await page.getByTestId('builder-step-catalogs').click();
        await page.getByTestId('catalog-add-value').click();
        await page.getByRole('option', { name: /Herkunft/ }).click();
        await page.getByTestId('catalog-add').click();
        const card = page.locator('[data-testid=catalog-card][data-catalog=herkunft]');
        await expect(card).toBeVisible();
        await card.getByTestId('catalog-entry-add').click();
        await card.getByTestId('catalog-entry-label').fill('Waldvolk');
        await card.getByTestId('catalog-entry-icon').click();
        await page.getByTestId('template-icon-search').fill('tree-pine');
        await page.getByTestId('template-icon-option').first().click();
        await expect(page.getByTestId('template-icon-picker')).toBeHidden();
        await expect(card.getByTestId('catalog-entry').first()).toHaveAttribute('data-entry', 'waldvolk');

        await page.getByTestId('builder-step-layout').click();
        await page.getByTestId('layout-block-icon').first().click();
        await page.getByTestId('icon-tab-emblem').click();
        await page.locator('[data-testid=template-icon-option][data-icon="emblem:wizard"]').click();

        await page.getByTestId('builder-save').click();
        await expect(page.getByTestId('builder-save')).toBeDisabled({ timeout: 15_000 });
        const dm = await Api.as('dm');
        // Knopf ist auch während des Speicherns gesperrt → auf den gespeicherten Entwurf warten
        let detail: { draft: any } = { draft: null };
        await expect.poll(async () => {
            detail = await dm.get<{ draft: any }>(`templates/${own!.id}`);
            return detail.draft?.catalogs?.some((c: { key: string }) => c.key === 'herkunft') ?? false;
        }, { timeout: 15_000 }).toBe(true);
        await dm.dispose();
        const catalog = detail.draft.catalogs.find((c: { key: string }) => c.key === 'herkunft');
        expect(catalog.allowCustom).toBe(true);
        expect(catalog.entries[0]).toMatchObject({ key: 'waldvolk', icon: 'lucide:tree-pine' });
        expect(detail.draft.values.find((v: { key: string }) => v.key === 'herkunft').type).toBe('choice');
        expect(detail.draft.layout.columns[0][0].icon).toBe('emblem:wizard');
    });

    test('Kampagne zeigt Update-Hinweis nach neuer Version (API)', async ({ seed }) => {
        // Kampagne auf die eigene Vorlage v1 stellen, neue Version veröffentlichen → latestVersion > version
        const dm = await Api.as('dm');
        const own = await ownTemplate();
        const detail = await dm.get<{ draft: any; published: any }>(`templates/${own!.id}`);
        await dm.put(`templates/${own!.id}/draft`, { template: { ...(detail.draft ?? detail.published), meta: { ...(detail.draft ?? detail.published).meta, system: 'E2E' } } });
        await dm.post(`templates/${own!.id}/publish`);
        const before = await dm.get<{ templateId: string; version: number }>(`campaigns/${seed.campaignId}/template`);
        try {
            const after = await dm.patch<{ version: number; latestVersion: number }>(`campaigns/${seed.campaignId}/template`, { templateId: own!.id, version: 1 });
            expect(after.version).toBe(1);
            expect(after.latestVersion).toBeGreaterThan(1);
        } finally {
            // Zurück auf D&D, damit spätere Tests die gewohnte Vorlage haben
            await dm.patch(`campaigns/${seed.campaignId}/template`, { templateId: before.templateId, version: before.version });
            await dm.dispose();
        }
    });
});
