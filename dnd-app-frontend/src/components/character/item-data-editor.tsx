'use client';

import { ITEM_SPELL_USES, MODIFIER_OPS, turnRulesOf, type GameTemplate, type ItemAction, type ItemCharges, type ItemSpell, type ItemTemplateData, type Modifier } from '@tavern/shared';
import { Plus, X } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { L, type Lang } from './sheet-utils';
import { modifierValueOptions, SearchSelect, spellOptionsOf, type SpellOption } from './search-select';


/** Mögliche Ziele für Modifikatoren: Werte, Listeneinträge (`liste.eintrag`), Ressourcen-Maximum, Chips. */
export function modifierTargets(template: GameTemplate, language: Lang): { key: string; label: string }[] {
    const result: { key: string; label: string }[] = [];
    for (const v of template.values ?? []) result.push({ key: v.key, label: L(v.label, language) || v.key });
    for (const r of template.resources ?? []) result.push({ key: `${r.key}.max`, label: `${L(r.label, language)} (max)` });
    for (const l of template.lists ?? []) {
        if (l.type === 'chips') result.push({ key: l.key, label: L(l.label, language) });
        if (l.type === 'entries' || l.type === 'pairs') {
            for (const e of l.entries ?? []) result.push({ key: `${l.key}.${e.key}`, label: `${L(l.label, language)}: ${L(e.label ?? e.left, language) || e.key}` });
        }
    }
    return result;
}

/**
 * Systemwerte eines Items (eine Fassung für alle Vorlagen; gezeigt mit den Namen der gewählten Vorlage): weitere belegte
 * Plätze, Modifikatoren, Aktionen, Felder. Auf welchen Platz das Item darf, sagt die Kategorie (nicht hier einstellbar).
 * Genutzt im Grimoire (Rezept-Dialog) und für Ausnahmen der Kampagne.
 */
export function ItemDataEditor({ template, value, allowedSlots, spells, onChange }: {
    template: GameTemplate;
    value: ItemTemplateData;
    /** Plätze, auf die das Item darf (aus der Kategorie); fehlt = unbekannt, nur Hinweis. */
    allowedSlots?: string[];
    /** Zauber zur Auswahl (Kampagne inkl. eigener); fehlt = Zauber der Vorlage. */
    spells?: SpellOption[];
    onChange: (next: ItemTemplateData) => void;
}) {
    const { t, language } = useI18n();
    const lang = language as Lang;
    const slots = template.slots ?? [];
    const targets = modifierTargets(template, lang);
    const modifiers = value.modifiers ?? [];
    const actions = value.actions ?? [];
    const set = (patch: Partial<ItemTemplateData>) => onChange({ ...value, ...patch });
    const hasProficiency = !!value.proficient?.trim();
    const setMod = (i: number, patch: Partial<Modifier>) => set({ modifiers: modifiers.map((m, j) => (j === i ? { ...m, ...patch } : m)) });
    const turnActions = turnRulesOf(template).actions;
    const setAction = (i: number, patch: Partial<ItemAction>) => set({ actions: actions.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
    const listId = 'modifier-targets';
    const spellOptions = spellOptionsOf(template, spells, lang);
    const spellChoices = spellOptions.map(sp => ({ value: sp.key, label: sp.label }));
    const itemSpells = value.spells ?? [];
    const setSpell = (i: number, patch: Partial<ItemSpell>) => set({ spells: itemSpells.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
    const charges = value.charges;
    const setCharges = (patch: Partial<ItemCharges>) => set({ charges: { max: charges?.max ?? '1', ...charges, ...patch } });
    const events = template.events ?? [];
    const numberOrNull = (raw: string) => (raw.trim() === '' ? null : Number(raw));

    return (
        <div className="flex flex-col gap-4" data-testid="item-data-editor">
            {slots.length > 0 && (
                <div className="flex flex-col gap-1.5" data-testid="item-data-slots">
                    <Label>{t('Equipment slot')}</Label>
                    <p className="text-sm text-muted-foreground" data-testid="item-data-allowed">
                        {allowedSlots === undefined
                            ? t('The slot comes from the item category (template or campaign settings).')
                            : allowedSlots.length
                                ? t('Fits: {{slots}} (from the item category)', { slots: allowedSlots.map(key => L(slots.find(s => s.key === key)?.label, lang) || key).join(', ') })
                                : t('Not equippable: no slot accepts its categories.')}
                    </p>
                    {slots.length > 1 && (
                        <>
                            <Label className="mt-1">{t('Also occupies while equipped')}</Label>
                            <div className="flex flex-wrap gap-3">
                                {slots.map(s => (
                                    <label key={s.key} className="flex items-center gap-1.5 text-sm">
                                        <Checkbox checked={(value.occupies ?? []).includes(s.key)} data-testid={`item-data-occupies-${s.key}`}
                                            onCheckedChange={on => set({ occupies: on ? [...(value.occupies ?? []), s.key] : (value.occupies ?? []).filter(o => o !== s.key) })} />
                                        {L(s.label, lang)}
                                    </label>
                                ))}
                            </div>
                        </>
                    )}
                </div>
            )}

            <div className="grid gap-2 sm:grid-cols-2" data-testid="item-proficiency">
                <div className="flex flex-col gap-1">
                    <Label htmlFor={`${listId}-prof`}>{t('Proficient when (formula)')}</Label>
                    <Input id={`${listId}-prof`} className="font-mono" placeholder={t('Empty = always proficient')} value={value.proficient ?? ''}
                        onChange={e => set({ proficient: e.target.value })} data-testid="item-data-proficient" />
                </div>
                <div className="flex flex-col gap-1">
                    <Label htmlFor={`${listId}-note`}>{t('Note without proficiency')}</Label>
                    <Input id={`${listId}-note`} value={value.unproficientNote ?? ''} disabled={!value.proficient?.trim()}
                        onChange={e => set({ unproficientNote: e.target.value })} data-testid="item-data-unproficient-note" />
                </div>
                <p className="text-xs text-muted-foreground sm:col-span-2">{t('Attacks use item.proficient (1 or 0), e.g. ueb * item.proficient + mod(str). Modifiers can apply only with or only without proficiency.')}</p>
            </div>

            <div>
                <div className="flex items-center justify-between mb-1">
                    <Label>{t('Modifiers (only while equipped)')}</Label>
                    <Button size="sm" variant="outline" onClick={() => set({ modifiers: [...modifiers, { target: '', op: 'add', value: '1' }] })}><Plus className="mr-1 h-4 w-4" />{t('Add')}</Button>
                </div>
                <datalist id={listId}>{targets.map(target => <option key={target.key} value={target.key}>{target.label}</option>)}</datalist>
                <div className="flex flex-col gap-2">
                    {modifiers.map((m, i) => (
                        <div key={i} className={cn('grid gap-2 items-center', hasProficiency ? 'grid-cols-[minmax(0,1fr)_110px_minmax(0,1fr)_120px_32px]' : 'grid-cols-[minmax(0,1fr)_110px_minmax(0,1fr)_32px]')}>
                            <Input list={listId} placeholder={t('Target')} value={m.target} onChange={e => setMod(i, { target: e.target.value })} aria-label={t('Target')} />
                            <Select value={m.op} onValueChange={op => setMod(i, { op: op as Modifier['op'] })}>
                                <SelectTrigger aria-label={t('Operation')}><SelectValue /></SelectTrigger>
                                <SelectContent>{MODIFIER_OPS.map(op => <SelectItem key={op} value={op}>{t(`op_${op}` as any)}</SelectItem>)}</SelectContent>
                            </Select>
                            <ModifierValueField template={template} modifier={m} spells={spellOptions} onChange={v => setMod(i, { value: v })} />
                            {hasProficiency && (
                                <Select value={m.proficiency ?? 'always'} onValueChange={v => setMod(i, { proficiency: v === 'always' ? undefined : v as Modifier['proficiency'] })}>
                                    <SelectTrigger aria-label={t('Applies')} data-testid="modifier-proficiency"><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="always">{t('Always')}</SelectItem>
                                        <SelectItem value="proficient">{t('Only proficient')}</SelectItem>
                                        <SelectItem value="unproficient">{t('Only not proficient')}</SelectItem>
                                    </SelectContent>
                                </Select>
                            )}
                            <Button size="icon" variant="ghost" aria-label={t('Remove')} onClick={() => set({ modifiers: modifiers.filter((_, j) => j !== i) })}><X className="h-4 w-4" /></Button>
                        </div>
                    ))}
                    {modifiers.length === 0 && <p className="text-sm text-muted-foreground">{t('No modifiers.')}</p>}
                </div>
            </div>

            <div>
                <div className="flex items-center justify-between mb-1">
                    <Label>{t('Actions (e.g. attack)')}</Label>
                    <Button size="sm" variant="outline" disabled={!(template.checks ?? []).length}
                        onClick={() => set({ actions: [...actions, { label: t('Attack'), check: template.checks?.[0]?.key ?? '' }] })}><Plus className="mr-1 h-4 w-4" />{t('Add')}</Button>
                </div>
                <div className="flex flex-col gap-2">
                    {actions.map((a, i) => (
                        <div key={i} className="flex flex-col gap-1" data-testid="item-action">
                        <div className="grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_120px_minmax(0,1fr)_minmax(0,1fr)_100px_110px_32px] gap-2 items-center">
                            <Input placeholder={t('Name')} value={L(a.label, lang)} onChange={e => setAction(i, { label: e.target.value })} aria-label={t('Name')} />
                            <Select value={a.check} onValueChange={check => setAction(i, { check })}>
                                <SelectTrigger aria-label={t('Check')}><SelectValue /></SelectTrigger>
                                <SelectContent>{(template.checks ?? []).map(c => <SelectItem key={c.key} value={c.key}>{L(c.label, lang)}</SelectItem>)}</SelectContent>
                            </Select>
                            <Input className="font-mono" placeholder={t('Bonus (formula)')} value={a.bonus ?? ''} onChange={e => setAction(i, { bonus: e.target.value })} aria-label={t('Bonus (formula)')} />
                            <Input className="font-mono" placeholder={t('Damage (e.g. 1d8 + mod(ges))')} value={a.damage ?? ''} onChange={e => setAction(i, { damage: e.target.value })} aria-label={t('Damage')} />
                            <Input placeholder={t('Damage type')} value={a.damageType ?? ''} onChange={e => setAction(i, { damageType: e.target.value })} aria-label={t('Damage type')} />
                            {turnActions.length > 1 && (
                                <Select value={a.turn ?? turnActions[0].key} onValueChange={turn => setAction(i, { turn: turn === turnActions[0].key ? undefined : turn })}>
                                    <SelectTrigger aria-label={t('Costs in combat')} title={t('Costs in combat')} data-testid="item-action-turn"><SelectValue /></SelectTrigger>
                                    <SelectContent>{turnActions.map(x => <SelectItem key={x.key} value={x.key}>{L(x.label, lang) || x.key}</SelectItem>)}</SelectContent>
                                </Select>
                            )}
                            <Button size="icon" variant="ghost" aria-label={t('Remove')} onClick={() => set({ actions: actions.filter((_, j) => j !== i) })}><X className="h-4 w-4" /></Button>
                        </div>
                        {slots.length > 1 && (
                            // z. B. vielseitige Waffe zweihändig: nur mit freier Nebenhand
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground" data-testid="item-action-requires-free">
                                <span>{t('Only with free slot')}:</span>
                                {slots.map(s => (
                                    <label key={s.key} className="flex items-center gap-1">
                                        <Checkbox className="h-3.5 w-3.5" checked={(a.requiresFree ?? []).includes(s.key)} data-testid={`item-action-free-${s.key}`}
                                            onCheckedChange={on => {
                                                const next = on ? [...(a.requiresFree ?? []), s.key] : (a.requiresFree ?? []).filter(x => x !== s.key);
                                                setAction(i, { requiresFree: next.length ? next : undefined });
                                            }} />
                                        {L(s.label, lang)}
                                    </label>
                                ))}
                            </div>
                        )}
                        </div>
                    ))}
                </div>
            </div>

            <div data-testid="item-charges">
                <label className="mb-1 flex items-center gap-2">
                    <Checkbox checked={!!charges} data-testid="item-charges-enabled"
                        onCheckedChange={on => set({ charges: on ? { max: '1', recharge: events[0] ? [{ event: events[events.length - 1].key, amount: 'max' }] : [] } : undefined })} />
                    <Label>{t('Charges')}</Label>
                </label>
                {charges && (
                    <div className="flex flex-col gap-2 pl-6">
                        <div className="flex items-center gap-2">
                            <span className="text-sm">{t('Maximum')}</span>
                            <Input className="w-28 font-mono" value={charges.max} onChange={e => setCharges({ max: e.target.value })} aria-label={t('Maximum charges')} data-testid="item-charges-max" />
                        </div>
                        {(charges.recharge ?? []).map((rule, i) => (
                            <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_32px] items-center gap-2" data-testid="item-recharge">
                                <Select value={rule.event} onValueChange={event => setCharges({ recharge: (charges.recharge ?? []).map((r, j) => (j === i ? { ...r, event } : r)) })}>
                                    <SelectTrigger aria-label={t('Recharge on')} data-testid="item-recharge-event"><SelectValue /></SelectTrigger>
                                    <SelectContent>{events.map(ev => <SelectItem key={ev.key} value={ev.key}>{L(ev.label, lang) || ev.key}</SelectItem>)}</SelectContent>
                                </Select>
                                <Input className="font-mono" value={rule.amount} placeholder={t('max, 1d6+1 or a number')} aria-label={t('Charges regained')} data-testid="item-recharge-amount"
                                    onChange={e => setCharges({ recharge: (charges.recharge ?? []).map((r, j) => (j === i ? { ...r, amount: e.target.value } : r)) })} />
                                <Button size="icon" variant="ghost" aria-label={t('Remove')} onClick={() => setCharges({ recharge: (charges.recharge ?? []).filter((_, j) => j !== i) })}><X className="h-4 w-4" /></Button>
                            </div>
                        ))}
                        <div className="flex flex-wrap items-center gap-2">
                            <Button size="sm" variant="outline" disabled={!events.length} data-testid="item-recharge-add"
                                onClick={() => setCharges({ recharge: [...(charges.recharge ?? []), { event: events[events.length - 1].key, amount: 'max' }] })}>
                                <Plus className="mr-1 h-4 w-4" />{t('Recharge')}
                            </Button>
                            <span className="text-xs text-muted-foreground">{t('Other rules (e.g. at dawn, destroyed on a 1) stay in the description; charges can be set by hand in the sheet.')}</span>
                        </div>
                    </div>
                )}
            </div>

            <div data-testid="item-spells">
                <div className="flex items-center justify-between mb-1">
                    <Label>{t('Spells (only while equipped)')}</Label>
                    <Button size="sm" variant="outline" disabled={!spellOptions.length} data-testid="item-spell-add"
                        onClick={() => set({ spells: [...itemSpells, { spell: '', use: charges ? 'charges' : 'free' }] })}><Plus className="mr-1 h-4 w-4" />{t('Add')}</Button>
                </div>
                <div className="flex flex-col gap-3">
                    {itemSpells.map((sp, i) => (
                        <div key={i} className="flex flex-col gap-1.5 rounded-md border p-2" data-testid="item-spell">
                            <div className="grid grid-cols-[minmax(0,1fr)_150px_32px] items-center gap-2">
                                <SearchSelect value={sp.spell} options={spellChoices} onChange={spell => setSpell(i, { spell })} placeholder={t('Search spell')} testId="item-spell-key" />
                                <Select value={sp.use} onValueChange={use => setSpell(i, { use: use as ItemSpell['use'] })}>
                                    <SelectTrigger aria-label={t('Cast with')} data-testid="item-spell-use"><SelectValue /></SelectTrigger>
                                    <SelectContent>{ITEM_SPELL_USES.map(u => <SelectItem key={u} value={u}>{t(`item_spell_use_${u}` as any)}</SelectItem>)}</SelectContent>
                                </Select>
                                <Button size="icon" variant="ghost" aria-label={t('Remove')} onClick={() => set({ spells: itemSpells.filter((_, j) => j !== i) })}><X className="h-4 w-4" /></Button>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
                                {sp.use === 'charges' && (
                                    <label className="flex items-center gap-1.5">{t('Charges per cast')}
                                        <Input type="number" min={0} className="h-8 w-16" value={sp.cost ?? 1} data-testid="item-spell-cost"
                                            onChange={e => setSpell(i, { cost: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })} />
                                    </label>
                                )}
                                <label className="flex items-center gap-1.5">{t('Level')}
                                    <Input type="number" min={0} className="h-8 w-28" value={sp.level ?? ''} placeholder={t('as spell')} data-testid="item-spell-level"
                                        onChange={e => setSpell(i, { level: numberOrNull(e.target.value) })} />
                                </label>
                                {sp.use === 'charges' && (
                                    <label className="flex items-center gap-1.5" title={t('Each level above costs one more charge.')}>
                                        <Checkbox checked={!!sp.upcast} data-testid="item-spell-upcast" onCheckedChange={on => setSpell(i, { upcast: on === true || undefined })} />
                                        {t('Higher level for more charges')}
                                    </label>
                                )}
                                <label className="flex items-center gap-1.5">{t('Save DC')}
                                    <Input type="number" className="h-8 w-20" value={sp.dc ?? ''} placeholder={t('own')} data-testid="item-spell-dc"
                                        onChange={e => setSpell(i, { dc: numberOrNull(e.target.value) })} />
                                </label>
                                <label className="flex items-center gap-1.5">{t('Spell attack')}
                                    <Input type="number" className="h-8 w-20" value={sp.attack ?? ''} placeholder={t('own')} data-testid="item-spell-attack"
                                        onChange={e => setSpell(i, { attack: numberOrNull(e.target.value) })} />
                                </label>
                            </div>
                            {sp.use === 'charges' && !charges && <p className="text-xs text-destructive" data-testid="item-spell-no-charges">{t('This item has no charges yet (see above).')}</p>}
                        </div>
                    ))}
                    {itemSpells.length === 0 && <p className="text-sm text-muted-foreground">{spellOptions.length ? t('No spells.') : t('This template has no spells.')}</p>}
                </div>
            </div>

            {(template.itemFields ?? []).length > 0 && (
                <div className="grid gap-3 sm:grid-cols-2">
                    {(template.itemFields ?? []).map(f => (
                        <div key={f.key} className="flex flex-col gap-1.5">
                            <Label>{L(f.label, lang) || f.key}</Label>
                            <Input type={f.type === 'number' ? 'number' : 'text'} value={String(value.fields?.[f.key] ?? '')} aria-label={L(f.label, lang) || f.key}
                                onChange={e => set({ fields: { ...(value.fields ?? {}), [f.key]: f.type === 'number' ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value } })} />
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

/** Wert eines Modifikators: Auswahl mit Suche, wo es feste Möglichkeiten gibt, sonst Zahl oder Formel. */
export function ModifierValueField({ template, modifier, spells, onChange }: {
    template: GameTemplate;
    modifier: Pick<Modifier, 'target' | 'op' | 'value'>;
    spells: SpellOption[];
    onChange: (value: string) => void;
}) {
    const { t, language } = useI18n();
    const options = modifierValueOptions(template, modifier.target, modifier.op, spells, language as Lang, t);
    if (options.length) {
        return <SearchSelect value={modifier.value} options={options} onChange={onChange} placeholder={t('Search')} ariaLabel={t('Value or formula')} testId="modifier-value" />;
    }
    return <Input className="font-mono" placeholder={t('Value or formula')} value={modifier.value} onChange={e => onChange(e.target.value)} aria-label={t('Value or formula')} data-testid="modifier-value" />;
}

/** Leere Einträge entfernen, bevor gespeichert wird. */
export function cleanItemData(data: ItemTemplateData): ItemTemplateData {
    const spells = (data.spells ?? []).filter(sp => sp.spell.trim()).map(sp => Object.fromEntries(
        Object.entries(sp).filter(([, v]) => v !== null && v !== undefined && v !== '' && !(typeof v === 'number' && Number.isNaN(v))),
    ) as unknown as ItemSpell);
    const charges = data.charges && data.charges.max.trim()
        ? { max: data.charges.max.trim(), recharge: (data.charges.recharge ?? []).filter(r => r.event && r.amount.trim()).map(r => ({ event: r.event, amount: r.amount.trim() })) }
        : undefined;
    const proficient = data.proficient?.trim();
    return {
        ...(data.occupies?.length ? { occupies: data.occupies } : {}),
        modifiers: (data.modifiers ?? []).filter(m => m.target.trim() && m.value.trim())
            .map(({ proficiency, ...m }) => (proficient && proficiency ? { ...m, proficiency } : m)),
        actions: (data.actions ?? []).filter(a => a.check),
        ...(data.fields ? { fields: Object.fromEntries(Object.entries(data.fields).filter(([, v]) => v !== '' && v !== null && v !== undefined)) } : {}),
        ...(charges ? { charges } : {}),
        ...(spells.length ? { spells } : {}),
        ...(proficient ? { proficient, ...(data.unproficientNote?.trim() ? { unproficientNote: data.unproficientNote.trim() } : {}) } : {}),
    };
}
