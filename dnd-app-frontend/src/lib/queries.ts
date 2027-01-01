'use client';

import { useQueries, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useLiveInterval } from './live/live-context';
import {
    fetchDamageTypes, getAllQuestBoards, getCampaignById, getCampaignGrimoire, getCampaignsForUser, getFullSessions,
    getGrimoireById, getGrimoiresByUsername, getItemPackage, getItemPackages, getStorageStats, getInventory, getMonsters, getNotes, getOtherLogs, getPlayerInventory,
    getPlayerInventoryCapacity, getFormerPlayers, getPlayerMoney, getOnboarding, getAccountRecovery, getCampaignInvite,
    getTemplates, getTemplate, getCampaignTemplate, getCharacters, getCharacter, getRolls, getSpells, getItemData, getProgression,
    getDocuments, getPrivateDocument, getDocumentVersions,
    getItemOverrides, getGrimoireItemData, getMaps, getMapMarkers, getLivePresence, getMapStrokes, getMapScene, getMapVision, getMapDoors, getMapLighting, getCombat, getCreature, getCreaturePackage, getCreaturePackages, getCreatures, getPackageCreature, getSounds,
} from './data-service';

/**
 * TanStack Query: Cache-Schlüssel und Lese-Hooks. Schreiben läuft weiter über `data-service.ts`,
 * danach den passenden Schlüssel invalidieren (`useInvalidate()`), z. B. `invalidate(queryKeys.monsters(id))`.
 *
 * Aufbau der Schlüssel: alles einer Kampagne beginnt mit `['campaign', id]`, das Inventar mit
 * `['campaign', id, 'inventory']`. Ein Invalidate auf den Präfix lädt alle Unterabfragen neu.
 */
export const queryKeys = {
    campaigns: ['campaigns'] as const,
    campaign: (campaignId: string) => ['campaign', campaignId] as const,
    campaignGrimoire: (campaignId: string) => ['campaign', campaignId, 'grimoire'] as const,
    damageTypes: (campaignId: string) => ['campaign', campaignId, 'damage-types'] as const,
    monsters: (campaignId: string) => ['campaign', campaignId, 'monsters'] as const,
    notes: (campaignId: string) => ['campaign', campaignId, 'notes'] as const,
    documents: (campaignId: string) => ['campaign', campaignId, 'documents'] as const,
    privateDocument: (campaignId: string) => ['campaign', campaignId, 'documents', 'private'] as const,
    documentVersions: (campaignId: string, docId: string) => ['campaign', campaignId, 'documents', 'versions', docId] as const,
    questboards: (campaignId: string) => ['campaign', campaignId, 'questboards'] as const,
    sessions: (campaignId: string) => ['campaign', campaignId, 'sessions'] as const,
    campaignInvite: (campaignId: string) => ['campaign', campaignId, 'invite'] as const,
    accountRecovery: (campaignId: string) => ['campaign', campaignId, 'account-recovery'] as const,

    inventory: (campaignId: string) => ['campaign', campaignId, 'inventory'] as const,
    ownInventory: (campaignId: string) => ['campaign', campaignId, 'inventory', 'own'] as const,
    groupInventory: (campaignId: string, name: string) => ['campaign', campaignId, 'inventory', 'group', name] as const,
    formerPlayers: (campaignId: string) => ['campaign', campaignId, 'inventory', 'former'] as const,
    playerInventory: (campaignId: string, username: string) => ['campaign', campaignId, 'inventory', 'player', username] as const,
    playerCapacity: (campaignId: string, username: string) => ['campaign', campaignId, 'inventory', 'capacity', username] as const,
    money: (campaignId: string) => ['campaign', campaignId, 'inventory', 'money'] as const,

    onboarding: ['me', 'onboarding'] as const,

    templates: ['templates'] as const,
    template: (templateId: string) => ['templates', templateId] as const,
    campaignTemplate: (campaignId: string) => ['campaign', campaignId, 'template'] as const,
    characters: (campaignId: string) => ['campaign', campaignId, 'characters'] as const,
    character: (campaignId: string, username: string) => ['campaign', campaignId, 'characters', username] as const,
    rolls: (campaignId: string) => ['campaign', campaignId, 'rolls'] as const,
    spells: (campaignId: string) => ['campaign', campaignId, 'spells'] as const,
    itemData: (campaignId: string) => ['campaign', campaignId, 'item-data'] as const,
    itemOverrides: (campaignId: string) => ['campaign', campaignId, 'item-overrides'] as const,
    progression: (campaignId: string) => ['campaign', campaignId, 'progression'] as const,
    grimoireItemData: (grimoireId: string) => ['grimoire', grimoireId, 'item-data'] as const,

    grimoires: ['grimoires'] as const,
    grimoire: (grimoireId: string) => ['grimoire', grimoireId] as const,
    creaturePackages: ['creature-packages'] as const,
    creaturePackage: (key: string) => ['creature-packages', key] as const,
    packageCreature: (key: string, creatureKey: string) => ['creature-packages', key, creatureKey] as const,
    itemPackages: ['item-packages'] as const,
    storageStats: ['storage-stats'] as const,
    itemPackage: (key: string) => ['item-packages', key] as const,

    maps: (campaignId: string) => ['campaign', campaignId, 'maps'] as const,
    mapMarkers: (campaignId: string, mapId: string) => ['campaign', campaignId, 'maps', 'markers', mapId] as const,
    presence: (campaignId: string) => ['campaign', campaignId, 'presence'] as const,
    mapStrokes: (campaignId: string, mapId: string) => ['campaign', campaignId, 'maps', 'strokes', mapId] as const,
    mapVision: (campaignId: string, mapId: string, sightKey: string) => ['campaign', campaignId, 'maps', 'vision', mapId, sightKey] as const,
    mapScene: (campaignId: string, mapId: string) => ['campaign', campaignId, 'maps', 'scene', mapId] as const,
    mapLighting: (campaignId: string, mapId: string) => ['campaign', campaignId, 'maps', 'lighting', mapId] as const,
    mapDoors: (campaignId: string, mapId: string) => ['campaign', campaignId, 'maps', 'doors', mapId] as const,
    sounds: (campaignId: string) => ['campaign', campaignId, 'sounds'] as const,
    combat: (campaignId: string) => ['campaign', campaignId, 'combat'] as const,
    creatures: (campaignId: string) => ['campaign', campaignId, 'creatures'] as const,
    creature: (campaignId: string, creatureId: string) => ['campaign', campaignId, 'creatures', creatureId] as const,
};

/** Invalidiert einen oder mehrere Schlüssel (inkl. aller Unterschlüssel). */
export function useInvalidate() {
    const client = useQueryClient();
    return useCallback(
        (...keys: QueryKey[]) => Promise.all(keys.map(queryKey => client.invalidateQueries({ queryKey }))),
        [client],
    );
}

// ============================================================================= Account

/** Gesehene Touren und gelesener Changelog (selten geändert, daher lange frisch). */
export const useOnboarding = (enabled = true) =>
    useQuery({ queryKey: queryKeys.onboarding, queryFn: getOnboarding, enabled, staleTime: 30 * 60 * 1000 });

/** DM: aktiver Einladungslink der Kampagne. */
export const useCampaignInvite = (campaignId: string) =>
    useQuery({ queryKey: queryKeys.campaignInvite(campaignId), queryFn: () => getCampaignInvite(campaignId), staleTime: 0 });

/** DM: Passwort-Wiederherstellung der Spieler einer Kampagne. */
export const useAccountRecovery = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.accountRecovery(campaignId), queryFn: () => getAccountRecovery(campaignId), enabled: enabled && !!campaignId });

// ============================================================================= Kampagnen

export const useCampaigns = (enabled = true) =>
    useQuery({ queryKey: queryKeys.campaigns, queryFn: getCampaignsForUser, enabled });

/** Kampagne; `null`, wenn es sie nicht gibt oder kein Zugriff besteht. `live` = alle 30 s neu (z. B. Tageszeit am Kartentisch). */
export const useCampaign = (campaignId: string | undefined, enabled = true, live = false) =>
    useQuery({ queryKey: queryKeys.campaign(campaignId ?? ''), queryFn: () => getCampaignById(campaignId!), enabled: enabled && !!campaignId, refetchInterval: useLiveInterval(live ? 30_000 : false) });

/** Grimoire aus Sicht der Kampagne (Rezepte nach Rechten gefiltert). Nur wenn die Kampagne ein Grimoire hat. */
export const useCampaignGrimoire = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.campaignGrimoire(campaignId), queryFn: () => getCampaignGrimoire(campaignId), enabled });

export const useDamageTypes = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.damageTypes(campaignId), queryFn: () => fetchDamageTypes(campaignId), enabled, staleTime: 30 * 60 * 1000 });

export const useMonsters = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.monsters(campaignId), queryFn: () => getMonsters(campaignId), enabled });

export const useNotes = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.notes(campaignId), queryFn: () => getNotes(campaignId), enabled });

/** Gemeinsame Dokumente (Spieler alle, DM nur freigegebene). */
export const useDocuments = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.documents(campaignId), queryFn: () => getDocuments(campaignId), enabled });

/** Eigene private Notiz (nur Spieler). */
export const usePrivateDocument = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.privateDocument(campaignId), queryFn: () => getPrivateDocument(campaignId), enabled, staleTime: Infinity });

export const useDocumentVersions = (campaignId: string, docId: string | null, enabled = true) =>
    useQuery({ queryKey: queryKeys.documentVersions(campaignId, docId ?? ''), queryFn: () => getDocumentVersions(campaignId, docId!), enabled: enabled && !!docId });

export const useQuestboards = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.questboards(campaignId), queryFn: () => getAllQuestBoards(campaignId), enabled });

/** Sessions mit Logs plus Logs ohne Session. */
export const useSessions = (campaignId: string, enabled = true) =>
    useQuery({
        queryKey: queryKeys.sessions(campaignId),
        queryFn: async () => {
            const [sessions, unassignedLogs] = await Promise.all([getFullSessions(campaignId), getOtherLogs(campaignId)]);
            return { sessions, unassignedLogs };
        },
        enabled,
    });

// ============================================================================= Inventar

export const useOwnInventory = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.ownInventory(campaignId), queryFn: () => getInventory(campaignId), enabled });

export const useMoney = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.money(campaignId), queryFn: () => getPlayerMoney(campaignId), enabled });

export const usePlayerCapacity = (campaignId: string, username: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.playerCapacity(campaignId, username), queryFn: () => getPlayerInventoryCapacity(campaignId, username), enabled });

/** DM: entfernte Spieler, die noch Items oder Geld haben. */
export const useFormerPlayers = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.formerPlayers(campaignId), queryFn: () => getFormerPlayers(campaignId), enabled });

/** Mehrere Gruppeninventare parallel. */
export const useGroupInventories = (campaignId: string, names: string[]) =>
    useQueries({
        queries: names.map(name => ({
            queryKey: queryKeys.groupInventory(campaignId, name),
            queryFn: () => getInventory(campaignId, name),
        })),
    });

/** Hauptinventare mehrerer Spieler samt Kapazität (DM-Ansicht), parallel. */
export const usePlayerInventories = (campaignId: string, usernames: string[]) =>
    useQueries({
        queries: usernames.map(username => ({
            queryKey: queryKeys.playerInventory(campaignId, username),
            queryFn: async () => {
                const [items, capacity] = await Promise.all([
                    getPlayerInventory(campaignId, username),
                    getPlayerInventoryCapacity(campaignId, username).catch(() => null),
                ]);
                return { username, items, capacity };
            },
        })),
    });

// ============================================================================= Grimoire-Verwaltung

export const useGrimoires = (enabled = true) =>
    useQuery({ queryKey: queryKeys.grimoires, queryFn: getGrimoiresByUsername, enabled });

/** Vollständiges Grimoire (nur Editoren). */
export const useGrimoire = (grimoireId: string | null | undefined, enabled = true) =>
    useQuery({ queryKey: queryKeys.grimoire(grimoireId ?? ''), queryFn: () => getGrimoireById(grimoireId!), enabled: enabled && !!grimoireId });

/** Mitgelieferte Item-Pakete (ändern sich nur mit einem Backend-Update). */
/** Speicherstatistik des DMs; beim Öffnen der Seite immer frisch (der Server misst bei jedem Abruf). */
export const useStorageStats = () =>
    useQuery({ queryKey: queryKeys.storageStats, queryFn: getStorageStats, staleTime: 30_000, refetchOnMount: 'always' });

export const useItemPackages = (enabled = true) =>
    useQuery({ queryKey: queryKeys.itemPackages, queryFn: getItemPackages, enabled, staleTime: Infinity });

export const useItemPackage = (key: string | null | undefined, enabled = true) =>
    useQuery({ queryKey: queryKeys.itemPackage(key ?? ''), queryFn: () => getItemPackage(key!), enabled: enabled && !!key, staleTime: Infinity });

// ============================================================================= Spielvorlagen & Charaktere

export const useTemplates = (enabled = true) =>
    useQuery({ queryKey: queryKeys.templates, queryFn: getTemplates, enabled });

export const useTemplate = (templateId: string | undefined, enabled = true) =>
    useQuery({ queryKey: queryKeys.template(templateId ?? ''), queryFn: () => getTemplate(templateId!), enabled: enabled && !!templateId });

/** Vorlage der Kampagne (feste Version, ändert sich selten). */
export const useCampaignTemplate = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.campaignTemplate(campaignId), queryFn: () => getCampaignTemplate(campaignId), enabled, staleTime: 10 * 60 * 1000 });

/** DM: alle Charaktere, Spieler: der eigene. */
export const useCharacters = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.characters(campaignId), queryFn: () => getCharacters(campaignId), enabled });

export const useCharacter = (campaignId: string, username: string | undefined, enabled = true) =>
    useQuery({ queryKey: queryKeys.character(campaignId, username ?? ''), queryFn: () => getCharacter(campaignId, username!), enabled: enabled && !!username });

/** Letzte Würfe; alle 10 s neu laden, solange der Bogen offen ist (Live-Updates kommen später). */
export const useRolls = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.rolls(campaignId), queryFn: () => getRolls(campaignId, 50), enabled, refetchInterval: useLiveInterval(10_000), staleTime: 5_000 });

export const useSpells = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.spells(campaignId), queryFn: () => getSpells(campaignId), enabled, staleTime: 30 * 60 * 1000 });

export const useItemData = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.itemData(campaignId), queryFn: () => getItemData(campaignId), enabled });

export const useItemOverrides = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.itemOverrides(campaignId), queryFn: () => getItemOverrides(campaignId), enabled });

export const useProgression = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.progression(campaignId), queryFn: () => getProgression(campaignId), enabled, refetchInterval: useLiveInterval(30_000) });

/** Systemwerte aller Items eines Grimoires für eine Vorlage (Grimoire-Verwaltung). */
export const useGrimoireItemData = (grimoireId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.grimoireItemData(grimoireId), queryFn: () => getGrimoireItemData(grimoireId), enabled: enabled && !!grimoireId });

// ----------------------------------------------------------------------------- Karten
// Bis die Live-Updates (Server-Sent Events) kommen, fragen die offenen Karten regelmäßig nach.

/** Karten der Kampagne; `live` = Hervorhebung durch den DM schnell mitbekommen. */
export const useMaps = (campaignId: string, enabled = true, live = false) =>
    useQuery({ queryKey: queryKeys.maps(campaignId), queryFn: () => getMaps(campaignId), enabled, refetchInterval: useLiveInterval(live ? 4_000 : false), staleTime: 3_000 });

export const useMapMarkers = (campaignId: string, mapId: string | null, enabled = true) =>
    useQuery({ queryKey: queryKeys.mapMarkers(campaignId, mapId ?? ''), queryFn: () => getMapMarkers(campaignId, mapId!), enabled: enabled && !!mapId, refetchInterval: useLiveInterval(6_000), staleTime: 3_000 });

/** Zeichnungen einer Karte (Polling wie die Markierungen). */
export const useMapStrokes = (campaignId: string, mapId: string | null, enabled = true) =>
    useQuery({ queryKey: queryKeys.mapStrokes(campaignId, mapId ?? ''), queryFn: () => getMapStrokes(campaignId, mapId!), enabled: enabled && !!mapId, refetchInterval: useLiveInterval(5_000), staleTime: 2_500 });

/** Sichtflächen der Spielerfiguren (nur DM); neu geladen, sobald sich `sightKey` der Karte ändert. */
export const useMapVision = (campaignId: string, mapId: string | null, sightKey: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.mapVision(campaignId, mapId ?? '', sightKey), queryFn: () => getMapVision(campaignId, mapId!), enabled: enabled && !!mapId && !!sightKey, staleTime: Infinity, placeholderData: previous => previous });

/** Türen einer Karte (neu per Signal `maps`/`mapFog`, sonst langsames Polling). */
export const useMapDoors = (campaignId: string, mapId: string | null, enabled = true) =>
    useQuery({ queryKey: queryKeys.mapDoors(campaignId, mapId ?? ''), queryFn: () => getMapDoors(campaignId, mapId!), enabled: enabled && !!mapId, refetchInterval: useLiveInterval(10_000), staleTime: 3_000 });

/** Umgebungslicht und Lichtquellen einer Karte (nur DM; neu per Signal `maps`). */
export const useMapLighting = (campaignId: string, mapId: string | null, enabled = true) =>
    useQuery({ queryKey: queryKeys.mapLighting(campaignId, mapId ?? ''), queryFn: () => getMapLighting(campaignId, mapId!), enabled: enabled && !!mapId, staleTime: 3_000 });

/** Karteneditor: Szene einer Karte (nur DM), ohne Polling – der Editor arbeitet auf einer eigenen Kopie. */
export const useMapScene = (campaignId: string, mapId: string | null, enabled = true) =>
    useQuery({ queryKey: queryKeys.mapScene(campaignId, mapId ?? ''), queryFn: () => getMapScene(campaignId, mapId!), enabled: enabled && !!mapId, staleTime: 0, gcTime: 0 });

/** Soundboard und Geräuschquellen (Spieler: nur Laufendes). Neu geladen per Signal `sounds`, sonst langsames Polling. */
export const useSoundState = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.sounds(campaignId), queryFn: () => getSounds(campaignId), enabled, refetchInterval: useLiveInterval(15_000), staleTime: 2_000 });

/** Laufender Kampf (höchstens einer je Kampagne), vom Server für den Betrachter gefiltert. Neu geladen per Signal `combat`. */
export const useCombat = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.combat(campaignId), queryFn: () => getCombat(campaignId), enabled, refetchInterval: useLiveInterval(5_000), staleTime: 1_000 });

/** Monstersammlung des Grimoires (nur DM), ohne Wertekästen. */
export const useCreatures = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.creatures(campaignId), queryFn: () => getCreatures(campaignId), enabled });

/** Ein Monster mit Wertekasten (nur DM). */
export const useCreature = (campaignId: string, creatureId: string | null, enabled = true) =>
    useQuery({ queryKey: queryKeys.creature(campaignId, creatureId ?? ''), queryFn: () => getCreature(campaignId, creatureId!), enabled: enabled && !!creatureId });

/** Wer online ist und wo (Live-Präsenz). Neu geladen per Signal `presence`; ohne Live-Verbindung gibt es keine Präsenz. */
export const useLivePresenceList = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.presence(campaignId), queryFn: () => getLivePresence(campaignId), enabled, refetchInterval: useLiveInterval(60_000), staleTime: 5_000 });
/** Monster-Pakete (mitgeliefert, ändern sich nur mit einer neuen Backend-Version). */
export const useCreaturePackages = () =>
    useQuery({ queryKey: queryKeys.creaturePackages, queryFn: getCreaturePackages, staleTime: Infinity });

export const useCreaturePackage = (key: string | null) =>
    useQuery({ queryKey: queryKeys.creaturePackage(key ?? ''), queryFn: () => getCreaturePackage(key!), enabled: !!key, staleTime: Infinity });

export const usePackageCreature = (key: string, creatureKey: string) =>
    useQuery({ queryKey: queryKeys.packageCreature(key, creatureKey), queryFn: () => getPackageCreature(key, creatureKey), staleTime: Infinity });
