'use client';

import { SoundProvider } from '@/components/sound/sound-provider';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, ScrollText } from 'lucide-react';
import { isCampaignDm, isSectionVisible } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { useCampaignAccess } from '@/hooks/use-campaign-access';
import { useCampaign, useCampaignGrimoire, useMaps } from '@/lib/queries';
import { Skeleton } from '@/components/ui/skeleton';
import { DiceButton } from '@/components/dice/dice-button';
import { DiceLogLayout } from '@/components/dice/dice-log';
import { DiceOverlayProvider } from '@/components/dice/dice-overlay';
import { LiveProvider } from '@/lib/live/live-provider';
import { LivePresenceReport, PresenceBar } from '@/components/live/presence-bar';

const TABLE_PRESENCE = { tab: 'table' } as const;
import { MapTab, initialMapId } from '@/components/map/map-tab';
import { useTavernTheme } from '@/components/tavern/tavern-theme';
import { RefProvider } from '@/components/refs/ref-context';
import { TrackerNow } from '@/components/campaign-tracker';
import { SheetWindows } from '@/components/character/sheet-window';
import { TableSheetCard, useSheetPreview } from '@/components/character/table-sheet';
import { BookWindows, TableBook, useTableBooks, visibleBooks } from '@/components/map/table-books';
import { DocumentsButton, DocumentsWindow, TableDocItem, openTableDocument, tableDocumentShown, useTableDocuments, type TableDocKind } from '@/components/documents/table-documents';

/**
 * Zuerst die Karte: Kartenliste gleich mit der Kampagne holen und das Bild der ersten gezeigten Karte mit hoher Priorität
 * vorladen. true, sobald es da ist (oder es keins gibt bzw. nach 5 s) – erst dann lädt der Rest (Grimoire, 3D-Würfel, Bogen-Vorschau).
 */
function useMapFirst(campaignId: string, enabled: boolean): boolean {
    const maps = useMaps(campaignId, enabled);
    const [ready, setReady] = useState(false);
    const data = maps.data;
    const failed = maps.isError;
    useEffect(() => {
        if (ready) return;
        if (failed) { setReady(true); return; }
        const fallback = setTimeout(() => setReady(true), 5000);
        if (!data) return () => clearTimeout(fallback);
        const focusId = new URLSearchParams(window.location.search).get('map');
        const first = data.maps.find(m => m.id === initialMapId(campaignId, data.maps, focusId));
        // Kacheln laden ohnehin einzeln und mit Vorrang für die Bildmitte
        if (!first?.image || first.tiles) { setReady(true); return () => clearTimeout(fallback); }
        const image = new Image();
        image.fetchPriority = 'high';
        image.src = first.image;
        let cancelled = false;
        image.decode().catch(() => undefined).then(() => { if (!cancelled) setReady(true); });
        return () => { cancelled = true; clearTimeout(fallback); };
    }, [data, failed, ready, campaignId]);
    return ready;
}

/**
 * Karten einer Kampagne im eigenen Browser-Tab (z. B. für einen zweiten Bildschirm): alles wie im Reiter „Karten“,
 * die Karte liegt auf dem Tisch und füllt das Fenster, hell/dunkel wie die Startseite. `?map=<id>` wählt die Karte. Questbretter öffnen sich auf der Kampagnenseite.
 */
export default function MapPage() {
    const campaignId = useParams().id as string;
    const router = useRouter();
    const { t } = useI18n();
    useTavernTheme();
    const { user, campaign, loading } = useCampaignAccess(campaignId);
    const mapFirst = useMapFirst(campaignId, !!user);
    // Grimoire (nur für Verweise) erst nach der Karte
    const grimoire = useCampaignGrimoire(campaignId, !!campaign?.grimoireId && mapFirst).data ?? null;
    // Tageszeit/Wetter am Tisch aktuell halten
    useCampaign(campaignId, !!user, true);
    const [sheetOpen, setSheetOpen] = useState(false);
    const [combatPage, setCombatPage] = useState<{ username: string; n: number } | null>(null);
    const isMember = !!campaign && !!user && !isCampaignDm(campaign, user.username);
    const preview = useSheetPreview(campaignId, isMember && mapFirst ? user!.username : undefined);
    const [focus, setFocus] = useState<{ id: string; at: number } | null>(null);
    // Bücher auf den Beistelltischen (Notizen & Bücher, NPCs & Monster)
    const books = useTableBooks(campaignId, user?.username ?? '');
    const docWindow = useTableDocuments(campaignId, user?.username ?? '');
    const [topBook, setTopBook] = useState<string>('');
    useEffect(() => {
        const id = new URLSearchParams(window.location.search).get('map');
        if (id) setFocus({ id, at: Date.now() });
    }, []);

    const isDm = !!campaign && !!user && isCampaignDm(campaign, user.username);
    const sees = (section: 'maps' | 'quests' | 'documents' | 'privateNote') => isDm || (!!campaign && !!user && isSectionVisible(campaign.tabSettings, section, user.username));
    const campaignPath = `/campaigns/${encodeURIComponent(campaignId)}`;

    // Ohne Grimoire oder vom DM ausgeblendet: zurück zur Kampagne
    const unavailable = !!campaign && (!campaign.grimoireId || !sees('maps'));
    useEffect(() => { if (unavailable) router.replace(campaignPath); }, [unavailable, router, campaignPath]);

    if (loading || !campaign || !user || unavailable) return <main className="p-4"><Skeleton className="h-[80dvh] w-full rounded-lg" /></main>;

    // Immer derselbe Tab, damit nicht jeder Klick einen neuen öffnet
    const openQuestboard = (boardId: string, questId?: string) => {
        const query = new URLSearchParams({ board: boardId, ...(questId ? { quest: questId } : {}) });
        window.open(`${campaignPath}?${query}`, `tavern-campaign-${campaignId}`);
    };

    // Charakterbogen: eigener Charakter, der DM wählt im Fenster
    const me = campaign.invitedUsernames?.find(p => p.username === user.username);
    const sheetName = isDm ? t('Character sheets') : me?.characterName || user.username;
    const sheetImage = isDm ? null : me?.characterImage || null;
    const shownBooks = visibleBooks(campaign, user.username);
    // Dokumente (Chronik): nur mit Grimoire; „Meine Notiz“ nur für Spieler
    const showSharedDocs = !!campaign.grimoireId && sees('documents');
    const showPrivateNote = !!campaign.grimoireId && !isDm && sees('privateNote');
    const openDoc = (kind: TableDocKind) => {
        if (!docWindow.state) return;
        docWindow.update(openTableDocument(docWindow.state, kind));
        setTopBook('documents');
    };
    const docItem = (kind: TableDocKind, shown: boolean) => shown && docWindow.state
        ? <TableDocItem kind={kind} open={tableDocumentShown(docWindow.state, kind)} onOpen={() => openDoc(kind)} />
        : undefined;
    const book = (kind: 'notes' | 'bestiary') => shownBooks.includes(kind)
        ? <TableBook kind={kind} open={!!books.state?.[kind].open} onOpen={() => { books.open(kind); setTopBook(kind); }} />
        : undefined;

    return (
        <LiveProvider campaignId={campaignId}>
        <SoundProvider campaignId={campaignId}>
        <DiceOverlayProvider campaignId={campaignId} place="table" deferEngine={!mapFirst}>
            <DiceLogLayout campaignId={campaignId} enabled>
            <main className="flex min-h-dvh flex-col lg:h-dvh" data-testid="map-page">
                <LivePresenceReport part="page" where={TABLE_PRESENCE} />
                <RefProvider campaign={campaign} grimoire={grimoire}>
                    <MapTab campaign={campaign} onOpenQuestboard={sees('quests') ? openQuestboard : undefined} focus={focus} standalone
                        onOpenCombatPage={username => setCombatPage(prev => ({ username, n: (prev?.n ?? 0) + 1 }))}
                        sheet={<TableSheetCard name={sheetName} image={sheetImage} preview={preview} open={sheetOpen} onOpen={() => setSheetOpen(true)} />}
                        sides={{ left: book('notes'), right: book('bestiary'), docs: docItem('documents', showSharedDocs), note: docItem('private', showPrivateNote) }}
                        lead={<>
                            <Link href={campaignPath} title={t('Back to the campaign')} className="inline-flex min-h-9 max-w-52 items-center gap-1 text-sm font-semibold hover:underline">
                                <ArrowLeft className="h-4 w-4 shrink-0" /><span className="truncate">{campaign.name}</span>
                            </Link>
                            <TrackerNow campaign={campaign} />
                            <PresenceBar />
                            {(showSharedDocs || showPrivateNote) && docWindow.state && (
                                <DocumentsButton open={docWindow.state.open} onOpen={() => { docWindow.update({ open: true }); setTopBook('documents'); }} />
                            )}
                            {/* Ohne Tisch (schmale Fenster) gibt es das Blatt nicht */}
                            <button type="button" onClick={() => setSheetOpen(true)} data-testid="sheet-open"
                                className="inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-sm font-semibold hover:bg-black/10 sm:hidden">
                                <ScrollText className="h-4 w-4" />{t('Character sheet')}
                            </button>
                        </>} />
                    <BookWindows campaign={campaign} books={shownBooks} state={books.state} update={books.update}
                        z={kind => (kind === topBook ? 46 : 45)} onFocus={setTopBook} />
                    {(showSharedDocs || showPrivateNote) && (
                        <DocumentsWindow campaign={campaign} isDm={isDm} showShared={showSharedDocs} showPrivate={showPrivateNote}
                            state={docWindow.state} update={docWindow.update} z={topBook === 'documents' ? 46 : 45} onFocus={() => setTopBook('documents')} />
                    )}
                </RefProvider>
            </main>
            </DiceLogLayout>
            <DiceButton campaignId={campaignId} username={user.username} isDm={isDm} />
            <SheetWindows campaign={campaign} viewer={user.username} isDm={isDm} open={sheetOpen} onOpenChange={setSheetOpen} combatPage={combatPage} />
        </DiceOverlayProvider>
        </SoundProvider>
        </LiveProvider>
    );
}
