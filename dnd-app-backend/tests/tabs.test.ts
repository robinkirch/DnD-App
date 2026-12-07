import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { isSectionVisible, isTabVisible, renameTabSettingsUser, sanitizeTabSettings, setSectionForAll, setSectionForPlayer } from '@tavern/shared';
import { fakeDb, type FakeDb } from './fakeDb';

const state = vi.hoisted(() => ({ main: null as any, grimoire: null as any }));
vi.mock('../src/grimoirePoolManager', () => ({
    get mainPool() { return state.main; },
    getGrimoirePoolUnchecked: vi.fn(async () => state.grimoire),
    invalidateGrimoirePool: vi.fn(async () => undefined),
    closeAllPools: vi.fn(async () => undefined),
}));
const { app } = await import('../src/app');
const { signToken } = await import('../src/middleware/auth');
const tokenFor = (username: string, role: 'dm' | 'player' = 'player') => `Bearer ${signToken({ username, role })}`;
const CAMPAIGN = { id: 'c1', name: 'Kampagne', description: '', creatorUsername: 'dm', imageKey: null, grimoireId: 'g1' };

describe('Reiter-Sichtbarkeit (Hilfsfunktionen)', () => {
    it('Standard sichtbar, „für alle“ und Abweichung je Spieler', () => {
        expect(isSectionVisible(undefined, 'maps', 'anna')).toBe(true);
        let s = setSectionForAll({}, 'maps', false);
        expect(isSectionVisible(s, 'maps', 'anna')).toBe(false);
        s = setSectionForPlayer(s, 'maps', 'anna', true);
        expect(s.maps).toEqual({ all: false, players: { anna: true } });
        expect(isSectionVisible(s, 'maps', 'anna')).toBe(true);
        expect(isSectionVisible(s, 'maps', 'bert')).toBe(false);
        // gleich dem Wert für alle → Abweichung entfällt
        expect(setSectionForPlayer(s, 'maps', 'anna', false).maps).toEqual({ all: false });
        // „für alle“ setzt Abweichungen zurück
        expect(setSectionForAll(s, 'maps', true).maps).toEqual({ all: true });
    });

    it('sanitize: unbekannte Reiter, falsche Werte, fremde Spieler und Standard entfallen', () => {
        expect(sanitizeTabSettings({
            maps: { all: false, players: { anna: true, bert: false, alt: true, kaputt: 'x' } },
            notes: { all: true },
            log: { all: true, players: { anna: false } },
            unbekannt: { all: false },
        }, ['anna', 'bert'])).toEqual({ maps: { all: false, players: { anna: true } }, log: { all: true, players: { anna: false } } });
        expect(sanitizeTabSettings('kaputt')).toEqual({});
    });

    it('Reiter mit Unterreitern: sichtbar, solange ein Bereich sichtbar ist', () => {
        let s = setSectionForAll({}, 'sheet', false);
        expect(isTabVisible(s, 'character', 'anna')).toBe(true);
        s = setSectionForAll(setSectionForAll(s, 'inventory', false), 'crafting', false);
        expect(isTabVisible(s, 'character', 'anna')).toBe(false);
        expect(isTabVisible(setSectionForPlayer(s, 'inventory', 'anna', true), 'character', 'anna')).toBe(true);
    });

    it('alte Schlüssel: „character“ blendet nur den Bogen aus, „world“ Questbretter und Karten; neue haben Vorrang', () => {
        expect(sanitizeTabSettings({ character: { all: false, players: { anna: true } }, world: { all: false } })).toEqual({
            sheet: { all: false, players: { anna: true } }, quests: { all: false }, maps: { all: false },
        });
        expect(sanitizeTabSettings({ world: { all: false }, maps: { all: true } })).toEqual({ quests: { all: false } });
    });

    it('Username-Änderung schlüsselt Abweichungen um', () => {
        expect(renameTabSettingsUser({ log: { all: true, players: { anna: false } } }, 'anna', 'anna2')).toEqual({ log: { all: true, players: { anna2: false } } });
        expect(renameTabSettingsUser({ log: { all: false } }, 'anna', 'anna2')).toBeNull();
    });
});

describe('Reiter-Sichtbarkeit (API)', () => {
    let grimoire: FakeDb;
    beforeEach(() => {
        state.main = fakeDb([
            [/FROM Campaigns c\s+WHERE c\.id = \?/, (p: unknown[]) => (p[0] === 'c1' && ['dm', 'player'].includes(String(p[1])) ? [CAMPAIGN] : [])],
            [/FROM Campaigns WHERE id = \?/, [CAMPAIGN]],
            [/SELECT username FROM CampaignPlayers/, [{ username: 'dm' }, { username: 'player' }]],
            [/^SELECT 1$/, [{ 1: 1 }]],
        ]);
        grimoire = fakeDb([
            [/SELECT inventorySettings, calendarSettings, weatherSettings, tracking, templateId, templateVersion, tabSettings FROM Campaigns/,
                [{ inventorySettings: null, calendarSettings: null, weatherSettings: null, tracking: null, templateId: null, templateVersion: null, tabSettings: JSON.stringify({ bestiary: { all: false } }) }]],
            [/FROM Users WHERE username = \? AND campaignId = \?/, (p: unknown[]) => [{ id: `u-${p[0]}`, username: p[0], campaignId: p[1] }]],
        ]);
        state.grimoire = grimoire;
    });

    it('GET liefert tabSettings', async () => {
        const res = await request(app).get('/api/campaigns/c1').set('Authorization', tokenFor('player'));
        expect(res.status).toBe(200);
        expect(res.body.tabSettings).toEqual({ bestiary: { all: false } });
    });

    it('PUT speichert bereinigt (nur aktuelle Spieler, ohne DM); ohne Feld unverändert', async () => {
        const body = { name: 'Kampagne' };
        await request(app).put('/api/campaigns/c1').set('Authorization', tokenFor('dm', 'dm')).send(body);
        expect(grimoire.callsMatching(/SET tabSettings/)).toHaveLength(0);

        const res = await request(app).put('/api/campaigns/c1').set('Authorization', tokenFor('dm', 'dm')).send({
            ...body, tabSettings: { maps: { all: false, players: { player: true, dm: true, weg: true } }, notes: { all: true } },
        });
        expect(res.status).toBe(200);
        const update = grimoire.callsMatching(/SET tabSettings/)[0];
        expect(JSON.parse(String(update.params[0]))).toEqual({ maps: { all: false, players: { player: true } } });
    });

    it('PUT mit unbekanntem Reiter → 400', async () => {
        const res = await request(app).put('/api/campaigns/c1').set('Authorization', tokenFor('dm', 'dm'))
            .send({ name: 'Kampagne', tabSettings: { unbekannt: { all: false } } });
        expect(res.status).toBe(400);
    });
});
