'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { computeSheet, trackStatus, type CharacterData, type TrackStatus } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import { logger } from '@/lib/logger';
import { saveCharacter, type CharacterRecord } from '@/lib/data-service';
import { queryKeys, useCampaignTemplate, useCharacters, useInvalidate } from '@/lib/queries';
import type { Lang } from './sheet-utils';

const log = logger.scope('character');
const SAVE_DELAY = 700;

export type SaveState = 'idle' | 'pending' | 'saving' | 'saved';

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
            setDraft(record.data);
            return;
        }
        if (!dirty.current) setDraft(record.data);
    }, [record]);

    const updateRecord = useCallback((next: CharacterRecord) => {
        queryClient.setQueryData<CharacterRecord[]>(queryKeys.characters(campaignId), prev => (prev ?? []).map(c => (c.username === next.username ? next : c)));
    }, [queryClient, campaignId]);

    const flush = useCallback(async () => {
        const pending = latest.current;
        if (!pending) return;
        latest.current = null;
        setSaving('saving');
        try {
            const saved = await saveCharacter(campaignId, pending.username, pending.data);
            // Nur übernehmen, wenn nichts Neues wartet und noch derselbe Charakter angezeigt wird
            if (!latest.current && shownFor.current === pending.username) {
                dirty.current = false;
                updateRecord(saved);
                setDraft(saved.data);
            }
            setSaving('saved');
        } catch (error) {
            setSaving('idle');
            toast({ title: t('Could not save'), description: errorText(error), variant: 'destructive' });
            dirty.current = false;
            await invalidate(queryKeys.characters(campaignId));
        }
    }, [campaignId, invalidate, t, updateRecord]);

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
    };
}
