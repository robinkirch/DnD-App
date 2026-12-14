/**
 * Testdaten für die lokale Entwicklung: DM, Spieler, Grimoire (mit Item-Paketen und kleinem Crafting-Rezept) und eine
 * Kampagne mit Karte, Questbrett und Startinventar. Nach jedem E2E-Lauf nötig, weil der die Test-/Dev-DB leert.
 *
 * Aufruf (lokales Backend muss laufen, `npm run dev`): npm run dev:seed
 *
 * - Main-DB = `DB_DATABASE` aus `.env` (muss `dndtavern_main` sein, sonst Abbruch – nie gegen die Produktion).
 * - Grimoire-DB = `TEST_GRIMOIRE_DATABASE` + `GRIMOIRE_DB_*` aus `.env.test` (dieselbe DB, die die E2E-Tests nutzen).
 * - Der DM wird direkt in der DB angelegt, mit bestätigter Platzhalter-Adresse: Das lokale Backend versendet echte Mails,
 *   eine Registrierung über die API würde eine Bestätigungsmail an eine Fantasieadresse schicken.
 * - Alles andere läuft über die API wie in der App. Zugangsdaten der DBs werden nicht ausgegeben.
 * - Gibt es die Accounts schon, bleiben sie; gibt es die Kampagne schon, wird nichts weiter angelegt.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import sharp from 'sharp';
import { TOUR_IDS } from '@tavern/shared';
import { config } from '../config';

const PASSWORD = 'Taverne-Test-2026';
const DM = { username: 'test-dm', email: 'test-dm@example.invalid' };
const PLAYER = { username: 'test-spieler', characterName: 'Kael Sturmwind' };
/** Zweite Spielerin für den Aufstieg auf Stufe 4 (Attributswerterhöhung oder Talent). */
const PLAYER2 = { username: 'test-spielerin', characterName: 'Lyra Funkenweber' };

/**
 * Charaktere zum Testen des Aufstiegs (D&D 5e): genug EP für die nächste Stufe, „Stufenaufstieg“ ist sofort möglich.
 * Kael: Kämpfer 2 → 3 (Unterklasse wählen, neue Merkmale). Lyra: Magierin 3 (Hervorrufer) → 4 (Werte erhöhen oder Talent).
 */
const LEVEL_UP_CHARACTERS = [
    { username: PLAYER.username, values: { klasse: 'kaempfer', spezies: 'mensch', hintergrund: 'soldat', stufe: 2, ep: 900, str: 16, ges: 13, kon: 15, int: 10, wei: 12, cha: 8, tp_basis: 20 }, tp: 20 },
    { username: PLAYER2.username, values: { klasse: 'magier', unterklasse: 'hervorrufer', spezies: 'elf', abstammung: 'hochelf', hintergrund: 'weiser', stufe: 3, ep: 2700, str: 8, ges: 14, kon: 13, int: 16, wei: 12, cha: 10, tp_basis: 17 }, tp: 17 },
] as const;
const CAMPAIGN_NAME = 'Testkampagne';
const GRIMOIRE_NAME = 'Test-Grimoire';
const API = process.env.DEV_SEED_API ?? `http://127.0.0.1:${config.port}/api`;
const ITEM_PACKAGES = ['waffen-dnd5e', 'ruestungen-dnd5e', 'ausruestung-dnd5e'];

type Json = Record<string, any>;

async function call<T = Json>(method: string, url: string, token: string | null, body?: unknown): Promise<T> {
    const res = await fetch(`${API}/${url}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${text.slice(0, 300)}`);
    return (text ? JSON.parse(text) : {}) as T;
}

const login = async (username: string) => (await call<{ token: string }>('POST', 'auth/login', null, { username, password: PASSWORD })).token;

/** Connection-String der Test-Grimoire-DB aus `.env.test` (wird nicht ausgegeben). */
function grimoireConnectionString(): string {
    const file = path.resolve(__dirname, '../../.env.test');
    if (!fs.existsSync(file)) throw new Error('.env.test fehlt (Grimoire-DB der Tests).');
    const env = parseEnv(fs.readFileSync(file, 'utf8'));
    const database = env.TEST_GRIMOIRE_DATABASE;
    if (!database) throw new Error('TEST_GRIMOIRE_DATABASE fehlt in .env.test.');
    if (/live/i.test(database)) throw new Error('Abbruch: Grimoire-DB sieht nach Produktion aus.');
    const host = (env.GRIMOIRE_DB_HOSTS || env.DB_HOST || '').split(',')[0].trim();
    return [
        `Server=${host}`, `Port=${env.GRIMOIRE_DB_PORT || env.DB_PORT || 3306}`,
        `User Id=${env.GRIMOIRE_DB_USER || env.DB_USER}`, `Password=${env.GRIMOIRE_DB_PASSWORD || env.DB_PASSWORD}`, `Database=${database}`,
    ].join(';');
}

/** Einfache Fantasy-Karte als PNG (Küste, Wald, Berge, Wege). */
async function mapImage(): Promise<string> {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1100" viewBox="0 0 1600 1100">
      <rect width="1600" height="1100" fill="#e9dcb8"/>
      <path d="M0 0 H520 C470 160 560 260 470 380 C390 500 470 620 380 760 C320 860 380 980 300 1100 H0 Z" fill="#7fa7c4"/>
      <path d="M520 0 C470 160 560 260 470 380 C390 500 470 620 380 760 C320 860 380 980 300 1100" fill="none" stroke="#5b4630" stroke-width="5"/>
      <g fill="#5f7d4a" opacity=".85">${Array.from({ length: 40 }, (_, i) => `<circle cx="${980 + (i % 8) * 38 + (i % 3) * 9}" cy="${620 + Math.floor(i / 8) * 40}" r="22"/>`).join('')}</g>
      <g fill="#a08a6a" stroke="#5b4630" stroke-width="4">${[0, 1, 2, 3, 4].map(i => `<path d="M${1050 + i * 90} 300 l60 -120 l60 120 Z"/>`).join('')}</g>
      <path d="M560 520 C760 480 860 560 1000 520 S1260 420 1450 470" fill="none" stroke="#8b6a43" stroke-width="7" stroke-dasharray="18 12"/>
      <path d="M700 1100 C720 900 820 820 760 640 S860 380 820 200" fill="none" stroke="#6f9bbd" stroke-width="12"/>
      <text x="1400" y="1050" font-family="serif" font-size="46" fill="#5b4630">N ↑</text>
    </svg>`;
    const png = await sharp(Buffer.from(svg)).png().toBuffer();
    return `data:image/png;base64,${png.toString('base64')}`;
}

async function main() {
    if (config.mainDb.database !== 'dndtavern_main') throw new Error('Abbruch: .env zeigt nicht auf die Test-/Dev-DB dndtavern_main.');
    // Backend erreichbar? (tsx watch startet nach Code-Änderungen kurz neu → mehrmals versuchen)
    for (let attempt = 1; ; attempt++) {
        try { await call('GET', 'health', null); break; } catch (error) {
            if (attempt >= 5) {
                const reason = error instanceof Error ? `${error.message}${(error as any).cause?.code ? ` (${(error as any).cause.code})` : ''}` : String(error);
                throw new Error(`Backend unter ${API} nicht erreichbar – zuerst npm run dev starten. Grund: ${reason}`);
            }
            await new Promise(resolve => setTimeout(resolve, 2000));
        }
    }

    // --- Accounts
    const db = await mysql.createConnection({ host: config.mainDb.host, port: config.mainDb.port, user: config.mainDb.user, password: config.mainDb.password, database: config.mainDb.database });
    try {
        const [rows]: any = await db.execute('SELECT username FROM Users WHERE username IN (?, ?, ?)', [DM.username, PLAYER.username, PLAYER2.username]);
        const existing = new Set((rows as any[]).map(r => r.username));
        if (!existing.has(DM.username)) {
            await db.execute(
                "INSERT INTO Users (username, password_hash, role, avatarKey, recoveryMethod, email, pendingEmail) VALUES (?, ?, 'dm', NULL, 'email', ?, NULL)",
                [DM.username, await bcrypt.hash(PASSWORD, 10), DM.email]);
            console.log(`DM ${DM.username} angelegt`);
        } else console.log(`DM ${DM.username} gibt es schon`);
        if (!existing.has(PLAYER.username)) {
            await call('POST', 'auth/register', null, { username: PLAYER.username, password: PASSWORD, role: 'player', avatar: null });
            console.log(`Spieler ${PLAYER.username} angelegt`);
        } else console.log(`Spieler ${PLAYER.username} gibt es schon`);
        if (!existing.has(PLAYER2.username)) {
            await call('POST', 'auth/register', null, { username: PLAYER2.username, password: PASSWORD, role: 'player', avatar: null });
            console.log(`Spielerin ${PLAYER2.username} angelegt`);
        } else console.log(`Spielerin ${PLAYER2.username} gibt es schon`);
    } finally {
        await db.end();
    }

    const dm = await login(DM.username);
    const player = await login(PLAYER.username);
    const player2 = await login(PLAYER2.username);

    const campaigns = await call<Json[]>('GET', 'campaigns', dm);
    const existingCampaign = campaigns.find(c => c.name === CAMPAIGN_NAME);
    if (existingCampaign) {
        console.log(`Kampagne „${CAMPAIGN_NAME}“ gibt es schon – nur Aufstiegs-Charaktere ergänzt.`);
        await seedLevelUp(existingCampaign.id, dm, player2);
        return;
    }

    // --- Grimoire mit Item-Paketen und einem kleinen Crafting-Rezept
    const grimoire = await call<{ id: string }>('POST', 'grimoires', dm, { name: GRIMOIRE_NAME, description: 'Grimoire für lokale Tests', connectionString: grimoireConnectionString() });
    const g = `grimoires/${grimoire.id}`;
    for (const packageKey of ITEM_PACKAGES) {
        const result = await call<Json>('POST', `${g}/item-packages/import`, dm, { packageKey, rarityMap: {}, categoryMap: {} });
        console.log(`Item-Paket ${packageKey}: ${result.created ?? '?'} Items`);
    }
    await call('POST', `${g}/categories`, dm, { id: 'dev-alchemie', name: 'Alchemie', order: 0 });
    await call('POST', `${g}/rarities`, dm, { id: 'dev-gewoehnlich', name: 'Gewöhnlich', color: '#6b7280' });
    const recipe = (id: string, name: string, description: string, extra: Json = {}) =>
        call('POST', `${g}/recipes`, dm, { id, name, description, rarityId: 'dev-gewoehnlich', categoryIds: ['dev-alchemie'], image: null, ...extra });
    await recipe('dev-heilkraut', 'Heilkraut', 'Ein bitteres Kraut, das Wunden schneller heilen lässt.');
    await recipe('dev-quellwasser', 'Quellwasser', 'Klares Wasser aus einer Bergquelle.');
    await recipe('dev-heiltrank', 'Heiltrank', 'Stellt 2W4+2 Trefferpunkte wieder her.', {
        value: '50', components: [{ recipeId: 'dev-heilkraut', quantity: 2 }, { recipeId: 'dev-quellwasser', quantity: 1 }],
    });
    await recipe('dev-proviant', 'Reiseproviant', 'Eine sättigende Mahlzeit für unterwegs.', { isFood: true, metadata: { isFood: true, food: '10' } });

    await recipe('dev-rucksack', 'Reiserucksack', 'Trägt sich gut, auch wenn er voll ist.', { isBackpack: true, metadata: { slots: 4, carryWeight: 15 } });

    // --- Kampagne (Spielvorlage D&D 5e = Gewichtsmodus)
    const campaign = await call<{ id: string }>('POST', 'campaigns', dm, {
        name: CAMPAIGN_NAME, description: 'Kampagne für lokale Tests neuer Funktionen.', grimoireId: grimoire.id,
        image: null, templateId: 'builtin-dnd5e',
    });
    const c = `campaigns/${campaign.id}`;
    const invite = await call<{ token: string }>('POST', `${c}/invite`, dm, { days: 1 });
    await call('POST', 'invites/accept', player, { token: invite.token });
    await call('PUT', c, dm, {
        name: CAMPAIGN_NAME, description: 'Kampagne für lokale Tests neuer Funktionen.', grimoireId: grimoire.id,
        inventorySettings: { type: 'limited', defaultSize: 20, weightDefault: 70, additionalInventories: [{ name: 'Gruppenkiste', size: 12 }] },
        calendarSettings: { daysPerMonth: 30, monthsPerYear: 12, yearName: 'Astraea' },
        weatherSettings: {
            predefinedConditions: [{ id: 'sonnig', name: 'Sonnig' }, { id: 'regen', name: 'Regnerisch' }],
            regions: [{ id: 'kueste', name: 'Küste', conditions: [{ conditionId: 'sonnig', probability: 60 }, { conditionId: 'regen', probability: 40 }] }],
        },
        tracking: {
            currentDate: { day: 1, month: 4, year: 312 }, currentTimeOfDay: 'morning', currentRegionId: 'kueste', currentWeather: 'Sonnig',
            visibility: { showDate: true, showTimeOfDay: true, showWeather: true, showRegion: true },
        },
    });
    await call('PATCH', 'me', player, { currentPassword: PASSWORD, characterNames: { [campaign.id]: PLAYER.characterName } }).catch(error => console.warn(`Charaktername: ${error.message}`));

    // Startinventar des Spielers
    for (const [recipeId, name, quantity] of [['dev-heilkraut', 'Heilkraut', 4], ['dev-quellwasser', 'Quellwasser', 2], ['dev-heiltrank', 'Heiltrank', 1], ['dev-proviant', 'Reiseproviant', 3], ['dev-rucksack', 'Reiserucksack', 1]] as const) {
        await call('POST', `${c}/inventory/items`, dm, { name, recipeId, quantity, owner: PLAYER.username });
    }

    // Questbrett mit Aufträgen und eine verknüpfte Karte mit Markierung
    const board = await call<{ id: string }>('POST', `${c}/questboards`, dm, { cityName: 'Hafenstadt Velmar' });
    const quest = await call<{ id: string }>('POST', `${c}/questboards/${board.id}/quests`, dm, { name: 'Schmuggler im Leuchtturm', description: 'Nachts brennt Licht im alten Leuchtturm.', type: 'guild', status: 'none' });
    await call('POST', `${c}/questboards/${board.id}/quests`, dm, { name: 'Verschwundene Fischer', description: 'Drei Boote sind nicht zurückgekehrt.', type: 'guild', status: 'none' });
    for (const quest of [
        { name: 'Mirellas Ring', description: 'Die Wirtin vermisst ihren Ehering. Zuletzt gesehen im Keller, neben den Ratten.', type: 'personal', status: 'accepted', reward: 'Freibier' },
        { name: 'Ein Troll am Pass', description: 'Kein Händler kommt mehr über die Berge. Der Troll verlangt Zoll in Käse.', type: 'main', status: 'none', reward: '120 Gold' },
        { name: 'Ratten im Keller', description: 'Sie sind groß. Und sie reden.', type: 'other', status: 'done', reward: '15 Gold' },
    ]) await call('POST', `${c}/questboards/${board.id}/quests`, player, quest);

    // Bestiarium, Notizen, Sessions
    for (const monster of [
        { name: 'Höhlentroll', description: 'Groß, grün und **schlecht gelaunt**. Bewacht den Pass nach Drek.', behavior: 'aggressive', isNPC: false, hitPoints: 84, location: 'Nebelberge' },
        { name: 'Wirtin Mirella', description: 'Führt den Gasthof „Zum Anker“ und kennt jedes Gerücht.', behavior: 'friendly', isNPC: true, location: 'Velmar' },
        { name: 'Wolf', description: 'Streunt am Waldrand. Greift nur an, wenn er Hunger hat.', behavior: 'neutral', isNPC: false, hitPoints: 11, location: 'Eulenwald' },
    ]) await call('POST', `${c}/monsters`, dm, monster);
    for (const note of [
        { title: 'Brief mit Blutfleck', content: '„Mitternacht an der alten Mühle. Komm allein.“', location: 'Geheimfach im Schreibtisch', tags: ['Hinweis', 'Brief'] },
        { title: 'Reisetagebuch', content: 'Tag 1: Ankunft in Velmar. Es riecht nach Fisch und Ärger.', location: 'Rucksack', tags: ['Reise'] },
    ]) await call('POST', `${c}/notes`, player, note);
    for (const [number, name, date, note] of [[1, 'Ankunft in Velmar', '2026-11-29', 'Die Gruppe folgte der Küstenstraße. Im Nebel läutete eine Glocke, doch am Ufer lag kein Schiff.'], [2, 'Der Turm im Nebel', '2026-12-06', 'In den Straßen wurde über verschwundene Fischer gemunkelt.']] as const) {
        const session = await call<{ id: string }>('POST', `${c}/sessions`, dm, { number, name, date });
        await call('PUT', `${c}/sessions/${session.id}/note`, dm, { note });
    }
    const map = await call<{ id: string }>('POST', `${c}/maps`, dm, { name: 'Nebelküste', image: await mapImage(), questBoardIds: [board.id] });
    await call('POST', `${c}/maps/${map.id}/markers`, dm, { type: 'city', x: 0.36, y: 0.47, label: 'Velmar', ref: { type: 'questboard', id: board.id } });
    await call('POST', `${c}/maps/${map.id}/markers`, dm, { type: 'question', x: 0.27, y: 0.22, label: 'Schmuggler im Leuchtturm', ref: { type: 'quest', id: quest.id } });

    await seedLevelUp(campaign.id, dm, player2);

    // Touren als gesehen markieren (lassen sich über „?“ jederzeit starten)
    for (const token of [dm, player, player2]) await call('PATCH', 'me/onboarding', token, { completedTours: [...TOUR_IDS] });

    console.log(`Kampagne „${CAMPAIGN_NAME}“ mit Grimoire „${GRIMOIRE_NAME}“, Karte und Questbrett angelegt.`);
}

/** Zweite Spielerin einladen und die Aufstiegs-Charaktere anlegen. Schon gespielte Charaktere (gespeichert, mit EP) bleiben unverändert. */
async function seedLevelUp(campaignId: string, dm: string, player2: string) {
    const c = `campaigns/${campaignId}`;
    // Vorlage auf die neueste Version heben (neue Felder wie Körpergrößen sonst erst nach dem Update im Builder)
    const template = await call<Json>('GET', `${c}/template`, dm);
    if (template.latestVersion && template.latestVersion > template.version) {
        await call('PATCH', `${c}/template`, dm, { version: template.latestVersion });
        console.log(`Spielvorlage der Testkampagne: v${template.version} → v${template.latestVersion}`);
    }
    const campaign = await call<Json>('GET', c, dm);
    if (!(campaign.invitedUsernames ?? []).some((p: Json) => p.username === PLAYER2.username)) {
        const invite = await call<{ token: string }>('POST', `${c}/invite`, dm, { days: 1 });
        await call('POST', 'invites/accept', player2, { token: invite.token });
        await call('PATCH', 'me', player2, { currentPassword: PASSWORD, characterNames: { [campaignId]: PLAYER2.characterName } }).catch(error => console.warn(`Charaktername: ${error.message}`));
    }
    for (const character of LEVEL_UP_CHARACTERS) {
        const current = await call<Json>('GET', `${c}/characters/${character.username}`, dm);
        // Ungespeicherte Charaktere liefern Standardwerte (Klasse = erste Option), daher am Speicherstand erkennen
        if (current?.updatedAt && Number(current.data?.values?.ep ?? 0) > 0) { console.log(`Charakter von ${character.username} wird schon gespielt – unverändert.`); continue; }
        await call('PUT', `${c}/characters/${character.username}`, dm, {
            data: { values: character.values, lists: {}, resources: { tp: { current: character.tp } }, bonuses: [], notes: {} },
        });
        console.log(`Charakter von ${character.username}: ${character.values.klasse} Stufe ${character.values.stufe}, ${character.values.ep} EP (Aufstieg möglich)`);
    }
}

main().catch(error => {
    console.error('dev:seed fehlgeschlagen:', error instanceof Error ? error.message : error);
    process.exit(1);
});
