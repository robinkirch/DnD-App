'use client';

import { Backpack, BookHeart, BookMarked, BookOpenText, ClipboardCheck, FileText, Hammer, Lock, Map as MapIcon, ScrollText, Swords, UserRound } from 'lucide-react';
import { CAMPAIGN_TABS, isSectionVisible, SECTIONS_OF_TAB, setSectionForAll, setSectionForPlayer, TAB_SECTIONS, type CampaignTab, type TabSection, type TabSettings } from '@tavern/shared';
import type { Campaign } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';

const TAB_ICONS: Record<CampaignTab, React.ReactNode> = {
    recipes: <BookHeart className="h-4 w-4 shrink-0" />,
    character: <UserRound className="h-4 w-4 shrink-0" />,
    world: <MapIcon className="h-4 w-4 shrink-0" />,
    bestiary: <Swords className="h-4 w-4 shrink-0" />,
    notes: <BookMarked className="h-4 w-4 shrink-0" />,
    log: <BookOpenText className="h-4 w-4 shrink-0" />,
};
const TAB_LABELS = {
    recipes: 'Grimoires',
    character: 'Character',
    world: 'Quests & Maps',
    bestiary: 'Bestiary',
    notes: 'Books & Notes',
    log: 'Chronicle',
} as const satisfies Record<CampaignTab, string>;

/** Unterreiter (gleiche Symbole und Namen wie auf der Kampagnenseite). */
const SUB_ICONS: Partial<Record<TabSection, React.ReactNode>> = {
    sheet: <ScrollText className="h-4 w-4 shrink-0" />,
    inventory: <Backpack className="h-4 w-4 shrink-0" />,
    crafting: <Hammer className="h-4 w-4 shrink-0" />,
    quests: <ClipboardCheck className="h-4 w-4 shrink-0" />,
    maps: <MapIcon className="h-4 w-4 shrink-0" />,
    log: <ScrollText className="h-4 w-4 shrink-0" />,
    documents: <FileText className="h-4 w-4 shrink-0" />,
    privateNote: <Lock className="h-4 w-4 shrink-0" />,
};
const SUB_LABELS = { sheet: 'Sheet', inventory: 'Inventory', crafting: 'Workbench', quests: 'Questboards', maps: 'Maps', log: 'Sessions', documents: 'Documents', privateNote: 'My note' } as const;

/** Alle sichtbar → an, keiner → aus, sonst teilweise. */
const combined = (flags: boolean[]): boolean | 'indeterminate' => (flags.every(Boolean) ? true : flags.some(Boolean) ? 'indeterminate' : false);

interface TabVisibilitySettingsProps {
    campaign: Campaign | null;
    /** Aktuelle Spieler laut Formular (ohne DM), Username + Anzeigename */
    players: { username: string; label: string }[];
    value: TabSettings;
    onChange: (value: TabSettings) => void;
}

/**
 * Einstellungen → „Reiter für Spieler“: Tabelle Reiter × Spieler. Spalte „Alle Spieler“ blendet einen Reiter für alle
 * ein/aus (Abweichungen entfallen), die Spalten je Spieler setzen Abweichungen. Der DM sieht immer alle Reiter.
 * Unterreiter haben eigene Zeilen; die Zeile des Reiters schaltet alle seine Unterreiter gemeinsam.
 * Gespeichert in der Grimoire-DB, daher nur mit verknüpftem Grimoire.
 */
export function TabVisibilitySettings({ campaign, players, value, onChange }: TabVisibilitySettingsProps) {
    const { t } = useI18n();

    if (!campaign?.grimoireId) {
        return <p className="text-sm text-muted-foreground">{t('Showing and hiding sections needs a linked grimoire.')}</p>;
    }

    const rows: { key: string; icon: React.ReactNode; label: string; sections: readonly TabSection[]; sub?: boolean }[] = CAMPAIGN_TABS.flatMap(tab => {
        const sections = SECTIONS_OF_TAB[tab];
        return [
            { key: tab, icon: TAB_ICONS[tab], label: t(TAB_LABELS[tab]), sections },
            ...(sections.length > 1 ? sections.map(s => ({ key: s, icon: SUB_ICONS[s], label: t(SUB_LABELS[s as keyof typeof SUB_LABELS]), sections: [s], sub: true })) : []),
        ];
    });
    const apply = (sections: readonly TabSection[], set: (acc: TabSettings, section: TabSection) => TabSettings) => onChange(sections.reduce(set, value));

    return (
        <div className="space-y-4" data-testid="tab-visibility-settings">
            <div>
                <h3 className="text-lg font-medium">{t('Sections for players')}</h3>
                <p className="text-sm text-muted-foreground">
                    {t('Choose which sections of the campaign page each player sees. You always see all sections. Hidden sections only disappear from the navigation.')}
                </p>
            </div>

            <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" data-testid="tabs-show-all"
                    onClick={() => apply(TAB_SECTIONS, (acc, section) => setSectionForAll(acc, section, true))}>
                    {t('Show all sections to everyone')}
                </Button>
            </div>

            <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                    <thead className="bg-muted/40">
                        <tr>
                            <th className="text-left font-medium p-3">{t('Section')}</th>
                            <th className="text-center font-medium p-3 whitespace-nowrap">{t('All players')}</th>
                            {players.map(p => (
                                <th key={p.username} className="text-center font-medium p-3 whitespace-nowrap max-w-[10rem] truncate" title={p.username}>{p.label}</th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map(({ key, icon, label, sections, sub }) => {
                            const group = sections.length > 1;
                            const [single] = sections;
                            const count = players.filter(p => isSectionVisible(value, single, p.username)).length;
                            const exceptions = Object.keys(value[single]?.players ?? {}).filter(name => players.some(p => p.username === name)).length;
                            return (
                                <tr key={key} className={sub ? '' : 'border-t'} data-testid={`tab-visibility-row-${key}`}>
                                    <td className={sub ? 'py-2 pl-9 pr-3' : 'p-3'}>
                                        <span className={`flex items-center gap-2 ${sub ? 'text-muted-foreground' : ''}`}>{icon}{label}</span>
                                        {!group && players.length > 0 && count < players.length && (
                                            <span className="block text-xs text-muted-foreground mt-0.5">
                                                {t('Visible for {{count}} of {{total}} players', { count, total: players.length })}
                                            </span>
                                        )}
                                    </td>
                                    <td className={`${sub ? 'py-2 px-3' : 'p-3'} text-center`}>
                                        <Checkbox
                                            checked={combined(sections.map(s => value[s]?.all !== false))}
                                            onCheckedChange={checked => apply(sections, (acc, s) => setSectionForAll(acc, s, checked === true))}
                                            aria-label={`${label}: ${t('All players')}`}
                                            data-testid={`tab-visibility-${key}-all`}
                                        />
                                        {!group && exceptions > 0 && (
                                            <span className="block text-xs text-muted-foreground mt-0.5">{t('{{count}} exceptions', { count: exceptions })}</span>
                                        )}
                                    </td>
                                    {players.map(p => (
                                        <td key={p.username} className={`${sub ? 'py-2 px-3' : 'p-3'} text-center`}>
                                            <Checkbox
                                                checked={combined(sections.map(s => isSectionVisible(value, s, p.username)))}
                                                onCheckedChange={checked => apply(sections, (acc, s) => setSectionForPlayer(acc, s, p.username, checked === true))}
                                                aria-label={`${label}: ${p.label}`}
                                                data-testid={`tab-visibility-${key}-${p.username}`}
                                            />
                                        </td>
                                    ))}
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
            {players.length === 0 && <p className="text-sm text-muted-foreground">{t('No players in this campaign yet.')}</p>}
        </div>
    );
}
