'use client';

import { useEffect, useMemo, useState } from 'react';
import {
    actionBlockers, ADVANCEMENT_CATALOG_PREFIX, ADVANCEMENT_CHOICE_PREFIX, advancementPreview, advancementStepsFor, averageDice, diffTemplates, evaluateFormula, formulaNumber, indexTemplate, labelText, MODIFIER_OPS, resolveDiceText,
    itemChargeState, itemProficient, scopeFromSheet,
    type CampaignTemplateSettings, type CharacterBonus, type CharacterData, type ComputedSheet, type EquippedItem, type GameTemplate,
    type InventoryItem, type ItemTemplateData, type RollSource, type SpellAccess, type TemplateDiff, type TrackStatus, spellAllowed,
} from '@tavern/shared';
import { Dices, Pencil, Shield, Swords, Trash2, X } from 'lucide-react';
import { useDndContext, useDroppable } from '@dnd-kit/core';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import {
    deleteItemOverride, getTemplateVersion, saveItemOverride, updateCampaignTemplate,
    type CampaignTemplateInfo, type CharacterRecord, type ProgressionState, type SpellRecord,
} from '@/lib/data-service';
import { queryKeys, useCampaignGrimoire, useInvalidate, useItemOverrides, useSpells, useTemplates } from '@/lib/queries';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cleanItemData, ItemDataEditor, ModifierValueField, modifierTargets } from './item-data-editor';
import { UNPROFICIENT_ROW, UnproficientBadge } from './proficiency-badge';
import { BlockedHint } from './blocked-hint';
import { modifierValueOptions, spellOptionsOf, type SpellOption } from './search-select';
import { edit, L, signed, type Lang } from './sheet-utils';
import { ChoicePicker, OptionText, useReason } from './choice-picker';
import { useHighlightSource, useSheetContext } from './sheet-highlight';

// ============================================================================= Aufstieg

export function AdvanceDialog({ open, onOpenChange, template, data, sheet, track, status, settings, onSubmit }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    template: GameTemplate;
    data: CharacterData;
    sheet: ComputedSheet;
    track: string;
    status?: TrackStatus;
    settings: CampaignTemplateSettings;
    onSubmit: (choices: Record<string, Record<string, unknown>>) => Promise<void>;
}) {
    const { t, language } = useI18n();
    const lang = language as Lang;
    const idx = indexTemplate(template);
    const trackDef = idx.tracks.get(track);
    const newLevel = trackDef?.level ? Number(data.values?.[trackDef.level] ?? 1) + 1 : (status?.applied ?? 0) + 1;
    const scope = useMemo(() => scopeFromSheet(template, sheet, { level: newLevel }), [template, sheet, newLevel]);
    const steps = useMemo(() => advancementStepsFor(template, track, newLevel, scope), [template, track, newLevel, scope]);
    const [choices, setChoices] = useState<Record<string, Record<string, unknown>>>({});
    const [picks, setPicks] = useState<Record<string, string>>({});
    // Auswahlen an Merkmalen (Kampfstil, Expertise, Unterauswahl eines Talents …): Kopie von data.choices, im Dialog geändert
    const [choicePicks, setChoicePicks] = useState<Record<string, string[]>>({});
    const [busy, setBusy] = useState(false);
    const reason = useReason();
    useEffect(() => { if (open) { setChoices({}); setPicks({}); setChoicePicks({ ...(data.choices ?? {}) }); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
    const setChoice = (index: number, value: Record<string, unknown>) => setChoices(prev => ({ ...prev, [String(index)]: { ...(prev[String(index)] ?? {}), ...value } }));
    const replaceChoice = (index: number, value: Record<string, unknown>) => setChoices(prev => ({ ...prev, [String(index)]: value }));
    // fällige Auswahlen aus der Vorschau ohne eigene Wahl (sonst verschwände die Auswahl, sobald gewählt)
    const due = useMemo(() => advancementPreview(template, data, track, {}, [], language).catalogChoices, [template, data, track, language]);
    // Talent statt Punkte: ID der Auswahl je Schritt (aus der Vorschau ohne Wahl)
    const featIds = useMemo(() => new Map(advancementPreview(template, data, track, {}, [], language).feats.map(f => [f.step, f.id])), [template, data, track, language]);
    // nur im Dialog geänderte Auswahlen (leere Liste = alle entfernt)
    const changedPicks = useMemo(() => {
        const before = data.choices ?? {};
        return Object.fromEntries(Object.entries(choicePicks).filter(([id, keys]) => JSON.stringify(keys) !== JSON.stringify(before[id] ?? [])));
    }, [choicePicks, data.choices]);
    const effectivePicks = useMemo(() => {
        const out = { ...changedPicks };
        for (const [step, id] of featIds) {
            const feat = choices[String(step)]?.feat;
            if (typeof feat === 'string' && feat) out[id] = [feat]; else delete out[id];
        }
        return out;
    }, [changedPicks, featIds, choices]);
    const preview = useMemo(() => advancementPreview(template, data, track, picks, [], language, effectivePicks), [template, data, track, picks, language, effectivePicks]);
    // nur oberste Auswahlen anzeigen, Unterauswahlen zeigt der ChoicePicker selbst
    const topChoices = preview.choices.filter(c => !preview.choices.some(o => o.id !== c.id && c.id.startsWith(`${o.id}#`)));
    const blocked = preview.choices.some(c => c.left > 0);
    const onPick = (id: string, keys: string[], removed?: number) => setChoicePicks(prev => ({ ...(edit.choice(id, keys, removed)({ choices: prev } as CharacterData).choices ?? {}), [id]: keys }));
    const featureGroups = useMemo(() => {
        const groups = new Map<string, { title: string; features: typeof preview.features }>();
        for (const f of preview.features) {
            const id = `${f.catalog}:${f.entryLabel}`;
            if (!groups.has(id)) groups.set(id, { title: `${f.entryLabel} · ${f.catalogLabel}`, features: [] });
            groups.get(id)!.features.push(f);
        }
        return [...groups.values()];
    }, [preview]);
    const listOptions = (listKey?: string) => (listKey ? idx.lists.get(listKey)?.entries ?? [] : []).map(e => L(e.label, lang) || e.key);

    const submit = async () => {
        setBusy(true);
        const catalogChoices = Object.fromEntries(Object.entries(picks).filter(([, v]) => v).map(([k, v]) => [`${ADVANCEMENT_CATALOG_PREFIX}${k}`, { value: v }]));
        // geänderte Merkmal-Auswahlen (ohne das Talent des Punkte-Schritts, das steht im Schritt selbst)
        const feats = new Set(featIds.values());
        const changed = Object.fromEntries(Object.entries(changedPicks)
            .filter(([id]) => !feats.has(id))
            .map(([id, keys]) => [`${ADVANCEMENT_CHOICE_PREFIX}${id}`, { entries: keys }]));
        try { await onSubmit({ ...choices, ...catalogChoices, ...changed }); onOpenChange(false); } finally { setBusy(false); }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="advance-dialog">
                <DialogHeader>
                    <DialogTitle>{t('Advance to {{label}} {{level}}', { label: L(trackDef?.label, lang), level: String(newLevel) })}</DialogTitle>
                    <DialogDescription>{t('Steps from the template. Dice are rolled on the server and logged.')}</DialogDescription>
                </DialogHeader>
                {(featureGroups.length > 0 || due.length > 0) && (
                    <section className="rounded-lg border border-amber-500/60 bg-amber-500/5 p-3" data-testid="advance-new">
                        <p className="font-semibold mb-2">{t('New at level {{level}}', { level: String(newLevel) })}</p>
                        {featureGroups.map(group => (
                            <div key={group.title} className="mb-3 last:mb-0">
                                <p className="text-xs uppercase tracking-wide text-muted-foreground mb-1">{group.title}</p>
                                <ul className="flex flex-col gap-2">
                                    {group.features.map(f => (
                                        <li key={f.key} data-testid="advance-feature" data-feature={f.key}>
                                            <p className="text-sm font-medium">{f.label}</p>
                                            {f.description && <p className="text-sm text-muted-foreground whitespace-pre-line">{f.description}</p>}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ))}
                        {featureGroups.length === 0 && <p className="text-sm text-muted-foreground mb-2">{t('No new features at this level.')}</p>}
                        {due.map(choice => {
                            const picked = choice.options.find(o => o.key === picks[choice.catalog]);
                            return (
                                <div key={choice.catalog} className="mt-3 rounded-md border bg-background p-3" data-testid="advance-catalog" data-catalog={choice.catalog}>
                                    <Label className="font-medium">{t('Choose: {{label}}', { label: choice.reason || choice.label })}</Label>
                                    <Select value={picks[choice.catalog] ?? ''} onValueChange={v => setPicks(prev => ({ ...prev, [choice.catalog]: v }))}>
                                        <SelectTrigger className="mt-1" data-testid={`advance-catalog-${choice.catalog}`}><SelectValue placeholder={t('Please choose')} /></SelectTrigger>
                                        <SelectContent>
                                            {choice.options.map(o => <SelectItem key={o.key} value={o.key}>{o.label}</SelectItem>)}
                                        </SelectContent>
                                    </Select>
                                    {picked?.description
                                        ? <p className="mt-2 text-sm text-muted-foreground whitespace-pre-line line-clamp-6">{picked.description}</p>
                                        : <p className="mt-2 text-xs text-muted-foreground">{t('You can also choose later on the sheet.')}</p>}
                                </div>
                            );
                        })}
                    </section>
                )}
                {topChoices.length > 0 && (
                    <section className="flex flex-col gap-2" data-testid="advance-choices">
                        <p className="font-semibold">{t('Choices')}</p>
                        <p className="text-xs text-muted-foreground">{t('Highlighted choices are new at this level and required. Older open choices can also be made later on the sheet.')}</p>
                        {topChoices.map(c => <ChoicePicker key={c.id} choice={c} all={preview.choices} onPick={onPick} editable required={c.required > 0 || c.left > 0} testId="advance-choice" showSource />)}
                    </section>
                )}
                <ol className="flex flex-col gap-4">
                    {steps.map(({ index, step }) => {
                        const choice = choices[String(index)] ?? {};
                        const label = L(step.label, lang) || step.type;
                        let body: React.ReactNode = null;
                        if (step.type === 'rollOrAverage') {
                            let dice = '?'; let average = 0; let add = 0;
                            try { dice = resolveDiceText(step.dice ?? '1d6', scope); average = averageDice(dice); add = step.add ? formulaNumber(evaluateFormula(step.add, scope)) : 0; } catch { /* Anzeige ohne Werte */ }
                            const mode = settings.hpMode === 'average' ? 'average' : settings.hpMode === 'roll' ? 'roll' : (choice.mode as string) ?? 'average';
                            body = (
                                <div className="grid gap-2 sm:grid-cols-2">
                                    {(['roll', 'average'] as const).map(m => (
                                        <button key={m} type="button" disabled={!!settings.hpMode && settings.hpMode !== 'choice'} onClick={() => setChoice(index, { mode: m })}
                                            className={cn('rounded-md border p-3 text-left text-sm', mode === m ? 'border-amber-500 ring-1 ring-amber-500' : '')}>
                                            <span className="font-semibold">{m === 'roll' ? t('Roll') : t('Take average')}</span>
                                            <span className="block text-muted-foreground">{m === 'roll' ? `${dice} ${signed(add)}` : `${average} ${signed(add)} = +${Math.max(step.min ?? 1, average + add)}`}</span>
                                        </button>
                                    ))}
                                </div>
                            );
                        } else if (step.type === 'points') {
                            const alloc = (choice.alloc ?? {}) as Record<string, number>;
                            const used = Object.values(alloc).reduce((a, b) => a + (Number(b) || 0), 0);
                            const featMode = !!(step.orList || step.orCatalog) && typeof choice.feat === 'string';
                            const listId = `advance-feats-${index}`;
                            const featOptions = preview.feats.find(f => f.step === index)?.options;
                            const orName = step.orCatalog ? L(idx.catalogs.get(step.orCatalog)?.label, lang) || step.orCatalog : L(idx.lists.get(step.orList ?? '')?.label, lang) || step.orList;
                            body = (
                                <div>
                                    {(step.orList || step.orCatalog) && (
                                        <div className="mb-2 grid gap-2 sm:grid-cols-2">
                                            <button type="button" data-testid="advance-mode-points" onClick={() => replaceChoice(index, { alloc: {} })}
                                                className={cn('rounded-md border p-2 text-left text-sm', !featMode ? 'border-amber-500 ring-1 ring-amber-500' : '')}>
                                                {t('Increase values')}
                                            </button>
                                            <button type="button" data-testid="advance-mode-feat" onClick={() => replaceChoice(index, { feat: '' })}
                                                className={cn('rounded-md border p-2 text-left text-sm', featMode ? 'border-amber-500 ring-1 ring-amber-500' : '')}>
                                                {t('Feat instead ({{list}})', { list: orName ?? '' })}
                                            </button>
                                        </div>
                                    )}
                                    {featMode && featOptions ? (
                                        <>
                                            <Select value={String(choice.feat ?? '')} onValueChange={v => replaceChoice(index, { feat: v })}>
                                                <SelectTrigger className="h-9" data-testid="advance-feat"><SelectValue placeholder={t('Choose…')}>{featOptions.find(o => o.key === choice.feat)?.label}</SelectValue></SelectTrigger>
                                                <SelectContent className="max-h-96">
                                                    {featOptions.map(o => (
                                                        <SelectItem key={o.key} value={o.key} disabled={!o.available} data-testid="advance-feat-option" data-key={o.key} data-available={o.available}>
                                                            <OptionText option={{ ...o, description: o.available ? o.description : `${reason(o)} · ${o.description}` }} />
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                            {(() => {
                                                const picked = featOptions.find(o => o.key === choice.feat);
                                                return picked ? (
                                                    <div className="mt-2 rounded border p-2 text-sm" data-testid="advance-feat-detail">
                                                        <p className="text-muted-foreground">{picked.description}</p>
                                                        {picked.features.map(f => <p key={f.key} className="mt-1 text-xs"><b>{f.label}.</b> {f.description}</p>)}
                                                    </div>
                                                ) : null;
                                            })()}
                                        </>
                                    ) : featMode ? (
                                        <>
                                            <Input list={listId} value={String(choice.feat ?? '')} data-testid="advance-feat"
                                                onChange={e => replaceChoice(index, { feat: e.target.value })} placeholder={t('Name of the feat')} />
                                            <datalist id={listId}>{listOptions(step.orList).map(o => <option key={o} value={o} />)}</datalist>
                                        </>
                                    ) : (<>
                                    <p className="text-sm text-muted-foreground mb-2">{t('{{used}} of {{amount}} points', { used: String(used), amount: String(step.amount ?? 0) })}</p>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                        {(step.targets ?? []).map(key => (
                                            <label key={key} className="flex items-center justify-between gap-2 text-sm rounded border p-2">
                                                <span>{L(idx.values.get(key)?.label, lang)} <span className="text-muted-foreground">{String(data.values?.[key] ?? '')}</span></span>
                                                <Input type="number" className="h-7 w-14" min={0} max={step.maxPer ?? step.amount} value={alloc[key] ?? 0}
                                                    onChange={e => setChoice(index, { alloc: { ...alloc, [key]: Math.max(0, Number(e.target.value) || 0) } })} />
                                            </label>
                                        ))}
                                    </div>
                                    </>)}
                                </div>
                            );
                        } else if (step.type === 'choose') {
                            const list = step.list ? idx.lists.get(step.list) : undefined;
                            const picked = (choice.entries ?? []) as string[];
                            body = (
                                <div className="grid grid-cols-2 gap-1">
                                    {(list?.entries ?? []).map(e => (
                                        <label key={e.key} className="flex items-center gap-2 text-sm">
                                            <Checkbox checked={picked.includes(e.key)} disabled={!picked.includes(e.key) && picked.length >= (step.count ?? 1)}
                                                onCheckedChange={on => setChoice(index, { entries: on ? [...picked, e.key] : picked.filter(p => p !== e.key) })} />
                                            {L(e.label, lang) || e.key}
                                        </label>
                                    ))}
                                </div>
                            );
                        } else if (step.type === 'addEntry') {
                            const listId = `advance-entries-${index}`;
                            body = (
                                <>
                                    <Input list={listId} value={String(choice.label ?? '')} onChange={e => setChoice(index, { label: e.target.value })} placeholder={t('New entry')} data-testid="advance-entry" />
                                    <datalist id={listId}>{listOptions(step.list).map(o => <option key={o} value={o} />)}</datalist>
                                </>
                            );
                        } else if (step.type === 'note') {
                            body = <Textarea rows={2} value={String(choice.text ?? '')} onChange={e => setChoice(index, { text: e.target.value })} placeholder={t('Note (optional)')} />;
                        } else if (step.type === 'set') {
                            body = <p className="text-sm text-muted-foreground">{t('Set automatically')}</p>;
                        }
                        return (
                            <li key={index} className="rounded-lg border p-3">
                                <p className="font-medium mb-2">{label}</p>
                                {body}
                            </li>
                        );
                    })}
                    {steps.length === 0 && <p className="text-sm text-muted-foreground">{t('No steps for this level.')}</p>}
                </ol>
                {settings.hpMode && settings.hpMode !== 'choice' && <p className="text-xs text-muted-foreground">{settings.hpMode === 'average' ? t('This campaign always uses the average.') : t('This campaign always rolls.')}</p>}
                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>{t('Cancel')}</Button>
                    {blocked && <p className="mr-auto self-center text-xs text-amber-800 dark:text-amber-300" data-testid="advance-blocked">{t('Make the highlighted choices first.')}</p>}
                    <Button onClick={submit} disabled={busy || blocked || steps.some(({ index, step }) => step.orCatalog && choices[String(index)]?.feat === '')} data-testid="advance-submit">{t('Advance')}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

// ============================================================================= Punkte vergeben (DM)

export function AwardDialog({ open, onOpenChange, template, characters, onSubmit }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    template: GameTemplate;
    characters: CharacterRecord[];
    onSubmit: (input: { track: string; usernames: string[]; amount?: number; reason?: string }) => Promise<void>;
}) {
    const { t, language } = useI18n();
    const lang = language as Lang;
    const tracks = (template.progression ?? []).filter(p => ['xp', 'thresholds', 'milestone'].includes(p.mode));
    const [track, setTrack] = useState(tracks[0]?.key ?? '');
    const [selected, setSelected] = useState<string[]>([]);
    const [amount, setAmount] = useState('100');
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    useEffect(() => { if (open) { setSelected(characters.map(c => c.username)); setReason(''); setTrack(tracks[0]?.key ?? ''); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
    const trackDef = tracks.find(p => p.key === track);
    const submit = async () => {
        setBusy(true);
        try {
            await onSubmit({ track, usernames: selected, amount: trackDef?.mode === 'milestone' ? undefined : Number(amount) || 0, reason: reason || undefined });
            onOpenChange(false);
        } finally { setBusy(false); }
    };
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent data-testid="award-dialog">
                <DialogHeader>
                    <DialogTitle>{t('Award progress')}</DialogTitle>
                    <DialogDescription>{t('Points are added to the selected characters and logged.')}</DialogDescription>
                </DialogHeader>
                {tracks.length === 0 ? <p className="text-sm text-muted-foreground">{t('This template has no track that can be awarded.')}</p> : (
                    <div className="flex flex-col gap-3">
                        <Select value={track} onValueChange={setTrack}>
                            <SelectTrigger aria-label={t('Track')}><SelectValue /></SelectTrigger>
                            <SelectContent>{tracks.map(p => <SelectItem key={p.key} value={p.key}>{L(p.label, lang)}</SelectItem>)}</SelectContent>
                        </Select>
                        <div className="flex flex-col gap-1">
                            {characters.map(c => {
                                const points = trackDef?.value ? Number(c.data.values?.[trackDef.value] ?? 0) : null;
                                return (
                                    <label key={c.username} className="flex items-center gap-2 text-sm">
                                        <Checkbox checked={selected.includes(c.username)} onCheckedChange={on => setSelected(on ? [...selected, c.username] : selected.filter(s => s !== c.username))} />
                                        <span className="flex-1">{c.characterName || c.username}</span>
                                        {points !== null && <span className="text-muted-foreground tabular-nums">{points.toLocaleString(lang)}{trackDef?.mode !== 'milestone' && Number(amount) ? ` → ${(points + Number(amount)).toLocaleString(lang)}` : ''}</span>}
                                    </label>
                                );
                            })}
                        </div>
                        {trackDef?.mode !== 'milestone' && (
                            <div className="flex flex-col gap-1.5"><Label htmlFor="award-amount">{t('Amount per character')}</Label><Input id="award-amount" type="number" value={amount} onChange={e => setAmount(e.target.value)} /></div>
                        )}
                        <div className="flex flex-col gap-1.5"><Label htmlFor="award-reason">{t('Reason (for the log)')}</Label><Input id="award-reason" value={reason} onChange={e => setReason(e.target.value)} /></div>
                    </div>
                )}
                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>{t('Cancel')}</Button>
                    <Button onClick={submit} disabled={busy || !track || selected.length === 0} data-testid="award-submit">{t('Award')}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

// ============================================================================= Sonstiger Bonus

export function BonusDialog({ open, onOpenChange, template, data, isDm, spells, onChange }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    template: GameTemplate;
    data: CharacterData;
    isDm: boolean;
    /** Zauber der Kampagne (Auswahl beim Zauberzugang). */
    spells?: SpellOption[];
    onChange: (update: (d: CharacterData) => CharacterData) => void;
}) {
    const { t, language } = useI18n();
    const lang = language as Lang;
    const targets = modifierTargets(template, lang);
    const [draft, setDraft] = useState<Omit<CharacterBonus, 'id' | 'by'>>({ target: targets[0]?.key ?? '', op: 'add', value: '1', reason: '', until: '' });
    const bonuses = data.bonuses ?? [];
    const add = () => {
        if (!draft.target || !draft.value.trim()) return;
        onChange(d => ({ ...d, bonuses: [...(d.bonuses ?? []), { ...draft, id: `b${Date.now().toString(36)}`, by: isDm ? 'dm' : 'player' }] }));
        setDraft({ ...draft, value: '1', reason: '', until: '' });
    };
    const label = (key: string) => targets.find(target => target.key === key)?.label ?? key;
    const spellOptions = spellOptionsOf(template, spells, lang);
    const valueLabel = (b: Pick<CharacterBonus, 'target' | 'op' | 'value'>) =>
        modifierValueOptions(template, b.target, b.op, spellOptions, lang, t).find(o => o.value === b.value)?.label ?? b.value;
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-xl" data-testid="bonus-dialog">
                <DialogHeader>
                    <DialogTitle>{t('Other bonuses')}</DialogTitle>
                    <DialogDescription>{t('For everything the automation does not know (spells, conditions, house rules).')}</DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-2">
                    {bonuses.map(b => (
                        <div key={b.id} className="flex items-center gap-2 rounded border p-2 text-sm">
                            <span className="flex-1">{label(b.target)}: <span className="font-mono">{b.op === 'add' ? signed(b.value) : `${t(`op_${b.op}` as any)} ${valueLabel(b)}`}</span>
                                {b.reason && <span className="text-muted-foreground"> · {b.reason}</span>}{b.until && <span className="text-muted-foreground"> ({t('until')} {b.until})</span>}
                                {b.by === 'dm' && <span className="ml-1 rounded bg-amber-100 dark:bg-amber-950 px-1 text-xs">DM</span>}</span>
                            {(isDm || b.by !== 'dm') && <Button size="icon" variant="ghost" aria-label={t('Remove')} onClick={() => onChange(d => ({ ...d, bonuses: (d.bonuses ?? []).filter(x => x.id !== b.id) }))}><X className="h-4 w-4" /></Button>}
                        </div>
                    ))}
                    {bonuses.length === 0 && <p className="text-sm text-muted-foreground">{t('No bonuses.')}</p>}
                </div>
                <div className="grid grid-cols-2 gap-2 border-t pt-3">
                    <Select value={draft.target} onValueChange={target => setDraft({ ...draft, target })}>
                        <SelectTrigger aria-label={t('Target')} className="col-span-2"><SelectValue placeholder={t('Target')} /></SelectTrigger>
                        <SelectContent className="max-h-72">{targets.map(target => <SelectItem key={target.key} value={target.key}>{target.label}</SelectItem>)}</SelectContent>
                    </Select>
                    <Select value={draft.op} onValueChange={op => setDraft({ ...draft, op: op as CharacterBonus['op'] })}>
                        <SelectTrigger aria-label={t('Operation')}><SelectValue /></SelectTrigger>
                        <SelectContent>{MODIFIER_OPS.map(op => <SelectItem key={op} value={op}>{t(`op_${op}` as any)}</SelectItem>)}</SelectContent>
                    </Select>
                    <ModifierValueField template={template} modifier={draft} spells={spellOptions} onChange={value => setDraft({ ...draft, value })} />
                    <Input aria-label={t('Reason')} placeholder={t('Reason')} value={draft.reason} onChange={e => setDraft({ ...draft, reason: e.target.value })} />
                    <Input aria-label={t('Valid until')} placeholder={t('Valid until (e.g. end of scene)')} value={draft.until ?? ''} onChange={e => setDraft({ ...draft, until: e.target.value })} />
                    <Button className="col-span-2" onClick={add} data-testid="bonus-add">{t('Add bonus')}</Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}

// ============================================================================= Zauber

export function SpellPickerDialog({ open, onOpenChange, template, spells, existing, onPick, listKey, access, isDm }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    template: GameTemplate;
    spells: SpellRecord[];
    existing: string[];
    onPick: (spell: SpellRecord) => void;
    /** Zauberliste im Bogen und ihre Zugänge (`spellAccessFor`); `null` = alle Zauber. */
    listKey?: string;
    access?: SpellAccess[] | null;
    isDm?: boolean;
}) {
    const { t, language } = useI18n();
    const lang = language as Lang;
    const [search, setSearch] = useState('');
    const [level, setLevel] = useState('all');
    const [showAll, setShowAll] = useState(false);
    const levelField = (template.spells?.fields ?? []).find(f => f.type === 'number');
    const restricted = !!access && !!listKey && !showAll;
    const allowed = restricted ? spells.filter(s => spellAllowed(template, listKey!, access ?? null, s)) : spells;
    const levels = levelField ? [...new Set(allowed.map(s => String(s.data[levelField.key] ?? '')))].filter(Boolean).sort((a, b) => Number(a) - Number(b)) : [];
    // Zugänge als Text: „Magier (Klasse: Magier)“, „Magier bis Grad 1 (Magie-Eingeweihter)“
    const accessText = (access ?? []).filter(a => a.key).map(a => {
        const entry = (template.catalogs ?? []).flatMap(c => c.entries).find(e => e.key === a.key);
        const name = entry ? labelText(entry.label, lang) || a.key! : a.key![0].toUpperCase() + a.key!.slice(1);
        const grade = a.maxLevel === undefined ? '' : a.maxLevel === 0 ? ` (${t('cantrips only')})` : ` (${t('up to level {{n}}', { n: String(a.maxLevel) })})`;
        return `${name}${grade}${a.source ? ` · ${a.source}` : ''}`;
    });
    const specific = (access ?? []).filter(a => a.spell).length;
    const filtered = allowed.filter(s => !s.removedFromTemplate || existing.includes(s.key))
        .filter(s => !search.trim() || s.label.toLowerCase().includes(search.toLowerCase()) || JSON.stringify(s.data).toLowerCase().includes(search.toLowerCase()))
        .filter(s => level === 'all' || String(s.data[levelField?.key ?? ''] ?? '') === level);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-xl max-h-[85vh] flex flex-col" data-testid="spell-picker">
                <DialogHeader><DialogTitle>{t('Add spell')}</DialogTitle></DialogHeader>
                {access && listKey && (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" data-testid="spell-access" data-restricted={restricted}>
                        <span>{accessText.length || specific
                            ? t('Spells available through: {{lists}}', { lists: [...accessText, ...(specific ? [t('{{n}} specific spells', { n: String(specific) })] : [])].join(', ') })
                            : t('This character has no access to spells (class, subclass or feat).')}</span>
                        {isDm && (
                            <label className="ml-auto flex items-center gap-1.5">
                                <Switch checked={showAll} onCheckedChange={setShowAll} data-testid="spell-show-all" />{t('Show all spells (DM)')}
                            </label>
                        )}
                    </div>
                )}
                <div className="flex gap-2">
                    <Input placeholder={t('Search')} value={search} onChange={e => setSearch(e.target.value)} aria-label={t('Search')} data-testid="spell-search" />
                    {levelField && (
                        <Select value={level} onValueChange={setLevel}>
                            <SelectTrigger className="w-32" aria-label={L(levelField.label, lang)}><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">{t('All')}</SelectItem>
                                {levels.map(l => <SelectItem key={l} value={l}>{L(levelField.label, lang)} {l}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    )}
                </div>
                <div className="flex-1 overflow-y-auto flex flex-col gap-1 min-h-0">
                    {filtered.map(s => (
                        <button key={s.key} type="button" disabled={existing.includes(s.key)} onClick={() => { onPick(s); onOpenChange(false); }}
                            className="text-left rounded border p-2 hover:bg-muted disabled:opacity-50 text-sm">
                            <span className="font-medium">{s.label}</span>
                            {s.data.incomplete === true && <span className="ml-2"><IncompleteBadge spell={s} /></span>}
                            {levelField && <span className="ml-2 text-xs text-muted-foreground">{L(levelField.label, lang)} {String(s.data[levelField.key] ?? '')}</span>}
                            {typeof s.data.klassen === 'string' && <span className="block text-xs text-muted-foreground truncate">{s.data.klassen}</span>}
                        </button>
                    ))}
                    {filtered.length === 0 && <p className="text-sm text-muted-foreground">{t('No spells found.')}</p>}
                </div>
            </DialogContent>
        </Dialog>
    );
}

/** Eigener Zauber aus einem Export, dem noch die Beschreibung fehlt. */
export function IncompleteBadge({ spell }: { spell: SpellRecord }) {
    const { t } = useI18n();
    return spell.data.incomplete === true
        ? <span className="w-fit rounded bg-amber-200 px-1 text-xs text-amber-950" data-testid="spell-incomplete">{t('Description missing')}</span>
        : null;
}

/** Werte und Beschreibung eines Zaubers laut Zauberliste der Vorlage. */
export function SpellFacts({ spell, template }: { spell: SpellRecord; template: GameTemplate }) {
    const { t, language } = useI18n();
    const lang = language as Lang;
    const fields = template.spells?.fields ?? [];
    return (
        <div className="flex flex-col gap-3">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                {fields.filter(f => f.type !== 'longText').map(f => {
                    const raw = spell.data[f.key];
                    if (raw === undefined || raw === null || raw === '' || raw === false) return null;
                    const option = f.type === 'choice' ? (f.options ?? []).find(o => (typeof o === 'object' ? o.key : String(o)) === String(raw)) : undefined;
                    const text = raw === true ? t('Yes') : option && typeof option === 'object' ? labelText(option.label, lang) : String(raw);
                    return <div key={f.key} className="contents"><dt className="text-muted-foreground">{L(f.label, lang) || f.key}</dt><dd>{text}</dd></div>;
                })}
            </dl>
            {fields.filter(f => f.type === 'longText').map(f => spell.data[f.key] ? <p key={f.key} className="text-sm whitespace-pre-wrap border-t pt-2">{String(spell.data[f.key])}</p> : null)}
        </div>
    );
}

export function SpellDetailDialog({ spell, template, onOpenChange }: { spell: SpellRecord | null; template: GameTemplate; onOpenChange: (open: boolean) => void }) {
    const { t } = useI18n();
    return (
        <Dialog open={!!spell} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-lg" data-testid="spell-detail">
                <DialogHeader><DialogTitle>{spell?.label}</DialogTitle></DialogHeader>
                {spell && <IncompleteBadge spell={spell} />}
                {spell && <SpellFacts spell={spell} template={template} />}
                {spell?.removedFromTemplate && <p className="text-xs text-amber-700 dark:text-amber-400">{t('This spell is no longer part of the template.')}</p>}
            </DialogContent>
        </Dialog>
    );
}

// ============================================================================= Prüfphase

export function PhasePanel({ template, state, isDm, onStart, onConfirm }: {
    template: GameTemplate;
    state?: ProgressionState;
    isDm: boolean;
    onStart: (track: string) => void;
    onConfirm: (apply: boolean) => void;
}) {
    const { t, language } = useI18n();
    const lang = language as Lang;
    const tracks = (template.progression ?? []).filter(p => p.mode === 'checkmarks');
    if (!tracks.length) return null;
    const phase = state?.phase;
    if (!phase) {
        if (!isDm) return null;
        return (
            <div className="flex flex-wrap gap-2">
                {tracks.map(p => <Button key={p.key} variant="outline" size="sm" className="cr-btn" onClick={() => onStart(p.key)} data-testid="phase-start">{t('Start {{label}}', { label: L(p.label, lang) })}</Button>)}
            </div>
        );
    }
    const label = L(tracks.find(p => p.key === phase.track)?.label, lang);
    return (
        <div className="rounded-lg border-2 border-primary bg-card p-3 text-foreground" data-testid="phase-panel">
            <p className="font-semibold">{t('{{label}} is running', { label })}</p>
            <p className="text-sm text-muted-foreground mb-2">{isDm ? t('Check the results and confirm them.') : t('Your experience checks were rolled and wait for the DM.')}</p>
            <div className="flex flex-col gap-2">
                {phase.characters.map(c => (
                    <div key={c.username} className="text-sm">
                        <p className="font-medium">{c.characterName || c.username}</p>
                        <ul className="ml-4 list-disc">
                            {c.results.map((r, i) => (
                                <li key={i} className={r.success ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground'}>
                                    {r.label} {r.from}: {t('roll')} {r.roll} → {r.success ? r.to : t('unchanged')}
                                </li>
                            ))}
                        </ul>
                    </div>
                ))}
                {phase.characters.length === 0 && <p className="text-sm text-muted-foreground">{t('No checks set.')}</p>}
            </div>
            {isDm && (
                <div className="mt-3 flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => onConfirm(false)}>{t('Discard')}</Button>
                    <Button size="sm" onClick={() => onConfirm(true)} data-testid="phase-confirm">{t('Confirm results')}</Button>
                </div>
            )}
        </div>
    );
}

// ============================================================================= Ausrüstung

export function EquipmentSlots({ template, equipped, items, itemData, readOnly, extra, sheet, droppable, onEquip, onRoll }: {
    /** Plätze nehmen Items aus dem Inventar per Drag & Drop (Drop-ID `equip:<platz>`, nur innerhalb des `DndContext` des Inventars). */
    droppable?: boolean;
    /** Berechneter Bogen (Übung mit Items), sonst aus dem umgebenden Bogen */
    sheet?: ComputedSheet;
    /** Zusätzlicher Platz vor denen der Vorlage (Rucksack). */
    extra?: React.ReactNode;
    template: GameTemplate;
    equipped: EquippedItem[];
    items: InventoryItem[];
    itemData: Record<string, ItemTemplateData>;
    readOnly?: boolean;
    onEquip: (itemId: string, slot: string | null) => void;
    onRoll: (source: RollSource) => void;
}) {
    const { t, language } = useI18n();
    const lang = language as Lang;
    const [picking, setPicking] = useState<string | null>(null);
    const sheetContext = useSheetContext();
    const proficiencySheet = sheet ?? sheetContext?.sheet;
    const proficient = (item: EquippedItem) => !proficiencySheet || itemProficient(proficiencySheet, item);
    const slots = template.slots ?? [];
    if (!slots.length && !extra) return <p className="text-sm text-muted-foreground">{t('This template has no equipment slots.')}</p>;
    const occupying = (slot: string) => equipped.filter(e => e.slot === slot || (e.data.occupies ?? []).includes(slot));
    // Platz laut Zuordnung Kategorie → Platz (Vorlage + Kampagne, berechnet vom Server)
    const candidates = (slot: string) => items.filter(i => i.recipeId && (itemData[i.recipeId]?.equipSlots ?? []).includes(slot) && !equipped.some(e => e.id === i.id) && Number(i.slotNumber) >= 0);
    return (
        <div className="flex flex-col gap-3">
            <div className="cr-slots">
                {extra}
                {slots.flatMap(slot => Array.from({ length: slot.count ?? 1 }, (_, n) => ({ slot, n }))).map(({ slot, n }) => {
                    const item = occupying(slot.key)[n];
                    const blocked = item && item.slot !== slot.key;
                    return (
                        <EquipSlotBox key={`${slot.key}-${n}`} slotKey={slot.key} index={n} droppable={!!droppable && !readOnly && !blocked}
                            fits={dragged => !!dragged?.recipeId && Number(dragged.slotNumber) >= 0 && (itemData[dragged.recipeId]?.equipSlots ?? []).includes(slot.key)}
                            className={cn('cr-slot', item && !blocked && !proficient(item) && UNPROFICIENT_ROW)} data-filled={!!item} data-testid={`equip-slot-${slot.key}`}
                            data-proficient={item && !blocked ? proficient(item) : undefined}>
                            <p>{L(slot.label, lang)}</p>
                            {item ? (
                                <EquippedName item={item} blocked={!!blocked} type={blocked ? '' : itemTypeText(template, itemData[item.recipeId ?? ''] ?? item.data)} proficient={blocked || proficient(item)}
                                    onUnequip={!readOnly && !blocked ? () => onEquip(item.id, null) : undefined} />
                            ) : !readOnly ? (
                                <button type="button" className="hover:underline" onClick={() => setPicking(slot.key)}>{t('Equip…')}</button>
                            ) : <span className="text-muted-foreground">–</span>}
                        </EquipSlotBox>
                    );
                })}
            </div>
            {equipped.some(e => (e.data.actions ?? []).length) && (
                <div className="flex flex-col gap-1">
                    {equipped.flatMap(e => (e.data.actions ?? []).map((a, index) => {
                        // Geht gerade nicht (z. B. zweihändig, Nebenhand belegt): ausgegraut mit „?“ statt ausgeblendet
                        const block = actionBlockers(template, e, a, equipped);
                        const blockText = block ? t('Only with a free {{slots}}. There is: {{items}}', {
                            slots: block.slots.map(k => L(slots.find(s => s.key === k)?.label, lang) || k).join(', '), items: block.items.join(', '),
                        }) : undefined;
                        return (
                            <div key={`${e.id}-${index}`} className={cn('flex items-center gap-2 text-sm', !proficient(e) && cn('rounded-md border px-1', UNPROFICIENT_ROW))} data-testid="equip-action" data-proficient={proficient(e)} data-blocked={block ? 'true' : undefined}>
                                <Swords className="h-4 w-4 text-muted-foreground" />
                                <span className={cn('min-w-0 flex-1', block && 'opacity-60')}>{e.name}: {L(a.label, lang)}</span>
                                {!proficient(e) && <UnproficientBadge note={e.data.unproficientNote} />}
                                {!readOnly && <Button size="sm" variant="outline" className="cr-btn cr-sm" disabled={!!block} onClick={() => onRoll({ type: 'action', itemId: e.id, index, part: 'attack' })}><Dices className="mr-1 h-3.5 w-3.5" />{t('Attack')}</Button>}
                                {!readOnly && a.damage && <Button size="sm" variant="outline" className="cr-btn cr-sm" disabled={!!block} onClick={() => onRoll({ type: 'action', itemId: e.id, index, part: 'damage' })}>{t('Damage')}</Button>}
                                {blockText && <BlockedHint text={blockText} />}
                            </div>
                        );
                    }))}
                </div>
            )}
            <Dialog open={!!picking} onOpenChange={open => !open && setPicking(null)}>
                <DialogContent data-testid="equip-dialog">
                    <DialogHeader>
                        <DialogTitle>{t('Equip: {{slot}}', { slot: L(slots.find(s => s.key === picking)?.label, lang) })}</DialogTitle>
                        <DialogDescription>{t('Items from your main inventory that fit this slot.')}</DialogDescription>
                    </DialogHeader>
                    <div className="flex flex-col gap-1">
                        {picking && candidates(picking).map(item => {
                            const type = itemTypeText(template, itemData[item.recipeId ?? '']);
                            return (
                                <button key={item.id} type="button" className="flex items-center gap-2 rounded border p-2 text-left hover:bg-muted text-sm" data-testid="equip-candidate"
                                    onClick={() => { onEquip(item.id, picking); setPicking(null); }}>
                                    <Shield className="h-4 w-4 shrink-0 text-muted-foreground" />
                                    <span className="min-w-0">
                                        <span className="block">{item.name}</span>
                                        {type && <span className="block text-xs text-muted-foreground" data-testid="equip-type">{type}</span>}
                                    </span>
                                </button>
                            );
                        })}
                        {picking && candidates(picking).length === 0 && <p className="text-sm text-muted-foreground">{t('No matching item in the main inventory.')}</p>}
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
}

/**
 * Ein Ausrüstungsplatz; mit `droppable` Ablageziel für Items aus dem Inventar. Während ein Item gezogen wird, leuchten
 * die Plätze auf, auf die es darf; die anderen nehmen nichts an. Nur der erste Platz einer Art ist Ziel (alle gleich).
 */
function EquipSlotBox({ slotKey, index, droppable, fits, className, children, ...rest }: {
    slotKey: string;
    index: number;
    droppable: boolean;
    fits: (item: InventoryItem | undefined) => boolean;
    className?: string;
    children: React.ReactNode;
    [data: `data-${string}`]: unknown;
}) {
    const { active } = useDndContext();
    const dragged = active?.data.current as InventoryItem | undefined;
    const accepts = droppable && !!dragged && fits(dragged);
    const { setNodeRef, isOver } = useDroppable({ id: index === 0 ? `equip:${slotKey}` : `equip:${slotKey}#${index}`, disabled: !accepts });
    return (
        <div ref={setNodeRef} {...rest} data-drop={accepts || undefined}
            className={cn(className, accepts && 'outline-2 outline-offset-1 outline-sky-600', accepts && (isOver ? 'outline bg-sky-500/20' : 'outline-dashed'))}>
            {children}
        </div>
    );
}

/**
 * Typ eines Items für die Anzeige: Kategorien (ohne die allgemeine Oberkategorie, wenn es eine genauere gibt) und das
 * erste Textfeld der Vorlage für Items (D&D: „Eigenschaften“, z. B. „Finesse, Leicht“ oder „RK 16, Stärke 13 …“).
 */
export function itemTypeText(template: GameTemplate, data: ItemTemplateData | undefined): string {
    if (!data) return '';
    const categories = data.categories ?? [];
    // „Waffen“ neben „Kriegswaffen (Nahkampf)“ sagt nichts Neues
    const specific = categories.filter(c => !categories.some(o => o !== c && o.toLowerCase().includes(c.toLowerCase().replace(/en$|e$/, ''))));
    const textField = (template.itemFields ?? []).find(f => f.type === 'text' && typeof data.fields?.[f.key] === 'string' && String(data.fields[f.key]).trim());
    const props = textField ? String(data.fields![textField.key]).trim() : '';
    return [ (specific.length ? specific : categories).join(', '), props ].filter(Boolean).join(' · ');
}

/** Name im Ausrüstungsplatz mit Typ darunter; Hovern hebt im Bogen alles hervor, worauf das Item wirkt. */
function EquippedName({ item, blocked, type, proficient = true, onUnequip }: { item: EquippedItem; blocked: boolean; type: string; proficient?: boolean; onUnequip?: () => void }) {
    const { t } = useI18n();
    const hover = useHighlightSource(blocked ? null : item.name);
    const context = useSheetContext();
    const charges = !blocked && context ? itemChargeState(context.template, context.sheet, item) : null;
    return (
        <div className="flex items-start justify-between gap-1" {...hover} tabIndex={blocked ? undefined : 0} data-testid="equip-item">
            <span className="min-w-0">
                <span className={cn('block', blocked && 'font-normal italic')}>{item.name}</span>
                {!proficient && <span className="mt-0.5 block"><UnproficientBadge note={item.data.unproficientNote} /></span>}
                {type && <span className="line-clamp-2 text-xs font-normal leading-tight text-muted-foreground" title={type} data-testid="equip-type">{type}</span>}
                {charges && <span className="block text-xs font-normal tabular-nums" data-testid="equip-charges" data-current={charges.current} data-max={charges.max}>
                    {t('{{n}} of {{max}} charges', { n: String(charges.current), max: String(charges.max) })}</span>}
            </span>
            {onUnequip && <button type="button" aria-label={t('Unequip')} onClick={onUnequip} className="text-muted-foreground hover:text-destructive"><X className="h-4 w-4" /></button>}
        </div>
    );
}

// ============================================================================= Vorlage der Kampagne (DM)

/**
 * Spielvorlage einer Kampagne (Reiter „Spielvorlage“ im Einstellungsdialog): wechseln, Update mit Unterschieden,
 * Freigabe für Aufstiege, TP beim Aufstieg, Item-Ausnahmen. Änderungen werden sofort gespeichert.
 */
export function TemplateSettingsPanel({ campaignId, info }: { campaignId: string; info: CampaignTemplateInfo }) {
    const open = true;
    const { t, language } = useI18n();
    const lang = language as Lang;
    const invalidate = useInvalidate();
    const templates = useTemplates(open);
    const grimoire = useCampaignGrimoire(campaignId, open);
    const overrides = useItemOverrides(campaignId, open);
    const campaignSpells = useSpells(campaignId, open && !!info.template.spells);
    const [diff, setDiff] = useState<TemplateDiff | null>(null);
    const [busy, setBusy] = useState(false);
    const [editing, setEditing] = useState<{ recipeId: string; data: ItemTemplateData } | null>(null);
    const [filter, setFilter] = useState('');
    const updateAvailable = info.latestVersion !== null && info.latestVersion > info.version;

    useEffect(() => {
        if (!open || !updateAvailable) { setDiff(null); return; }
        getTemplateVersion(info.templateId, info.latestVersion!).then(next => setDiff(diffTemplates(info.template, next.template))).catch(() => setDiff(null));
    }, [open, updateAvailable, info.templateId, info.latestVersion, info.template]);

    const apply = async (patch: Parameters<typeof updateCampaignTemplate>[1], message: string) => {
        setBusy(true);
        try {
            await updateCampaignTemplate(campaignId, patch);
            await invalidate(queryKeys.campaignTemplate(campaignId), queryKeys.characters(campaignId), queryKeys.itemData(campaignId), queryKeys.spells(campaignId), queryKeys.campaign(campaignId));
            toast({ title: message });
        } catch (error) {
            toast({ title: t('Could not save'), description: errorText(error), variant: 'destructive' });
        } finally { setBusy(false); }
    };

    const saveOverride = async () => {
        if (!editing) return;
        try {
            await saveItemOverride(campaignId, editing.recipeId, cleanItemData(editing.data));
            await invalidate(queryKeys.itemOverrides(campaignId), queryKeys.itemData(campaignId), queryKeys.characters(campaignId), queryKeys.inventory(campaignId));
            setEditing(null);
            toast({ title: t('Exception saved') });
        } catch (error) {
            toast({ title: t('Could not save'), description: errorText(error), variant: 'destructive' });
        }
    };

    const removeOverride = async (recipeId: string) => {
        await deleteItemOverride(campaignId, recipeId);
        await invalidate(queryKeys.itemOverrides(campaignId), queryKeys.itemData(campaignId), queryKeys.characters(campaignId), queryKeys.inventory(campaignId));
    };

    const usable = (templates.data ?? []).filter(x => x.latestVersion);
    const recipes = (grimoire.data?.recipes ?? []).filter(r => !filter.trim() || r.name.toLowerCase().includes(filter.toLowerCase()));

    return (
            <div className="flex flex-col gap-4" data-testid="template-settings">
                <div>
                    <p className="text-lg font-medium">{t('Game template of this campaign')}</p>
                    <p className="text-sm text-muted-foreground">{info.name} · v{info.version} · {t('Changes here are saved immediately.')}</p>
                </div>

                {updateAvailable && (
                    <div className="rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 p-3 text-sm">
                        <p className="font-semibold">{t('Version {{version}} is available', { version: String(info.latestVersion) })}</p>
                        {diff && (
                            <ul className="mt-1 text-xs">
                                {diff.added.length > 0 && <li>{t('New')}: {diff.added.join(', ')}</li>}
                                {diff.removed.length > 0 && <li className="text-red-700 dark:text-red-400">{t('Removed (values of these keys are no longer used)')}: {diff.removed.join(', ')}</li>}
                                {diff.changed.length > 0 && <li>{t('Changed')}: {diff.changed.join(', ')}</li>}
                            </ul>
                        )}
                        <Button type="button" size="sm" className="mt-2" disabled={busy} onClick={() => apply({ version: info.latestVersion! }, t('Template updated'))} data-testid="template-update">
                            {t('Update to version {{version}}', { version: String(info.latestVersion) })}
                        </Button>
                    </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                        <Label>{t('Switch template')}</Label>
                        <Select value={info.templateId} onValueChange={templateId => templateId !== info.templateId && apply({ templateId }, t('Template changed'))}>
                            <SelectTrigger aria-label={t('Switch template')}><SelectValue /></SelectTrigger>
                            <SelectContent>{usable.map(x => <SelectItem key={x.id} value={x.id}>{x.name}{x.builtin ? '' : ` (v${x.latestVersion})`}</SelectItem>)}</SelectContent>
                        </Select>
                        <p className="text-xs text-muted-foreground">{t('Character values stay; keys that do not exist in the new template are ignored.')}</p>
                    </div>
                    <div className="flex flex-col gap-3">
                        <label className="flex items-center justify-between gap-2 text-sm">
                            {t('Advancement needs my approval')}
                            <Switch checked={!!info.settings.requireApproval} onCheckedChange={requireApproval => apply({ settings: { requireApproval } }, t('Saved'))} />
                        </label>
                        <div className="flex flex-col gap-1.5">
                            <Label>{t('Hit points on advancement')}</Label>
                            <Select value={info.settings.hpMode ?? 'choice'} onValueChange={hpMode => apply({ settings: { hpMode: hpMode as any } }, t('Saved'))}>
                                <SelectTrigger aria-label={t('Hit points on advancement')}><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="choice">{t('Player chooses: roll or average')}</SelectItem>
                                    <SelectItem value="average">{t('Always average')}</SelectItem>
                                    <SelectItem value="roll">{t('Always roll')}</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                </div>

                <div className="border-t pt-3">
                    <p className="font-medium">{t('Item exceptions for this campaign')}</p>
                    <p className="text-xs text-muted-foreground mb-2">{t('Overrides the system values from the grimoire field by field, only in this campaign.')}</p>
                    <Input placeholder={t('Search')} value={filter} onChange={e => setFilter(e.target.value)} className="mb-2" aria-label={t('Search')} />
                    <div className="flex flex-col gap-1 max-h-60 overflow-y-auto">
                        {recipes.map(r => {
                            const has = !!overrides.data?.[r.id];
                            return (
                                <div key={r.id} className="flex items-center gap-2 text-sm">
                                    <span className="flex-1 truncate">{r.name}</span>
                                    {has && <span className="rounded bg-amber-100 dark:bg-amber-950 px-1.5 text-xs">{t('Exception')}</span>}
                                    <Button type="button" size="icon" variant="ghost" aria-label={t('Edit')} onClick={() => setEditing({ recipeId: r.id, data: overrides.data?.[r.id] ?? {} })}><Pencil className="h-4 w-4" /></Button>
                                    {has && <Button type="button" size="icon" variant="ghost" aria-label={t('Remove')} onClick={() => removeOverride(r.id)}><Trash2 className="h-4 w-4" /></Button>}
                                </div>
                            );
                        })}
                    </div>
                </div>

                <Dialog open={!!editing} onOpenChange={o => !o && setEditing(null)}>
                    <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
                        <DialogHeader><DialogTitle>{t('Exception: {{name}}', { name: grimoire.data?.recipes.find(r => r.id === editing?.recipeId)?.name ?? '' })}</DialogTitle></DialogHeader>
                        {editing && <ItemDataEditor template={info.template} value={editing.data} spells={campaignSpells.data} onChange={data => setEditing({ ...editing, data })} />}
                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setEditing(null)}>{t('Cancel')}</Button>
                            <Button type="button" onClick={saveOverride}>{t('Save')}</Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            </div>
    );
}
