'use client';

import { useMemo, useState } from 'react';
import {
    customFeatureRolls, labelText, MAX_CUSTOM_ROLLS, rollRefOptions, turnRulesOf,
    type CharacterCustomFeature, type CharacterCustomRoll, type CharacterData, type ComputedSheet, type GameTemplate, type RollButton, type RollSource,
} from '@tavern/shared';
import { Dices, Plus, Trash2 } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { SearchSelect } from './search-select';

/**
 * Eigene Merkmale und Aktionen, die der DM direkt am Bogen anlegt (`CharacterData.customFeatures`):
 * stehen in der Merkmalsliste und, mit Aktionsart, unter „Im Kampf“. Würfe als Verweis auf den Bogen oder freie Würfel.
 */

const NONE = '__none__';

/** Eigenes Merkmal anlegen/ersetzen bzw. löschen (für `onChange`). */
export const upsertCustomFeature = (feature: CharacterCustomFeature) => (d: CharacterData): CharacterData => {
    const list = d.customFeatures ?? [];
    const exists = list.some(f => f.id === feature.id);
    return { ...d, customFeatures: exists ? list.map(f => (f.id === feature.id ? feature : f)) : [...list, feature] };
};
export const removeCustomFeature = (id: string) => (d: CharacterData): CharacterData =>
    ({ ...d, customFeatures: (d.customFeatures ?? []).filter(f => f.id !== id) });

const newId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Knöpfe für Würfe (Bonus bzw. Würfel), z. B. „Heimlichkeit +5“. */
export function RollButtons({ rolls, onRoll, testId = 'turn-roll', className }: { rolls: RollButton[]; onRoll?: (source: RollSource) => void; testId?: string; className?: string }) {
    if (!rolls.length) return null;
    return (
        <span className={cn('flex flex-wrap gap-1', className)}>
            {rolls.map((r, i) => (
                <button key={i} type="button" disabled={!onRoll} onClick={() => onRoll?.(r.source)} data-testid={testId} data-label={r.label}
                    aria-label={[r.label, r.text].filter(Boolean).join(' ')}
                    className="inline-flex min-h-7 items-center gap-1 rounded-md border border-[hsl(var(--border))] bg-background px-1.5 text-xs font-semibold hover:bg-muted disabled:cursor-default disabled:hover:bg-background">
                    <Dices className="h-3 w-3" aria-hidden="true" />
                    {r.label && <span className="font-normal">{r.label}</span>}
                    {r.text && <span>{r.text}</span>}
                </button>
            ))}
        </span>
    );
}

/** Würfe eines eigenen Merkmals als Knöpfe. */
export function CustomRolls({ template, sheet, id, onRoll }: { template: GameTemplate; sheet: ComputedSheet; id: string; onRoll?: (source: RollSource) => void }) {
    const { language } = useI18n();
    const rolls = useMemo(() => customFeatureRolls(template, sheet, id, language), [template, sheet, id, language]);
    return <RollButtons rolls={rolls} onRoll={onRoll} testId="custom-roll" />;
}

/** Dialog: eigenes Merkmal anlegen oder bearbeiten (nur DM). */
export function CustomFeatureDialog({ template, sheet, feature, defaultTurn, onSave, onDelete, onOpenChange }: {
    template: GameTemplate;
    sheet: ComputedSheet;
    /** vorhandenes Merkmal (bearbeiten) oder leer (neu) */
    feature?: CharacterCustomFeature | null;
    defaultTurn?: string | null;
    onSave: (feature: CharacterCustomFeature) => void;
    onDelete?: (id: string) => void;
    onOpenChange: (open: boolean) => void;
}) {
    const { t, language } = useI18n();
    const actions = turnRulesOf(template).actions;
    const [label, setLabel] = useState(feature?.label ?? '');
    const [description, setDescription] = useState(feature?.description ?? '');
    const [turn, setTurn] = useState<string>(feature ? (feature.turn ?? NONE) : (defaultTurn ?? NONE));
    const [rolls, setRolls] = useState<CharacterCustomRoll[]>(feature?.rolls ?? []);
    const refOptions = useMemo(() => rollRefOptions(template, sheet, language).map(o => ({ value: o.ref, label: o.group ? `${o.label} (${o.group})` : o.label })), [template, sheet, language]);
    const setRoll = (i: number, patch: Partial<CharacterCustomRoll>) => setRolls(rolls.map((r, j) => (j === i ? { ...r, ...patch } : r)));
    const clean = rolls.map(r => ({ ...(r.label?.trim() ? { label: r.label.trim() } : {}), ...(r.ref ? { ref: r.ref } : { dice: (r.dice ?? '').trim() }) }))
        .filter(r => ('ref' in r && r.ref) || ('dice' in r && r.dice));
    const save = () => {
        if (!label.trim()) return;
        onSave({
            id: feature?.id ?? newId(), label: label.trim(),
            ...(description.trim() ? { description: description.trim() } : {}),
            ...(turn !== NONE ? { turn } : {}),
            ...(clean.length ? { rolls: clean } : {}),
        });
        onOpenChange(false);
    };
    return (
        <Dialog open onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto" data-testid="custom-feature-dialog">
                <DialogHeader>
                    <DialogTitle>{feature ? t('Edit own feature') : t('New own feature')}</DialogTitle>
                    <DialogDescription>{t('Appears under features and, with an action type, under “In combat”. Only the DM can change it.')}</DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-3">
                    <div className="flex flex-col gap-1">
                        <Label htmlFor="custom-feature-label">{t('Name')}</Label>
                        <Input id="custom-feature-label" value={label} maxLength={100} onChange={e => setLabel(e.target.value)} data-testid="custom-feature-label" />
                    </div>
                    <div className="flex flex-col gap-1">
                        <Label htmlFor="custom-feature-turn">{t('Action type')}</Label>
                        <Select value={turn} onValueChange={setTurn}>
                            <SelectTrigger id="custom-feature-turn" data-testid="custom-feature-turn"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value={NONE}>{t('None (not in combat)')}</SelectItem>
                                {actions.map(a => <SelectItem key={a.key} value={a.key} data-testid={`custom-feature-turn-${a.key}`}>{labelText(a.label, language) || a.key}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="flex flex-col gap-1">
                        <Label htmlFor="custom-feature-description">{t('Description')}</Label>
                        <Textarea id="custom-feature-description" rows={4} value={description} onChange={e => setDescription(e.target.value)} data-testid="custom-feature-description" />
                    </div>
                    <div className="flex flex-col gap-2" data-testid="custom-feature-rolls">
                        <Label>{t('Rolls')}</Label>
                        {rolls.map((r, i) => {
                            const kind = r.ref !== undefined ? 'ref' : 'dice';
                            return (
                                <div key={i} className="flex flex-col gap-1.5 rounded-md border border-[hsl(var(--border))] p-2" data-testid="custom-feature-roll">
                                    <div className="flex gap-1.5">
                                        <Input className="h-8 flex-1" placeholder={t('Label (e.g. Hit, Damage)')} value={r.label ?? ''} maxLength={60}
                                            onChange={e => setRoll(i, { label: e.target.value })} data-testid="custom-roll-label" />
                                        <Select value={kind} onValueChange={v => setRolls(rolls.map((x, j) => (j === i ? (v === 'ref' ? { label: x.label, ref: '' } : { label: x.label, dice: '' }) : x)))}>
                                            <SelectTrigger className="h-8 w-40" data-testid="custom-roll-kind"><SelectValue /></SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="ref" data-testid="custom-roll-kind-ref">{t('Roll of the sheet')}</SelectItem>
                                                <SelectItem value="dice" data-testid="custom-roll-kind-dice">{t('Own dice')}</SelectItem>
                                            </SelectContent>
                                        </Select>
                                        <Button type="button" size="sm" variant="ghost" aria-label={t('Remove')} onClick={() => setRolls(rolls.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
                                    </div>
                                    {kind === 'ref'
                                        ? <SearchSelect value={r.ref ?? ''} options={refOptions} onChange={v => setRoll(i, { ref: v })} placeholder={t('Search skill or value…')} testId="custom-roll-ref" ariaLabel={t('Roll of the sheet')} />
                                        : <Input className="h-8" placeholder="1d20+{mod(str)} · 2d6+3" value={r.dice ?? ''} maxLength={200} onChange={e => setRoll(i, { dice: e.target.value })} data-testid="custom-roll-dice" aria-label={t('Own dice')} />}
                                    {kind === 'ref' && r.ref && !refOptions.some(o => o.value === r.ref) && <p className="text-xs text-destructive">{t('Unknown roll.')}</p>}
                                </div>
                            );
                        })}
                        {rolls.length < MAX_CUSTOM_ROLLS && (
                            <Button type="button" size="sm" variant="outline" className="self-start" onClick={() => setRolls([...rolls, { ref: '' }])} data-testid="custom-roll-add">
                                <Plus className="mr-1 h-4 w-4" />{t('Add roll')}
                            </Button>
                        )}
                        <p className="text-xs text-muted-foreground">{t('Own dice may contain formulas in braces, e.g. {mod(str)}.')}</p>
                    </div>
                </div>
                <DialogFooter className="gap-2 sm:justify-between">
                    {feature && onDelete
                        ? <Button type="button" variant="destructive" onClick={() => { onDelete(feature.id); onOpenChange(false); }} data-testid="custom-feature-delete"><Trash2 className="mr-1 h-4 w-4" />{t('Delete')}</Button>
                        : <span />}
                    <Button type="button" onClick={save} disabled={!label.trim()} data-testid="custom-feature-save">{t('Save')}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
