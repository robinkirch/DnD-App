'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
    computeSheet, isCampaignDm, trackStatus,
    type Campaign, type CharacterData, type RollSource, type TrackStatus,
} from '@tavern/shared';
import { Award, BookOpen, Check, Dices, EyeOff, Loader2, Pencil, Settings2, SlidersHorizontal } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import { logger } from '@/lib/logger';
import { cn } from '@/lib/utils';
import {
    advanceCharacter, applyCharacterEvent, approveAdvance, awardProgression, confirmPhase, equipItem, requestAdvance, rollDice, saveCharacter,
    startPhase, type CharacterRecord, type SpellRecord,
} from '@/lib/data-service';
import {
    queryKeys, useCampaignTemplate, useCharacters, useInvalidate, useItemData, useOwnInventory, usePlayerInventories, useProgression, useRolls,
    useSpells,
} from '@/lib/queries';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CharacterSheet } from './character-sheet';
import { useTourPage } from '@/components/tour/tour-provider';
import {
    AdvanceDialog, AwardDialog, BonusDialog, EquipmentSlots, PhasePanel, SpellDetailDialog, SpellPickerDialog, TemplateSettingsDialog,
} from './character-dialogs';
import { edit, L, newEntryKey, toneClass, type Lang } from './sheet-utils';

const log = logger.scope('character');
const SAVE_DELAY = 700;

/**
 * Unterreiter „Bogen“ im Charakter-Reiter: Bogen aus der Vorlage der Kampagne, Würfe (Server), Fortschritt.
 * Spieler sehen ihren Charakter, der DM alle Spieler und hat Werkzeuge für EP, Prüfphase und Vorlage.
 * `username`: von außen gewählter Charakter (DM-Auswahl in `CharacterHub`); ohne Angabe eigene Auswahl.
 * Änderungen werden verzögert automatisch gespeichert; der Server bereinigt sie gegen die Vorlage.
 */
export function CharacterTab({ campaign, username }: { campaign: Campaign; username?: string }) {
    const { user } = useAuth();
    const { t, language } = useI18n();
    const lang = language as Lang;
    const queryClient = useQueryClient();
    const invalidate = useInvalidate();
    const isDm = !!user && isCampaignDm(campaign, user.username);

    const templateQuery = useCampaignTemplate(campaign.id);
    const charactersQuery = useCharacters(campaign.id);
    const characters = charactersQuery.data ?? [];
    const controlled = username !== undefined;
    const [ownSelection, setSelected] = useState<string | undefined>(undefined);
    useEffect(() => {
        if (!controlled && !ownSelection && characters.length) setSelected(isDm ? characters[0].username : user?.username);
    }, [characters, ownSelection, isDm, user?.username, controlled]);
    const selected = controlled ? username : ownSelection;
    const record = characters.find(c => c.username === selected);
    const info = templateQuery.data;
    const template = info?.template;

    const rolls = useRolls(campaign.id);
    const spellsQuery = useSpells(campaign.id, !!template?.spells);
    const itemData = useItemData(campaign.id, !!template?.slots?.length);
    const progression = useProgression(campaign.id, !!template?.progression?.some(p => p.mode === 'checkmarks'));
    const ownInventory = useOwnInventory(campaign.id, !!selected && selected === user?.username && !!template?.slots?.length);
    const [otherInventory] = usePlayerInventories(campaign.id, isDm && selected && selected !== user?.username && template?.slots?.length ? [selected] : []);
    const inventoryItems = (selected === user?.username ? ownInventory.data : otherInventory?.data?.items) ?? [];

    // ---------------------------------------------------------------- Entwurf + automatisches Speichern
    const [draft, setDraft] = useState<CharacterData | null>(null);
    const [saving, setSaving] = useState<'idle' | 'pending' | 'saving' | 'saved'>('idle');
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
        queryClient.setQueryData<CharacterRecord[]>(queryKeys.characters(campaign.id), prev => (prev ?? []).map(c => (c.username === next.username ? next : c)));
    }, [queryClient, campaign.id]);

    const flush = useCallback(async () => {
        const pending = latest.current;
        if (!pending) return;
        latest.current = null;
        setSaving('saving');
        try {
            const saved = await saveCharacter(campaign.id, pending.username, pending.data);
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
            await invalidate(queryKeys.characters(campaign.id));
        }
    }, [campaign.id, invalidate, t, updateRecord]);

    useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); void flush(); } }, [flush]);

    const onChange = useCallback((update: (d: CharacterData) => CharacterData) => {
        if (!selected) return;
        setDraft(prev => {
            if (!prev) return prev;
            const next = update(prev);
            latest.current = { username: selected, data: next };
            return next;
        });
        dirty.current = true;
        setSaving('pending');
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => { timer.current = null; void flush(); }, SAVE_DELAY);
    }, [selected, flush]);

    // ---------------------------------------------------------------- Berechnung
    const sheet = useMemo(() => (template && draft ? computeSheet(template, draft, record?.equipped ?? [], lang) : null), [template, draft, record?.equipped, lang]);
    const tracks = useMemo(() => {
        const result: Record<string, TrackStatus> = {};
        if (!template || !draft) return result;
        for (const p of template.progression ?? []) {
            try { result[p.key] = trackStatus(template, p.key, draft, info?.settings ?? {}); } catch (error) { log.warn('track status failed', { track: p.key, error }); }
        }
        return result;
    }, [template, draft, info?.settings]);

    // ---------------------------------------------------------------- Würfeln
    const variants = useMemo(() => {
        const map = new Map<string, string>();
        for (const c of template?.checks ?? []) for (const v of c.variants ?? []) map.set(v.key, L(v.label, lang));
        return [...map.entries()];
    }, [template, lang]);
    const [variant, setVariant] = useState('none');
    const [target, setTarget] = useState('');
    const [hidden, setHidden] = useState(false);

    const onRoll = async (source: RollSource) => {
        if (!selected) return;
        try {
            const result = await rollDice(campaign.id, {
                source, username: selected, variant: variant === 'none' ? undefined : variant,
                target: target.trim() ? Number(target) : undefined, hidden: isDm && hidden,
            });
            toast({ title: `${result.label}: ${result.total}`, description: [result.outcome?.label, result.dice].filter(Boolean).join(' · ') });
            await invalidate(queryKeys.rolls(campaign.id));
        } catch (error) {
            toast({ title: t('Could not roll'), description: errorText(error), variant: 'destructive' });
        }
    };

    // ---------------------------------------------------------------- Aktionen
    const run = async (action: () => Promise<CharacterRecord | CharacterRecord[] | unknown>, success?: string) => {
        try {
            if (timer.current) { clearTimeout(timer.current); timer.current = null; await flush(); }
            const result = await action();
            if (Array.isArray(result)) result.forEach(r => updateRecord(r as CharacterRecord));
            else if (result && typeof result === 'object' && 'username' in (result as object)) { updateRecord(result as CharacterRecord); setDraft((result as CharacterRecord).data); }
            if (success) toast({ title: success });
        } catch (error) {
            toast({ title: t('Action failed'), description: errorText(error), variant: 'destructive' });
        }
    };

    const [editing, setEditing] = useState(false);
    const [advanceTrack, setAdvanceTrack] = useState<string | null>(null);
    const [awardOpen, setAwardOpen] = useState(false);
    const [bonusOpen, setBonusOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [spellList, setSpellList] = useState<string | null>(null);
    const [spellDetail, setSpellDetail] = useState<SpellRecord | null>(null);

    // Tour des Charakterbogens (Hook vor jedem frühen return)
    useTourPage('character', { ready: !!template && !!draft && !!sheet, isDm });

    // ---------------------------------------------------------------- Darstellung
    if (!campaign.grimoireId) {
        return <div className="text-center py-10 border-2 border-dashed rounded-lg text-muted-foreground">{t('Character sheets need a linked grimoire.')}</div>;
    }
    if (templateQuery.isError || charactersQuery.isError) {
        return <div className="text-center py-10 border-2 border-dashed rounded-lg text-muted-foreground">{t('The character sheet could not be loaded.')}</div>;
    }
    if (!info || !template || charactersQuery.isPending) {
        return <div className="grid gap-4 lg:grid-cols-3"><Skeleton className="h-64" /><Skeleton className="h-64" /><Skeleton className="h-64" /></div>;
    }
    if (isDm && characters.length === 0) {
        return <div className="text-center py-10 border-2 border-dashed rounded-lg text-muted-foreground">{t('No players in this campaign yet.')}</div>;
    }

    const spells = spellsQuery.data ?? [];
    const updateAvailable = info.latestVersion !== null && info.latestVersion > info.version;
    const ownSpellKeys = (list: string) => Object.values((draft?.lists?.[list] ?? {}) as Record<string, any>).map(e => String(e?.spell ?? ''));

    return (
        <div className="flex flex-col gap-4" data-testid="character-tab">
            <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3" data-tour="character-toolbar" data-testid="character-toolbar">
                {isDm && !controlled ? (
                    <Select value={selected ?? characters[0]?.username ?? ''} onValueChange={username => { if (timer.current) { clearTimeout(timer.current); timer.current = null; void flush(); } setSelected(username); }}>
                        <SelectTrigger className="w-56" aria-label={t('Character')} data-testid="character-select"><SelectValue /></SelectTrigger>
                        <SelectContent>{characters.map(c => <SelectItem key={c.username} value={c.username}>{c.characterName || c.username}</SelectItem>)}</SelectContent>
                    </Select>
                ) : (
                    <h2 className="font-headline text-xl font-semibold">{record?.characterName || record?.username}</h2>
                )}
                <span className="text-xs text-muted-foreground">{info.name} · v{info.version}</span>
                <span className="text-xs text-muted-foreground flex items-center gap-1" aria-live="polite" data-testid="save-status">
                    {saving === 'saving' || saving === 'pending' ? <><Loader2 className="h-3 w-3 animate-spin" />{t('Saving…')}</> : saving === 'saved' ? <><Check className="h-3 w-3" />{t('Saved')}</> : null}
                </span>
                <div className="ml-auto flex flex-wrap gap-2">
                    <Button variant={editing ? 'default' : 'outline'} size="sm" onClick={() => setEditing(!editing)} data-testid="toggle-edit" data-tour="character-edit">
                        <Pencil className="mr-1 h-4 w-4" />{editing ? t('Done') : t('Edit')}
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setBonusOpen(true)} data-tour="character-bonuses"><SlidersHorizontal className="mr-1 h-4 w-4" />{t('Bonuses')}</Button>
                    {isDm && <Button variant="outline" size="sm" onClick={() => setAwardOpen(true)} data-testid="open-award" data-tour="character-award"><Award className="mr-1 h-4 w-4" />{t('Award')}</Button>}
                    {isDm && (
                        <Button variant="outline" size="sm" onClick={() => setSettingsOpen(true)} data-testid="open-template-settings" data-tour="character-template">
                            <Settings2 className="mr-1 h-4 w-4" />{t('Template')}{updateAvailable && <span className="ml-1 h-2 w-2 rounded-full bg-amber-500" aria-label={t('Update available')} />}
                        </Button>
                    )}
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-sm" data-testid="roll-options" data-tour="character-roll-options">
                <Dices className="h-4 w-4 text-muted-foreground" />
                {variants.length > 0 && (
                    <Select value={variant} onValueChange={setVariant}>
                        <SelectTrigger className="h-8 w-36" aria-label={t('Roll mode')}><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="none">{t('Normal')}</SelectItem>
                            {variants.map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}
                        </SelectContent>
                    </Select>
                )}
                {(template.checks ?? []).some(c => c.target) && (
                    <Input className="h-8 w-24" type="number" placeholder={t('Target')} value={target} onChange={e => setTarget(e.target.value)} aria-label={t('Target number (optional)')} />
                )}
                {isDm && (
                    <label className="flex items-center gap-2"><Switch checked={hidden} onCheckedChange={setHidden} /><EyeOff className="h-4 w-4" />{t('Hidden')}</label>
                )}
                <span className="text-xs text-muted-foreground">{t('Click a value to roll. The server rolls.')}</span>
            </div>

            <PhasePanel template={template} state={progression.data} isDm={isDm}
                onStart={track => run(async () => { await startPhase(campaign.id, track); await invalidate(queryKeys.progression(campaign.id)); })}
                onConfirm={apply => run(async () => { await confirmPhase(campaign.id, apply); await invalidate(queryKeys.progression(campaign.id), queryKeys.characters(campaign.id)); }, apply ? t('Results applied') : t('Results discarded'))} />

            {draft && sheet && (
                <CharacterSheet
                    template={template} data={draft} sheet={sheet} tracks={tracks} editing={editing} isDm={isDm} spells={spells}
                    onChange={onChange} onRoll={onRoll}
                    onEvent={event => selected && run(() => applyCharacterEvent(campaign.id, selected, event))}
                    onAdvance={track => setAdvanceTrack(track)}
                    onRequestApproval={track => selected && run(() => requestAdvance(campaign.id, selected, track), t('Request sent'))}
                    onApprove={(track, approve) => selected && run(() => approveAdvance(campaign.id, selected, track, approve))}
                    onPickSpell={list => setSpellList(list)}
                    onShowSpell={setSpellDetail}
                    renderEquipment={() => (
                        <EquipmentSlots template={template} equipped={record?.equipped ?? []} items={inventoryItems} itemData={itemData.data ?? {}} onRoll={onRoll}
                            onEquip={(itemId, slot) => selected && run(async () => {
                                const equipped = await equipItem(campaign.id, itemId, slot);
                                if (record) updateRecord({ ...record, equipped });
                                await invalidate(queryKeys.inventory(campaign.id));
                            })} />
                    )}
                />
            )}

            <section className="rounded-lg border bg-card p-3" data-testid="roll-log" data-tour="character-rolls">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1"><BookOpen className="h-3.5 w-3.5" />{t('Recent rolls')}</h3>
                <ul className="flex flex-col gap-1 text-sm">
                    {(rolls.data ?? []).slice(0, 10).map(r => (
                        <li key={r.id} className="flex flex-wrap items-baseline gap-x-2" data-testid="roll-entry">
                            <span className="text-xs text-muted-foreground tabular-nums">{new Date(r.createdAt).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })}</span>
                            <span className="font-medium">{r.characterName || r.username}</span>
                            <span>{r.label}</span>
                            <span className="text-muted-foreground font-mono text-xs">{r.dice}</span>
                            <span className="font-semibold tabular-nums">= {r.total}</span>
                            {r.outcome && <span className={cn('text-xs', toneClass(r.outcome.tone))}>{r.outcome.label}</span>}
                            {r.hidden && <span className="text-xs rounded bg-muted px-1">{t('hidden')}</span>}
                        </li>
                    ))}
                    {(rolls.data ?? []).length === 0 && <li className="text-muted-foreground">{t('No rolls yet.')}</li>}
                </ul>
            </section>

            {advanceTrack && draft && sheet && (
                <AdvanceDialog open={!!advanceTrack} onOpenChange={open => !open && setAdvanceTrack(null)} template={template} data={draft} sheet={sheet}
                    track={advanceTrack} status={tracks[advanceTrack]} settings={info.settings}
                    onSubmit={async choices => { if (selected) await run(() => advanceCharacter(campaign.id, selected, advanceTrack, choices), t('Advanced!')); }} />
            )}
            {isDm && (
                <AwardDialog open={awardOpen} onOpenChange={setAwardOpen} template={template} characters={characters}
                    onSubmit={input => run(() => awardProgression(campaign.id, input), t('Awarded'))} />
            )}
            {draft && <BonusDialog open={bonusOpen} onOpenChange={setBonusOpen} template={template} data={draft} isDm={isDm} onChange={onChange} />}
            {isDm && <TemplateSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} campaignId={campaign.id} info={info} />}
            {spellList && (
                <SpellPickerDialog open={!!spellList} onOpenChange={open => !open && setSpellList(null)} template={template} spells={spells} existing={ownSpellKeys(spellList)}
                    onPick={spell => {
                        const field = (template.lists ?? []).find(l => l.key === spellList)?.fields?.find(f => f.type === 'spellRef')?.key ?? 'spell';
                        onChange(edit.entryField(spellList, newEntryKey('spell'), field, spell.key));
                    }} />
            )}
            <SpellDetailDialog spell={spellDetail} template={template} onOpenChange={open => !open && setSpellDetail(null)} />
        </div>
    );
}
