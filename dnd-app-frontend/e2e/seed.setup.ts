import { test as setup, expect } from '@playwright/test';
import fs from 'node:fs';
import { Api, SEED_FILE, STATE_DIR, writeStorageState, type SeedState } from './fixtures/api';
import { waitForMail } from './fixtures/mail';
import { TOUR_IDS } from '@tavern/shared';
import {
    ANNA_ITEMS, BEN_PERMISSIONS, CAMPAIGN, CATEGORIES, FOREIGN_CAMPAIGN, PASSWORD, RARITIES, RECIPES, RECIPE_ORDER, TINY_PNG, USERS, emailOf,
} from './fixtures/seed-data';

/**
 * Befüllt die (vorher geleerte) Test-DB ausschließlich über die API – so wie die App es tut.
 * Legt User, zwei Grimoires (gleiche Test-Grimoire-DB), Rezepte, zwei Kampagnen und Inventar an
 * und speichert Login-Zustände je User für die Tests.
 */

/** Connection-String des Test-Grimoires aus `.env.test` (wird nicht ausgegeben). */
function grimoireConnectionString() {
    const env = process.env;
    const host = (env.GRIMOIRE_DB_HOSTS || env.DB_HOST || '').split(',')[0].trim();
    return [
        `Server=${host}`,
        `Port=${env.GRIMOIRE_DB_PORT || env.DB_PORT || 3306}`,
        `User Id=${env.GRIMOIRE_DB_USER || env.DB_USER}`,
        `Password=${env.GRIMOIRE_DB_PASSWORD || env.DB_PASSWORD}`,
        `Database=${env.TEST_GRIMOIRE_DATABASE}`,
    ].join(';');
}

setup('Testdaten über die API anlegen', async () => {
    setup.setTimeout(180_000);

    // --- User
    const anon = await Api.anonymous();
    const since = Date.now();
    for (const user of Object.values(USERS)) {
        // DMs: E-Mail-Wiederherstellung ist Pflicht → Adresse angeben und über den Link bestätigen
        const recovery = user.role === 'dm' ? { recoveryMethod: 'email', email: emailOf(user.username) } : {};
        await anon.post('auth/register', { username: user.username, password: PASSWORD, role: user.role, avatar: null, ...recovery });
        if (user.role === 'dm') {
            const mail = await waitForMail({ to: emailOf(user.username), purpose: 'verify_email', since });
            await anon.post('auth/verify-email', { token: mail.token });
        }
    }
    await anon.dispose();

    const dm = await Api.as('dm');
    const dm2 = await Api.as('dm2');

    // --- Grimoire (migriert die leere Grimoire-DB)
    const grimoire = await dm.post<{ id: string }>('grimoires', {
        name: 'E2E Alchemiebuch', description: 'Grimoire für die E2E-Tests', connectionString: grimoireConnectionString(),
    });
    const g = `grimoires/${grimoire.id}`;

    for (const category of Object.values(CATEGORIES)) await dm.post(`${g}/categories`, category);
    for (const rarity of Object.values(RARITIES)) await dm.post(`${g}/rarities`, rarity);
    for (const key of RECIPE_ORDER) {
        const { image, ...recipe } = RECIPES[key] as (typeof RECIPES)[typeof key] & { image?: string };
        await dm.post(`${g}/recipes`, { ...recipe, image: image === 'TINY' ? TINY_PNG : null });
    }

    // --- Spielvorlage der Seed-Kampagne: D&D 5e, aber mit Plätzen statt Gewicht (die Inventar-Tests prüfen Plätze;
    //     der Gewichtsmodus hat einen eigenen Test in weight.spec.ts)
    const dnd = await dm.get<{ published: any }>('templates/builtin-dnd5e');
    const slotTemplate = { ...dnd.published, inventory: null, meta: { ...dnd.published.meta, name: 'E2E D&D (Plätze)' } };
    const created = await dm.post<{ id: string }>('templates', { name: 'E2E D&D (Plätze)', template: slotTemplate });
    await dm.post(`templates/${created.id}/publish`, {});

    // --- Kampagne mit Spielern, Rechten und Inventar-Einstellungen
    const campaign = await dm.post<{ id: string }>('campaigns', {
        name: CAMPAIGN.name, description: CAMPAIGN.description, grimoireId: grimoire.id,
        invitedUsernames: [USERS.anna.username, USERS.ben.username], image: null, templateId: created.id,
    });
    await dm.put(`campaigns/${campaign.id}`, {
        name: CAMPAIGN.name,
        description: CAMPAIGN.description,
        grimoireId: grimoire.id,
        invitedUsernames: [USERS.anna.username, USERS.ben.username],
        inventorySettings: { type: 'limited', defaultSize: 10, additionalInventories: [{ name: CAMPAIGN.groupInventory, size: 8 }] },
        userPermissions: { [USERS.ben.username]: BEN_PERMISSIONS },
        calendarSettings: { daysPerMonth: 30, monthsPerYear: 12, yearName: 'Astraea' },
        weatherSettings: {
            predefinedConditions: [{ id: 'sonnig', name: 'Sonnig' }, { id: 'regen', name: 'Regnerisch' }],
            regions: [{ id: 'land', name: 'Land', conditions: [{ conditionId: 'sonnig', probability: 70 }, { conditionId: 'regen', probability: 30 }] }],
        },
        tracking: {
            currentDate: { day: 2, month: 7, year: 124 }, currentTimeOfDay: 'noon', currentRegionId: 'land', currentWeather: 'Sonnig',
            visibility: { showDate: true, showTimeOfDay: true, showWeather: true, showRegion: true },
        },
    });

    // --- Startinventar von e2e-anna (DM vergibt Items) und ein Item für e2e-ben
    const annaItems: Record<string, string> = {};
    for (const { recipe, quantity } of ANNA_ITEMS) {
        const r = RECIPES[recipe];
        const { itemId } = await dm.post<{ itemId: string }>(`campaigns/${campaign.id}/inventory/items`, {
            name: r.name, recipeId: r.id, quantity, owner: USERS.anna.username,
        });
        annaItems[recipe] = itemId;
    }
    await dm.post(`campaigns/${campaign.id}/inventory/items`, {
        name: RECIPES.pergament.name, recipeId: RECIPES.pergament.id, quantity: 1, owner: USERS.ben.username,
    });

    // --- Fremde Kampagne eines anderen DMs (nur e2e-ben), gleiche Grimoire-DB
    const foreignGrimoire = await dm2.post<{ id: string }>('grimoires', {
        name: 'E2E Fremdes Grimoire', connectionString: grimoireConnectionString(),
    });
    const foreignCampaign = await dm2.post<{ id: string }>('campaigns', {
        name: FOREIGN_CAMPAIGN.name, description: FOREIGN_CAMPAIGN.description, grimoireId: foreignGrimoire.id,
        invitedUsernames: [USERS.ben.username], image: null,
    });

    await dm.dispose();
    await dm2.dispose();

    const seed: SeedState = {
        grimoireId: grimoire.id, foreignGrimoireId: foreignGrimoire.id,
        campaignId: campaign.id, foreignCampaignId: foreignCampaign.id, annaItems, templateId: created.id,
    };
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(SEED_FILE, JSON.stringify(seed, null, 2));

    for (const user of Object.keys(USERS) as (keyof typeof USERS)[]) await writeStorageState(user);

    // Einführungs-Touren als gesehen markieren, damit sie die übrigen Tests nicht verdecken (tour.spec setzt sie zurück)
    for (const user of Object.keys(USERS) as (keyof typeof USERS)[]) {
        const api = await Api.as(user);
        await api.patch('me/onboarding', { completedTours: [...TOUR_IDS] });
        await api.dispose();
    }

    // Plausibilitätsprüfung: Spieler bekommt gefilterte Rezepte
    const ben = await Api.as('ben');
    const benView = await ben.get<{ recipes: { id: string; permissionLevel: string; description: string }[] }>(`campaigns/${campaign.id}/grimoire`);
    expect(benView.recipes.find(r => r.id === RECIPES.explosion.id), 'Schriftrolle für ben unsichtbar').toBeUndefined();
    expect(benView.recipes.find(r => r.id === RECIPES.steinhaut.id)?.permissionLevel).toBe('partial');
    await ben.dispose();
});
