import { describe, expect, it } from 'vitest';
import { blockVariant, generateDefaultLayout, layoutBands, layoutBlocks, validateTemplate, type GameTemplate } from '@tavern/shared';
import { gameTemplateSchema } from '@tavern/shared/schemas';

const base = (layout: GameTemplate['layout']): GameTemplate => ({
    format: 'tavern-template', formatVersion: 1, meta: { name: 'Test' },
    values: [{ key: 'a', label: 'A', kind: 'input' }],
    layout,
});

describe('Bogen-Layout mit Bändern', () => {
    it('alte Vorlagen sind ein Band mit drei Spalten', () => {
        const layout = { columns: [[{ block: 'grid' as const, source: 'a' }], [], []] };
        expect(layoutBands(layout)).toEqual([{ split: '1-1-1', columns: layout.columns }]);
        expect(layoutBlocks(layout)[0].path).toBe('layout.columns[0][0]');
    });

    it('Bänder werden der Reihe nach gelesen, Pfade nennen das Band', () => {
        const layout = { bands: [
            { split: '3' as const, columns: [[{ block: 'grid' as const, source: 'a' }]] },
            { split: '2-1' as const, columns: [[], [{ block: 'text' as const, source: 'notes' }]] },
        ] };
        expect(layoutBlocks(layout).map(b => b.path)).toEqual(['layout.bands[0].columns[0][0]', 'layout.bands[1].columns[1][0]']);
        expect(validateTemplate(base(layout)).filter(i => i.level === 'error')).toEqual([]);
        expect(gameTemplateSchema.safeParse(base(layout)).success).toBe(true);
    });

    it('falsche Spaltenzahl und unbekannte Variante sind Fehler', () => {
        const messages = validateTemplate(base({ bands: [{ split: '1-2', columns: [[{ block: 'grid', source: 'a', variant: 'nope' }]] }] }))
            .map(i => i.message).join('\n');
        expect(messages).toMatch(/needs 2 columns/);
        expect(messages).toMatch(/Unknown variant "nope"/);
    });

    it('Variante: Standard, altes style und gesetzte', () => {
        expect(blockVariant({ block: 'valueList' })).toBe('rows');
        expect(blockVariant({ block: 'valueList', style: 'tiles' })).toBe('tiles');
        expect(blockVariant({ block: 'valueList', style: 'tiles', variant: 'compact' })).toBe('compact');
        expect(blockVariant({ block: 'list', variant: 'unbekannt' })).toBe('rows');
        expect(blockVariant({ block: 'text' })).toBe('');
    });

    it('Standardbogen erzeugt ein Band', () => {
        const layout = generateDefaultLayout(base(null));
        expect(layout.bands).toHaveLength(1);
        expect(layout.bands![0].columns).toHaveLength(3);
    });
});
