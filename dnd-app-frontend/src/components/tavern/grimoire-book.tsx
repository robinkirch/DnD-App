'use client';

import { useMemo, useState } from 'react';
import Image from 'next/image';
import { Backpack, Package, PackagePlus, Pencil, Plus, Search, Settings, Trash2, Utensils } from 'lucide-react';
import { GRIMOIRE_COLORS, grimoireLook } from '@tavern/shared';
import type { Grimoire, Recipe } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { recipeMatcher, useRecipeEditor } from '@/hooks/use-recipe-editor';
import { handleImageError } from '@/lib/image-expiry';
import { thumbnailUrl } from '@/lib/image-url';
import { useGrimoire } from '@/lib/queries';
import { CardSelection } from '@/components/recipe-card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

/** So viele Rezepte zeigt das Buch auf einmal, weitere per Knopf. */
const PAGE_SIZE = 60;

/**
 * Das aufgeschlagene Grimoire: links Beschreibung, Werkzeuge und Kategorien als Inhaltsverzeichnis,
 * rechts Suche und Rezepte als kleine Karten (Klick öffnet die Einzelansicht).
 */
export function GrimoireBook({ grimoire, usedIn, onImport, onManage, onDelete }: {
    grimoire: Grimoire;
    /** Namen der Kampagnen mit diesem Grimoire. */
    usedIn: string[];
    onImport: () => void;
    onManage: () => void;
    onDelete: () => void;
}) {
    const { t } = useI18n();
    const query = useGrimoire(grimoire.id);
    const full = query.data ?? null;
    const editor = useRecipeEditor(full);
    const [search, setSearch] = useState('');
    const [chosen, setCategory] = useState('all');
    const [limit, setLimit] = useState(PAGE_SIZE);
    const [openId, setOpenId] = useState<string | null>(null);

    const categories = useMemo(() => {
        const counts = new Map<string, number>();
        for (const recipe of full?.recipes ?? []) for (const id of recipe.categoryIds) counts.set(id, (counts.get(id) ?? 0) + 1);
        return (full?.categories ?? []).map(c => ({ id: c.id, name: c.name, count: counts.get(c.id) ?? 0 }));
    }, [full]);
    // Die gewählte Kategorie kann in der Verwaltung gelöscht worden sein
    const category = categories.some(c => c.id === chosen) ? chosen : 'all';
    const recipes = useMemo(() => {
        if (!full) return [];
        const matches = recipeMatcher(full, search);
        return full.recipes.filter(r => (category === 'all' || r.categoryIds.includes(category)) && matches(r));
    }, [full, search, category]);
    const opened = full?.recipes.find(r => r.id === openId);
    const toc = [{ id: 'all', name: t('All'), count: full?.recipes.length ?? 0 }, ...categories];

    return (
        <section className="tv-open" style={{ background: GRIMOIRE_COLORS[grimoireLook(grimoire).color] }} aria-label={grimoire.name} data-testid="grimoire-book" data-grimoire-id={grimoire.id}>
            {editor.dialogs}
            <div className="tv-page tv-page-l">
                <h2 className="font-headline">{grimoire.name}</h2>
                {grimoire.description && <p className="whitespace-pre-line">{grimoire.description}</p>}
                <p className="text-muted-foreground">{usedIn.length > 0 ? t('Used in: {{campaigns}}', { campaigns: usedIn.join(', ') }) : t('Not used in any campaign yet.')}</p>
                <div className="tv-tools">
                    <button type="button" className="tv-ghost" onClick={onImport} data-testid="import-items-button"><PackagePlus className="h-5 w-5" aria-hidden="true" />{t('Import items')}</button>
                    <button type="button" className="tv-ghost" onClick={onManage} data-testid="manage-grimoire"><Settings className="h-5 w-5" aria-hidden="true" />{t('Manage')}</button>
                    <button type="button" className="tv-ghost" onClick={onDelete} aria-label={t('Remove Data Source')} title={t('Remove Data Source')}><Trash2 className="h-5 w-5" aria-hidden="true" /></button>
                </div>
                <div className="tv-toc-box">
                    <h3 className="mb-2 font-headline text-lg font-bold">{t('Categories')}</h3>
                    <div className="tv-toc" role="group" aria-label={t('Categories')}>
                        {toc.map(c => (
                            <button key={c.id} type="button" aria-pressed={c.id === category} onClick={() => { setCategory(c.id); setLimit(PAGE_SIZE); }}><span>{c.name}</span><i /><span>{c.count}</span></button>
                        ))}
                    </div>
                </div>
            </div>
            <div className="tv-page tv-page-r">
                <div className="tv-find">
                    <div className="relative min-w-[200px] flex-1">
                        <Search className="absolute left-3 top-3 h-5 w-5 text-muted-foreground" aria-hidden="true" />
                        <Input className="h-11 border-2 bg-card pl-10 text-base" placeholder={t('Search recipes or ingredients...')} aria-label={t('Search recipes or ingredients...')} value={search} onChange={e => { setSearch(e.target.value); setLimit(PAGE_SIZE); }} />
                    </div>
                    {/* Schmale Bildschirme: Auswahl statt Inhaltsverzeichnis */}
                    <div className="w-full min-[901px]:hidden">
                        <Select value={category} onValueChange={value => { setCategory(value); setLimit(PAGE_SIZE); }}>
                            <SelectTrigger className="h-11 border-2 bg-card text-base" aria-label={t('Category')}><SelectValue /></SelectTrigger>
                            <SelectContent>{toc.map(c => <SelectItem key={c.id} value={c.id}>{c.name} ({c.count})</SelectItem>)}</SelectContent>
                        </Select>
                    </div>
                    <Button className="h-11 text-base font-bold max-[900px]:w-full" onClick={editor.add} disabled={!full}><Plus aria-hidden="true" />{t('Create New Recipe')}</Button>
                </div>

                {query.isPending ? (
                    <div className="tv-items">{[0, 1, 2, 3, 4, 5].map(i => <Skeleton key={i} className="h-[88px]" />)}</div>
                ) : !full ? (
                    <p className="py-10 text-center text-muted-foreground" role="alert">{t('This collection of recipes could not be loaded.')}</p>
                ) : recipes.length > 0 ? (
                    <div className="tv-items">
                        {recipes.slice(0, limit).map(recipe => (
                            <RecipeEntry key={recipe.id} recipe={recipe} grimoire={full} onOpen={() => setOpenId(recipe.id)} onEdit={() => editor.edit(recipe.id)} onDelete={() => editor.remove(recipe.id)} />
                        ))}
                        {recipes.length > limit && <button type="button" className="tv-ghost col-span-full" onClick={() => setLimit(limit + PAGE_SIZE)}>{t('Show more ({{count}} left)', { count: recipes.length - limit })}</button>}
                    </div>
                ) : (
                    <p className="py-10 text-center text-muted-foreground">
                        {search ? t('No recipes match "{{searchTerm}}".', { searchTerm: search }) : full.recipes.length === 0 ? t('This grimoire is empty.') : t('No Recipes Found')}
                    </p>
                )}
            </div>

            <Dialog open={!!opened} onOpenChange={open => { if (!open) setOpenId(null); }}>
                <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto border-none bg-transparent p-0 shadow-none" aria-describedby={undefined}>
                    <DialogTitle className="sr-only">{opened?.name}</DialogTitle>
                    {opened && <CardSelection recipe={opened} grimoire={full} canEdit={false} permissionLevel="full" canOpenMore={false} onEdit={() => {}} onDelete={() => {}} />}
                    {opened && (
                        <div className="grid grid-cols-2 gap-2">
                            <Button onClick={() => { setOpenId(null); editor.edit(opened.id); }}><Pencil aria-hidden="true" />{t('Edit')}</Button>
                            <Button variant="destructive" onClick={() => { setOpenId(null); editor.remove(opened.id); }}><Trash2 aria-hidden="true" />{t('Delete')}</Button>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </section>
    );
}

function RecipeEntry({ recipe, grimoire, onOpen, onEdit, onDelete }: { recipe: Recipe; grimoire: Grimoire; onOpen: () => void; onEdit: () => void; onDelete: () => void }) {
    const { t } = useI18n();
    const rarity = grimoire.rarities.find(r => r.id === recipe.rarityId);
    const Icon = recipe.isFood ? Utensils : recipe.isBackpack ? Backpack : Package;
    return (
        <div className="tv-item" id={recipe.id}>
            <button type="button" className="tv-item-main" onClick={onOpen}>
                <span className="tv-pic">
                    {recipe.image ? <Image src={thumbnailUrl(recipe.image)} alt="" fill sizes="66px" className="object-cover" onError={handleImageError} /> : <Icon className="h-7 w-7" aria-hidden="true" />}
                </span>
                <span className="min-w-0 text-sm text-muted-foreground">
                    <strong className="text-foreground">{recipe.name}</strong>
                    {/* Seltenheitsfarben sind frei wählbar, deshalb als Punkt statt als Schriftfarbe */}
                    {rarity && <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 shrink-0 rounded-full border border-foreground/30" style={{ background: rarity.color }} />{rarity.name}</span>}
                    {recipe.value && <span className="block">{recipe.value}</span>}
                </span>
            </button>
            <span className="tv-item-acts">
                <button type="button" onClick={onEdit} aria-label={`${t('Edit')}: ${recipe.name}`} title={t('Edit')}><Pencil className="h-4 w-4" aria-hidden="true" /></button>
                <button type="button" onClick={onDelete} aria-label={`${t('Delete')}: ${recipe.name}`} title={t('Delete')}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
            </span>
        </div>
    );
}
