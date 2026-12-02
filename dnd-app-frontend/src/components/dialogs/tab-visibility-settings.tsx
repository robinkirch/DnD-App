'use client';

import { BookHeart, BookMarked, Map as MapIcon, ScrollText, Swords, UserRound } from 'lucide-react';
import { CAMPAIGN_TABS, isTabVisible, setTabForAll, setTabForPlayer, type CampaignTab, type TabSettings } from '@tavern/shared';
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
    log: <ScrollText className="h-4 w-4 shrink-0" />,
};
const TAB_LABELS = {
    recipes: 'Grimoires',
    character: 'Character',
    world: 'Quests & Maps',
    bestiary: 'Bestiary',
    notes: 'Books & Notes',
    log: "DM's Campaign Log",
} as const satisfies Record<CampaignTab, string>;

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
 * Gespeichert in der Grimoire-DB, daher nur mit verknüpftem Grimoire.
 */
export function TabVisibilitySettings({ campaign, players, value, onChange }: TabVisibilitySettingsProps) {
    const { t } = useI18n();

    if (!campaign?.grimoireId) {
        return <p className="text-sm text-muted-foreground">{t('Showing and hiding sections needs a linked grimoire.')}</p>;
    }

    const tabs = CAMPAIGN_TABS.filter(tab => tab !== 'character' || !!campaign.grimoireId);
    const shownFor = (tab: CampaignTab) => players.filter(p => isTabVisible(value, tab, p.username)).length;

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
                    onClick={() => onChange(tabs.reduce<TabSettings>((acc, tab) => setTabForAll(acc, tab, true), value))}>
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
                        {tabs.map(tab => {
                            const count = shownFor(tab);
                            const allShown = value[tab]?.all !== false;
                            const exceptions = Object.keys(value[tab]?.players ?? {}).filter(name => players.some(p => p.username === name)).length;
                            return (
                                <tr key={tab} className="border-t" data-testid={`tab-visibility-row-${tab}`}>
                                    <td className="p-3">
                                        <span className="flex items-center gap-2">{TAB_ICONS[tab]}{t(TAB_LABELS[tab])}</span>
                                        {players.length > 0 && count < players.length && (
                                            <span className="block text-xs text-muted-foreground mt-0.5">
                                                {t('Visible for {{count}} of {{total}} players', { count, total: players.length })}
                                            </span>
                                        )}
                                    </td>
                                    <td className="p-3 text-center">
                                        <Checkbox
                                            checked={allShown}
                                            onCheckedChange={checked => onChange(setTabForAll(value, tab, checked === true))}
                                            aria-label={`${t(TAB_LABELS[tab])}: ${t('All players')}`}
                                            data-testid={`tab-visibility-${tab}-all`}
                                        />
                                        {exceptions > 0 && (
                                            <span className="block text-xs text-muted-foreground mt-0.5">{t('{{count}} exceptions', { count: exceptions })}</span>
                                        )}
                                    </td>
                                    {players.map(p => (
                                        <td key={p.username} className="p-3 text-center">
                                            <Checkbox
                                                checked={isTabVisible(value, tab, p.username)}
                                                onCheckedChange={checked => onChange(setTabForPlayer(value, tab, p.username, checked === true))}
                                                aria-label={`${t(TAB_LABELS[tab])}: ${p.label}`}
                                                data-testid={`tab-visibility-${tab}-${p.username}`}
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
