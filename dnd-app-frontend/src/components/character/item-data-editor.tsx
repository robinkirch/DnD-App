'use client';

import { MODIFIER_OPS, turnRulesOf, type GameTemplate, type ItemAction, type ItemTemplateData, type Modifier } from '@tavern/shared';
import { Plus, X } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { L, type Lang } from './sheet-utils';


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
export function ItemDataEditor({ template, value, allowedSlots, onChange }: {
    template: GameTemplate;
    value: ItemTemplateData;
    /** Plätze, auf die das Item darf (aus der Kategorie); fehlt = unbekannt, nur Hinweis. */
    allowedSlots?: string[];
    onChange: (next: ItemTemplateData) => void;
}) {
    const { t, language } = useI18n();
    const lang = language as Lang;
    const slots = template.slots ?? [];
    const targets = modifierTargets(template, lang);
    const modifiers = value.modifiers ?? [];
    const actions = value.actions ?? [];
    const set = (patch: Partial<ItemTemplateData>) => onChange({ ...value, ...patch });
    const setMod = (i: number, patch: Partial<Modifier>) => set({ modifiers: modifiers.map((m, j) => (j === i ? { ...m, ...patch } : m)) });
    const turnActions = turnRulesOf(template).actions;
    const setAction = (i: number, patch: Partial<ItemAction>) => set({ actions: actions.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
    const listId = 'modifier-targets';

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

            <div>
                <div className="flex items-center justify-between mb-1">
                    <Label>{t('Modifiers (only while equipped)')}</Label>
                    <Button size="sm" variant="outline" onClick={() => set({ modifiers: [...modifiers, { target: '', op: 'add', value: '1' }] })}><Plus className="mr-1 h-4 w-4" />{t('Add')}</Button>
                </div>
                <datalist id={listId}>{targets.map(target => <option key={target.key} value={target.key}>{target.label}</option>)}</datalist>
                <div className="flex flex-col gap-2">
                    {modifiers.map((m, i) => (
                        <div key={i} className="grid grid-cols-[minmax(0,1fr)_110px_minmax(0,1fr)_32px] gap-2 items-center">
                            <Input list={listId} placeholder={t('Target')} value={m.target} onChange={e => setMod(i, { target: e.target.value })} aria-label={t('Target')} />
                            <Select value={m.op} onValueChange={op => setMod(i, { op: op as Modifier['op'] })}>
                                <SelectTrigger aria-label={t('Operation')}><SelectValue /></SelectTrigger>
                                <SelectContent>{MODIFIER_OPS.map(op => <SelectItem key={op} value={op}>{t(`op_${op}` as any)}</SelectItem>)}</SelectContent>
                            </Select>
                            <Input className="font-mono" placeholder={t('Value or formula')} value={m.value} onChange={e => setMod(i, { value: e.target.value })} aria-label={t('Value or formula')} />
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

/** Leere Einträge entfernen, bevor gespeichert wird. */
export function cleanItemData(data: ItemTemplateData): ItemTemplateData {
    return {
        ...(data.occupies?.length ? { occupies: data.occupies } : {}),
        modifiers: (data.modifiers ?? []).filter(m => m.target.trim() && m.value.trim()),
        actions: (data.actions ?? []).filter(a => a.check),
        ...(data.fields ? { fields: Object.fromEntries(Object.entries(data.fields).filter(([, v]) => v !== '' && v !== null && v !== undefined)) } : {}),
    };
}
