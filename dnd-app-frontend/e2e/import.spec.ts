import { test, expect, asUser, openCampaign, openCharacterSection } from './fixtures/test';
import { T } from './fixtures/i18n';
import { Api, joinCampaign } from './fixtures/api';
import { RECIPES, USERS } from './fixtures/seed-data';
import { buildFormPdf } from './fixtures/pdf';

/**
 * Charakter-Import (DM) aus einem PDF-Export von D&D Beyond. Erfundener Charakter, eigene Kampagne (wird am Ende gelöscht),
 * weil der Import Bogen und Hauptinventar der Spielerin vollständig ersetzt.
 */
const FIELDS: Record<string, string> = {
    CharacterName: 'Testa Funkelbach',
    'CLASS  LEVEL': 'Wizard 3',
    RACE: 'Human',
    BACKGROUND: 'Leuchtturmwärter',
    'EXPERIENCE POINTS': '1.200',
    STR: '8', DEX: '14', CON: '13', INT: '17', WIS: '12', CHA: '10',
    IntProf: '•', WisProf: '•', ArcanaProf: 'P', HistoryProf: 'P',
    AC: '12', Init: '+2', Speed: '30 ft. (Walking)', MaxHP: '17', CurrentHP: '15',
    GP: '12', SP: '3', CP: '7',
    'Eq Name0': 'Glühender Kiesel', 'Eq Qty0': '2',
    FeaturesTraits1: '=== WIZARD FEATURES ===\n* Arcane Recovery • PHB 2024\n\n=== FEATS ===\n* Alert • PHB 2024',
    spellName0: 'Fire Bolt', spellName1: 'Testas Funkenregen',
    Backstory: 'Wuchs in einer Bibliothek auf.',
};

test.describe('Charakter-Import (DM)', () => {
    asUser('dm');

    test('D&D-Beyond-PDF: Vorschau, Warnung, Übernehmen ersetzt Bogen und Hauptinventar', async ({ page, seed }) => {
        const dm = await Api.as('dm');
        const created = await dm.post<{ id: string }>('campaigns', {
            name: 'E2E Importkampagne', description: 'Charakter-Import', grimoireId: seed.grimoireId, image: null, templateId: 'builtin-dnd5e',
        });
        await joinCampaign(dm, created.id, 'anna');
        await dm.post(`campaigns/${created.id}/inventory/items`, { name: RECIPES.pergament.name, recipeId: RECIPES.pergament.id, quantity: 1, owner: USERS.anna.username, slotNumber: 0 });
        try {
            await openCampaign(page, created.id);
            await openCharacterSection(page, 'sheet');
            await page.getByTestId('open-import').click();
            const dialog = page.getByTestId('import-dialog');
            await expect(dialog).toBeVisible();
            await expect(page.getByTestId('import-apply')).toBeDisabled();
            await page.getByTestId('import-file').setInputFiles({ name: 'testa.pdf', mimeType: 'application/pdf', buffer: buildFormPdf(FIELDS) });

            await expect(page.getByTestId('import-preview-name')).toHaveText('Testa Funkelbach', { timeout: 20_000 });
            await expect(page.getByTestId('import-field-stufe')).toContainText('3');
            await expect(page.getByTestId('import-items')).toContainText('Glühender Kiesel');
            // Abgleich: was fehlt, steht vor dem Übernehmen da
            await expect(page.getByTestId('import-check-abilities')).toHaveAttribute('data-ok', '6');
            await expect(page.getByTestId('import-check-background').locator('[data-result="text"]')).toContainText('Leuchtturmwärter');
            await expect(page.getByTestId('import-check-spells').locator('[data-result="created"]')).toContainText('Testas Funkenregen');
            // Inventar behalten: Items verschwinden aus der Vorschau, zurück auf „übernehmen“
            await page.getByTestId('import-inventory-keep').check();
            await expect(page.getByTestId('import-preview')).toHaveAttribute('data-inventory', 'false');
            await expect(page.getByTestId('import-items')).toHaveCount(0);
            await page.getByTestId('import-inventory-replace').check();
            await expect(page.getByTestId('import-items')).toBeVisible();
            // 30 ft → 9 m; als Meter vorgegeben → 30 m, zurück auf automatisch
            await expect(page.getByTestId('import-field-bewegung')).toContainText('9 m');
            await page.getByTestId('import-units').click();
            await page.getByRole('option', { name: T('Meters (m)') }).click();
            await expect(page.getByTestId('import-field-bewegung')).toContainText('30 m');
            await page.getByTestId('import-units').click();
            await page.getByRole('option', { name: new RegExp(T('Detect automatically')) }).click();
            await expect(page.getByTestId('import-field-bewegung')).toContainText('9 m');
            await expect(page.getByTestId('import-warning')).toBeVisible();
            // Erst nach der Bestätigung übernehmbar
            await expect(page.getByTestId('import-apply')).toBeDisabled();
            await page.getByTestId('import-confirm').click();
            await page.getByTestId('import-apply').click();
            await expect(dialog).toBeHidden({ timeout: 20_000 });

            const character = await dm.get<{ characterName: string | null; data: { values: Record<string, unknown> } }>(`campaigns/${created.id}/characters/${USERS.anna.username}`);
            expect(character.characterName).toBe('Testa Funkelbach');
            expect(character.data.values).toMatchObject({ klasse: 'magier', stufe: 3, int: 17 });
            const anna = await Api.as('anna');
            const items = await anna.get<{ name: string; quantity: number }[]>(`campaigns/${created.id}/inventory`);
            await anna.dispose();
            expect(items.map(i => i.name)).not.toContain(RECIPES.pergament.name);
            expect(items.find(i => i.name === 'Glühender Kiesel')?.quantity).toBe(2);
            await expect(page.getByTestId('sheet-value-int')).toContainText('17', { timeout: 15_000 });
            await expect(page.getByText(T('Character imported')).first()).toBeVisible();
        } finally {
            await dm.delete(`campaigns/${created.id}`);
            await dm.dispose();
        }
    });
});
