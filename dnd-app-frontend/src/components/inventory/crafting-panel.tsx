'use client';

import { useMemo, useRef, useState } from 'react';
import { Hammer, Minus, Plus, Search, FlaskConical, ArrowRight, Users } from 'lucide-react';
import type { Grimoire, InventoryItem, Recipe } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { handleImageError } from '@/lib/image-expiry';
import { thumbnailUrl } from '@/lib/image-url';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { RadioGroup, RadioGroupItem } from '../ui/radio-group';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { craftableRecipes, craftInfo, groupNeeds, type CraftState, type GroupNeed, type OtherInventory } from './inventory-utils';

type Filter = 'craftable' | 'near' | 'all';
const ORDER: Record<CraftState, number> = { ok: 0, near: 1, no: 2 };

interface Props {
    grimoire: Grimoire;
    inventory: InventoryItem[];
    /** Gruppeninventare: fehlende Zutaten dürfen von dort kommen (eigenes Inventar immer zuerst). */
    groupInventories?: OtherInventory[];
    /** Liefert true bei Erfolg (Toast und Neuladen übernimmt der Aufrufer). `sources`: Zutat-ID → Gruppeninventar. */
    onCraft: (recipeId: string, quantity: number, name: string, sources?: Record<string, string>) => Promise<boolean> | void;
}

/**
 * Werkbank: links die Rezepte (nach Herstellbarkeit sortiert, Filter, Suche auch nach Zutaten),
 * rechts das gewählte Rezept mit Zutaten als Slots, Menge und „Herstellen“.
 * Fehlt eine Zutat, die selbst herstellbar ist, führt „Erst herstellen“ dorthin.
 * Fehlt eine Zutat im eigenen Inventar, liegt aber in einem Gruppeninventar, ist das Rezept trotzdem herstellbar:
 * Liste und Slots zeigen das vorher an, beim Herstellen wird pro Zutat das Gruppeninventar gewählt.
 */
export function CraftingPanel({ grimoire, inventory, groupInventories = [], onCraft }: Props) {
    const { t } = useI18n();
    const [filter, setFilter] = useState<Filter>('craftable');
    const [search, setSearch] = useState('');
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [quantity, setQuantity] = useState(1);
    const [busy, setBusy] = useState(false);
    /** Offene Auswahl der Gruppeninventare (Dialog) mit der gewählten Quelle je Zutat. */
    const [sourcePick, setSourcePick] = useState<{ needs: GroupNeed[]; choice: Record<string, string> } | null>(null);
    const benchRef = useRef<HTMLDivElement>(null);
    const resultRef = useRef<HTMLDivElement>(null);

    const allRecipes = grimoire.recipes ?? [];
    const byId = useMemo(() => new Map(allRecipes.map(r => [r.id, r])), [allRecipes]);
    const rarityOf = (r: Recipe | undefined) => grimoire.rarities?.find(x => x.id === r?.rarityId);

    const entries = useMemo(() => craftableRecipes(allRecipes)
        .map(recipe => ({ recipe, info: craftInfo(recipe, inventory, groupInventories) }))
        .sort((a, b) => ORDER[a.info.state] - ORDER[b.info.state] || a.recipe.name.localeCompare(b.recipe.name)),
    [allRecipes, inventory, groupInventories]);

    const term = search.trim().toLowerCase();
    const matching = entries.filter(({ recipe }) => !term || recipe.name.toLowerCase().includes(term)
        || recipe.components.some(c => (byId.get(c.recipeId)?.name ?? '').toLowerCase().includes(term)));
    const counts = {
        craftable: matching.filter(e => e.info.state === 'ok').length,
        near: matching.filter(e => e.info.state === 'near').length,
        all: matching.length,
    };
    const shown = matching.filter(e => filter === 'all' || (filter === 'craftable' ? e.info.state === 'ok' : e.info.state === 'near'));

    // Auswahl: gewähltes Rezept, sonst das erste sichtbare
    const selected = entries.find(e => e.recipe.id === selectedId) ?? shown[0] ?? entries[0];
    const max = selected?.info.max ?? 0;
    const amount = Math.max(1, Math.min(quantity, Math.max(1, max)));

    const select = (id: string, showAll = false) => {
        setSelectedId(id);
        setQuantity(1);
        if (showAll) setFilter('all');
        benchRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };

    // Zutaten, die bei der gewählten Menge aus Gruppeninventaren kommen
    const needs = selected ? groupNeeds(selected.info.parts, amount) : [];

    const runCraft = async (sources?: Record<string, string>) => {
        if (!selected) return;
        setBusy(true);
        const ok = await onCraft(selected.recipe.id, amount, selected.recipe.name, sources);
        setBusy(false);
        if (ok !== false) {
            sparkle(resultRef.current, benchRef.current);
            setQuantity(1);
        }
    };

    const craft = async () => {
        if (!selected || max < 1 || busy) return;
        if (needs.length === 0) return runCraft();
        // Fehlendes aus Gruppeninventaren: Quelle je Zutat wählen lassen (vorausgewählt: erstes passendes Inventar)
        setSourcePick({
            needs,
            choice: Object.fromEntries(needs.map(n => [n.part.recipeId, n.options[0]?.name ?? ''])),
        });
    };

    const confirmSources = async () => {
        if (!sourcePick) return;
        const sources = sourcePick.choice;
        setSourcePick(null);
        await runCraft(sources);
    };

    if (entries.length === 0) {
        return (
            <div className="p-12 text-center text-slate-500 border-2 border-dashed border-slate-800 rounded-xl">
                <Hammer className="mx-auto mb-4 opacity-20" size={48} />
                <p>{t('You do not know any recipes with ingredients yet.')}</p>
            </div>
        );
    }

    // Fehlende Zutat, die sich aus dem Inventar herstellen lässt
    const subRecipe = selected?.info.missing
        .map(p => entries.find(e => e.recipe.id === p.recipeId))
        .find(e => e && e.info.max > 0);

    return (
        <div className="grid gap-5 md:grid-cols-[minmax(260px,330px)_1fr] items-start" data-testid="crafting-bench">
            {/* Rezepte */}
            <aside className="rounded-lg border border-slate-700 bg-slate-900/60 p-3 space-y-3 md:sticky md:top-20">
                <div className="relative">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-500" />
                    <Input
                        value={search} onChange={e => setSearch(e.target.value)} className="pl-8"
                        placeholder={t('Search recipe or ingredient...')} aria-label={t('Search recipe or ingredient...')}
                    />
                </div>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('Filter')}>
                    {([['craftable', t('Craftable')], ['near', t('Almost')], ['all', t('All')]] as [Filter, string][]).map(([key, label]) => (
                        <button
                            key={key} type="button" onClick={() => setFilter(key)} aria-pressed={filter === key}
                            className={cn('rounded-full border px-3 py-0.5 text-sm transition-colors',
                                filter === key ? 'border-amber-500 bg-amber-500/10 text-amber-400' : 'border-slate-700 text-slate-400 hover:text-slate-200')}
                        >
                            {label} <span className="tabular-nums opacity-70">{counts[key]}</span>
                        </button>
                    ))}
                </div>
                <div className="grid gap-1 max-h-[420px] overflow-y-auto pr-1">
                    {shown.length === 0 && (
                        <p className="px-2 py-3 text-sm text-slate-500">{t('No recipes in this filter. “All” shows every recipe you know.')}</p>
                    )}
                    {shown.map(({ recipe, info }) => {
                        const rarity = rarityOf(recipe);
                        const active = selected?.recipe.id === recipe.id;
                        return (
                            <button
                                key={recipe.id} type="button" onClick={() => select(recipe.id)} aria-current={active}
                                data-testid="craft-recipe" data-recipe-id={recipe.id} data-state={info.state}
                                className={cn('grid grid-cols-[36px_1fr_auto] items-center gap-2.5 rounded-md border px-2 py-1.5 text-left transition-colors',
                                    active ? 'border-amber-500 bg-slate-800' : 'border-transparent hover:bg-slate-800/70')}
                            >
                                <ItemThumb recipe={recipe} color={rarity?.color} size="sm" dim={info.state === 'no'} />
                                <span className="min-w-0">
                                    <span className="block truncate font-bold leading-tight text-slate-100">{recipe.name}</span>
                                    <span className="block truncate text-xs text-slate-500">
                                        {recipe.components.map(c => byId.get(c.recipeId)?.name ?? t('Unknown Ingredient')).join(' · ')}
                                    </span>
                                </span>
                                {info.state === 'ok' && (
                                    <span
                                        className={cn('inline-flex items-center gap-1 rounded-full px-2 text-xs font-bold tabular-nums',
                                            info.ownMax < 1 ? 'bg-amber-500/15 text-amber-400' : 'bg-emerald-500/15 text-emerald-400')}
                                        title={info.ownMax < 1 ? t('Uses ingredients from a group inventory') : undefined}
                                        data-testid="craft-uses-group" data-uses-group={info.ownMax < 1}
                                    >
                                        {info.ownMax < 1 && <Users className="h-3 w-3" aria-label={t('Uses ingredients from a group inventory')} />}
                                        {info.max}×
                                    </span>
                                )}
                                {info.state === 'near' && <span className="rounded-full bg-amber-500/15 px-2 text-xs font-bold text-amber-400">{t('1 missing')}</span>}
                                {info.state === 'no' && <span className="text-xs text-slate-500">{t('{{count}} missing', { count: info.missing.length })}</span>}
                            </button>
                        );
                    })}
                </div>
            </aside>

            {/* Werkbank */}
            {selected && (
                <div ref={benchRef} className="relative overflow-hidden rounded-lg border border-slate-700 bg-slate-900/60 p-5 md:p-7 space-y-6" aria-live="polite">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                        <div ref={resultRef}>
                            <ItemThumb recipe={selected.recipe} color={rarityOf(selected.recipe)?.color} size="lg" />
                        </div>
                        <div className="min-w-0">
                            {rarityOf(selected.recipe) && (
                                <div className="text-xs font-bold uppercase tracking-widest" style={{ color: rarityOf(selected.recipe)?.color }}>{rarityOf(selected.recipe)?.name}</div>
                            )}
                            <h3 className="font-headline text-2xl md:text-3xl text-slate-100">{selected.recipe.name}</h3>
                            {selected.recipe.description && <p className="mt-1 max-w-prose text-sm text-slate-400 line-clamp-3">{selected.recipe.description}</p>}
                        </div>
                    </div>

                    <div className="space-y-3">
                        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{t('Required Materials')}</p>
                        <div className="flex flex-wrap gap-3">
                            {selected.info.parts.map(part => {
                                const ingredient = byId.get(part.recipeId);
                                const need = part.need === null ? '?' : part.need * amount;
                                const ok = part.need === null ? part.ok : part.have >= part.need * amount;
                                // Fehlender Rest kommt aus einem Gruppeninventar
                                const groupNeed = needs.find(n => n.part.recipeId === part.recipeId);
                                const fromGroup = !ok && !!groupNeed && groupNeed.options.length > 0;
                                const craftable = !ok && !fromGroup && entries.some(e => e.recipe.id === part.recipeId);
                                const Tag = craftable ? 'button' : 'div';
                                const groupNames = groupNeed?.options.map(o => o.name) ?? [];
                                return (
                                    <Tag
                                        key={part.recipeId} type={craftable ? 'button' : undefined}
                                        onClick={craftable ? () => select(part.recipeId, true) : undefined}
                                        data-testid="craft-part" data-ok={ok} data-from-group={fromGroup}
                                        title={fromGroup
                                            ? `${ingredient?.name ?? t('Unknown Ingredient')}: ${part.have} / ${need} – ${t('rest from {{inventory}}', { inventory: groupNames.join(', ') })}`
                                            : `${ingredient?.name ?? t('Unknown Ingredient')}: ${part.have} / ${need}`}
                                        className={cn('grid w-[104px] justify-items-center gap-1.5 text-center', craftable && 'cursor-pointer group')}
                                    >
                                        <span className={cn('relative grid h-[84px] w-[84px] place-items-center rounded-lg border-2 bg-slate-800',
                                            ok ? 'border-emerald-500' : fromGroup ? 'border-amber-500 bg-amber-500/10' : 'border-red-500 bg-red-500/10',
                                            craftable && 'group-hover:ring-4 group-hover:ring-amber-500/20')}>
                                            <ItemImage recipe={ingredient} className={cn('h-12 w-12', !ok && !fromGroup && 'opacity-50')} />
                                            {fromGroup && <Users className="absolute right-1 top-1 h-4 w-4 text-amber-400" aria-hidden />}
                                            <span className={cn('absolute -bottom-2.5 rounded-full border bg-slate-950 px-2 text-xs font-bold tabular-nums',
                                                ok ? 'border-emerald-500 text-emerald-400' : fromGroup ? 'border-amber-500 text-amber-400' : 'border-red-500 text-red-400')}>
                                                {part.have}/{need}
                                            </span>
                                        </span>
                                        <span className="mt-2 text-[13px] leading-tight text-slate-200">{ingredient?.name ?? t('Unknown Ingredient')}</span>
                                        {fromGroup && groupNeed && (
                                            <span className="text-[11px] leading-tight text-amber-400">
                                                {groupNames.length === 1
                                                    ? t('+{{count}} from {{inventory}}', { count: groupNeed.missing, inventory: groupNames[0] })
                                                    : t('+{{count}} from a group inventory', { count: groupNeed.missing })}
                                            </span>
                                        )}
                                        {craftable && <span className="text-[11px] text-amber-400">{t('craftable')} →</span>}
                                    </Tag>
                                );
                            })}
                        </div>
                    </div>

                    {subRecipe && (
                        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-500 bg-amber-500/10 px-4 py-2.5 text-sm">
                            <Hammer className="h-4 w-4 text-amber-400" />
                            <span><b>{subRecipe.recipe.name}</b> {t('is missing but can be crafted from your inventory.')}</span>
                            <Button variant="outline" size="sm" className="ml-auto" onClick={() => select(subRecipe.recipe.id, true)}>
                                {t('Craft first')} <ArrowRight className="ml-1 h-4 w-4" />
                            </Button>
                        </div>
                    )}

                    {max > 0 && needs.length > 0 && (
                        <div className="flex flex-wrap items-start gap-3 rounded-lg border border-amber-500/60 bg-amber-500/10 px-4 py-2.5 text-sm" data-testid="craft-group-hint">
                            <Users className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                            <span>
                                {t('{{count}} ingredient(s) will be taken from group inventories:', { count: needs.length })}{' '}
                                <b>{needs.map(n => `${byId.get(n.part.recipeId)?.name ?? t('Unknown Ingredient')} (${n.missing}×)`).join(', ')}</b>.{' '}
                                {t('You choose the inventory when crafting.')}
                            </span>
                        </div>
                    )}

                    <div className="flex flex-wrap items-center gap-4 border-t border-slate-700 pt-5">
                        <div className="inline-flex items-center overflow-hidden rounded-md border border-slate-700" role="group" aria-label={t('Quantity')}>
                            <button type="button" className="grid h-9 w-9 place-items-center bg-slate-800 disabled:opacity-30" onClick={() => setQuantity(amount - 1)} disabled={amount <= 1} aria-label={t('Less')}>
                                <Minus className="h-4 w-4" />
                            </button>
                            <output className="min-w-[44px] text-center font-bold tabular-nums" data-testid="craft-quantity">{amount}</output>
                            <button type="button" className="grid h-9 w-9 place-items-center bg-slate-800 disabled:opacity-30" onClick={() => setQuantity(amount + 1)} disabled={amount >= max} aria-label={t('More')}>
                                <Plus className="h-4 w-4" />
                            </button>
                        </div>
                        <span className="text-sm text-slate-500">
                            {max > 0
                                ? (max > selected.info.ownMax
                                    ? t('at most {{count}}× including group inventories', { count: max })
                                    : t('at most {{count}}× with your inventory', { count: max }))
                                : t('{{count}} missing', { count: selected.info.missing.length })}
                        </span>
                        <Button
                            onClick={craft} disabled={max < 1 || busy}
                            className="w-full sm:w-auto sm:ml-auto bg-amber-600 hover:bg-amber-500 text-white font-bold shadow-lg shadow-amber-900/30"
                        >
                            <Hammer className="mr-2 h-4 w-4" />
                            {max < 1 ? t('Missing Materials') : t('Craft {{count}}×', { count: amount })}
                        </Button>
                    </div>
                </div>
            )}

            {/* Auswahl: aus welchem Gruppeninventar fehlende Zutaten kommen */}
            <Dialog open={!!sourcePick} onOpenChange={open => { if (!open) setSourcePick(null); }}>
                <DialogContent className="sm:max-w-md" data-testid="craft-source-dialog">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2"><Users className="h-5 w-5 text-amber-400" />{t('Take ingredients from group inventory')}</DialogTitle>
                        <DialogDescription>
                            {t('Your own inventory is used first. Choose where the missing rest should come from.')}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-5 py-2">
                        {sourcePick?.needs.map(need => {
                            const name = byId.get(need.part.recipeId)?.name ?? t('Unknown Ingredient');
                            const labelId = `craft-source-${need.part.recipeId}`;
                            return (
                                <fieldset key={need.part.recipeId} className="space-y-2">
                                    <legend id={labelId} className="text-sm font-semibold text-slate-200">
                                        {name}: {t('{{count}} from a group inventory', { count: need.missing })}
                                        {need.part.have > 0 && <span className="font-normal text-slate-500"> · {t('{{count}} from your inventory', { count: need.part.have })}</span>}
                                    </legend>
                                    <RadioGroup
                                        aria-labelledby={labelId}
                                        value={sourcePick.choice[need.part.recipeId]}
                                        onValueChange={value => setSourcePick(prev => prev && { ...prev, choice: { ...prev.choice, [need.part.recipeId]: value } })}
                                    >
                                        {need.options.map(option => {
                                            const id = `${labelId}-${option.name}`;
                                            return (
                                                <div key={option.name} className="flex items-center gap-2">
                                                    <RadioGroupItem value={option.name} id={id} />
                                                    <Label htmlFor={id} className="font-normal">
                                                        {option.name} <span className="text-slate-500">({t('{{count}} available', { count: option.have })})</span>
                                                    </Label>
                                                </div>
                                            );
                                        })}
                                    </RadioGroup>
                                </fieldset>
                            );
                        })}
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setSourcePick(null)}>{t('Cancel')}</Button>
                        <Button
                            onClick={confirmSources}
                            disabled={!sourcePick || sourcePick.needs.some(n => !sourcePick.choice[n.part.recipeId])}
                            className="bg-amber-600 hover:bg-amber-500 text-white font-bold"
                        >
                            <Hammer className="mr-2 h-4 w-4" />{t('Craft {{count}}×', { count: amount })}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}

function ItemImage({ recipe, className }: { recipe: Recipe | undefined; className?: string }) {
    return recipe?.image
        ? <img onError={handleImageError} src={thumbnailUrl(recipe.image)} alt="" className={cn('object-contain', className)} />
        : <FlaskConical className={cn('text-amber-500/50', className)} strokeWidth={1.5} />;
}

function ItemThumb({ recipe, color, size, dim }: { recipe: Recipe; color?: string | null; size: 'sm' | 'lg'; dim?: boolean }) {
    const border = color || 'rgb(51 65 85)';
    return size === 'sm' ? (
        <span className={cn('grid h-9 w-9 place-items-center rounded-md border-2 bg-slate-800', dim && 'opacity-50')} style={{ borderColor: border }}>
            <ItemImage recipe={recipe} className="h-6 w-6" />
        </span>
    ) : (
        <span className="grid h-[104px] w-[104px] place-items-center rounded-xl border-[3px] bg-slate-800" style={{ borderColor: border, boxShadow: `0 0 0 4px rgb(0 0 0 / .25), 0 0 26px -6px ${border}` }}>
            <ItemImage recipe={recipe} className="h-16 w-16" />
        </span>
    );
}

/** Kurzer Funken-Effekt am Ergebnis (respektiert „weniger Bewegung“). */
function sparkle(target: HTMLElement | null, container: HTMLElement | null) {
    if (!target || !container || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = target.getBoundingClientRect();
    const c = container.getBoundingClientRect();
    for (let i = 0; i < 14; i++) {
        const spark = document.createElement('span');
        spark.className = 'pointer-events-none absolute h-2 w-2 rounded-full bg-amber-400';
        spark.style.left = `${t.left - c.left + t.width / 2}px`;
        spark.style.top = `${t.top - c.top + t.height / 2}px`;
        container.appendChild(spark);
        const angle = Math.random() * Math.PI * 2;
        const dist = 40 + Math.random() * 50;
        spark.animate(
            [{ transform: 'translate(0,0) scale(1)', opacity: 1 }, { transform: `translate(${Math.cos(angle) * dist}px, ${Math.sin(angle) * dist}px) scale(.2)`, opacity: 0 }],
            { duration: 650, easing: 'cubic-bezier(.2,.7,.3,1)' },
        ).onfinish = () => spark.remove();
    }
    target.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: 400 });
}
