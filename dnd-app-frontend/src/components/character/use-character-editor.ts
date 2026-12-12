'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { computeSheet, threeWayMerge, trackStatus, type CharacterData, type MergeConflict, type TrackStatus } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { ApiError, errorText } from '@/lib/api-error';
import { useLive } from '@/lib/live/live-context';
import { logger } from '@/lib/logger';
import { saveCharacter, type CharacterRecord } from '@/lib/data-service';
import { queryKeys, useCampaignTemplate, useCharacters, useInvalidate } from '@/lib/queries';
import type { Lang } from './sheet-utils';

const log = logger.scope('character');
const SAVE_DELAY = 700;

export type SaveState = 'idle' | 'pending' | 'saving' | 'saved';

/** Gleichzeitig gespeichert und dieselben Felder geändert: Auswahl im Dialog (`CharacterConflictDialog`). */
export interface CharacterConflict {
    username: string;
    conflicts: MergeConflict[];
    /** Wer zuletzt gespeichert hat (Username), falls per Live-Signal bekannt. */
    by: string | null;
}

interface Base { username: string; data: CharacterData; updatedAt: number | null }

/**
 * Daten eines Charakters zum Anzeigen und Bearbeiten: Entwurf, verzögertes automatisches Speichern, berechneter Bogen
 * und Fortschritt. Gemeinsam für den Reiter „Bogen“ und das Bogen-Fenster am Kartentisch.
 * `username` = angezeigter Charakter; wechselt er, wird der Entwurf neu gesetzt.
 */
export function useCharacterEditor(campaignId: string, username: string | undefined, enabled = true) {
    const { t, language } = useI18n();
    const lang = language as Lang;
    const queryClient = useQueryClient();
    const invalidate = useInvalidate();
    const templateQuery = useCampaignTemplate(campaignId, enabled);
    const charactersQuery = useCharacters(campaignId, enabled);
    const characters = useMemo(() => charactersQuery.data ?? [], [charactersQuery.data]);
    const record = characters.find(c => c.username === username);
    const info = templateQuery.data;
    const template = info?.template;

    const [draft, setDraft] = useState<CharacterData | null>(null);
    const [saving, setSaving] = useState<SaveState>('idle');
    const [conflict, setConflict] = useState<CharacterConflict | null>(null);
    /** Stand des Servers, auf dem der Entwurf beruht (für die Konfliktprüfung beim Speichern). */
    const base = useRef<Base | null>(null);
    /** Gespeicherter Stand eines Konflikts, bis der Dialog entschieden ist. */
    const theirs = useRef<Base | null>(null);
    /** Laufende Speicherung: weitere warten darauf, sonst prüft der Server gegen einen veralteten Stand. */
    const inflight = useRef<Promise<void> | null>(null);
    /** Wer einen Charakter zuletzt geändert hat (Live-Signal `characters`). */
    const lastBy = useRef(new Map<string, string>());
    const { subscribe } = useLive();
    useEffect(() => subscribe(signal => {
        if (signal.topic === 'characters' && signal.id && signal.by) lastBy.current.set(signal.id, signal.by);
    }), [subscribe]);
    const dirty = useRef(false);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const latest = useRef<{ username: string; data: CharacterData } | null>(null);
    /** Charakter, dessen Entwurf gerade angezeigt wird. */
    const shownFor = useRef<string | undefined>(undefined);

    // Anderer Charakter gewählt → Entwurf neu setzen; sonst nur übernehmen, wenn lokal nichts ungespeichert ist
    useEffect(() => {
        if (!record) return;
        if (shownFor.current !== record.username) {
            shownFor.current = record.username;
            dirty.current = false;
            setSaving('idle');
            setConflict(null);
            base.current = { username: record.username, data: record.data, updatedAt: record.updatedAt ?? null };
            setDraft(record.data);
            return;
        }
        // Neuer Stand vom Server (z. B. per Live-Signal): ohne eigene Änderungen still übernehmen,
        // sonst bleibt der Entwurf und der Server meldet beim Speichern den Konflikt
        if (!dirty.current && !inflight.current) {
            base.current = { username: record.username, data: record.data, updatedAt: record.updatedAt ?? null };
            setDraft(record.data);
        }
    }, [record]);

    const updateRecord = useCallback((next: CharacterRecord) => {
        queryClient.setQueryData<CharacterRecord[]>(queryKeys.characters(campaignId), prev => (prev ?? []).map(c => (c.username === next.username ? next : c)));
    }, [queryClient, campaignId]);

    const saveNow = useCallback(async (): Promise<void> => {
        const pending = latest.current;
        if (!pending || theirs.current) return;
        latest.current = null;
        setSaving('saving');
        const from = base.current?.username === pending.username ? base.current : null;
        try {
            const saved = await saveCharacter(campaignId, pending.username, pending.data, from ? from.updatedAt : undefined);
            if (shownFor.current === pending.username) base.current = { username: saved.username, data: saved.data, updatedAt: saved.updatedAt ?? null };
            // Nur übernehmen, wenn nichts Neues wartet und noch derselbe Charakter angezeigt wird
            if (!latest.current && shownFor.current === pending.username) {
                dirty.current = false;
                updateRecord(saved);
                setDraft(saved.data);
            }
            setSaving(latest.current ? 'pending' : 'saved');
        } catch (error) {
            const current = error instanceof ApiError && error.status === 409 ? (error.response?.data as { current?: CharacterRecord } | undefined)?.current : undefined;
            if (current && from && shownFor.current === pending.username) {
                // Inzwischen hat jemand anderes gespeichert: Felder zusammenführen, nur echte Konflikte fragen
                const newer = latest.current as { username: string; data: CharacterData } | null;
                const mine = newer?.data ?? pending.data;
                const next: Base = { username: current.username, data: current.data, updatedAt: current.updatedAt ?? null };
                const { merged, conflicts } = threeWayMerge(from.data, mine, current.data);
                updateRecord(current);
                if (conflicts.length === 0) {
                    base.current = next;
                    latest.current = { username: pending.username, data: merged };
                    setDraft(merged);
                    log.info('character merged after concurrent change', { username: pending.username });
                    return saveNow();
                }
                theirs.current = next;
                latest.current = { username: pending.username, data: mine };
                setSaving('pending');
                setConflict({ username: pending.username, conflicts, by: lastBy.current.get(pending.username) ?? null });
                return;
            }
            setSaving('idle');
            toast({ title: t('Could not save'), description: errorText(error), variant: 'destructive' });
            dirty.current = false;
            await invalidate(queryKeys.characters(campaignId));
        }
    }, [campaignId, invalidate, t, updateRecord]);

    const flush = useCallback(async () => {
        // Nacheinander speichern: die nächste Speicherung braucht den Stand der vorigen
        while (inflight.current) await inflight.current;
        const run = saveNow().finally(() => { inflight.current = null; });
        inflight.current = run;
        await run;
    }, [saveNow]);

    /** Konflikt entscheiden: eigene Werte behalten oder die gespeicherten übernehmen (übrige Änderungen beider Seiten bleiben). */
    const resolveConflict = useCallback((choice: 'mine' | 'theirs') => {
        const stored = theirs.current;
        const pending = latest.current;
        const from = base.current;
        theirs.current = null;
        setConflict(null);
        if (!stored || !pending || !from) return;
        const { merged } = threeWayMerge(from.data, pending.data, stored.data, { prefer: choice });
        base.current = stored;
        latest.current = { username: pending.username, data: merged };
        setDraft(merged);
        void flush();
    }, [flush]);

    /** Wartende Änderung sofort speichern (vor Aktionen oder einem Wechsel des Charakters). */
    const flushNow = useCallback(async () => {
        if (!timer.current) return;
        clearTimeout(timer.current);
        timer.current = null;
        await flush();
    }, [flush]);

    useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); void flush(); } }, [flush]);

    const onChange = useCallback((update: (d: CharacterData) => CharacterData) => {
        if (!username) return;
        setDraft(prev => {
            if (!prev) return prev;
            const next = update(prev);
            latest.current = { username, data: next };
            return next;
        });
        dirty.current = true;
        setSaving('pending');
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => { timer.current = null; void flush(); }, SAVE_DELAY);
    }, [username, flush]);

    const sheet = useMemo(() => (template && draft ? computeSheet(template, draft, record?.equipped ?? [], lang) : null), [template, draft, record?.equipped, lang]);
    const tracks = useMemo(() => {
        const result: Record<string, TrackStatus> = {};
        if (!template || !draft) return result;
        for (const p of template.progression ?? []) {
            try { result[p.key] = trackStatus(template, p.key, draft, info?.settings ?? {}); } catch (error) { log.warn('track status failed', { track: p.key, error }); }
        }
        return result;
    }, [template, draft, info?.settings]);

    return {
        templateQuery, charactersQuery, characters, record, info, template,
        draft, setDraft, saving, onChange, flush, flushNow, updateRecord, sheet, tracks,
        conflict, resolveConflict,
    };
}
