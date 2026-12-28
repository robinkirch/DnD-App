import { test as base, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { readSeed, STATE_DIR, storageStateFor, type SeedState } from './api';
import type { UserKey } from './seed-data';

/** Mitschnitt je Browser (run-all.mjs setzt E2E_BROWSER). */
export const CONSOLE_LOG = path.join(STATE_DIR, `browser-console-${process.env.E2E_BROWSER ?? 'chromium'}.jsonl`);

/** Erwartete Konsolenmeldungen, die keinen Fehler darstellen. */
const IGNORED_CONSOLE = [
    /Download the React DevTools/i,
    /\[HMR\]/,
    /\[Fast Refresh\]/,
    // Erwartete 4xx (stehen mit requestId im Backend-Log); 5xx bleiben sichtbar
    /Failed to load resource: the server responded with a status of 4\d\d/,
];

/** React-/Next-Warnungen, die auf echte Fehler hindeuten → Test schlägt fehl. */
const REACT_ERRORS = [
    /Each child in a list should have a unique "key"/,
    /change in the order of Hooks/,
    /Rules of Hooks/,
    /Internal React error/,
    /Minified React error/,
    /An empty string \(""\) was passed to the %s attribute/,
    /Cannot update a component .* while rendering a different component/,
];

type Fixtures = {
    seed: SeedState;
    /** Browser-Meldungen (warn/error) und unbehandelte Fehler dieses Tests. */
    browserIssues: { type: string; text: string }[];
};

/**
 * Test mit Seed-IDs und Mitschnitt der Browser-Konsole.
 * Unbehandelte Fehler im Browser (pageerror) und React-Fehler (fehlende Keys, Hook-Reihenfolge …)
 * lassen den Test fehlschlagen.
 */
export const test = base.extend<Fixtures>({
    seed: async ({}, use) => { await use(readSeed()); },

    browserIssues: [async ({ page }, use, testInfo) => {
        const issues: { type: string; text: string }[] = [];
        trackRequests(page);
        page.on('console', msg => {
            if (msg.type() !== 'error' && msg.type() !== 'warning') return;
            const text = msg.text();
            if (IGNORED_CONSOLE.some(re => re.test(text))) return;
            issues.push({ type: `console.${msg.type()}`, text });
        });
        page.on('pageerror', error => {
            // Dev-Overlay von Next.js (lädt Stackframes nach); kein App-Fehler
            if (/__nextjs_original-stack-frames/.test(error.message)) return;
            issues.push({ type: 'pageerror', text: `${error.name}: ${error.message}` });
        });

        await use(issues);

        if (issues.length > 0) {
            fs.mkdirSync(STATE_DIR, { recursive: true });
            fs.appendFileSync(CONSOLE_LOG, issues.map(i => JSON.stringify({ test: testInfo.titlePath.slice(1).join(' › '), ...i })).join('\n') + '\n');
            await testInfo.attach('browser-console', { body: issues.map(i => `[${i.type}] ${i.text}`).join('\n'), contentType: 'text/plain' });
        }
        const pageErrors = issues.filter(i => i.type === 'pageerror');
        expect(pageErrors, 'Unbehandelte Fehler im Browser').toEqual([]);
        const reactErrors = issues.filter(i => i.type === 'console.error' && REACT_ERRORS.some(re => re.test(i.text)));
        expect(reactErrors.map(i => i.text.split('\n')[0]), 'React-Fehler in der Browser-Konsole').toEqual([]);
    }, { auto: true }],
});

/** Test-Gruppe als bestimmter User (gespeicherter Login aus dem Seed). */
export const asUser = (user: UserKey) => test.use({ storageState: storageStateFor(user) });

/** Kampagnenseite öffnen und warten, bis sie geladen ist. */
export async function openCampaign(page: Page, campaignId: string) {
    // Die Specs lesen die großen Karten; eine im Test gewählte Ansicht bleibt erhalten
    await page.addInitScript(() => {
        for (const id of ['recipes', 'bestiary', 'notes']) {
            if (!localStorage.getItem(`tavern-list:${id}`)) localStorage.setItem(`tavern-list:${id}`, '{"view":"detail"}');
        }
    });
    await page.goto(`/campaigns/${campaignId}`);
    await expect(page.getByRole('tablist').first()).toBeVisible({ timeout: 30_000 });
}

/** Reiter „Charakter“ → Unterreiter Bogen, Inventar oder Werkbank (Kampagnenseite muss offen sein). */
export async function openCharacterSection(page: Page, section: 'sheet' | 'inventory' | 'crafting') {
    await page.getByTestId('tab-character').click();
    await page.getByTestId(`subtab-${section}`).click();
    if (section === 'inventory') await openBags(page);
}

/**
 * Beutel sind anfangs zugeklappt (Vorgabe des Users) – für die Tests alle aufklappen.
 * Ohne Beutel (Gruppeninventare, Bogen) passiert nach kurzer Wartezeit nichts.
 */
export async function openBags(page: Page) {
    try { await page.getByTestId('inventory-bags').first().waitFor({ timeout: 5_000 }); } catch { return; }
    const closed = page.locator('[data-testid^="bag-toggle-"][aria-expanded="false"]');
    while (await closed.count() > 0) await closed.first().click();
}

/** DM: Spieler (Charakter- oder Username) bzw. „Gruppeninventare“ im Charakter-Reiter wählen. */
export async function selectSubject(page: Page, name: string | RegExp) {
    await page.getByTestId('character-subject').click();
    await page.getByRole('option', { name }).click();
    if (await page.getByTestId('subtab-inventory').getAttribute('aria-selected') === 'true') await openBags(page);
}

/** Laufende API-Anfragen je Seite (ohne den dauerhaft offenen Live-Stream), gefüllt ab Testbeginn. */
const inFlight = new WeakMap<Page, Set<unknown>>();
const countsAsApi = (url: string) => url.includes('/api/') && !/\/live(\?|$)/.test(url);
function trackRequests(page: Page) {
    const open = new Set<unknown>();
    inFlight.set(page, open);
    page.on('request', r => { if (countsAsApi(r.url())) open.add(r); });
    page.on('requestfinished', r => { open.delete(r); });
    page.on('requestfailed', r => { open.delete(r); });
}

/**
 * Wartet, bis keine API-Anfrage mehr läuft (ersetzt `waitForLoadState('networkidle')`:
 * der Live-Stream `/live` bleibt dauerhaft offen, „Netzwerk ruhig“ tritt deshalb nie ein).
 */
export async function waitForApiIdle(page: Page, quietMs = 500, timeout = 15_000) {
    const open = inFlight.get(page) ?? new Set();
    const end = Date.now() + timeout;
    let quietSince = Date.now();
    while (Date.now() < end) {
        if (open.size > 0) quietSince = Date.now();
        else if (Date.now() - quietSince >= quietMs) return;
        await page.waitForTimeout(50);
    }
    throw new Error(`API nicht zur Ruhe gekommen (${open.size} offen)`);
}

export { expect };
