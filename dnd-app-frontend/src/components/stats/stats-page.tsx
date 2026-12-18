'use client';

import Link from 'next/link';
import { BookOpen, ChevronRight, Database, HardDrive, Map as MapIcon, Music, TriangleAlert, type LucideIcon } from 'lucide-react';
import { STORAGE_KINDS, type StorageKind } from '@tavern/shared';
import type { StorageStats } from '@tavern/shared/schemas';
import { AccountPage, AccountPlate, AccountSheet } from '@/components/account/account-page';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n, type TranslationKey } from '@/context/i18n-context';
import { useStorageStats } from '@/lib/queries';

/** Farbe je Art, immer dieselbe (Werte für hell und dunkel in tavern.css). */
const colorOf = (kind: StorageKind) => `var(--st-${kind})`;
type ByKind = StorageStats['byKind'];
type FileEntry = StorageStats['largest'][number];
type Counts = StorageStats['campaigns'][number]['counts'];
const COUNT_LABELS: [keyof Counts, TranslationKey][] = [
    ['players', 'stat_players'], ['maps', 'storage_maps'], ['sounds', 'storage_sounds'], ['notes', 'storage_notes'],
    ['monsters', 'stat_monsters'], ['quests', 'stat_quests'], ['sessions', 'stat_sessions'],
];

/** 1024er-Schritte, höchstens eine Nachkommastelle. */
function useBytes() {
    const { language } = useI18n();
    return (bytes: number) => {
        const units = ['B', 'KB', 'MB', 'GB', 'TB'];
        const step = bytes < 1 ? 0 : Math.min(units.length - 1, Math.floor(Math.log2(bytes) / 10));
        const value = bytes / 1024 ** step;
        return `${new Intl.NumberFormat(language, { maximumFractionDigits: step >= 2 && value < 100 ? 1 : 0 }).format(value)} ${units[step]}`;
    };
}

const Swatch = ({ kind }: { kind: StorageKind }) => <span aria-hidden="true" className="inline-block h-3 w-3 shrink-0 rounded-sm" style={{ background: colorOf(kind) }} />;

/** Gestapelter Balken nach Art; `scale` = Länge im Verhältnis zum längsten Balken (0–1). Die Zahlen stehen daneben als Text. */
function KindBar({ byKind, total, scale = 1 }: { byKind: ByKind; total: number; scale?: number }) {
    const { t } = useI18n();
    const format = useBytes();
    return (
        <div className="h-4 w-full rounded bg-muted" data-testid="stats-bar">
            {total > 0 && (
                <div className="flex h-full gap-[2px]" style={{ width: `${Math.max(2, scale * 100)}%` }}>
                    {STORAGE_KINDS.filter(kind => byKind[kind].bytes > 0).map(kind => (
                        <Tooltip key={kind}>
                            <TooltipTrigger asChild>
                                <span className="h-full min-w-[3px] basis-0 first:rounded-l last:rounded-r hover:brightness-125" style={{ flexGrow: byKind[kind].bytes, background: colorOf(kind) }} />
                            </TooltipTrigger>
                            <TooltipContent>{t(`storage_${kind}`)}: {format(byKind[kind].bytes)}</TooltipContent>
                        </Tooltip>
                    ))}
                </div>
            )}
        </div>
    );
}

/** Legende mit Werten, nur belegte Arten. */
function KindList({ byKind }: { byKind: ByKind }) {
    const { t } = useI18n();
    const format = useBytes();
    return (
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {STORAGE_KINDS.filter(kind => byKind[kind].bytes > 0).map(kind => (
                <li key={kind} className="flex items-center gap-2"><Swatch kind={kind} /><span className="text-muted-foreground">{t(`storage_${kind}`)}</span><b className="tabular-nums">{format(byKind[kind].bytes)}</b></li>
            ))}
        </ul>
    );
}

function Tile({ icon: Icon, label, value, hint, testId }: { icon: LucideIcon; label: string; value: string; hint: string; testId: string }) {
    return (
        <div className="tv-sheet" data-testid={testId}>
            <span className="tv-pin" aria-hidden="true" />
            <p className="flex items-center gap-2 font-semibold"><Icon className="h-5 w-5 shrink-0 text-primary" />{label}</p>
            <p className="font-headline text-3xl font-bold lining-nums sm:text-4xl">{value}</p>
            <p className="text-sm text-muted-foreground">{hint}</p>
        </div>
    );
}

function Unavailable() {
    const { t } = useI18n();
    return <p className="flex items-center gap-2 text-sm font-semibold text-destructive"><TriangleAlert className="h-4 w-4 shrink-0" />{t('Database not reachable, values are incomplete.')}</p>;
}

export function StatsPage() {
    const { t } = useI18n();
    const { data, isError, refetch, isFetching } = useStorageStats();
    return (
        <AccountPage active="stats" title={t('Statistics')} intro={t('How much storage your campaigns and grimoires use.')}>
            {data ? <TooltipProvider delayDuration={100}><Stats data={data} /></TooltipProvider> : isError ? (
                <div className="tv-sheet items-start" role="alert">
                    <p>{t('Statistics could not be loaded.')}</p>
                    <Button variant="outline" disabled={isFetching} onClick={() => void refetch()}>{t('Try again')}</Button>
                </div>
            ) : (
                <div className="tv-tiles">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-36" />)}</div>
            )}
        </AccountPage>
    );
}

/** Wo sich eine Datei in der App ansehen und löschen lässt. */
function linkOf(file: FileEntry): string | null {
    if (!file.campaignId) return null;
    if (file.kind === 'maps') return `/campaigns/${file.campaignId}/map?map=${encodeURIComponent(file.id)}`;
    if (file.kind === 'sounds') return `/campaigns/${file.campaignId}/map`;
    if (file.kind === 'notes') return `/campaigns/${file.campaignId}?tab=notes`;
    if (file.kind === 'monsters') return `/campaigns/${file.campaignId}?tab=bestiary`;
    return null;
}

function Stats({ data }: { data: StorageStats }) {
    const { t, language } = useI18n();
    const format = useBytes();
    const files = (count: number) => (count === 1 ? t('1 file') : t('{{count}} files', { count }));
    const total = STORAGE_KINDS.reduce((sum, kind) => sum + data.byKind[kind].count, 0);
    const percent = (bytes: number) => new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 0 }).format(data.bytes > 0 ? bytes / data.bytes : 0);
    const campaigns = [...data.campaigns].sort((a, b) => b.bytes - a.bytes);
    const longest = Math.max(1, ...campaigns.map(c => c.bytes));
    const ownerOf = (file: FileEntry) =>
        (file.campaignId ? data.campaigns.find(c => c.id === file.campaignId)?.name : data.grimoires.find(g => g.id === file.grimoireId)?.name) ?? '–';

    return (
        <>
            <div className="tv-tiles" data-testid="stats-page">
                <Tile icon={HardDrive} label={t('Files in total')} value={format(data.bytes)} hint={files(total)} testId="stats-total" />
                <Tile icon={MapIcon} label={t('storage_maps')} value={format(data.byKind.maps.bytes)} hint={files(data.byKind.maps.count)} testId="stats-maps" />
                <Tile icon={Music} label={t('storage_sounds')} value={format(data.byKind.sounds.bytes)} hint={files(data.byKind.sounds.count)} testId="stats-sounds" />
                <Tile icon={Database} label={t('Database')} value={format(data.databaseBytes)} hint={t('Texts and values, estimated')} testId="stats-database" />
            </div>

            <AccountSheet title={t('By type')}>
                    <KindBar byKind={data.byKind} total={data.bytes} />
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>{t('Type')}</TableHead><TableHead className="text-right">{t('Size')}</TableHead><TableHead className="text-right">{t('Share')}</TableHead>
                                <TableHead className="hidden text-right sm:table-cell">{t('Count')}</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {STORAGE_KINDS.map(kind => (
                                <TableRow key={kind}>
                                    <TableCell><span className="flex items-center gap-2"><Swatch kind={kind} />{t(`storage_${kind}`)}</span></TableCell>
                                    <TableCell className="whitespace-nowrap text-right font-bold tabular-nums">{format(data.byKind[kind].bytes)}</TableCell>
                                    <TableCell className="text-right tabular-nums">{percent(data.byKind[kind].bytes)}</TableCell>
                                    <TableCell className="hidden text-right tabular-nums sm:table-cell">{data.byKind[kind].count}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
            </AccountSheet>

            <AccountPlate title={t('Per campaign')} hint={campaigns.length > 1 ? t('Bar length compared to your largest campaign.') : undefined} />
            {campaigns.length === 0 && <p className="tv-sheet">{t('No campaigns yet.')}</p>}
                {campaigns.map(c => (
                    <article key={c.id} className="tv-sheet" data-testid="stats-campaign" data-name={c.name}>
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                            <h3 className="min-w-0 break-words font-headline text-xl font-bold"><Link href={`/campaigns/${c.id}`} className="hover:underline">{c.name}</Link></h3>
                            <p className="text-xl font-bold">{format(c.bytes)}</p>
                        </div>
                        {!c.available && <Unavailable />}
                        <KindBar byKind={c.byKind} total={c.bytes} scale={c.bytes / longest} />
                        {c.bytes > 0 ? <KindList byKind={c.byKind} /> : <p className="text-sm text-muted-foreground">{t('No files yet.')}</p>}
                        <p className="text-sm text-muted-foreground">{COUNT_LABELS.map(([key, label]) => `${t(label)}: ${c.counts[key]}`).join(' · ')}</p>
                        {c.maps.length > 0 && (
                            <details className="group">
                                <summary className="flex cursor-pointer list-none items-center gap-1 text-sm font-semibold [&::-webkit-details-marker]:hidden">
                                    <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" />{t('Maps in detail ({{count}})', { count: c.maps.length })}
                                </summary>
                                <ul className="mt-2 divide-y rounded-md border text-sm">
                                    {c.maps.map(map => (
                                        <li key={map.id} className="flex justify-between gap-3 px-3 py-2">
                                            <Link href={`/campaigns/${c.id}/map?map=${encodeURIComponent(map.id)}`} className="min-w-0 truncate hover:underline">{map.name}</Link>
                                            <b className="shrink-0 tabular-nums">{format(map.bytes)}</b>
                                        </li>
                                    ))}
                                </ul>
                                <p className="mt-1 text-xs text-muted-foreground">{t('With fog of war this includes the image that players see.')}</p>
                            </details>
                        )}
                    </article>
                ))}

            {data.grimoires.length > 0 && (
                <>
                    <AccountPlate title={t('Per grimoire')} hint={t('Shared by all campaigns that use the grimoire.')} />
                    <div className="grid gap-6 md:grid-cols-2">
                        {data.grimoires.map(g => (
                            <article key={g.id} className="tv-sheet" data-testid="stats-grimoire">
                                <h3 className="flex items-center gap-2 font-headline text-lg font-bold"><BookOpen className="h-5 w-5 shrink-0 text-primary" />{g.name}</h3>
                                {!g.available && <Unavailable />}
                                <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
                                    {(['recipes', 'monsters'] as const).map(kind => (
                                        <div key={kind} className="contents">
                                            <dt className="flex items-center gap-2"><Swatch kind={kind} />{t(`storage_${kind}`)} ({files(g.byKind[kind].count)})</dt>
                                            <dd className="whitespace-nowrap text-right font-bold tabular-nums">{format(g.byKind[kind].bytes)}</dd>
                                        </div>
                                    ))}
                                    {g.databaseBytes !== null && (
                                        <div className="contents"><dt className="flex items-center gap-2"><Database className="h-3 w-3" aria-hidden="true" />{t('Database')}</dt><dd className="whitespace-nowrap text-right font-bold tabular-nums">{format(g.databaseBytes)}</dd></div>
                                    )}
                                </dl>
                            </article>
                        ))}
                    </div>
                </>
            )}

            {data.largest.length > 0 && (
                <AccountSheet title={t('Largest files')} hint={t('Delete or replace these first if you need space.')}>
                    <div className="overflow-x-auto">
                        <Table className="sm:min-w-[32rem]">
                            <TableHeader><TableRow><TableHead>{t('Name')}</TableHead><TableHead>{t('Type')}</TableHead><TableHead className="hidden sm:table-cell">{t('Belongs to')}</TableHead><TableHead className="text-right">{t('Size')}</TableHead></TableRow></TableHeader>
                            <TableBody>
                                {data.largest.map(file => {
                                    const href = linkOf(file);
                                    return (
                                        <TableRow key={`${file.kind}:${file.campaignId}:${file.id}`} data-testid="stats-file">
                                            <TableCell className="font-bold [overflow-wrap:anywhere]">{href ? <Link href={href} className="hover:underline">{file.name}</Link> : file.name}</TableCell>
                                            <TableCell><span className="flex items-center gap-2"><Swatch kind={file.kind} />{t(`storage_${file.kind}`)}</span></TableCell>
                                            <TableCell className="hidden sm:table-cell">{ownerOf(file)}</TableCell>
                                            <TableCell className="whitespace-nowrap text-right font-bold tabular-nums">{format(file.bytes)}</TableCell>
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                        </Table>
                    </div>
                </AccountSheet>
            )}
        </>
    );
}
