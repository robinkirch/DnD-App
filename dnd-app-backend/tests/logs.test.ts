import { describe, expect, it } from 'vitest';
import { resolveUserRefs, userRef, withDisplayNames } from '../src/logService';
import { fakeDb } from './fakeDb';

describe('Aktions-Logs: Spielernamen', () => {
    it('userRef erzeugt einen Platzhalter, resolveUserRefs ersetzt ihn', () => {
        const names = new Map([['u1', 'Elandra'], ['u2', 'e2e-ben']]);
        const message = `Item Seil moved by ${userRef('u1')} from [${userRef('u1')}, default] to ${userRef('u2')}'s inventory`;
        expect(resolveUserRefs(message, names)).toBe("Item Seil moved by Elandra from [Elandra, default] to e2e-ben's inventory");
    });

    it('unbekannte Spieler werden als "Unknown" angezeigt', () => {
        expect(resolveUserRefs(`Note x added by ${userRef('weg')}`, new Map())).toBe('Note x added by Unknown');
    });

    it('withDisplayNames: Charaktername vor Username, alte Texte bleiben unverändert', async () => {
        const db = fakeDb([
            [/SELECT id, username, characterName FROM Users/, [
                { id: 'u1', username: 'e2e-anna', characterName: 'Elandra Sturmwind' },
                { id: 'u2', username: 'e2e-ben', characterName: '  ' },
            ]],
        ]);
        const logs = await withDisplayNames(db as any, [
            { id: 'l1', message: `Item brot added by ${userRef('u1')}` },
            { id: 'l2', message: `Quest Ratten added by ${userRef('u2')}` },
            { id: 'l3', message: 'Item alt added by e2e-anna' },
            { id: 'l4', message: null },
        ]);
        expect(logs.map(l => l.message)).toEqual([
            'Item brot added by Elandra Sturmwind',
            'Quest Ratten added by e2e-ben',
            'Item alt added by e2e-anna',
            null,
        ]);
        // eine Abfrage für alle Spieler
        expect(db.callsMatching(/FROM Users/)).toHaveLength(1);
    });

    it('ohne Platzhalter keine Datenbankabfrage', async () => {
        const db = fakeDb();
        await withDisplayNames(db as any, [{ message: 'Item alt added by e2e-anna' }]);
        expect(db.calls).toHaveLength(0);
    });
});
