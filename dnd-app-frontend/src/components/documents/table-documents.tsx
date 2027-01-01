'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, FileText } from 'lucide-react';
import type { Campaign } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { useDocuments, usePrivateDocument } from '@/lib/queries';
import { BAR_BUTTON, FloatingWindow, fitBox, isBox, type Box } from '@/components/character/floating-window';
import { DocumentView, NewDocumentDialog } from './documents-panel';

/**
 * Dokumente am Kartentisch: Pergamentstapel und Büchlein auf dem linken Beistelltisch (am Handy ohne Tisch ein Knopf
 * in der Kopfleiste) und ein verschiebbares Fenster mit Auswahl (Meine Notiz, gemeinsame Dokumente, neues Dokument). Ohne Zoom: Lexical setzt die Schreibmarken nach
 * Bildschirmkoordinaten, CSS-`zoom` würde sie verschieben.
 */

const MIN = { w: 300, h: 320 };
/** Leiste, Auswahl und Rahmen des Fensters (px): der Rest gehört dem Dokument. */
const CHROME = 86;
const PRIVATE = 'private';
const NEW = '__new';
/** Auswahl „irgendein gemeinsames Dokument“ (Klick auf den Stapel ohne zuletzt gewähltes): das erste der Liste. */
const SHARED = '__shared';

export interface WindowState { open: boolean; box: Box; selected: string | null }
const storageKey = (campaignId: string, viewer: string) => `tavern-doc-window:${campaignId}:${viewer}`;

function defaults(): WindowState {
    const w = Math.min(460, window.innerWidth - 32);
    const h = Math.min(620, window.innerHeight - 120);
    return { open: false, box: { x: Math.max(16, (window.innerWidth - w) / 2), y: 90, w, h }, selected: null };
}

function load(key: string): WindowState {
    const base = defaults();
    try {
        const raw = JSON.parse(localStorage.getItem(key) ?? 'null');
        if (!raw || typeof raw !== 'object') return base;
        return {
            open: raw.open === true,
            box: isBox(raw.box) ? fitBox(raw.box, MIN) : base.box,
            selected: typeof raw.selected === 'string' ? raw.selected : null,
        };
    } catch { return base; }
}

/** Zustand des Fensters je Kampagne und Betrachter (localStorage). */
export function useTableDocuments(campaignId: string, viewer: string) {
    const key = storageKey(campaignId, viewer);
    const [state, setState] = useState<WindowState | null>(null);
    useEffect(() => { setState(load(key)); }, [key]);
    useEffect(() => { if (state) localStorage.setItem(key, JSON.stringify(state)); }, [key, state]);
    const update = (patch: Partial<WindowState>) => setState(prev => (prev ? { ...prev, ...patch } : prev));
    return { state, update };
}

/** Was der Gegenstand auf dem Tisch öffnet: gemeinsame Dokumente (Stapel) oder die eigene Notiz (Büchlein). */
export type TableDocKind = 'documents' | 'private';

/** Fenster öffnen und passend wählen: das Büchlein die Notiz, der Stapel das zuletzt gewählte gemeinsame Dokument. */
export function openTableDocument(state: WindowState, kind: TableDocKind): Partial<WindowState> {
    if (kind === 'private') return { open: true, selected: PRIVATE };
    const shared = state.selected && state.selected !== PRIVATE ? state.selected : SHARED;
    return { open: true, selected: shared };
}

/** Ist gerade das gezeigt, was dieser Gegenstand öffnet? */
export function tableDocumentShown(state: WindowState | null, kind: TableDocKind) {
    if (!state?.open) return false;
    return kind === 'private' ? state.selected === PRIVATE : state.selected !== null && state.selected !== PRIVATE;
}

/** Pergamentstapel bzw. Büchlein auf dem linken Beistelltisch (Bild `public/table/doc-*.svg`). */
export function TableDocItem({ kind, open, onOpen }: { kind: TableDocKind; open: boolean; onOpen: () => void }) {
    const { t } = useI18n();
    const label = kind === 'private' ? t('My note') : t('Documents');
    return (
        <button type="button" onClick={onOpen} title={label} aria-label={label} aria-expanded={open}
            data-testid="map-table-doc" data-doc={kind} data-open={open}
            className={cn('tk-book block h-full w-full outline-none', kind === 'private' ? 'tk-doc-note' : 'tk-doc-stack', open && 'tk-book-lifted')} />
    );
}

/** Knopf in der Kopfleiste des Kartentischs, nur wenn kein Tisch zu sehen ist (schmale Fenster). */
export function DocumentsButton({ open, onOpen }: { open: boolean; onOpen: () => void }) {
    const { t } = useI18n();
    return (
        <button type="button" onClick={onOpen} data-testid="table-documents-open" aria-pressed={open}
            className="inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-sm font-semibold hover:bg-black/10 sm:hidden">
            <FileText className="h-4 w-4" /><span className="hidden md:inline">{t('Documents')}</span>
        </button>
    );
}

export function DocumentsWindow({ campaign, isDm, showShared, showPrivate, state, update, z, onFocus }: {
    campaign: Campaign;
    isDm: boolean;
    /** Unterreiter „Dokumente“ sichtbar. */
    showShared: boolean;
    /** Unterreiter „Meine Notiz“ sichtbar (nur Spieler). */
    showPrivate: boolean;
    state: WindowState | null;
    update: (patch: Partial<WindowState>) => void;
    z: number;
    onFocus: () => void;
}) {
    const { t } = useI18n();
    const open = !!state?.open;
    const documents = useDocuments(campaign.id, open && showShared);
    const privateNote = usePrivateDocument(campaign.id, open && showPrivate && !isDm);
    const [creating, setCreating] = useState(false);
    if (!state || !open) return null;

    const shared = [...(documents.data ?? [])].sort((a, b) => a.title.localeCompare(b.title));
    const fallback = showPrivate && !isDm ? PRIVATE : shared[0]?.id ?? null;
    const selected = state.selected === PRIVATE ? (showPrivate && !isDm ? PRIVATE : fallback)
        : state.selected === SHARED ? shared[0]?.id ?? null
        : shared.some(d => d.id === state.selected) ? state.selected : fallback;
    const doc = selected === PRIVATE ? privateNote.data ?? null : shared.find(d => d.id === selected) ?? null;
    const tab = selected === PRIVATE ? 'privateNote' : 'documents';

    return (
        <>
            <FloatingWindow box={state.box} onBox={box => update({ box })} min={MIN} label={t('Documents')} testId="doc-window" z={z}
                onFocus={onFocus} onClose={() => update({ open: false })}
                icon={<FileText className="h-4 w-4" />} title={t('Documents')}
                actions={<Link href={`/campaigns/${campaign.id}?tab=log`} target={`tavern-campaign-${campaign.id}`} title={t('Open in the campaign')}
                    aria-label={t('Open in the campaign')} className={BAR_BUTTON} data-testid="doc-window-campaign" data-tab={tab}><ExternalLink className="h-3.5 w-3.5" /></Link>}
                header={
                    <div className="border-b border-[#8d5a34]/30 bg-[#f6e3bd] px-1.5 py-1">
                        <select value={selected ?? ''} data-testid="doc-window-select" aria-label={t('Document')}
                            className="h-8 w-full rounded-md border border-[#8d5a34]/40 bg-[#fdf5e2] px-2 text-sm text-[#3b2414]"
                            onChange={e => {
                                if (e.target.value === NEW) setCreating(true);
                                else update({ selected: e.target.value });
                            }}>
                            {!selected && <option value="">–</option>}
                            {showPrivate && !isDm && <optgroup label={t('Private')}><option value={PRIVATE}>{t('My note')}</option></optgroup>}
                            {shared.length > 0 && (
                                <optgroup label={t('Group')}>
                                    {shared.map(d => <option key={d.id} value={d.id}>{d.title} · {d.dmVisible ? t('With DM') : t('Without DM')}</option>)}
                                </optgroup>
                            )}
                            {showShared && !isDm && <option value={NEW}>+ {t('New document')}</option>}
                        </select>
                    </div>
                }>
                <div className="cr-paper flex flex-col p-1.5" style={{ height: Math.max(MIN.h - CHROME, state.box.h - CHROME) }}>
                    {doc
                        ? <DocumentView key={doc.id} campaign={campaign} doc={doc} isDm={isDm} compact />
                        : <p className="p-3 text-sm text-muted-foreground">{isDm ? t('The players have not shared any documents with you yet.') : t('No documents yet. Create one and write together with your group.')}</p>}
                </div>
            </FloatingWindow>
            <NewDocumentDialog open={creating} onOpenChange={setCreating} campaignId={campaign.id} onCreated={created => update({ selected: created.id })} />
        </>
    );
}
