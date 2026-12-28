'use client';

import { useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, ScrollText } from 'lucide-react';
import { Control, useController } from 'react-hook-form';
import { emptyPlayerPermissions } from '@tavern/shared';
import type { Grimoire, PermissionLevel, PlayerPermissions, Recipe } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { recipeMatcher } from '@/hooks/use-recipe-editor';
import { ListToolbar, useList } from '@/components/list/list-view';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { FormDescription } from '@/components/ui/form';

/** Stufe der Ausnahme oder `remove` = Ausnahme entfernen (dann gilt wieder die Kategorie). */
type Choice = PermissionLevel | 'remove';
const CHOICES: Choice[] = ['full', 'partial', 'none', 'remove'];
const STEPS = ['players', 'recipes', 'level'] as const;

interface WizardProps {
    control: Control<any>;
    grimoire: Grimoire;
    /** Spieler ohne DM: Username + Anzeigename (Charakter, sonst Username). */
    players: { username: string; label: string }[];
}

/**
 * Einstellungen → „Grimoire & Spieler“ → Rezept-Ausnahmen: Knopf + Assistent (Spieler → Einträge → Stufe).
 * Setzt Ausnahmen je Rezept für mehrere Spieler auf einmal im Formularfeld `userPermissions`; gespeichert wird mit dem Dialog.
 * Eine Ausnahme bleibt auch dann gespeichert, wenn sie gerade der Stufe der Kategorie entspricht (Wunsch des Users:
 * sie ist stärker als die Kategorie und ändert sich nicht mit ihr).
 */
export function RecipePermissionSection({ control, grimoire, players }: WizardProps) {
    const { t } = useI18n();
    const [open, setOpen] = useState(false);
    return (
        <div className="space-y-2" data-testid="recipe-exceptions">
            <h3 className="text-md font-medium flex items-center gap-2"><ScrollText className="h-4 w-4 text-muted-foreground" />{t('Recipe exceptions')}</h3>
            <FormDescription>{t('Give several players a different access level for chosen recipes than their category. Exceptions take precedence.')}</FormDescription>
            <Button type="button" variant="outline" onClick={() => setOpen(true)} disabled={players.length === 0} data-testid="recipe-exceptions-open">
                {t('Set recipe exceptions')}
            </Button>
            {open && <RecipePermissionWizard control={control} grimoire={grimoire} players={players} onClose={() => setOpen(false)} />}
        </div>
    );
}

function RecipePermissionWizard({ control, grimoire, players, onClose }: WizardProps & { onClose: () => void }) {
    const { t } = useI18n();
    const { field } = useController({ control, name: 'userPermissions' });
    const [step, setStep] = useState(0);
    const [chosenPlayers, setChosenPlayers] = useState<string[]>([]);
    const [chosenRecipes, setChosenRecipes] = useState<Set<string>>(new Set());
    const [choice, setChoice] = useState<Choice>('none');

    const categories = useMemo(() => new Map(grimoire.categories.map(c => [c.id, c.name])), [grimoire]);
    const rarities = useMemo(() => new Map(grimoire.rarities.map((r, index) => [r.id, { ...r, index }])), [grimoire]);
    const categoryNames = (recipe: Recipe) => recipe.categoryIds.flatMap(id => categories.get(id) ?? []);
    const levelLabel: Record<PermissionLevel, string> = { full: t('Full Access'), partial: t('Partial Access'), none: t('No Access') };

    /** Vorhandene Ausnahmen der gewählten Spieler für ein Rezept (Stand im Formular, also inkl. noch nicht gespeicherter). */
    const allPerms = (field.value ?? {}) as Record<string, PlayerPermissions>;
    const exceptionsOf = (recipeId: string) => chosenPlayers.flatMap(username => {
        const level = allPerms[username]?.recipes?.[recipeId];
        return level ? [{ username, label: players.find(p => p.username === username)?.label ?? username, level }] : [];
    });
    const list = useList<Recipe>({
        id: 'recipe-permissions',
        items: grimoire.recipes ?? [],
        matcher: term => recipeMatcher(grimoire, term),
        filters: [
            { key: 'category', label: t('Category'), options: grimoire.categories.map(c => ({ value: c.id, label: c.name })), values: r => r.categoryIds },
            { key: 'rarity', label: t('Rarity'), options: grimoire.rarities.map(r => ({ value: r.id, label: r.name, color: r.color })), values: r => [r.rarityId ?? ''] },
        ],
        columns: [
            { key: 'name', label: t('Name'), sort: r => r.name, cell: r => r.name },
            { key: 'category', label: t('Category'), sort: r => categoryNames(r).join(', '), cell: r => categoryNames(r).join(', ') },
            { key: 'rarity', label: t('Rarity'), sort: r => rarities.get(r.rarityId ?? '')?.index, cell: () => null },
            { key: 'exceptions', label: t('Exceptions'), sort: r => exceptionsOf(r.id).length || null, cell: () => null },
        ],
    });

    const allVisible = list.visible.length > 0 && list.visible.every(r => chosenRecipes.has(r.id));
    const someVisible = list.visible.some(r => chosenRecipes.has(r.id));
    const toggleVisible = (on: boolean) => setChosenRecipes(prev => {
        const next = new Set(prev);
        for (const r of list.visible) if (on) next.add(r.id); else next.delete(r.id);
        return next;
    });
    const toggleRecipe = (id: string, on: boolean) => setChosenRecipes(prev => {
        const next = new Set(prev);
        if (on) next.add(id); else next.delete(id);
        return next;
    });
    const togglePlayer = (username: string, on: boolean) =>
        setChosenPlayers(prev => on ? [...prev.filter(n => n !== username), username] : prev.filter(n => n !== username));

    const choiceLabel: Record<Choice, string> = { ...levelLabel, remove: t('Remove exception (category applies)') };

    const apply = () => {
        const all = { ...(field.value ?? {}) } as Record<string, PlayerPermissions>;
        for (const username of chosenPlayers) {
            const perms: PlayerPermissions = { ...emptyPlayerPermissions(), ...all[username] };
            const recipes = { ...perms.recipes };
            for (const id of chosenRecipes) {
                if (choice === 'remove') delete recipes[id];
                else recipes[id] = choice;
            }
            all[username] = { ...perms, recipes };
        }
        field.onChange(all);
        onClose();
    };

    const canNext = step === 0 ? chosenPlayers.length > 0 : step === 1 ? chosenRecipes.size > 0 : true;
    const stepTitle = [t('Choose players'), t('Choose entries'), t('Choose access level')];

    return (
        <Dialog open onOpenChange={next => { if (!next) onClose(); }}>
            <DialogContent className="max-w-4xl max-h-[90dvh] flex flex-col" data-testid="recipe-wizard" data-step={STEPS[step]}>
                <DialogHeader>
                    <DialogTitle>{t('Set recipe exceptions')}</DialogTitle>
                    <DialogDescription>{t('Step {{step}} of {{total}}: {{title}}', { step: step + 1, total: STEPS.length, title: stepTitle[step] })}</DialogDescription>
                </DialogHeader>

                <ol className="flex gap-2 text-sm" aria-label={t('Steps')}>
                    {stepTitle.map((title, index) => (
                        <li key={title} className={`flex items-center gap-1.5 rounded-full border px-3 py-1 ${index === step ? 'border-primary text-primary font-medium' : 'text-muted-foreground'}`}>
                            {index < step ? <Check className="h-3.5 w-3.5" /> : <span>{index + 1}.</span>}{title}
                        </li>
                    ))}
                </ol>

                <div className="min-h-0 flex-1 overflow-y-auto">
                    {step === 0 && (
                        <div className="space-y-2" data-testid="recipe-wizard-players">
                            <Label className="flex items-center gap-2 font-medium">
                                <Checkbox checked={chosenPlayers.length === players.length ? true : chosenPlayers.length > 0 ? 'indeterminate' : false}
                                    onCheckedChange={on => setChosenPlayers(on === true ? players.map(p => p.username) : [])} data-testid="recipe-wizard-players-all" />
                                {t('All players')}
                            </Label>
                            {players.map(p => (
                                <Label key={p.username} className="flex items-center gap-2 pl-6 font-normal" title={p.username}>
                                    <Checkbox checked={chosenPlayers.includes(p.username)} onCheckedChange={on => togglePlayer(p.username, on === true)}
                                        data-testid={`recipe-wizard-player-${p.username}`} />
                                    {p.label}
                                </Label>
                            ))}
                        </div>
                    )}

                    {step === 1 && (
                        <div className="space-y-3" data-testid="recipe-wizard-recipes">
                            <ListToolbar list={list} placeholder={t('Search recipes or ingredients...')} views={[]} />
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead className="w-10">
                                            <Checkbox checked={allVisible ? true : someVisible ? 'indeterminate' : false} onCheckedChange={on => toggleVisible(on === true)}
                                                aria-label={t('Select all shown')} data-testid="recipe-wizard-select-shown" />
                                        </TableHead>
                                        <TableHead>{t('Name')}</TableHead>
                                        <TableHead className="hidden sm:table-cell">{t('Category')}</TableHead>
                                        <TableHead>{t('Rarity')}</TableHead>
                                        <TableHead>{t('Exceptions')}</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {list.visible.map(recipe => {
                                        const rarity = rarities.get(recipe.rarityId ?? '');
                                        const checked = chosenRecipes.has(recipe.id);
                                        return (
                                            <TableRow key={recipe.id} className="cursor-pointer" data-state={checked ? 'selected' : undefined}
                                                onClick={() => toggleRecipe(recipe.id, !checked)} data-testid="recipe-wizard-row" data-name={recipe.name}>
                                                <TableCell onClick={e => e.stopPropagation()}>
                                                    <Checkbox checked={checked} onCheckedChange={on => toggleRecipe(recipe.id, on === true)} aria-label={recipe.name} />
                                                </TableCell>
                                                <TableCell className="font-medium">{recipe.name}</TableCell>
                                                <TableCell className="hidden sm:table-cell text-muted-foreground">{categoryNames(recipe).join(', ')}</TableCell>
                                                <TableCell>{rarity && <Badge style={{ backgroundColor: rarity.color }} className="text-white">{rarity.name}</Badge>}</TableCell>
                                                <TableCell><ExceptionBadges list={exceptionsOf(recipe.id)} players={chosenPlayers.length} labels={levelLabel} /></TableCell>
                                            </TableRow>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                            {list.visible.length === 0 && <p className="text-sm text-muted-foreground">{t('No matching recipes.')}</p>}
                        </div>
                    )}

                    {step === 2 && (
                        <div className="space-y-4" data-testid="recipe-wizard-level">
                            <RadioGroup value={choice} onValueChange={v => setChoice(v as Choice)} className="space-y-2">
                                {CHOICES.map(c => (
                                    <Label key={c} className="flex items-center gap-2 font-normal">
                                        <RadioGroupItem value={c} data-testid={`recipe-wizard-level-${c}`} />{choiceLabel[c]}
                                    </Label>
                                ))}
                            </RadioGroup>
                            <p className="text-xs text-muted-foreground">{t('Exceptions take precedence over the category and stay when the category changes. The changes are saved with the settings.')}</p>
                        </div>
                    )}
                </div>

                <DialogFooter className="gap-2 sm:justify-between">
                    <span className="text-sm text-muted-foreground self-center" data-testid="recipe-wizard-count">
                        {t('{{recipes}} entries for {{players}} players', { recipes: chosenRecipes.size, players: chosenPlayers.length })}
                    </span>
                    <div className="flex gap-2">
                        {step > 0 && <Button type="button" variant="outline" onClick={() => setStep(step - 1)} data-testid="recipe-wizard-back"><ChevronLeft className="mr-1 h-4 w-4" />{t('Back')}</Button>}
                        {step < STEPS.length - 1
                            ? <Button type="button" onClick={() => setStep(step + 1)} disabled={!canNext} data-testid="recipe-wizard-next">{t('Next')}<ChevronRight className="ml-1 h-4 w-4" /></Button>
                            : <Button type="button" onClick={apply} data-testid="recipe-wizard-apply">{t('Apply')}</Button>}
                    </div>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

const LEVEL_STYLE: Record<PermissionLevel, string> = {
    full: 'border-emerald-600/50 text-emerald-800',
    partial: 'border-amber-600/50 text-amber-800',
    none: 'border-red-600/50 text-red-800',
};

/** Ausnahmen eines Eintrags: haben alle gewählten Spieler dieselbe, ein Abzeichen ohne Namen, sonst je Spieler eins. */
function ExceptionBadges({ list, players, labels }: {
    list: { username: string; label: string; level: PermissionLevel }[];
    players: number;
    labels: Record<PermissionLevel, string>;
}) {
    const { t } = useI18n();
    if (list.length === 0) return null;
    const same = list.length === players && list.every(e => e.level === list[0].level);
    const shown = same ? [{ key: 'all', text: players > 1 ? `${t('All')}: ${labels[list[0].level]}` : labels[list[0].level], level: list[0].level }]
        : list.map(e => ({ key: e.username, text: `${e.label}: ${labels[e.level]}`, level: e.level }));
    return (
        <span className="flex flex-wrap gap-1" data-testid="recipe-wizard-exceptions">
            {shown.map(b => (
                <Badge key={b.key} variant="outline" className={`whitespace-nowrap font-normal ${LEVEL_STYLE[b.level]}`} data-level={b.level}>{b.text}</Badge>
            ))}
        </span>
    );
}
