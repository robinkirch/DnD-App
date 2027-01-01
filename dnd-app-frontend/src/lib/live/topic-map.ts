import type { QueryClient, QueryKey } from '@tanstack/react-query';
import type { LiveSignal, LiveTopic } from '@tavern/shared';
import { queryKeys } from '@/lib/queries';

/**
 * Welche Abfragen ein Live-Signal neu lädt (Tabelle in docs/live-updates.md, Abschnitt 5).
 * `exact` = nur genau dieser Schlüssel, sonst alle darunter (TanStack-Präfix).
 */
export interface LiveTarget { key: QueryKey; exact?: boolean }

export function targetsFor(campaignId: string, signal: Pick<LiveSignal, 'topic' | 'scope'>): LiveTarget[] {
    const id = campaignId;
    const maps = (sub: 'markers' | 'strokes' | 'doors') => (signal.scope
        ? [{ key: (sub === 'markers' ? queryKeys.mapMarkers : sub === 'strokes' ? queryKeys.mapStrokes : queryKeys.mapDoors)(id, signal.scope) }]
        : [{ key: [...queryKeys.maps(id), sub] }]);
    // Der Kampf hängt an Figuren, Nebel/Sicht und Bögen (Name, Bild, „Unbekannt“, Trefferpunkte) → dort mitladen
    const combat: LiveTarget = { key: queryKeys.combat(id) };
    const table: Record<LiveTopic, LiveTarget[]> = {
        // Einstellungen enthalten die Zuordnung Kategorie → Platz (Plätze in `itemData`)
        campaign: [{ key: queryKeys.campaign(id), exact: true }, { key: queryKeys.campaignTemplate(id) }, { key: queryKeys.itemData(id) }],
        members: [{ key: queryKeys.campaign(id), exact: true }, { key: queryKeys.characters(id) }, { key: queryKeys.sessions(id) }, combat],
        grimoire: [{ key: queryKeys.campaignGrimoire(id) }, { key: queryKeys.itemData(id) }],
        itemOverrides: [{ key: queryKeys.itemOverrides(id) }, { key: queryKeys.itemData(id) }],
        inventory: [{ key: queryKeys.inventory(id) }],
        characters: [{ key: queryKeys.characters(id) }, combat],
        progression: [{ key: queryKeys.progression(id) }, { key: queryKeys.characters(id) }],
        rolls: [{ key: queryKeys.rolls(id) }],
        rollAnimation: [],
        notes: [{ key: queryKeys.notes(id) }],
        // Liste, Titel, Freigabe; Versionen (Zurückholen). Inhalte kommen über `transient` (lib/documents/doc-provider.ts)
        documents: [{ key: queryKeys.documents(id) }],
        monsters: [{ key: queryKeys.monsters(id) }],
        questboards: [{ key: queryKeys.questboards(id) }],
        sessions: [{ key: queryKeys.sessions(id) }],
        log: [{ key: queryKeys.sessions(id) }],
        // Nur wenn sich an den Karten selbst etwas ändert (neu, umbenannt, verborgen, Karteneditor …); Türen hängen an der Szene
        maps: [{ key: queryKeys.maps(id), exact: true }, { key: [...queryKeys.maps(id), 'doors'] }, { key: [...queryKeys.maps(id), 'lighting'] }, combat],
        mapMarkers: [...maps('markers'), combat],
        mapStrokes: maps('strokes'),
        mapDoors: maps('doors'),
        // Der Nebel selbst kommt über die Live-Verbindung (player-fog.tsx, map-fog.tsx). Verschwindet oder erscheint durch ihn etwas,
        // meldet der Server `mapMarkers`, `mapStrokes` bzw. `mapDoors`
        mapFog: [],
        presence: [{ key: queryKeys.presence(id) }],
        spells: [{ key: queryKeys.spells(id) }],
        sounds: [{ key: queryKeys.sounds(id) }],
        combat: [combat],
        // Bilder der Figuren kommen aus der Sammlung
        creatures: [{ key: queryKeys.creatures(id) }, ...maps('markers'), combat],
    };
    return table[signal.topic] ?? [];
}

/** Gleiche Signale kurz hintereinander (z. B. beim Radieren) lösen nur einen Abruf aus. */
export const LIVE_BATCH_MS = 150;

export function createSignalBatcher(queryClient: QueryClient, campaignId: string) {
    const pending = new Map<string, LiveTarget>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
        timer = undefined;
        const targets = [...pending.values()];
        pending.clear();
        for (const target of targets) void queryClient.invalidateQueries({ queryKey: target.key, exact: target.exact });
    };
    return {
        add(signal: LiveSignal) {
            for (const target of targetsFor(campaignId, signal)) pending.set(JSON.stringify([target.key, !!target.exact]), target);
            if (!timer && pending.size > 0) timer = setTimeout(flush, LIVE_BATCH_MS);
        },
        cancel() { clearTimeout(timer); pending.clear(); },
    };
}
