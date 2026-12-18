'use client';

import { Backpack, BookOpen, Check, Dices, Info, LayoutTemplate, Map as MapIcon, MonitorSmartphone, ScrollText, User, Users, type LucideIcon } from 'lucide-react';
import { AccountPage, AccountPlate, AccountSheet } from '@/components/account/account-page';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useI18n, type TranslationKey } from '@/context/i18n-context';
import { BASE_PRICE, FREE_STORAGE_GB, HOSTED_GRIMOIRE_PRICE, OWN_DATABASE_DISCOUNT, STORAGE_TIERS, pricingVisible } from '@/lib/pricing';
import { PlanBuilder, useEuro } from './plan-builder';

/** Nur Funktionen, die es schon gibt. Neue Funktionen hier ergänzen. */
const FEATURES: { icon: LucideIcon; title: TranslationKey; items: TranslationKey[] }[] = [
    { icon: Users, title: 'Campaign', items: ['Unlimited players', 'Character name and image per campaign', 'Calendar, time of day and weather', 'Show or hide tabs per player', 'Copy campaigns', 'Storage statistics per campaign'] },
    { icon: BookOpen, title: 'Grimoire and crafting', items: ['Recipes with ingredient tree', 'Categories, rarities and aliases', 'Permissions per player, category and recipe', 'Secret descriptions for the DM', 'Workbench, also with group ingredients', 'Ready-made 5E item packages and your own import'] },
    { icon: User, title: 'Character', items: ['Sheet that fits the game system', 'Classes, species and backgrounds with starting equipment', 'Checks and attacks with one click', '339 spells for 5E', 'Own spells, import from files and D&D Beyond', 'Equipment with automatic bonuses', 'Experience and level-up'] },
    { icon: Backpack, title: 'Inventory', items: ['Sort by dragging', 'Slots or weight', 'Backpacks and group inventories', 'Money, food, keys and ammunition', 'Mark quest items and goods', 'Send items to other players'] },
    { icon: Dices, title: 'Dice', items: ['3D dice across the whole screen', 'Everyone sees every open roll', 'Free rolls such as 2d6+3', 'Hidden rolls for the DM', 'Recent rolls with the math'] },
    { icon: MapIcon, title: 'Maps and quests', items: ['Several maps per campaign', 'Stamps with text and references', 'Draw on the map together', 'See who is looking at which map', 'Highlight a map for everyone', 'Quest boards linked to maps'] },
    { icon: ScrollText, title: 'World and log', items: ['Bestiary for monsters and NPCs', 'Books and notes', 'Automatic campaign log', 'Session notes with references'] },
    { icon: LayoutTemplate, title: 'Game templates', items: ['Ready-made templates, for example for 5E', 'Build your own systems', 'Unlimited own templates', 'Share and import as a file'] },
    { icon: MonitorSmartphone, title: 'Everywhere', items: ['In the browser on PC, tablet and phone', 'German and English', 'Guided tours'] },
];

/** Geplante Grenzen je Bild: Upload, längste Seite, gespeicherte Größe. */
const IMAGE_LIMITS: [TranslationKey, string, string, string][] = [
    ['Campaign and note images', '10 MB', '1600 px', '1 MB'],
    ['Recipes, items and monsters', '10 MB', '1024 px', '500 KB'],
    ['Characters and profile pictures', '5 MB', '512 px', '200 KB'],
];

function DataTable({ head, rows }: { head: string[]; rows: string[][] }) {
    return (
        <div className="overflow-x-auto">
            <Table className="min-w-[36rem]">
                <TableHeader><TableRow>{head.map((x, i) => <TableHead key={i}>{x}</TableHead>)}</TableRow></TableHeader>
                <TableBody>
                    {rows.map(r => <TableRow key={r[0]}>{r.map((x, i) => <TableCell key={i} className={i === 0 ? 'font-bold' : undefined}>{x}</TableCell>)}</TableRow>)}
                </TableBody>
            </Table>
        </div>
    );
}

export function PlanPage() {
    const { t } = useI18n();
    const euro = useEuro();
    const unlimited = t('Unlimited');
    const storage = STORAGE_TIERS.map(x => x.price ? `${x.gb} GB (+${euro(x.price)})` : `${x.gb} GB`).join(', ');

    return (
        <AccountPage active="plan" title={t('Plan & prices')} intro={t('Players always play for free.')} allowed={pricingVisible}>
            <div className="tv-sheet">
                <p className="text-lg">{t('Only the DM pays, and only for what you need. Players are always free and unlimited.')}</p>
                <p role="note" className="flex items-start gap-3 text-muted-foreground">
                    <Info className="mt-1 h-4 w-4 shrink-0 text-primary" />
                    {t('Preview: nothing can be booked yet. Prices and limits are planned and do not apply to your account.')}
                </p>
            </div>

            <PlanBuilder />

            <AccountSheet title={t('What differs')}>
                <DataTable head={['', t('Adventurer'), t('Game Master')]} rows={[
                    [t('Price'), euro(0), t('from {{price}} per month', { price: euro(BASE_PRICE) })],
                    [t('With own databases only'), '–', t('from {{price}} per month', { price: euro(BASE_PRICE - OWN_DATABASE_DISCOUNT) })],
                    [t('Players'), unlimited, unlimited],
                    [t('Active campaigns'), '1', unlimited],
                    [t('Grimoires hosted by us'), '1', t('1, each additional one {{price}} per month', { price: euro(HOSTED_GRIMOIRE_PRICE) })],
                    [t('Grimoires on your own database'), t('No'), t('Unlimited, no extra charge')],
                    [t('Image storage, shared by everything'), `${FREE_STORAGE_GB} GB`, storage],
                    [t('Restore backups yourself'), t('No'), t('Yes, for grimoires hosted by us')],
                ]} />
            </AccountSheet>

            <AccountPlate title={t('All features, in every plan')} hint={t('No game feature is locked, not even for free.')} />
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {FEATURES.map(({ icon: Icon, title, items }) => (
                    <article key={title} className="tv-sheet">
                        <span className="tv-pin" aria-hidden="true" />
                        <h3 className="flex items-center gap-2 font-headline"><Icon className="h-6 w-6 shrink-0 text-primary" />{t(title)}</h3>
                        <ul className="space-y-2">
                            {items.map(x => <li key={x} className="flex gap-2"><Check className="mt-1 h-4 w-4 shrink-0 text-green-700 dark:text-green-400" />{t(x)}</li>)}
                        </ul>
                    </article>
                ))}
            </div>

            <AccountSheet title={t('How big an image may be')} hint={t('Maps stay in their original size. All other images are shrunk automatically, and only the final size counts.')}>
                <DataTable head={[t('Image'), t('Upload up to'), t('Longest side afterwards'), t('Stored at most')]} rows={[[t('Maps'), '100 MB', t('Original size'), t('No limit')], ...IMAGE_LIMITS.map(([name, ...rest]) => [t(name), ...rest])]} />
            </AccountSheet>
        </AccountPage>
    );
}
