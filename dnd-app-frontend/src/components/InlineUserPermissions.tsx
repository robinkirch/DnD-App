'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, KeyRound, Package, Shield, Trash2, Wrench, ScrollText } from 'lucide-react';
import { Control, useController, useWatch } from 'react-hook-form';
import { emptyPlayerPermissions, playerWeightLimit, recipePermission } from '@tavern/shared';
import type { Campaign, Grimoire, PermissionLevel, PlayerPermissions } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { FormControl, FormDescription, FormField, FormItem, FormLabel } from './ui/form';
import { Input } from './ui/input';
import { Separator } from './ui/separator';
import { Checkbox } from './ui/checkbox';
import { Button } from './ui/button';
import { Label } from './ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const LEVELS: PermissionLevel[] = ['full', 'partial', 'none'];

interface InlineUserPermissionsProps {
    username: string;
    /** Anzeigename (Charakter, sonst Username). */
    displayName?: string;
    campaign: Campaign;
    grimoire: Grimoire | null;
    control: Control<any>;
}

/**
 * Rechte eines Spielers (der DM hat immer alle Rechte und wird nicht angezeigt).
 * Alle Rechte liegen in EINEM Formularfeld `userPermissions` (username → PlayerPermissions);
 * so stören Punkte o. Ä. in Usernamen, Kategorie- oder Rezept-IDs keine Formularpfade.
 */
export const InlineUserPermissions = ({ username, displayName, control, campaign, grimoire }: InlineUserPermissionsProps) => {
    const { t } = useI18n();
    const inventoryType = useWatch({ control, name: 'inventoryType' });
    // Vorlage mit Gewicht: Plätze gelten nur für Spieler ohne Tragegewicht (wie `playerUsesWeight`)
    const [weightMode, weightDefault, playerWeights] = useWatch({ control, name: ['weightMode', 'weightDefault', 'playerWeights'] });
    const showSlots = inventoryType === 'limited' && !(weightMode && playerWeightLimit({ weightDefault, playerWeights }, username) !== null);
    const { field } = useController({ control, name: 'userPermissions' });
    const [isOpen, setIsOpen] = useState(false);

    const all = (field.value ?? {}) as Record<string, PlayerPermissions>;
    const perms: PlayerPermissions = { ...emptyPlayerPermissions(), ...all[username] };
    const update = (patch: Partial<PlayerPermissions>) => field.onChange({ ...all, [username]: { ...perms, ...patch } });

    const levelLabel: Record<PermissionLevel, string> = {
        full: t('Full Access'),
        partial: t('Partial Access'),
        none: t('No Access'),
    };
    const slug = username.replace(/[^a-z0-9_-]/gi, '_');

    return (
        <Collapsible open={isOpen} onOpenChange={setIsOpen} className="w-full border rounded-lg p-3">
            <CollapsibleTrigger className="flex justify-between items-center w-full">
                <div className="flex items-center space-x-2 font-semibold">
                    {isOpen ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
                    <KeyRound className="h-4 w-4 text-primary" />
                    <span>{displayName && displayName !== username ? `${displayName} (${username})` : username}</span>
                </div>
            </CollapsibleTrigger>

            <CollapsibleContent className="space-y-6 pt-4 border-t mt-3">
                {/* Zusatzrechte */}
                <div className="space-y-2">
                    <h3 className="text-md font-medium flex items-center gap-2"><Shield className="h-4 w-4 text-muted-foreground" /> {t('General Permissions')}</h3>
                    {([
                        ['canEditTracking', t('Can Edit Campaign Tracking (Date/Weather)'), t('May advance date, time of day, weather and region.')],
                        ['canEditBestiary', t('Can Edit Bestiary & NPCs'), t('May also edit and delete entries created by others.')],
                    ] as const).map(([key, label, hint]) => (
                        <div key={key} className="flex flex-row items-center justify-between space-x-3 rounded-lg border p-3">
                            <div className="space-y-0.5">
                                <Label htmlFor={`${key}-${slug}`}>{label}</Label>
                                <p className="text-xs text-muted-foreground">{hint}</p>
                            </div>
                            <Checkbox id={`${key}-${slug}`} checked={perms[key]} onCheckedChange={value => update({ [key]: value === true })} />
                        </div>
                    ))}
                </div>

                <Separator />

                {/* Inventargröße */}
                {showSlots && (
                    <div className="space-y-2">
                        <h3 className="text-md font-medium flex items-center gap-2"><Package className="h-4 w-4 text-muted-foreground" /> {t('Inventory Slot Limit')}</h3>
                        <FormDescription>{t("Override campaign's default inventory size for this player.")}</FormDescription>
                        <FormField
                            control={control}
                            name={`userInventories.${username}.maxSize`}
                            defaultValue={campaign.inventorySettings?.playerSizes?.[username] ?? null}
                            render={({ field: sizeField }) => (
                                <FormItem>
                                    <FormLabel className="sr-only">{t('Inventory Slot Limit')}</FormLabel>
                                    <FormControl>
                                        <Input
                                            type="number"
                                            placeholder={t('Default')}
                                            {...sizeField}
                                            value={sizeField.value === undefined || sizeField.value === null ? '' : sizeField.value}
                                            min={1}
                                        />
                                    </FormControl>
                                </FormItem>
                            )}
                        />
                    </div>
                )}

                {showSlots && <Separator />}

                {grimoire ? (
                    <>
                        {/* Kategorien */}
                        <div className="space-y-4">
                            <h3 className="text-md font-medium flex items-center gap-2"><Wrench className="h-4 w-4 text-muted-foreground" />{t('Grimoire Category Permissions')}</h3>
                            <FormDescription>{t('Set access levels for each category in the "{{grimoireName}}" grimoire.', { grimoireName: grimoire.name })}</FormDescription>
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>{t('Category')}</TableHead>
                                        <TableHead className="w-[190px] text-right">{t('Access Level')}</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {grimoire.categories.map(category => (
                                        <TableRow key={category.id}>
                                            <TableCell className="font-medium">{category.name}</TableCell>
                                            <TableCell className="text-right">
                                                <div className="flex justify-end">
                                                    <LevelSelect
                                                        value={perms.categories[category.id] ?? 'full'}
                                                        labels={levelLabel}
                                                        ariaLabel={`${t('Access Level')}: ${category.name}`}
                                                        onChange={level => update({ categories: { ...perms.categories, [category.id]: level } })}
                                                    />
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>

                        <Separator />

                        <RecipeExceptions grimoire={grimoire} perms={perms} labels={levelLabel} onChange={recipes => update({ recipes })} />
                    </>
                ) : (
                    <p className="text-sm text-amber-500">{t('Link a grimoire to manage category permissions.')}</p>
                )}
            </CollapsibleContent>
        </Collapsible>
    );
};

function LevelSelect({ value, onChange, labels, ariaLabel }: {
    value: PermissionLevel; onChange: (level: PermissionLevel) => void; labels: Record<PermissionLevel, string>; ariaLabel: string;
}) {
    return (
        <Select value={value} onValueChange={v => onChange(v as PermissionLevel)}>
            <SelectTrigger className="w-[180px]" aria-label={ariaLabel}>
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                {LEVELS.map(level => <SelectItem key={level} value={level}>{labels[level]}</SelectItem>)}
            </SelectContent>
        </Select>
    );
}

/** Ausnahmen je Rezept: Vorrang vor der Kategorie (z. B. Relikte gesperrt, ein Relikt teilweise sichtbar). */
function RecipeExceptions({ grimoire, perms, labels, onChange }: {
    grimoire: Grimoire;
    perms: PlayerPermissions;
    labels: Record<PermissionLevel, string>;
    onChange: (recipes: Record<string, PermissionLevel>) => void;
}) {
    const { t } = useI18n();
    const [search, setSearch] = useState('');
    const recipes = grimoire.recipes ?? [];
    const byId = useMemo(() => new Map(recipes.map(r => [r.id, r])), [recipes]);

    const exceptions = Object.entries(perms.recipes ?? {}).filter(([id]) => byId.has(id))
        .sort(([a], [b]) => (byId.get(a)?.name ?? '').localeCompare(byId.get(b)?.name ?? ''));
    const term = search.trim().toLowerCase();
    const matches = term
        ? recipes.filter(r => !perms.recipes?.[r.id] && r.name.toLowerCase().includes(term)).slice(0, 8)
        : [];

    /** Stufe nur nach Kategorien (ohne Ausnahme) – Hinweis, was die Ausnahme überschreibt. */
    const categoryLevel = (id: string) => recipePermission(byId.get(id)!, { categories: perms.categories, recipes: {} });

    const add = (id: string) => {
        // Vorschlag: eine Stufe großzügiger bzw. strenger als die Kategorie
        const base = categoryLevel(id);
        onChange({ ...perms.recipes, [id]: base === 'full' ? 'none' : base === 'none' ? 'partial' : 'full' });
        setSearch('');
    };
    const remove = (id: string) => {
        const next = { ...perms.recipes };
        delete next[id];
        onChange(next);
    };

    return (
        <div className="space-y-4" data-testid="recipe-exceptions">
            <h3 className="text-md font-medium flex items-center gap-2"><ScrollText className="h-4 w-4 text-muted-foreground" />{t('Recipe exceptions')}</h3>
            <FormDescription>{t('Individual recipes with a different access level than their category. Exceptions take precedence.')}</FormDescription>

            {exceptions.length > 0 && (
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>{t('Recipe')}</TableHead>
                            <TableHead className="w-[190px] text-right">{t('Access Level')}</TableHead>
                            <TableHead className="w-[48px]"><span className="sr-only">{t('Delete')}</span></TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {exceptions.map(([id, level]) => (
                            <TableRow key={id}>
                                <TableCell className="font-medium">
                                    {byId.get(id)?.name}
                                    <span className="block text-xs text-muted-foreground">{t('Category')}: {labels[categoryLevel(id)]}</span>
                                </TableCell>
                                <TableCell className="text-right">
                                    <div className="flex justify-end">
                                        <LevelSelect value={level} labels={labels} ariaLabel={`${t('Access Level')}: ${byId.get(id)?.name}`}
                                            onChange={next => onChange({ ...perms.recipes, [id]: next })} />
                                    </div>
                                </TableCell>
                                <TableCell>
                                    <Button type="button" variant="ghost" size="icon" onClick={() => remove(id)} aria-label={`${t('Remove exception')}: ${byId.get(id)?.name}`}>
                                        <Trash2 className="h-4 w-4" />
                                    </Button>
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            )}

            <div className="space-y-2">
                <Input
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder={t('Search recipe to add an exception...')}
                    aria-label={t('Search recipe to add an exception...')}
                />
                {matches.length > 0 && (
                    <ul className="rounded-md border divide-y">
                        {matches.map(recipe => (
                            <li key={recipe.id}>
                                <button type="button" className="w-full text-left px-3 py-2 text-sm hover:bg-muted" onClick={() => add(recipe.id)}>
                                    {recipe.name}
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
                {term && matches.length === 0 && <p className="text-xs text-muted-foreground">{t('No matching recipes.')}</p>}
            </div>
        </div>
    );
}
