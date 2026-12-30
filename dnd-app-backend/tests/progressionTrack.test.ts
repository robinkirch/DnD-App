import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { defaultCharacterData, progressionControlledValues, trackStatus, type CharacterData, type GameTemplate } from '@tavern/shared';

/** Spur auf Meilensteine umgestellt: alte Punkte-Felder (EP) bleiben im JSON, dürfen aber nicht mehr wirken. */
const dnd = JSON.parse(readFileSync(path.join(__dirname, '../templates/dnd5e.json'), 'utf8')) as GameTemplate;
const withMode = (mode: 'milestone' | 'xp', extra: Partial<GameTemplate> = {}): GameTemplate => ({
    ...dnd, ...extra, progression: (dnd.progression ?? []).map(p => (p.key === 'stufe_ep' ? { ...p, mode } : p)),
});
const data = (template: GameTemplate): CharacterData => {
    const d = defaultCharacterData(template);
    return { ...d, values: { ...d.values, stufe: 3, ep: 1200 } } as CharacterData;
};

describe('Fortschritt: Felder je Art', () => {
    it('Meilensteine zeigen keine EP, nur die Stufe', () => {
        const t = withMode('milestone');
        const status = trackStatus(t, 'stufe_ep', data(t));
        expect(status.points).toBeNull();
        expect(status.level).toBe(3);
        expect(progressionControlledValues(t).has('ep')).toBe(false);
    });

    it('EP-Spur, deren Punktewert gelöscht wurde, zeigt keine 0', () => {
        const t = withMode('xp', { values: (dnd.values ?? []).filter(v => v.key !== 'ep') });
        expect(trackStatus(t, 'stufe_ep', data(t)).points).toBeNull();
        const full = withMode('xp');
        expect(trackStatus(full, 'stufe_ep', data(full)).points).toBe(1200);
    });
});
