import { request, type APIRequestContext, type APIResponse } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { API_URL, WEB_URL } from '../env';
import { PASSWORD, USERS, type UserKey } from './seed-data';

export const STATE_DIR = path.join(__dirname, '..', '.state');
export const AUTH_DIR = path.join(__dirname, '..', '.auth');
export const SEED_FILE = path.join(STATE_DIR, 'seed.json');

/** Ergebnis des Seeds (IDs), von den Tests gelesen. */
export interface SeedState {
    grimoireId: string;
    foreignGrimoireId: string;
    campaignId: string;
    foreignCampaignId: string;
    /** Item-IDs im Inventar von e2e-anna je Rezept-Schlüssel. */
    annaItems: Record<string, string>;
    /** Spielvorlage der Seed-Kampagne: Kopie von D&D 5e mit Plätzen statt Gewicht (die Inventar-Tests prüfen Plätze). */
    templateId: string;
}

export const readSeed = (): SeedState => JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
export const storageStateFor = (user: UserKey) => path.join(AUTH_DIR, `${user}.json`);

/** Dünner API-Client für Seed und Prüfungen. Wirft bei Fehlern mit Status und Backend-Meldung. */
export class Api {
    private constructor(private readonly ctx: APIRequestContext, readonly token: string | null) {}

    static async anonymous() {
        return new Api(await request.newContext({ baseURL: `${API_URL}/` }), null);
    }

    static async as(user: UserKey) {
        return Api.login(USERS[user].username, PASSWORD);
    }

    /** Anmelden mit beliebigen Zugangsdaten (z. B. nach Username-/Passwortänderung). */
    static async login(username: string, password: string) {
        const anon = await Api.anonymous();
        const { token } = await anon.post<{ token: string }>('auth/login', { username, password });
        await anon.dispose();
        return new Api(await request.newContext({
            baseURL: `${API_URL}/`,
            extraHTTPHeaders: { Authorization: `Bearer ${token}` },
        }), token);
    }

    async dispose() { await this.ctx.dispose(); }

    private async handle<T>(method: string, url: string, res: APIResponse): Promise<T> {
        if (!res.ok()) {
            let message = '';
            try { message = (await res.json()).error ?? ''; } catch { /* kein JSON */ }
            throw new Error(`${method} ${url} → ${res.status()} ${message} (requestId: ${res.headers()['x-request-id'] ?? '-'})`);
        }
        if (res.status() === 204) return undefined as T;
        const text = await res.text();
        return (text ? JSON.parse(text) : undefined) as T;
    }

    /** Roh-Antwort, z. B. um Fehlercodes zu prüfen. */
    raw(method: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, data?: unknown) {
        return this.ctx.fetch(url, { method: method.toUpperCase(), data });
    }

    async get<T = any>(url: string) { return this.handle<T>('GET', url, await this.ctx.get(url)); }
    async post<T = any>(url: string, data?: unknown) { return this.handle<T>('POST', url, await this.ctx.post(url, { data })); }
    async put<T = any>(url: string, data?: unknown) { return this.handle<T>('PUT', url, await this.ctx.put(url, { data })); }
    async patch<T = any>(url: string, data?: unknown) { return this.handle<T>('PATCH', url, await this.ctx.patch(url, { data })); }
    async delete<T = any>(url: string) { return this.handle<T>('DELETE', url, await this.ctx.delete(url)); }
}

/** Spieler treten einer Kampagne über einen Einladungslink bei (wie in der App). */
export async function joinCampaign(dm: Api, campaignId: string, ...users: UserKey[]) {
    const { token } = await dm.post<{ token: string }>(`campaigns/${campaignId}/invite`, { days: 1 });
    for (const user of users) {
        const api = await Api.as(user);
        await api.post('invites/accept', { token });
        await api.dispose();
    }
    await dm.delete(`campaigns/${campaignId}/invite`);
}

/** Playwright-StorageState mit angemeldetem User (wie nach dem Login im Frontend). */
export async function writeStorageState(user: UserKey) {
    const anon = await Api.anonymous();
    const { token, ...profile } = await anon.post<{ token: string; username: string; role: string; avatar?: string | null }>(
        'auth/login', { username: USERS[user].username, password: PASSWORD });
    await anon.dispose();
    const state = {
        cookies: [],
        origins: [{
            origin: WEB_URL,
            localStorage: [
                { name: 'userToken', value: token },
                { name: 'tavern-user', value: JSON.stringify({ username: profile.username, role: profile.role, avatar: profile.avatar ?? null }) },
                { name: 'tavern-lang', value: 'de' },
            ],
        }],
    };
    fs.mkdirSync(AUTH_DIR, { recursive: true });
    fs.writeFileSync(storageStateFor(user), JSON.stringify(state, null, 2));
}
