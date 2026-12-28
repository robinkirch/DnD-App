'use client';

import { ArrowDown, ArrowUp, PlusCircle, RotateCcw, Trash2 } from 'lucide-react';
import { Control, useController, useWatch } from 'react-hook-form';
import {
    BAG_ACCEPTS, BAG_COUNTS, MAX_BAGS, MAX_BAG_NAME, MAX_BAG_SIZE, defaultBags,
    type BagAccept, type BagCount, type BagDef, type BagRule, type PlayerBagSettings,
} from '@tavern/shared';
import type { Grimoire } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';

/**
 * Beutel im Hauptinventar der Spieler (Regeln in `@tavern/shared` → bags.ts).
 * Formularfelder: `bags` (null = Standard-Beutel) und `playerBags` (username → Abweichungen).
 */

const newBagId = () => `bag-${Math.random().toString(36).slice(2, 10)}`;

function useBagTexts() {
    const { t } = useI18n();
    const accepts: Record<BagAccept, string> = {
        all: t('Everything'),
        food: t('Food'),
        key: t('Keys'),
        categories: t('Categories'),
    };
    const counts: Record<BagCount, string> = {
        yes: t('Counts towards the total'),
        no: t('Does not count'),
        flat: t('Counts as a flat amount'),
    };
    const defaultName = (bag: Pick<BagDef, 'accepts' | 'categoryIds'>, grimoire: Grimoire | null) => {
        if (bag.accepts === 'categories') {
            const names = bag.categoryIds.map(id => grimoire?.categories.find(c => c.id === id)?.name).filter(Boolean);
            return names.length > 0 ? names.join(', ') : t('Bag');
        }
        return bag.accepts === 'all' ? t('General') : accepts[bag.accepts];
    };
    return { t, accepts, counts, defaultName };
}

const numberOrNull = (value: string) => {
    if (value.trim() === '') return null;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? Math.min(n, MAX_BAG_SIZE) : null;
};

/** Größe, Zählweise und Pauschale eines Beutels. */
function RuleFields({ rule, onChange, unit, testId }: { rule: BagRule; onChange: (rule: BagRule) => void; unit: string; testId: string }) {
    const { t, counts } = useBagTexts();
    return (
        <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
                <Label className="text-xs">{t('Own limit ({{unit}})', { unit })}</Label>
                <Input type="number" min={0} step="any" className="w-24 h-8" placeholder={t('none')} data-testid={`${testId}-size`}
                    value={rule.size ?? ''} onChange={e => onChange({ ...rule, size: numberOrNull(e.target.value) })} />
            </div>
            <div className="space-y-1">
                <Label className="text-xs">{t('Total limit')}</Label>
                <Select value={rule.count} onValueChange={value => onChange({ ...rule, count: value as BagCount })}>
                    <SelectTrigger className="h-8 w-52" data-testid={`${testId}-count`}><SelectValue /></SelectTrigger>
                    <SelectContent>{BAG_COUNTS.map(c => <SelectItem key={c} value={c}>{counts[c]}</SelectItem>)}</SelectContent>
                </Select>
            </div>
            {rule.count === 'flat' && (
                <div className="space-y-1">
                    <Label className="text-xs">{t('Flat amount ({{unit}})', { unit })}</Label>
                    <Input type="number" min={0} step="any" className="w-20 h-8" data-testid={`${testId}-flat`}
                        value={rule.flat} onChange={e => onChange({ ...rule, flat: numberOrNull(e.target.value) ?? 0 })} />
                </div>
            )}
        </div>
    );
}

/** Ein Beutel: Name, was hinein darf, Grenzen. */
function BagRow({ bag, onChange, onRemove, onMove, grimoire, unit, index, count }: {
    bag: BagDef; onChange: (bag: BagDef) => void; onRemove: () => void; onMove?: (delta: number) => void;
    grimoire: Grimoire | null; unit: string; index: number; count: number;
}) {
    const { t, accepts, defaultName } = useBagTexts();
    const testId = `bag-${bag.id}`;
    return (
        <div className="space-y-3 rounded-lg border p-3 bg-muted/30" data-testid={testId}>
            <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1 flex-grow min-w-[10rem]">
                    <Label className="text-xs">{t('Name')}</Label>
                    <Input className="h-8" maxLength={MAX_BAG_NAME} placeholder={defaultName(bag, grimoire)} data-testid={`${testId}-name`}
                        value={bag.name} onChange={e => onChange({ ...bag, name: e.target.value })} />
                </div>
                <div className="space-y-1">
                    <Label className="text-xs">{t('Takes')}</Label>
                    <Select value={bag.accepts} onValueChange={value => onChange({ ...bag, accepts: value as BagAccept, categoryIds: value === 'categories' ? bag.categoryIds : [] })}>
                        <SelectTrigger className="h-8 w-40" data-testid={`${testId}-accepts`}><SelectValue /></SelectTrigger>
                        <SelectContent>{BAG_ACCEPTS.map(a => <SelectItem key={a} value={a}>{accepts[a]}</SelectItem>)}</SelectContent>
                    </Select>
                </div>
                <div className="flex gap-1 ml-auto">
                    {onMove && <>
                        <Button type="button" variant="ghost" size="icon" className="h-8 w-8" disabled={index === 0} onClick={() => onMove(-1)} aria-label={t('Move up')}><ArrowUp className="h-4 w-4" /></Button>
                        <Button type="button" variant="ghost" size="icon" className="h-8 w-8" disabled={index === count - 1} onClick={() => onMove(1)} aria-label={t('Move down')}><ArrowDown className="h-4 w-4" /></Button>
                    </>}
                    <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={onRemove} aria-label={t('Delete')} data-testid={`${testId}-remove`}><Trash2 className="h-4 w-4" /></Button>
                </div>
            </div>
            {bag.accepts === 'categories' && (grimoire ? (
                <div className="flex flex-wrap gap-2">
                    {grimoire.categories.map(category => {
                        const checked = bag.categoryIds.includes(category.id);
                        return (
                            <label key={category.id} className={`flex items-center gap-2 rounded-md border px-2 py-1 text-sm cursor-pointer ${checked ? 'border-primary bg-primary/10' : ''}`}>
                                <Checkbox checked={checked} data-testid={`${testId}-category-${category.id}`}
                                    onCheckedChange={value => onChange({ ...bag, categoryIds: value === true ? [...bag.categoryIds, category.id] : bag.categoryIds.filter(id => id !== category.id) })} />
                                {category.name}
                            </label>
                        );
                    })}
                </div>
            ) : <p className="text-sm text-muted-foreground italic">{t('Link a grimoire to choose categories.')}</p>)}
            <RuleFields rule={bag} onChange={rule => onChange({ ...bag, ...rule })} unit={unit} testId={testId} />
        </div>
    );
}

/** Standard-Beutel aller Spieler (Reiter „Inventar“). */
export function BagSettings({ control, grimoire, weightMode, unit }: { control: Control<any>; grimoire: Grimoire | null; weightMode: boolean; unit: string }) {
    const { t } = useBagTexts();
    const { field } = useController({ control, name: 'bags' });
    const custom = field.value as BagDef[] | null;
    const bags = custom ?? defaultBags(weightMode);
    const set = (next: BagDef[] | null) => field.onChange(next);
    const update = (index: number, bag: BagDef) => set(bags.map((b, i) => (i === index ? bag : b)));
    const move = (index: number, delta: number) => {
        const next = [...bags];
        const [bag] = next.splice(index, 1);
        next.splice(index + delta, 0, bag);
        set(next);
    };
    const slotUnit = weightMode ? unit : t('Slots');

    return (
        <div className="space-y-4 rounded-lg border p-4" data-testid="bag-settings">
            <div className="flex justify-between items-start gap-4">
                <div>
                    <Label className="text-base">{t('Bags')}</Label>
                    <p className="text-xs text-muted-foreground">{t('The main inventory of every player consists of these bags. They share the slots or carrying capacity above; a bag can also have its own limit, count as a flat amount or not at all. Only matching items fit in, free items fit everywhere. Deviations per player: Grimoire & Players.')}</p>
                </div>
                {custom && (
                    <Button type="button" variant="outline" size="sm" onClick={() => set(null)} data-testid="bags-reset">
                        <RotateCcw className="h-4 w-4 mr-2" />{t('Default')}
                    </Button>
                )}
            </div>
            {bags.map((bag, index) => (
                <BagRow key={bag.id} bag={bag} index={index} count={bags.length} grimoire={grimoire} unit={slotUnit}
                    onChange={next => update(index, next)} onMove={delta => move(index, delta)}
                    onRemove={() => set(bags.filter((_, i) => i !== index))} />
            ))}
            {bags.length === 0 && <p className="text-sm text-muted-foreground italic">{t('Without bags the default bags apply.')}</p>}
            <Button type="button" variant="outline" size="sm" disabled={bags.length >= MAX_BAGS} data-testid="bag-add"
                onClick={() => set([...bags, { id: newBagId(), name: '', accepts: 'categories', categoryIds: [], size: null, count: 'yes', flat: 1 }])}>
                <PlusCircle className="h-4 w-4 mr-2" />{t('Add bag')}
            </Button>
        </div>
    );
}

/** Abweichungen eines Spielers (Grimoire & Spieler → Spieler aufklappen): Grenzen der Standard-Beutel, eigene Beutel. */
export function PlayerBagSettings({ control, username, grimoire, unit }: { control: Control<any>; username: string; grimoire: Grimoire | null; unit: string }) {
    const { t, defaultName } = useBagTexts();
    const { field } = useController({ control, name: 'playerBags' });
    const [custom, weightMode] = useWatch({ control, name: ['bags', 'weightMode'] }) as [BagDef[] | null, boolean];
    const base = custom ?? defaultBags(!!weightMode);
    const all = (field.value ?? {}) as Record<string, PlayerBagSettings>;
    const mine = all[username] ?? {};
    const save = (next: PlayerBagSettings) => {
        const { [username]: _old, ...rest } = all;
        const empty = Object.keys(next.rules ?? {}).length === 0 && (next.extra ?? []).length === 0;
        field.onChange(empty ? rest : { ...rest, [username]: next });
    };
    const setRule = (bagId: string, rule: BagRule | null) => {
        const { [bagId]: _old, ...rules } = mine.rules ?? {};
        save({ ...mine, rules: rule ? { ...rules, [bagId]: rule } : rules });
    };
    const extra = mine.extra ?? [];
    const slotUnit = weightMode ? unit : t('Slots');
    const slug = username.replace(/[^a-z0-9_-]/gi, '_');

    return (
        <div className="space-y-3" data-testid={`player-bags-${slug}`}>
            {base.map(bag => {
                const rule = mine.rules?.[bag.id];
                const effective = { size: bag.size, count: bag.count, flat: bag.flat, ...rule } as BagRule;
                return (
                    <div key={bag.id} className={`space-y-2 rounded-md border p-2 ${rule ? 'border-primary' : ''}`}>
                        <div className="flex items-center gap-2 text-sm">
                            <span className="font-medium">{bag.name || defaultName(bag, grimoire)}</span>
                            {rule && <span className="text-xs text-primary">{t('Deviates')}</span>}
                            {rule && (
                                <Button type="button" variant="ghost" size="sm" className="ml-auto h-7" onClick={() => setRule(bag.id, null)}>
                                    <RotateCcw className="h-3 w-3 mr-1" />{t('Default')}
                                </Button>
                            )}
                        </div>
                        <RuleFields rule={effective} unit={slotUnit} testId={`player-bag-${slug}-${bag.id}`} onChange={next => setRule(bag.id, next)} />
                    </div>
                );
            })}
            {extra.map((bag, index) => (
                <BagRow key={bag.id} bag={bag} index={index} count={extra.length} grimoire={grimoire} unit={slotUnit}
                    onChange={next => save({ ...mine, extra: extra.map((b, i) => (i === index ? next : b)) })}
                    onRemove={() => save({ ...mine, extra: extra.filter((_, i) => i !== index) })} />
            ))}
            <Button type="button" variant="outline" size="sm" disabled={base.length + extra.length >= MAX_BAGS} data-testid={`player-bag-add-${slug}`}
                onClick={() => save({ ...mine, extra: [...extra, { id: newBagId(), name: '', accepts: 'categories', categoryIds: [], size: null, count: 'yes', flat: 1 }] })}>
                <PlusCircle className="h-4 w-4 mr-2" />{t('Own bag for this player')}
            </Button>
        </div>
    );
}
