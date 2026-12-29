'use client';

import { useEffect, useMemo, useState } from 'react';
import {
    isCampaignDm, spellAccessFor,
    type Campaign, type RollSource,
} from '@tavern/shared';
import { Award, BookOpen, Check, FileUp, Loader2, Pencil, ScrollText, SlidersHorizontal, Sparkle } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { errorText } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import {
    advanceCharacter, applyCharacterEvent, approveAdvance, awardProgression, castSpell, setItemCharges, confirmPhase, equipItem, requestAdvance, rollDice, takeStartItems,
    startPhase, undoAdvance, type CharacterRecord, type SpellRecord,
} from '@/lib/data-service';
import { useDiceOverlay } from '@/components/dice/dice-overlay';
import { RollAudienceSelect, audienceFlags } from '@/components/dice/roll-audience';
import { RollBreakdown } from '@/components/dice/roll-breakdown';
import {
    queryKeys, useInvalidate, useItemData, useOwnInventory, usePlayerInventories, useProgression, useRolls,
    useSpells,
} from '@/lib/queries';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { designOf } from '@/components/campaign-room/campaign-room';
import { CharacterImportDialog } from './import-dialog';
import { SpellLibraryDialog } from './spell-library';
import { CharacterSheet } from './character-sheet';
import { CharacterConflictDialog } from './conflict-dialog';
import { useLivePresence } from '@/lib/live/live-context';
import { useTurnControl } from '@/components/combat/use-turn-control';
import { useCharacterEditor } from './use-character-editor';
import { D20, NameRibbon } from './sheet-art';
import { useTourPage } from '@/components/tour/tour-provider';
import {
    AdvanceDialog, AwardDialog, BonusDialog, EquipmentSlots, PhasePanel, SpellDetailDialog, SpellPickerDialog,
} from './character-dialogs';
import { edit, L, newEntryKey, toneClass, type Lang } from './sheet-utils';

/** Feste Referenz, damit die Liste „Im Kampf“ nicht bei jedem Rendern neu gerechnet wird. */
const NO_ITEMS: CharacterRecord['equipped'] = [];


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
    const invalidate = useInvalidate();
    const isDm = !!user && isCampaignDm(campaign, user.username);

    const [ownSelection, setSelected] = useState<string | undefined>(undefined);
    const controlled = username !== undefined;
    const selected = controlled ? username : ownSelection;
    const {
        templateQuery, charactersQuery, characters, record, info, template,
        draft, setDraft, saving, onChange, flush, flushNow, updateRecord, sheet, tracks, conflict, resolveConflict,
    } = useCharacterEditor(campaign.id, selected);
    useLivePresence('sheet', selected ? { sheet: selected } : null);
    useEffect(() => {
        if (!controlled && !ownSelection && characters.length) setSelected(isDm ? characters[0].username : user?.username);
    }, [characters, ownSelection, isDm, user?.username, controlled]);

    const rolls = useRolls(campaign.id);
    const spellsQuery = useSpells(campaign.id, !!template?.spells);
    const itemData = useItemData(campaign.id, !!template?.slots?.length);
    const progression = useProgression(campaign.id, !!template?.progression?.some(p => p.mode === 'checkmarks'));
    const ownInventory = useOwnInventory(campaign.id, !!selected && selected === user?.username && !!template?.slots?.length);
    const [otherInventory] = usePlayerInventories(campaign.id, isDm && selected && selected !== user?.username && template?.slots?.length ? [selected] : []);
    const inventoryItems = (selected === user?.username ? ownInventory.data : otherInventory?.data?.items) ?? [];

    // ---------------------------------------------------------------- Würfeln
    const variants = useMemo(() => {
        const map = new Map<string, string>();
        for (const c of template?.checks ?? []) for (const v of c.variants ?? []) map.set(v.key, L(v.label, lang));
        return [...map.entries()];
    }, [template, lang]);
    const [variant, setVariant] = useState('none');
    const [target, setTarget] = useState('');
    const diceOverlay = useDiceOverlay();

    const onRoll = async (source: RollSource) => {
        if (!selected) return;
        try {
            const result = await rollDice(campaign.id, {
                source, username: selected, variant: variant === 'none' ? undefined : variant,
                target: target.trim() ? Number(target) : undefined, ...audienceFlags(diceOverlay?.audience),
            });
            if (diceOverlay) diceOverlay.show(result);
            else toast({ title: `${result.label}: ${result.total ?? '?'}`, description: [result.outcome?.label, result.dice].filter(Boolean).join(' · ') });
            await invalidate(queryKeys.rolls(campaign.id), queryKeys.combat(campaign.id));
        } catch (error) {
            toast({ title: t('Could not roll'), description: errorText(error), variant: 'destructive' });
        }
    };

    // ---------------------------------------------------------------- Aktionen
    const turn = useTurnControl(campaign.id, campaign.grimoireId ? selected : undefined, isDm);
    /** Zauber wirken: Platz verbrauchen, im Kampf hakt der Server die Aktion ab. */
    const onCast = async (spell: string, slot: string | null, item?: { itemId: string; level?: number }): Promise<boolean> => {
        if (!selected) return false;
        try {
            await flushNow();
            const result = await castSpell(campaign.id, selected, spell, slot, item);
            updateRecord(result);
            setDraft(result.data);
            toast({ title: t('{{name}} cast', { name: (spellsQuery.data ?? []).find(s => s.key === spell)?.label ?? '' }) });
            await invalidate(queryKeys.combat(campaign.id));
            return true;
        } catch (error) {
            toast({ title: t('Action failed'), description: errorText(error), variant: 'destructive' });
            return false;
        }
    };
    /** Ladungen eines Items von Hand setzen. */
    const onCharges = async (itemId: string, current: number) => {
        if (!selected) return;
        try {
            const result = await setItemCharges(campaign.id, selected, itemId, current);
            updateRecord(result);
        } catch (error) {
            toast({ title: t('Action failed'), description: errorText(error), variant: 'destructive' });
        }
    };
    const run = async (action: () => Promise<CharacterRecord | CharacterRecord[] | unknown>, success?: string) => {
        try {
            await flushNow();
            const result = await action();
            if (Array.isArray(result)) result.forEach(r => updateRecord(r as CharacterRecord));
            else if (result && typeof result === 'object' && 'username' in (result as object)) { updateRecord(result as CharacterRecord); setDraft((result as CharacterRecord).data); }
            if (success) toast({ title: success });
        } catch (error) {
            toast({ title: t('Action failed'), description: errorText(error), variant: 'destructive' });
        }
    };

    const { showConfirm, confirmDialog } = useConfirmDialog();
    const [editing, setEditing] = useState(false);
    const [advanceTrack, setAdvanceTrack] = useState<string | null>(null);
    const [awardOpen, setAwardOpen] = useState(false);
    const [importOpen, setImportOpen] = useState(false);
    const [libraryOpen, setLibraryOpen] = useState(false);
    const [bonusOpen, setBonusOpen] = useState(false);
    const [spellList, setSpellList] = useState<string | null>(null);
    const [spellDetail, setSpellDetail] = useState<SpellRecord | null>(null);

    // Tour des Charakterbogens (Hook vor jedem frühen return)
    useTourPage('character', { ready: !!template && !!draft && !!sheet, isDm });

    // ---------------------------------------------------------------- Darstellung
    if (!campaign.grimoireId) {
        return <div className="cr-plain text-center">{t('Character sheets need a linked grimoire.')}</div>;
    }
    if (templateQuery.isError || charactersQuery.isError) {
        return <div className="cr-plain text-center">{t('The character sheet could not be loaded.')}</div>;
    }
    if (!info || !template || charactersQuery.isPending) {
        return <div className="grid gap-4 lg:grid-cols-3"><Skeleton className="h-64" /><Skeleton className="h-64" /><Skeleton className="h-64" /></div>;
    }
    if (isDm && characters.length === 0) {
        return <div className="cr-plain text-center">{t('No players in this campaign yet.')}</div>;
    }

    const member = campaign.invitedUsernames.find(u => u.username === selected);
    const spells = spellsQuery.data ?? [];
    const updateAvailable = info.latestVersion !== null && info.latestVersion > info.version;
    const ownSpellKeys = (list: string) => Object.values((draft?.lists?.[list] ?? {}) as Record<string, any>).map(e => String(e?.spell ?? ''));

    return (
        <div className="cr-glass" data-testid="character-tab">
            {confirmDialog}
            <CharacterConflictDialog conflict={conflict} template={template} characters={characters} onResolve={resolveConflict} />
            <div className="cr-ban" data-tour="character-toolbar" data-testid="character-toolbar">
                <div className="cr-name">
                <NameRibbon /><Sparkle className="h-5 w-5" aria-hidden="true" />
                {isDm && !controlled ? (
                    <Select value={selected ?? characters[0]?.username ?? ''} onValueChange={username => { void flushNow(); setSelected(username); }}>
                        <SelectTrigger className="w-56" aria-label={t('Character')} data-testid="character-select"><SelectValue /></SelectTrigger>
                        <SelectContent>{characters.map(c => <SelectItem key={c.username} value={c.username}>{c.characterName || c.username}</SelectItem>)}</SelectContent>
                    </Select>
                ) : (
                    <h2 title={record?.characterName || record?.username}>{record?.characterName || record?.username}</h2>
                )}
                {isDm && <span className="cr-ver">{info.name} · v{info.version}</span>}
                </div>
                {isDm && updateAvailable && (
                    <span className="rounded bg-card px-2 py-1 text-sm text-foreground" data-testid="template-update-hint">
                        {t('Template update available – see campaign settings')}
                    </span>
                )}
                <div className="flex flex-wrap gap-2.5">
                    <Button className="cr-btn" data-on={editing} onClick={() => setEditing(!editing)} data-testid="toggle-edit" data-tour="character-edit">
                        {editing ? <Check className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}{editing ? t('Done') : t('Edit')}
                    </Button>
                    <Button className="cr-btn" onClick={() => setBonusOpen(true)} data-tour="character-bonuses"><SlidersHorizontal className="h-4 w-4" />{t('Bonuses')}</Button>
                    {isDm && <Button className="cr-btn" onClick={() => setAwardOpen(true)} data-testid="open-award" data-tour="character-award"><Award className="h-4 w-4" />{t('Award')}</Button>}
                    {isDm && <Button className="cr-btn" onClick={() => setImportOpen(true)} data-testid="open-import"><FileUp className="h-4 w-4" />{t('Import')}</Button>}
                    {isDm && template.spells && <Button className="cr-btn" onClick={() => setLibraryOpen(true)} data-testid="open-spell-library"><BookOpen className="h-4 w-4" />{t('Spells')}</Button>}
                </div>
            </div>

            <section className="cr-pan cr-gap"><div className="cr-in cr-opts" data-testid="roll-options" data-tour="character-roll-options">
                <D20 />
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
                <RollAudienceSelect isDm={isDm} className="h-8 w-48" />
                <span className="text-sm">{t('Click a value to roll. The server rolls.')}</span>
                <span className="ml-auto flex items-center gap-1 text-sm" aria-live="polite" data-testid="save-status">
                    {saving === 'saving' || saving === 'pending' ? <><Loader2 className="h-4 w-4 animate-spin" />{t('Saving…')}</> : saving === 'saved' ? <><Check className="h-4 w-4" />{t('Saved')}</> : null}
                </span>
            </div></section>

            <div className="my-3 empty:hidden"><PhasePanel template={template} state={progression.data} isDm={isDm}
                onStart={track => run(async () => { await startPhase(campaign.id, track); await invalidate(queryKeys.progression(campaign.id)); })}
                onConfirm={apply => run(async () => { await confirmPhase(campaign.id, apply); await invalidate(queryKeys.progression(campaign.id), queryKeys.characters(campaign.id)); }, apply ? t('Results applied') : t('Results discarded'))} /></div>

            {draft && sheet && (
                <CharacterSheet
                    template={template} data={draft} sheet={sheet} tracks={tracks} editing={editing} isDm={isDm} spells={spells} equipped={record?.equipped ?? NO_ITEMS}
                    design={designOf(campaign, user?.username)} portrait={{ image: member?.characterImage || member?.avatar, name: record?.characterName || record?.username }}
                    onChange={onChange} onRoll={onRoll} onCast={onCast} onCharges={onCharges} turn={turn} outdated={updateAvailable}
                    onEvent={event => selected && run(() => applyCharacterEvent(campaign.id, selected, event))}
                    onTakeStartItems={id => selected && run(async () => {
                        // erst den Entwurf speichern (z. B. gerade gewählte Klasse), dann übernehmen
                        await flush();
                        const result = await takeStartItems(campaign.id, selected, id);
                        await invalidate(queryKeys.inventory(campaign.id));
                        return result;
                    }, t('Starting equipment added to the inventory'))}
                    onAdvance={track => setAdvanceTrack(track)}
                    onRequestApproval={track => selected && run(() => requestAdvance(campaign.id, selected, track), t('Request sent'))}
                    onApprove={(track, approve) => selected && run(() => approveAdvance(campaign.id, selected, track, approve))}
                    lastAdvance={record?.lastAdvance}
                    onUndoAdvance={() => {
                        const last = record?.lastAdvance;
                        if (!last || !selected) return;
                        const text = [
                            t('{{track}} goes back from {{to}} to {{from}}. Points (e.g. XP) and starting equipment you already took stay. Rolled values are reused if you advance to this level again.',
                                { track: last.trackLabel, to: String(last.toLevel), from: String(last.fromLevel) }),
                            last.changedSince ? t('The sheet was changed after this advancement – those changes will be lost.') : '',
                        ].filter(Boolean).join(' ');
                        showConfirm(t('Undo last advancement?'), text, t('Advancement undone'), async () => {
                            await flushNow();
                            const result = await undoAdvance(campaign.id, selected, last.id);
                            updateRecord(result);
                            setDraft(result.data);
                        });
                    }}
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

            <section className="cr-pan cr-above" data-testid="roll-log" data-tour="character-rolls"><div className="cr-in">
                <h3 className="cr-rib"><ScrollText />{t('Recent rolls')}</h3>
                <ul className="cr-log">
                    {(rolls.data ?? []).slice(0, 10).map(r => (
                        <li key={r.id} data-testid="roll-entry">
                            <span className="cr-soft tabular-nums">{new Date(r.createdAt).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })}</span>
                            <span className="font-bold">{r.characterName || r.username}</span>
                            <span>{r.label}</span>
                            <RollBreakdown roll={r} />
                            {r.outcome && <span className={cn('text-sm', toneClass(r.outcome.tone))}>{r.outcome.label}</span>}
                            {r.hidden && <span className="text-xs rounded bg-muted px-1">{t('hidden')}</span>}
                            {r.secret && <span className="text-xs rounded bg-muted px-1">{t('only for the DM')}</span>}
                        </li>
                    ))}
                    {(rolls.data ?? []).length === 0 && <li className="text-muted-foreground">{t('No rolls yet.')}</li>}
                </ul>
            </div></section>

            {advanceTrack && draft && sheet && (
                <AdvanceDialog open={!!advanceTrack} onOpenChange={open => !open && setAdvanceTrack(null)} template={template} data={draft} sheet={sheet}
                    track={advanceTrack} status={tracks[advanceTrack]} settings={info.settings}
                    onSubmit={async choices => { if (selected) await run(() => advanceCharacter(campaign.id, selected, advanceTrack, choices), t('Advanced!')); }} />
            )}
            {isDm && (
                <AwardDialog open={awardOpen} onOpenChange={setAwardOpen} template={template} characters={characters}
                    onSubmit={input => run(() => awardProgression(campaign.id, input), t('Awarded'))} />
            )}
            {isDm && (
                <CharacterImportDialog open={importOpen} onOpenChange={setImportOpen} campaignId={campaign.id} characters={characters} initialUsername={selected}
                    beforeApply={flushNow}
                    onImported={async (username, result) => {
                        if (username === selected) { updateRecord(result); setDraft(result.data); }
                        // Kampagne enthält Charakternamen, Inventar und Charaktere liegen darunter
                        await invalidate(queryKeys.campaign(campaign.id));
                    }} />
            )}
            {isDm && template.spells && <SpellLibraryDialog open={libraryOpen} onOpenChange={setLibraryOpen} campaignId={campaign.id} template={template} spells={spells} />}
            {draft && <BonusDialog open={bonusOpen} onOpenChange={setBonusOpen} template={template} data={draft} isDm={isDm} spells={spellsQuery.data} onChange={onChange} />}
            {spellList && (
                <SpellPickerDialog open={!!spellList} onOpenChange={open => !open && setSpellList(null)} template={template} spells={spells} existing={ownSpellKeys(spellList)}
                    listKey={spellList} access={sheet ? spellAccessFor(template, sheet, spellList) : null} isDm={isDm}
                    onPick={spell => {
                        const field = (template.lists ?? []).find(l => l.key === spellList)?.fields?.find(f => f.type === 'spellRef')?.key ?? 'spell';
                        onChange(edit.entryField(spellList, newEntryKey('spell'), field, spell.key));
                    }} />
            )}
            <SpellDetailDialog spell={spellDetail} template={template} onOpenChange={open => !open && setSpellDetail(null)} />
        </div>
    );
}
