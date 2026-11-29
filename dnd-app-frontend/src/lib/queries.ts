'use client';

import { useQueries, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useCallback } from 'react';
import {
    fetchDamageTypes, getAllQuestBoards, getCampaignById, getCampaignGrimoire, getCampaignsForUser, getFullSessions,
    getGrimoireById, getGrimoiresByUsername, getInventory, getMonsters, getNotes, getOtherLogs, getPlayerInventory,
    getPlayerInventoryCapacity, getPlayerMoney, getOnboarding, getAccountRecovery,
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
    questboards: (campaignId: string) => ['campaign', campaignId, 'questboards'] as const,
    sessions: (campaignId: string) => ['campaign', campaignId, 'sessions'] as const,
    accountRecovery: (campaignId: string) => ['campaign', campaignId, 'account-recovery'] as const,

    inventory: (campaignId: string) => ['campaign', campaignId, 'inventory'] as const,
    ownInventory: (campaignId: string) => ['campaign', campaignId, 'inventory', 'own'] as const,
    groupInventory: (campaignId: string, name: string) => ['campaign', campaignId, 'inventory', 'group', name] as const,
    playerInventory: (campaignId: string, username: string) => ['campaign', campaignId, 'inventory', 'player', username] as const,
    playerCapacity: (campaignId: string, username: string) => ['campaign', campaignId, 'inventory', 'capacity', username] as const,
    money: (campaignId: string) => ['campaign', campaignId, 'inventory', 'money'] as const,

    onboarding: ['me', 'onboarding'] as const,

    grimoires: ['grimoires'] as const,
    grimoire: (grimoireId: string) => ['grimoire', grimoireId] as const,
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

/** DM: Passwort-Wiederherstellung der Spieler einer Kampagne. */
export const useAccountRecovery = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.accountRecovery(campaignId), queryFn: () => getAccountRecovery(campaignId), enabled: enabled && !!campaignId });

// ============================================================================= Kampagnen

export const useCampaigns = (enabled = true) =>
    useQuery({ queryKey: queryKeys.campaigns, queryFn: getCampaignsForUser, enabled });

/** Kampagne; `null`, wenn es sie nicht gibt oder kein Zugriff besteht. */
export const useCampaign = (campaignId: string | undefined, enabled = true) =>
    useQuery({ queryKey: queryKeys.campaign(campaignId ?? ''), queryFn: () => getCampaignById(campaignId!), enabled: enabled && !!campaignId });

/** Grimoire aus Sicht der Kampagne (Rezepte nach Rechten gefiltert). Nur wenn die Kampagne ein Grimoire hat. */
export const useCampaignGrimoire = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.campaignGrimoire(campaignId), queryFn: () => getCampaignGrimoire(campaignId), enabled });

export const useDamageTypes = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.damageTypes(campaignId), queryFn: () => fetchDamageTypes(campaignId), enabled, staleTime: 30 * 60 * 1000 });

export const useMonsters = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.monsters(campaignId), queryFn: () => getMonsters(campaignId), enabled });

export const useNotes = (campaignId: string, enabled = true) =>
    useQuery({ queryKey: queryKeys.notes(campaignId), queryFn: () => getNotes(campaignId), enabled });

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
