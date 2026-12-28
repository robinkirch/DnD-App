'use client';

import { useMemo, useState } from 'react';
import { RotateCcw, Search, X } from 'lucide-react';
import { Control, useController } from 'react-hook-form';
import { categoryKey, labelText, type EquipSlotRule, type EquipSlotSettings as EquipSlots, type GameTemplate } from '@tavern/shared';
import type { Grimoire } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';

/**
 * Ausrüstungsplätze der Kampagne: welche Kategorien und einzelnen Items auf welchen Platz dürfen.
 * Ohne Eintrag gilt der Standard der Spielvorlage (`slots[].categories`, Kategorie-Namen); ein Eintrag ersetzt ihn
 * für diesen Platz (Kategorie-IDs + Rezept-IDs). Formularfeld `equipSlots` (Platz → Regel).
 */
export function EquipSlotSettings({ control, grimoire, template }: { control: Control<any>; grimoire: Grimoire | null; template: GameTemplate | null | undefined }) {
    const { t, language } = useI18n();
    const { field } = useController({ control, name: 'equipSlots' });
    const value: EquipSlots = field.value ?? {};
    const slots = template?.slots ?? [];
    const [openSlot, setOpenSlot] = useState<string | null>(null);
    if (!slots.length) return null;

    const categories = grimoire?.categories ?? [];
    const set = (key: string, rule: EquipSlotRule | null) => {
        const next = { ...value };
        if (rule) next[key] = rule; else delete next[key];
        field.onChange(next);
    };
    /** Kategorien des Grimoires, die zum Standard der Vorlage passen (Vorbelegung für „Eigene Auswahl“). */
    const defaultIds = (names: string[] = []) => {
        const wanted = new Set(names.map(categoryKey));
        return categories.filter(c => wanted.has(categoryKey(c.name))).map(c => c.id);
    };

    return (
        <div className="space-y-4 rounded-lg border p-4" data-testid="equip-slot-settings">
            <div>
                <Label className="text-base">{t('Equipment slots')}</Label>
                <p className="text-xs text-muted-foreground">{t('Which categories or items may be equipped on each slot. Without your own selection the default of the game template applies.')}</p>
            </div>
            {!grimoire && <p className="text-sm text-muted-foreground italic">{t('Link a grimoire to choose categories.')}</p>}
            <div className="flex flex-col gap-2">
                {slots.map(slot => {
                    const own = value[slot.key];
                    const label = labelText(slot.label, language) || slot.key;
                    const templateNames = slot.categories ?? [];
                    const missing = templateNames.filter(name => !categories.some(c => categoryKey(c.name) === categoryKey(name)));
                    return (
                        <div key={slot.key} className="rounded-md border p-3" data-testid={`equip-slot-setting-${slot.key}`} data-own={!!own}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="font-medium">{label}</p>
                                <div className="flex gap-2">
                                    {own ? (
                                        <Button type="button" size="sm" variant="outline" onClick={() => set(slot.key, null)} data-testid={`equip-slot-reset-${slot.key}`}>
                                            <RotateCcw className="mr-1 h-3.5 w-3.5" />{t('Template default')}
                                        </Button>
                                    ) : (
                                        <Button type="button" size="sm" variant="outline" disabled={!grimoire}
                                            onClick={() => { set(slot.key, { categories: defaultIds(templateNames), items: [] }); setOpenSlot(slot.key); }}
                                            data-testid={`equip-slot-custom-${slot.key}`}>{t('Own selection')}</Button>
                                    )}
                                </div>
                            </div>
                            {!own ? (
                                <p className="mt-1 text-sm text-muted-foreground" data-testid={`equip-slot-default-${slot.key}`}>
                                    {templateNames.length
                                        ? <>{t('Template default')}: {templateNames.join(', ')}{missing.length > 0 && grimoire && <span className="italic"> · {t('not in this grimoire: {{names}}', { names: missing.join(', ') })}</span>}</>
                                        : t('The template allows no category here.')}
                                </p>
                            ) : (
                                <OwnRule rule={own} grimoire={grimoire} expanded={openSlot === slot.key} onToggle={() => setOpenSlot(openSlot === slot.key ? null : slot.key)}
                                    onChange={rule => set(slot.key, rule)} testId={`equip-slot-${slot.key}`} />
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

function OwnRule({ rule, grimoire, expanded, onToggle, onChange, testId }: {
    rule: EquipSlotRule; grimoire: Grimoire | null; expanded: boolean; onToggle: () => void; onChange: (rule: EquipSlotRule) => void; testId: string;
}) {
    const { t } = useI18n();
    const [search, setSearch] = useState('');
    const categories = grimoire?.categories ?? [];
    const recipes = grimoire?.recipes ?? [];
    const names = new Map(recipes.map(r => [r.id, r.name]));
    const found = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return [];
        return recipes.filter(r => !rule.items.includes(r.id) && (r.name.toLowerCase().includes(q) || (r.aliases ?? '').toLowerCase().includes(q))).slice(0, 20);
    }, [search, recipes, rule.items]);
    const summary = [
        ...rule.categories.map(id => categories.find(c => c.id === id)?.name).filter(Boolean),
        ...(rule.items.length ? [t('{{count}} items', { count: String(rule.items.length) })] : []),
    ].join(', ');

    return (
        <div className="mt-2 space-y-2">
            <button type="button" className="text-left text-sm hover:underline" onClick={onToggle} data-testid={`${testId}-toggle`} aria-expanded={expanded}>
                {summary || <span className="italic text-muted-foreground">{t('Nothing allowed')}</span>}
            </button>
            {expanded && (
                <>
                    <div className="flex flex-wrap gap-2">
                        {categories.map(category => {
                            const checked = rule.categories.includes(category.id);
                            return (
                                <label key={category.id} className={`flex items-center gap-2 rounded-md border px-2 py-1 text-sm cursor-pointer ${checked ? 'border-primary bg-primary/10' : ''}`}>
                                    <Checkbox checked={checked} data-testid={`${testId}-category-${category.id}`}
                                        onCheckedChange={on => onChange({ ...rule, categories: on === true ? [...rule.categories, category.id] : rule.categories.filter(id => id !== category.id) })} />
                                    {category.name}
                                </label>
                            );
                        })}
                    </div>
                    <div className="space-y-1">
                        <Label className="text-xs">{t('Single items')}</Label>
                        {rule.items.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                                {rule.items.map(id => (
                                    <span key={id} className="flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs" data-testid={`${testId}-item`}>
                                        {names.get(id) ?? id}
                                        <button type="button" aria-label={t('Remove')} onClick={() => onChange({ ...rule, items: rule.items.filter(x => x !== id) })}><X className="h-3 w-3" /></button>
                                    </span>
                                ))}
                            </div>
                        )}
                        <div className="relative">
                            <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                            <Input className="h-9 pl-8" placeholder={t('Search item…')} value={search} onChange={e => setSearch(e.target.value)} data-testid={`${testId}-search`} />
                        </div>
                        {found.length > 0 && (
                            <div className="max-h-48 overflow-y-auto rounded-md border">
                                {found.map(r => (
                                    <button key={r.id} type="button" className="block w-full px-2 py-1 text-left text-sm hover:bg-muted" data-testid={`${testId}-add-item`}
                                        onClick={() => { onChange({ ...rule, items: [...rule.items, r.id] }); setSearch(''); }}>{r.name}</button>
                                ))}
                            </div>
                        )}
                    </div>
                </>
            )}
        </div>
    );
}
