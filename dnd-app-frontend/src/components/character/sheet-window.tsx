'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { Campaign, RollSource } from '@tavern/shared';
import { ChevronLeft, ChevronRight, ExternalLink, PictureInPicture2, ScrollText } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import { applyCharacterEvent, castSpell, setItemCharges, equipItem, rollDice, takeStartItems, type CharacterRecord, type SpellRecord } from '@/lib/data-service';
import { queryKeys, useCharacters, useInvalidate, useItemData, useOwnInventory, usePlayerInventories, useSpells } from '@/lib/queries';
import { useDiceOverlay } from '@/components/dice/dice-overlay';
import { audienceFlags } from '@/components/dice/roll-audience';
import { designOf } from '@/components/campaign-room/campaign-room';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { EquipmentSlots, SpellDetailDialog } from './character-dialogs';
import { SheetSectionView, sheetSections, type SheetSection } from './character-sheet';
import { BAR_BUTTON, DEFAULT_ZOOM, FloatingWindow, fitBox, isBox, isZoom, type Box } from './floating-window';
import { CharacterConflictDialog } from './conflict-dialog';
import { useLivePresence } from '@/lib/live/live-context';
import { useCharacterEditor } from './use-character-editor';
import { useTurnControl } from '@/components/combat/use-turn-control';
import type { Lang } from './sheet-utils';

/** Feste Referenz, damit die Liste „Im Kampf“ nicht bei jedem Rendern neu gerechnet wird. */
const NO_ITEMS: CharacterRecord['equipped'] = [];

const MAIN_MIN = { w: 260, h: 260 };
const PART_MIN = { w: 220, h: 120 };

/** Ein abgetrennter Bereich als eigenes Fenster. */
interface Detached {
    username: string;
    section: string;
    box: Box;
    /** Höhe von Hand gesetzt (dann scrollt der Inhalt); fehlt = Höhe folgt dem Inhalt. */
    fixed?: boolean;
    /** Zoom des Inhalts. */
    zoom?: number;
    /** Höchste automatische Höhe (Kampfleiste bleibt frei). */
    maxHeight?: number;
}
/** Was je Kampagne und Betrachter in diesem Browser gemerkt wird. */
interface Stored {
    open: boolean;
    main: Box;
    /** Zoom des Hauptfensters. */
    mainZoom?: number;
    /** Angezeigter Charakter im Hauptfenster (nur DM). */
    username?: string;
    /** Zuletzt gezeigter Bereich je Charakter. */
    sections: Record<string, string>;
    detached: Detached[];
}

const storageKey = (campaignId: string, viewer: string) => `tavern-sheet-windows:${campaignId}:${viewer}`;
/** Bereich „Im Kampf“ (siehe `sheetSections`); fehlt er im Bogen der Vorlage, wird er hier ergänzt. */
const COMBAT_SECTION = 'actions:';
const partId = (d: { username: string; section: string }) => `${d.username}|${d.section}`;
const sameBox = (a: Box, b: Box) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

function defaults(): Stored {
    return { open: false, main: { x: 16, y: 80, w: window.innerWidth < 640 ? 280 : 340, h: Math.min(560, window.innerHeight - 120) }, sections: {}, detached: [] };
}

function load(key: string): Stored {
    const base = defaults();
    try {
        const raw = JSON.parse(localStorage.getItem(key) ?? 'null');
        if (!raw || typeof raw !== 'object') return base;
        return {
            open: raw.open === true,
            main: isBox(raw.main) ? fitBox(raw.main, MAIN_MIN) : base.main,
            mainZoom: isZoom(raw.mainZoom) ? raw.mainZoom : undefined,
            username: typeof raw.username === 'string' ? raw.username : undefined,
            sections: raw.sections && typeof raw.sections === 'object' ? raw.sections : {},
            detached: Array.isArray(raw.detached)
                ? raw.detached.filter((d: any) => typeof d?.username === 'string' && typeof d?.section === 'string' && isBox(d.box)).map((d: Detached) => ({ ...d, box: fitBox(d.box, PART_MIN) }))
                : [],
        };
    } catch { return base; }
}

/** Platz für ein neues abgetrenntes Fenster: rechts neben dem Hauptfenster untereinander, ist die Spalte voll, daneben. */
function nextSpot(s: Stored, w: number): Box {
    const gap = 12;
    const h = 200;
    let x = s.main.x + s.main.w + gap;
    for (let column = 0; column < 6; column++) {
        const inColumn = s.detached.filter(d => Math.abs(d.box.x - x) < 40);
        const y = inColumn.length ? Math.max(...inColumn.map(d => d.box.y + d.box.h)) + gap : s.main.y;
        if (y + h <= window.innerHeight - 8 || column === 5) return { x, y, w, h };
        x += Math.max(w, ...inColumn.map(d => d.box.w)) + gap;
    }
    return { x, y: s.main.y, w, h };
}

/**
 * Charakterbogen am Kartentisch: schmales Hauptfenster, das immer einen Bereich des Bogens zeigt (Attribute, Fertigkeiten,
 * Sprachen …, je nach Vorlage); Pfeile blättern. Der Knopf oben rechts trennt den Bereich als eigenes schmales Fenster ab,
 * dessen Höhe dem Inhalt folgt, bis sie von Hand geändert wird (dann scrollt es; Doppelklick auf die Leiste = wieder automatisch).
 * Alle Fenster sind an den Ecken skalierbar. Welche Fenster offen sind, wo sie liegen und welcher Bereich gezeigt wird, merkt sich der
 * Browser je Kampagne (`localStorage` `tavern-sheet-windows:<kampagne>:<betrachter>`). Der DM wählt den Charakter im Fenster.
 * `combatPage` (Symbol an der Kampfleiste): öffnet den Bereich „Im Kampf“ dieses Charakters als eigenes Fenster bzw. schließt ihn wieder.
 * `remember={false}`: nichts merken oder wiederherstellen (Karten-Reiter der Kampagne).
 */
export function SheetWindows({ campaign, viewer, isDm, open, onOpenChange, combatPage, remember = true }: {
    campaign: Campaign;
    viewer: string;
    isDm: boolean;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** `n` zählt die Klicks. */
    combatPage?: { username: string; n: number } | null;
    remember?: boolean;
}) {
    const key = storageKey(campaign.id, viewer);
    const [state, setState] = useState<Stored | null>(null);
    const [order, setOrder] = useState<string[]>([]);
    const characters = useCharacters(campaign.id).data ?? [];

    // Gemerkten Stand laden; war das Hauptfenster offen, wieder öffnen
    useEffect(() => {
        const stored = remember ? load(key) : defaults();
        setState(stored);
        if (stored.open) onOpenChange(true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
    // Öffnen/Schließen von außen (Blatt auf dem Tisch) übernehmen
    useEffect(() => { setState(s => (s && s.open !== open ? { ...s, open } : s)); }, [open]);
    useEffect(() => {
        if (!state || !remember) return;
        try { localStorage.setItem(key, JSON.stringify(state)); } catch { /* egal */ }
    }, [key, state, remember]);

    const focus = useCallback((id: string) => setOrder(o => (o[o.length - 1] === id ? o : [...o.filter(x => x !== id), id])), []);
    const order$ = useRef<string[]>([]);
    order$.current = order;
    // Fenstergröße geändert (Handy gedreht, Entwicklerwerkzeuge): alle Fenster wieder in den sichtbaren Bereich holen
    useEffect(() => {
        const refit = () => setState(s => {
            if (!s) return s;
            const main = fitBox(s.main, MAIN_MIN);
            const detached = s.detached.map(d => { const box = fitBox(d.box, PART_MIN); return sameBox(box, d.box) ? d : { ...d, box }; });
            return sameBox(main, s.main) && detached.every((d, i) => d === s.detached[i]) ? s : { ...s, main, detached };
        });
        window.addEventListener('resize', refit);
        return () => window.removeEventListener('resize', refit);
    }, []);
    const loaded = !!state;
    const handled = useRef(0);
    useEffect(() => {
        if (!loaded || !combatPage || handled.current === combatPage.n) return;
        handled.current = combatPage.n;
        const { username } = combatPage;
        const id = partId({ username, section: COMBAT_SECTION });
        setState(s => {
            if (!s) return s;
            const open = s.detached.find(d => partId(d) === id);
            if (open) {
                // Schließen nur, wenn es sichtbar ganz vorn liegt; sonst (verdeckt oder außerhalb des Bildschirms) nach vorn holen
                const box = fitBox(open.box, PART_MIN);
                const shown = sameBox(box, open.box) && order$.current[order$.current.length - 1] === id;
                return shown ? { ...s, detached: s.detached.filter(d => partId(d) !== id) } : { ...s, detached: s.detached.map(d => (partId(d) === id ? { ...d, box } : d)) };
            }
            // Rechts neben der Karte, bei Spielern unter der Initiative-Reihenfolge, immer über der Kampfleiste
            const top = !isDm && window.innerHeight > 700 ? 240 : 96;
            const box = fitBox({ x: window.innerWidth - 420 - 76, y: top, w: 420, h: 200 }, PART_MIN);
            return { ...s, detached: [...s.detached, { username, section: COMBAT_SECTION, box, maxHeight: Math.max(240, Math.min(640, window.innerHeight - top - 100)) }] };
        });
        focus(id);
    }, [loaded, combatPage, isDm, focus]);
    const z = (id: string) => Math.min(49, 40 + Math.max(0, order.indexOf(id)));

    if (!state) return null;
    const mainUser = isDm ? (characters.some(c => c.username === state.username) ? state.username : characters[0]?.username) : viewer;
    const users = [...new Set([...(state.open && mainUser ? [mainUser] : []), ...state.detached.map(d => d.username)])];

    const api: WindowsApi = {
        state, setState, focus, z, isDm, characters,
        mainUser, closeMain: () => onOpenChange(false),
    };
    return <>{users.map(username => <CharacterWindows key={username} campaign={campaign} viewer={viewer} username={username} api={api} />)}</>;
}

interface WindowsApi {
    state: Stored;
    setState: React.Dispatch<React.SetStateAction<Stored | null>>;
    focus: (id: string) => void;
    z: (id: string) => number;
    isDm: boolean;
    characters: CharacterRecord[];
    mainUser?: string;
    closeMain: () => void;
}

/** Alle Fenster eines Charakters teilen sich einen Entwurf (ein Speichervorgang, keine widersprüchlichen Stände). */
function CharacterWindows({ campaign, viewer, username, api }: { campaign: Campaign; viewer: string; username: string; api: WindowsApi }) {
    const { t, language } = useI18n();
    const lang = language as Lang;
    const invalidate = useInvalidate();
    const diceOverlay = useDiceOverlay();
    const { state, setState, focus, z, isDm } = api;
    const editor = useCharacterEditor(campaign.id, username);
    const { template, record, draft, sheet, tracks, onChange, flush, updateRecord, setDraft, conflict, resolveConflict } = editor;
    const turn = useTurnControl(campaign.id, username, isDm);
    useLivePresence(`sheet-window:${username}`, { sheet: username });
    const spells = useSpells(campaign.id, !!template?.spells).data ?? [];
    const hasSlots = !!template?.slots?.length;
    const itemData = useItemData(campaign.id, hasSlots);
    const own = username === viewer;
    const ownInventory = useOwnInventory(campaign.id, own && hasSlots);
    const [otherInventory] = usePlayerInventories(campaign.id, isDm && !own && hasSlots ? [username] : []);
    const inventoryItems = (own ? ownInventory.data : otherInventory?.data?.items) ?? [];
    const [spellDetail, setSpellDetail] = useState<SpellRecord | null>(null);

    const sections = useMemo(() => (template ? sheetSections(template, isDm, lang, t) : []), [template, isDm, lang, t]);
    const member = campaign.invitedUsernames.find(u => u.username === username);
    const name = record?.characterName || member?.characterName || username;

    const onRoll = async (source: RollSource) => {
        try {
            const result = await rollDice(campaign.id, { source, username, ...audienceFlags(diceOverlay?.audience) });
            if (diceOverlay) diceOverlay.show(result);
            else toast({ title: `${result.label}: ${result.total ?? '?'}`, description: [result.outcome?.label, result.dice].filter(Boolean).join(' · ') });
            await invalidate(queryKeys.rolls(campaign.id), queryKeys.combat(campaign.id));
        } catch (error) {
            toast({ title: t('Could not roll'), description: errorText(error), variant: 'destructive' });
        }
    };
    /** Zauber wirken: Platz verbrauchen, im Kampf hakt der Server die Aktion ab. */
    const onCast = async (spell: string, slot: string | null, item?: { itemId: string; level?: number }): Promise<boolean> => {
        try {
            await flush();
            const result = await castSpell(campaign.id, username, spell, slot, item);
            updateRecord(result);
            setDraft(result.data);
            toast({ title: t('{{name}} cast', { name: spells.find(s => s.key === spell)?.label ?? '' }) });
            await invalidate(queryKeys.combat(campaign.id));
            return true;
        } catch (error) {
            toast({ title: t('Action failed'), description: errorText(error), variant: 'destructive' });
            return false;
        }
    };
    /** Ladungen eines Items von Hand setzen. */
    const onCharges = async (itemId: string, current: number) => {
        try {
            const result = await setItemCharges(campaign.id, username, itemId, current);
            updateRecord(result);
        } catch (error) {
            toast({ title: t('Action failed'), description: errorText(error), variant: 'destructive' });
        }
    };
    const run = async (action: () => Promise<unknown>, success?: string) => {
        try {
            await flush();
            const result = await action();
            if (result && typeof result === 'object' && 'username' in result) { updateRecord(result as CharacterRecord); setDraft((result as CharacterRecord).data); }
            if (success) toast({ title: success });
        } catch (error) {
            toast({ title: t('Action failed'), description: errorText(error), variant: 'destructive' });
        }
    };

    const renderSection = (section: SheetSection) => template && draft && sheet && (
        <SheetSectionView
            block={section.block} template={template} data={draft} sheet={sheet} tracks={tracks} editing={false} isDm={isDm} spells={spells} equipped={record?.equipped ?? NO_ITEMS}
            design={designOf(campaign, viewer)} portrait={{ image: member?.characterImage || member?.avatar, name }}
            onChange={onChange} onRoll={onRoll} onCast={onCast} onCharges={onCharges} turn={turn} outdated={(editor.info?.latestVersion ?? 0) > (editor.info?.version ?? 0)}
            onEvent={event => run(() => applyCharacterEvent(campaign.id, username, event))}
            onTakeStartItems={id => run(async () => {
                const result = await takeStartItems(campaign.id, username, id);
                await invalidate(queryKeys.inventory(campaign.id));
                return result;
            }, t('Starting equipment added to the inventory'))}
            onShowSpell={setSpellDetail}
            renderEquipment={() => (
                <EquipmentSlots template={template} equipped={record?.equipped ?? []} items={inventoryItems} itemData={itemData.data ?? {}} onRoll={onRoll}
                    onEquip={(itemId, slot) => run(async () => {
                        const equipped = await equipItem(campaign.id, itemId, slot);
                        if (record) updateRecord({ ...record, equipped });
                        await invalidate(queryKeys.inventory(campaign.id));
                    })} />
            )}
        />
    );

    // ---------------------------------------------------------------- Hauptfenster
    const isMain = state.open && api.mainUser === username;
    const currentKey = state.sections[username];
    const index = Math.max(0, sections.findIndex(s => s.key === currentKey));
    const current = sections[index] as SheetSection | undefined;
    const show = (i: number) => {
        const next = sections[(i + sections.length) % sections.length];
        if (next) setState(s => s && { ...s, sections: { ...s.sections, [username]: next.key } });
    };
    const setMainBox = useCallback((box: Box) => setState(s => s && { ...s, main: box }), [setState]);
    const detach = () => {
        if (!current) return;
        const id = partId({ username, section: current.key });
        setState(s => {
            if (!s || s.detached.some(d => partId(d) === id)) return s;
            const box = fitBox(nextSpot(s, Math.min(300, s.main.w)), PART_MIN);
            return { ...s, detached: [...s.detached, { username, section: current.key, box }] };
        });
        focus(id);
    };
    const detachedHere = current ? state.detached.some(d => partId(d) === partId({ username, section: current.key })) : false;

    const setPartBox = useCallback((id: string, box: Box) => setState(s => s && { ...s, detached: s.detached.map(d => (partId(d) === id ? { ...d, box } : d)) }), [setState]);
    const setPartFixed = (id: string, fixed: boolean) => setState(s => s && { ...s, detached: s.detached.map(d => (partId(d) === id ? { ...d, fixed } : d)) });
    const setPartZoom = (id: string, zoom: number) => setState(s => s && { ...s, detached: s.detached.map(d => (partId(d) === id ? { ...d, zoom } : d)) });
    const closePart = (id: string) => setState(s => s && { ...s, detached: s.detached.filter(d => partId(d) !== id) });

    const loading = !template || !draft || !sheet;
    const campaignLink = `/campaigns/${encodeURIComponent(campaign.id)}?tab=character`;

    return (
        <>
            <CharacterConflictDialog conflict={conflict} template={template} characters={api.characters} onResolve={resolveConflict} />
            {isMain && (
                <FloatingWindow box={state.main} onBox={setMainBox} min={MAIN_MIN} zoom={state.mainZoom ?? DEFAULT_ZOOM} onZoom={zoom => setState(s => s && { ...s, mainZoom: zoom })} label={t('Character sheet')} testId="sheet-window"
                    z={z('main')} onFocus={() => focus('main')} onClose={api.closeMain}
                    icon={<ScrollText className="h-4 w-4" />} title={isDm ? t('Character sheets') : name}
                    actions={<>
                        <Link href={campaignLink} target={`tavern-campaign-${campaign.id}`} title={t('Open the sheet in the campaign')} aria-label={t('Open the sheet in the campaign')}
                            className={BAR_BUTTON} data-testid="sheet-window-open-campaign"><ExternalLink className="h-3.5 w-3.5" /></Link>
                        <button type="button" onClick={detach} disabled={!current || detachedHere} title={t('Open this section as its own window')} aria-label={t('Open this section as its own window')}
                            className={BAR_BUTTON} data-testid="sheet-window-detach"><PictureInPicture2 className="h-3.5 w-3.5" /></button>
                    </>}
                    header={<>
                    <div className="flex flex-col gap-1 border-b border-[#8d5a34]/30 bg-[#f6e3bd] px-1.5 py-1">
                        {isDm && api.characters.length > 0 && (
                            <Select value={username} onValueChange={u => setState(s => s && { ...s, username: u })}>
                                <SelectTrigger className="h-7 text-sm" aria-label={t('Character')} data-testid="sheet-window-character"><SelectValue /></SelectTrigger>
                                <SelectContent className="z-[80]">{api.characters.map(c => <SelectItem key={c.username} value={c.username}>{c.characterName || c.username}</SelectItem>)}</SelectContent>
                            </Select>
                        )}
                        <div className="flex items-center gap-1" data-testid="sheet-window-pager"
                            onKeyDown={e => { if (e.key === 'ArrowLeft') { e.preventDefault(); show(index - 1); } if (e.key === 'ArrowRight') { e.preventDefault(); show(index + 1); } }}>
                            <button type="button" onClick={() => show(index - 1)} disabled={sections.length < 2} aria-label={t('Previous section')} title={t('Previous section')}
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-[#8d5a34]/15 disabled:opacity-30" data-testid="sheet-window-prev"><ChevronLeft className="h-4 w-4" /></button>
                            <div className="min-w-0 flex-1 text-center" aria-live="polite">
                                <div className="truncate font-headline text-sm font-bold leading-tight" data-testid="sheet-window-section">{current?.title ?? '…'}</div>
                                {sections.length > 1 && <div className="text-xs tabular-nums opacity-70">{index + 1} / {sections.length}</div>}
                            </div>
                            <button type="button" onClick={() => show(index + 1)} disabled={sections.length < 2} aria-label={t('Next section')} title={t('Next section')}
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-[#8d5a34]/15 disabled:opacity-30" data-testid="sheet-window-next"><ChevronRight className="h-4 w-4" /></button>
                        </div>
                    </div>
                    </>}>
                    <div className="p-1.5 [&_.cr-rib]:hidden" data-testid="sheet-window-body" data-section={current?.key}>
                        {loading ? <Skeleton className="h-40 w-full" /> : current ? renderSection(current) : <p className="p-3 text-center text-sm">{t('This template has no sheet layout.')}</p>}
                    </div>
                </FloatingWindow>
            )}

            {/* Abgetrennte Bereiche */}
            {state.detached.filter(d => d.username === username).map(d => {
                const id = partId(d);
                const section: SheetSection | undefined = sections.find(s => s.key === d.section)
                    ?? (d.section === COMBAT_SECTION ? { key: COMBAT_SECTION, block: { block: 'actions' }, title: t('In combat') } : undefined);
                if (!loading && !section) return null;
                return (
                    <FloatingWindow key={id} box={d.box} onBox={box => setPartBox(id, box)} min={PART_MIN} autoHeight={!d.fixed} maxAutoHeight={typeof d.maxHeight === 'number' ? d.maxHeight : undefined} zoom={isZoom(d.zoom) ? d.zoom : DEFAULT_ZOOM} onZoom={zoom => setPartZoom(id, zoom)}
                        onManualHeight={() => { if (!d.fixed) setPartFixed(id, true); }} onBarDoubleClick={() => setPartFixed(id, false)}
                        label={section?.title ?? t('Character sheet')} testId="sheet-part" z={z(id)} onFocus={() => focus(id)} onClose={() => closePart(id)}
                        title={<><span data-testid="sheet-part-title">{section?.title ?? '…'}</span>{isDm && <span className="font-normal opacity-80"> · {name}</span>}</>}>
                        <div className="p-1.5 [&_.cr-rib]:hidden" data-section={d.section}>
                            {loading || !section ? <Skeleton className="h-24 w-full" /> : renderSection(section)}
                        </div>
                    </FloatingWindow>
                );
            })}

            {template && <SpellDetailDialog spell={spellDetail} template={template} onOpenChange={o => !o && setSpellDetail(null)} />}
        </>
    );
}
