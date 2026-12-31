'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, BookPlus, ClipboardPaste, Copy, Library, Megaphone, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { DEFAULT_MONSTER_COLOR, creatureIcon, emptyCreature, parseStatBlocks, type CreatureValues } from '@tavern/shared';
import type { CreatureInput, CreatureRevealInclude } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { errorText } from '@/lib/api-error';
import { createCreature, createCreatureFromMonster, deleteCreature, importCreaturePackage, revealCreature, updateCreature } from '@/lib/data-service';
import { queryKeys, useCreature, useCreatures, useInvalidate, useMonsters } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { PlayerToken } from '@/components/map/stamps';
import { CreatureForm } from './creature-form';
import { useCreatureRolls } from './creature-window';
import { PackageImport } from './package-import';
import { StatBlock } from './stat-block';

type View = { kind: 'detail' | 'edit' | 'paste' | 'bestiary' | 'package' } | { kind: 'new'; initial: CreatureValues };

/** Monstersammlung des Grimoires (nur DM): Liste links, rechts Wertekasten, Formular, Einfügen oder Bestiarium. */
export function CreatureLibrary({ campaignId, open, onOpenChange }: { campaignId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
    const { t } = useI18n();
    const invalidate = useInvalidate();
    const { showConfirm, confirmDialog } = useConfirmDialog();
    const list = useCreatures(campaignId, open);
    const [search, setSearch] = useState('');
    const [selected, setSelected] = useState<string | null>(null);
    const [view, setView] = useState<View | null>(null);
    const detail = useCreature(campaignId, selected, open).data;
    const { roll, toggle } = useCreatureRolls(campaignId, detail?.alias || detail?.name || '');
    useEffect(() => { if (!open) { setView(null); setSelected(null); setSearch(''); } }, [open]);

    const query = search.trim().toLowerCase();
    const shown = (list.data ?? []).filter(c => `${c.name} ${c.alias ?? ''} ${c.kind ?? ''}`.toLowerCase().includes(query));
    const refresh = () => invalidate(queryKeys.creatures(campaignId), queryKeys.maps(campaignId), queryKeys.combat(campaignId));
    const failed = (error: unknown) => toast({ title: t('Error'), description: errorText(error), variant: 'destructive' });
    /** Wertekasten eines Eintrags zeigen bzw. (ohne Eintrag) etwas Neues öffnen. */
    const show = (id: string) => { setSelected(id); setView({ kind: 'detail' }); };
    const start = (next: View | null) => { setSelected(null); setView(next); };

    const save = async (input: CreatureInput, id?: string) => {
        const saved = id ? await updateCreature(campaignId, id, input) : await createCreature(campaignId, input);
        refresh();
        show(saved.id);
    };
    const addAll = async (creatures: CreatureValues[]) => {
        let done = 0;
        try {
            for (const creature of creatures) { await createCreature(campaignId, creature); done++; }
            start(null);
        } catch (error) { failed(error); }
        refresh();
        if (done > 0) toast({ title: t('{{count}} monsters added', { count: done }) });
    };
    const copyFromBestiary = async (monsterId: string) => {
        try {
            const saved = await createCreatureFromMonster(campaignId, monsterId);
            refresh();
            show(saved.id);
        } catch (error) { failed(error); }
    };
    const importPackage = async (packageKey: string, creatureKeys: string[]) => {
        try {
            const { created, skipped } = await importCreaturePackage(campaignId, packageKey, creatureKeys);
            refresh();
            toast({ title: t('{{count}} monsters added', { count: created }), description: skipped > 0 ? t('{{count}} were already in the collection.', { count: skipped }) : undefined });
        } catch (error) { failed(error); throw error; }
    };
    const [revealing, setRevealing] = useState(false);
    useEffect(() => setRevealing(false), [selected, view?.kind]);
    const reveal = async (id: string, include: CreatureRevealInclude) => {
        try {
            const { name } = await revealCreature(campaignId, id, include);
            invalidate(queryKeys.monsters(campaignId));
            setRevealing(false);
            toast({ title: t('"{{name}}" is now in the bestiary', { name }) });
        } catch (error) { failed(error); }
    };
    const remove = (id: string, name: string) =>
        showConfirm(t('Delete monster'), t('Really delete "{{name}}" from the collection? Tokens on maps stay, but lose image and stat block.', { name }), t('Monster deleted'), async () => {
            await deleteCreature(campaignId, id);
            start(null);
            refresh();
        });

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex h-[88vh] max-w-5xl flex-col" data-testid="creature-library">
                <DialogHeader>
                    <DialogTitle className="font-headline">{t('Monster collection')}</DialogTitle>
                    <DialogDescription>{t('Only you see this. The collection belongs to the grimoire and works in all its campaigns.')}</DialogDescription>
                </DialogHeader>
                {confirmDialog}
                <div className={cn('flex flex-wrap gap-2', view && 'hidden md:flex')}>
                    <Button size="sm" onClick={() => start({ kind: 'new', initial: emptyCreature() })} data-testid="creature-new"><Plus className="mr-1 h-4 w-4" />{t('New monster')}</Button>
                    <Button size="sm" variant="outline" onClick={() => start({ kind: 'paste' })} data-testid="creature-paste"><ClipboardPaste className="mr-1 h-4 w-4" />{t('Paste stat block')}</Button>
                    <Button size="sm" variant="outline" onClick={() => start({ kind: 'bestiary' })} data-testid="creature-from-bestiary"><BookPlus className="mr-1 h-4 w-4" />{t('From the bestiary')}</Button>
                    <Button size="sm" variant="outline" onClick={() => start({ kind: 'package' })} data-testid="creature-package"><Library className="mr-1 h-4 w-4" />{t('Import monster package')}</Button>
                </div>
                <div className="grid min-h-0 flex-1 gap-4 md:grid-cols-[17rem_1fr]">
                    <div className={cn('flex min-h-0 flex-col gap-2', view && 'hidden md:flex')}>
                        <div className="relative"><Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                            <Input className="h-9 pl-8" value={search} onChange={e => setSearch(e.target.value)} placeholder={t('Search')} aria-label={t('Search monsters')} data-testid="creature-search" /></div>
                        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1" data-testid="creature-list" data-count={shown.length}>
                            {list.isPending && <Skeleton className="h-40 w-full" />}
                            {shown.map(c => (
                                <button key={c.id} type="button" onClick={() => show(c.id)} aria-pressed={c.id === selected} data-testid="creature-row" data-name={c.name}
                                    className={cn('flex w-full items-center gap-2 rounded-md border px-2 py-1 text-left', c.id === selected ? 'border-primary bg-primary/10' : 'border-transparent hover:border-border hover:bg-muted/50')}>
                                    <PlayerToken name={c.name} image={c.image} icon={creatureIcon(c.name, c.kind)} color={DEFAULT_MONSTER_COLOR} size={34} />
                                    <span className="min-w-0 flex-1"><b className="block truncate text-sm">{c.name}</b>
                                        <span className="block truncate text-xs text-muted-foreground">{[c.hitPoints ? `${c.hitPoints} ${t('combat_hp_short')}` : c.hitDice, c.kind].filter(Boolean).join(' · ')}</span></span>
                                </button>
                            ))}
                            {list.data && shown.length === 0 && <p className="p-2 text-sm text-muted-foreground">{query ? t('No monster found.') : t('The collection is still empty.')}</p>}
                        </div>
                    </div>
                    <div className={cn('min-h-0 overflow-y-auto pr-1', !view && 'hidden md:block')}>
                        {view && <Button size="sm" variant="ghost" className="mb-2 md:hidden" onClick={() => start(null)}><ArrowLeft className="mr-1 h-4 w-4" />{t('Back to the list')}</Button>}
                        {!view && <p className="p-4 text-sm text-muted-foreground">{t('Choose a monster on the left, create one, paste a stat block, e.g. from D&D Beyond, or import the monster package. On the map you add monsters with "Figures" in the tool bar.')}</p>}
                        {view?.kind === 'new' && <CreatureForm key={view.initial.name} initial={view.initial} onSave={input => save(input)} onCancel={() => start(null)} />}
                        {view?.kind === 'paste' && <PasteView onOne={initial => start({ kind: 'new', initial })} onMany={addAll} onCancel={() => start(null)} />}
                        {view?.kind === 'bestiary' && <BestiaryView campaignId={campaignId} onPick={copyFromBestiary} />}
                        {view?.kind === 'package' && <PackageImport collection={list.data ?? []} onImport={importPackage} />}
                        {(view?.kind === 'detail' || view?.kind === 'edit') && !detail && <Skeleton className="h-64 w-full" />}
                        {view?.kind === 'edit' && detail && <CreatureForm key={detail.id} initial={detail} onSave={input => save(input, detail.id)} onCancel={() => setView({ kind: 'detail' })} />}
                        {view?.kind === 'detail' && detail && (
                            <div className="space-y-3">
                                <div className="flex flex-wrap items-center gap-2">
                                    <Button size="sm" variant="outline" onClick={() => setView({ kind: 'edit' })} data-testid="creature-edit"><Pencil className="mr-1 h-4 w-4" />{t('Edit')}</Button>
                                    <Button size="sm" variant="outline" title={t('Create a variant with the same values (without the image)')}
                                        onClick={() => { const { image: _image, ...values } = detail; start({ kind: 'new', initial: { ...values, name: `${detail.name} (2)` } }); }}><Copy className="mr-1 h-4 w-4" />{t('Duplicate')}</Button>
                                    <Button size="sm" variant="outline" onClick={() => setRevealing(v => !v)} aria-expanded={revealing} title={t('Adds the monster to the bestiary; you choose what players get to see')} data-testid="creature-reveal"><Megaphone className="mr-1 h-4 w-4" />{t('Make known to the players')}</Button>
                                    <Button size="sm" variant="ghost" className="text-destructive" onClick={() => remove(detail.id, detail.name)} data-testid="creature-delete"><Trash2 className="mr-1 h-4 w-4" />{t('Delete')}</Button>
                                </div>
                                {revealing && <RevealPanel key={detail.id} name={detail.alias || detail.name} onReveal={include => reveal(detail.id, include)} onCancel={() => setRevealing(false)} />}
                                {toggle}
                                <StatBlock creature={detail} onRoll={roll} />
                            </div>
                        )}
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}

const REVEAL_PARTS = [
    ['image', 'Image'],
    ['hitPoints', 'Hit points'],
    ['damage', 'Resistances, immunities, vulnerabilities'],
    ['description', 'Description (stat block, without your notes)'],
] as const;

/** Auswahl, was beim Bekanntmachen ins Bestiarium kommt; jedes Mal neu mit nur dem Bild. */
function RevealPanel({ name, onReveal, onCancel }: { name: string; onReveal: (include: CreatureRevealInclude) => Promise<void>; onCancel: () => void }) {
    const { t } = useI18n();
    const [include, setInclude] = useState<CreatureRevealInclude>({ image: true, hitPoints: false, damage: false, description: false });
    const [busy, setBusy] = useState(false);
    return (
        <div className="space-y-2 rounded-md border bg-muted/40 p-3" data-testid="creature-reveal-panel">
            <p className="text-sm">{t('What should the bestiary entry "{{name}}" contain?', { name })}</p>
            <div className="grid gap-1.5 sm:grid-cols-2">
                {REVEAL_PARTS.map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 text-sm">
                        <Checkbox checked={include[key]} onCheckedChange={v => setInclude(cur => ({ ...cur, [key]: v === true }))} data-testid={`creature-reveal-${key}`} />
                        {t(label)}
                    </label>
                ))}
            </div>
            <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={onCancel}>{t('Cancel')}</Button>
                <Button size="sm" disabled={busy} onClick={() => { setBusy(true); void onReveal(include).finally(() => setBusy(false)); }} data-testid="creature-reveal-submit">
                    <Megaphone className="mr-1 h-4 w-4" />{t('Make known to the players')}
                </Button>
            </div>
        </div>
    );
}

/** D&D-5e-Wertekasten als Text: einer öffnet das Formular zum Prüfen, mehrere werden zusammen angelegt. */
function PasteView({ onOne, onMany, onCancel }: { onOne: (creature: CreatureValues) => void; onMany: (creatures: CreatureValues[]) => Promise<void>; onCancel: () => void }) {
    const { t } = useI18n();
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const found = useMemo(() => parseStatBlocks(text), [text]);
    const submit = () => {
        if (found.length === 1) return onOne(found[0]);
        setBusy(true);
        void onMany(found).finally(() => setBusy(false));
    };
    return (
        <div className="space-y-3" data-testid="creature-paste-view" data-found={found.length}>
            <p className="text-sm">{t('Copy a D&D 5e stat block (2014 or 2024, English or German) and paste it here. Several at once also work.')}</p>
            <Textarea rows={14} autoFocus value={text} onChange={e => setText(e.target.value)} className="font-mono text-xs" aria-label={t('Stat block')} data-testid="creature-paste-text"
                placeholder={'Goblin Warrior\nSmall Fey (Goblinoid), Chaotic Neutral\nAC 15   Initiative +2 (12)\nHP 10 (3d6)\n…'} />
            {text.trim() !== '' && (found.length === 0
                ? <p className="text-sm text-destructive">{t('No stat block found. It needs the name, the line with size and type, and the armor class.')}</p>
                : <p className="text-sm" data-testid="creature-paste-names">{t('Found:')} <b>{found.map(c => c.name).join(', ')}</b></p>)}
            <div className="flex gap-2">
                <Button variant="outline" onClick={onCancel}>{t('Cancel')}</Button>
                <Button disabled={found.length === 0 || busy} onClick={submit} data-testid="creature-paste-submit">
                    {found.length > 1 ? t('Add {{count}} monsters', { count: found.length }) : t('Check and add')}
                </Button>
            </div>
        </div>
    );
}

function BestiaryView({ campaignId, onPick }: { campaignId: string; onPick: (monsterId: string) => Promise<void> }) {
    const { t } = useI18n();
    const monsters = useMonsters(campaignId).data ?? [];
    const [busy, setBusy] = useState(false);
    return (
        <div className="space-y-2" data-testid="creature-bestiary-view">
            <p className="text-sm">{t('Copies name, image, hit points and description. The entry in the bestiary stays as it is.')}</p>
            {monsters.map(m => (
                <button key={m.id} type="button" disabled={busy || !m.id} onClick={() => { setBusy(true); void onPick(m.id!).finally(() => setBusy(false)); }} data-name={m.name}
                    className="flex w-full items-center gap-2 rounded-md border px-2 py-1 text-left hover:border-primary disabled:opacity-50">
                    <PlayerToken name={m.name} image={m.image} icon={creatureIcon(m.name)} color={DEFAULT_MONSTER_COLOR} size={30} /><span className="truncate text-sm font-semibold">{m.name}</span>
                </button>
            ))}
            {monsters.length === 0 && <p className="text-sm text-muted-foreground">{t('The bestiary of this campaign is empty.')}</p>}
        </div>
    );
}
