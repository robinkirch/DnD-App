'use client';

import { useState } from 'react';
import { Briefcase, ChevronDown, ChevronRight, KeyRound, Package, Shield, Wrench } from 'lucide-react';
import { Control, useController, useWatch } from 'react-hook-form';
import { emptyPlayerPermissions, inventoryRuleOf, playerWeightLimit } from '@tavern/shared';
import { useCampaignTemplate } from '@/lib/queries';
import { PlayerBagSettings } from './dialogs/bag-settings';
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
    const unit = inventoryRuleOf(useCampaignTemplate(campaign.id, !!campaign.id).data?.template).unit ?? 'kg';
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
                    <span title={username}>{displayName || username}</span>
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

                {/* Beutel: Abweichungen und eigene Beutel dieses Spielers */}
                <div className="space-y-2">
                    <h3 className="text-md font-medium flex items-center gap-2"><Briefcase className="h-4 w-4 text-muted-foreground" /> {t('Bags of this player')}</h3>
                    <FormDescription>{t('Change the limits of the default bags for this player or give them their own bags.')}</FormDescription>
                    <PlayerBagSettings control={control} username={username} grimoire={grimoire} unit={unit} />
                </div>

                <Separator />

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
