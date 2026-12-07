import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { isTabVisible, renameTabSettingsUser, sanitizeTabSettings, setTabForAll, setTabForPlayer } from '@tavern/shared';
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
        expect(isTabVisible(undefined, 'world', 'anna')).toBe(true);
        let s = setTabForAll({}, 'world', false);
        expect(isTabVisible(s, 'world', 'anna')).toBe(false);
        s = setTabForPlayer(s, 'world', 'anna', true);
        expect(s.world).toEqual({ all: false, players: { anna: true } });
        expect(isTabVisible(s, 'world', 'anna')).toBe(true);
        expect(isTabVisible(s, 'world', 'bert')).toBe(false);
        // gleich dem Wert für alle → Abweichung entfällt
        expect(setTabForPlayer(s, 'world', 'anna', false).world).toEqual({ all: false });
        // „für alle“ setzt Abweichungen zurück
        expect(setTabForAll(s, 'world', true).world).toEqual({ all: true });
    });

    it('sanitize: unbekannte Reiter, falsche Werte, fremde Spieler und Standard entfallen', () => {
        expect(sanitizeTabSettings({
            world: { all: false, players: { anna: true, bert: false, alt: true, kaputt: 'x' } },
            notes: { all: true },
            log: { all: true, players: { anna: false } },
            unbekannt: { all: false },
        }, ['anna', 'bert'])).toEqual({ world: { all: false, players: { anna: true } }, log: { all: true, players: { anna: false } } });
        expect(sanitizeTabSettings('kaputt')).toEqual({});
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
            ...body, tabSettings: { world: { all: false, players: { player: true, dm: true, weg: true } }, notes: { all: true } },
        });
        expect(res.status).toBe(200);
        const update = grimoire.callsMatching(/SET tabSettings/)[0];
        expect(JSON.parse(String(update.params[0]))).toEqual({ world: { all: false, players: { player: true } } });
    });

    it('PUT mit unbekanntem Reiter → 400', async () => {
        const res = await request(app).put('/api/campaigns/c1').set('Authorization', tokenFor('dm', 'dm'))
            .send({ name: 'Kampagne', tabSettings: { unbekannt: { all: false } } });
        expect(res.status).toBe(400);
    });
});
