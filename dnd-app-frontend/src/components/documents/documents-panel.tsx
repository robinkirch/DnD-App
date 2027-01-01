'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, FilePlus2, FileText, History, Lock, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { canManageDocument, documentDay, DOCUMENT_LIMITS, DOCUMENT_TIME_ZONE, type Campaign } from '@tavern/shared';
import type { CampaignDocument, DocumentVersion } from '@tavern/shared/schemas';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { errorText } from '@/lib/api-error';
import { queryKeys, useDocuments, useDocumentVersions, useInvalidate, usePrivateDocument } from '@/lib/queries';
import { createDocument, deleteDocument, getDocumentVersion, restoreDocumentVersion, updateDocument } from '@/lib/data-service';
import { colorOf } from '@/components/dice/dice-faces';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { LiveDocEditor, type DocPeer } from './live-editor';

/** Name und Schreibmarken-Farbe des Betrachters (Charaktername, sonst Username; Farbe = Würfelfarbe). */
export function useDocIdentity(campaign: Campaign) {
    const { user } = useAuth();
    const username = user?.username ?? '';
    const player = campaign.invitedUsernames?.find(p => p.username === username);
    return { username, name: player?.characterName || username, color: colorOf(campaign.invitedUsernames, username) };
}

const selectedKey = (campaignId: string) => `tavern-doc:${campaignId}`;

/** Unterreiter „Dokumente“: gemeinsame Dokumente der Spieler (der DM sieht freigegebene und schreibt mit). */
export function DocumentsPanel({ campaign, isDm }: { campaign: Campaign; isDm: boolean }) {
    const { t } = useI18n();
    const documents = useDocuments(campaign.id, !!campaign.grimoireId);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [creating, setCreating] = useState(false);
    const list = useMemo(() => [...(documents.data ?? [])].sort((a, b) => a.title.localeCompare(b.title)), [documents.data]);

    useEffect(() => {
        if (selectedId || list.length === 0) return;
        const remembered = typeof window === 'undefined' ? null : localStorage.getItem(selectedKey(campaign.id));
        setSelectedId(list.find(d => d.id === remembered)?.id ?? list[0].id);
    }, [list, selectedId, campaign.id]);
    const select = (id: string) => {
        setSelectedId(id);
        localStorage.setItem(selectedKey(campaign.id), id);
    };
    const selected = list.find(d => d.id === selectedId) ?? null;

    if (documents.isLoading) return <div className="cr-plain animate-pulse">{t('Loading data...')}</div>;

    return (
        <div data-testid="documents-panel">
            {!isDm && (
                <div className="mb-3 flex justify-end">
                    <Button className="cr-btn" onClick={() => setCreating(true)} data-testid="doc-new"
                        disabled={list.length >= DOCUMENT_LIMITS.perCampaign}>
                        <FilePlus2 className="h-4 w-4" />{t('New document')}
                    </Button>
                </div>
            )}
            {list.length === 0 ? (
                <div className="cr-plain py-16 text-center" data-testid="doc-empty">
                    <p className="text-muted-foreground">{isDm ? t('The players have not shared any documents with you yet.') : t('No documents yet. Create one and write together with your group.')}</p>
                </div>
            ) : (
                <div className="cr-split">
                    <nav aria-label={t('Documents')} className="cr-frame cr-scroll" data-testid="doc-list">
                        {list.map(doc => (
                            <button key={doc.id} type="button" onClick={() => select(doc.id)} aria-current={doc.id === selected?.id || undefined}
                                data-testid="doc-list-item" data-doc-title={doc.title} data-dm-visible={doc.dmVisible} className="cr-item doc-list-item">
                                {doc.dmVisible ? <FileText /> : <EyeOff />}
                                <span className="min-w-0">
                                    <b className="block truncate leading-tight">{doc.title}</b>
                                    <span className="text-sm">{doc.dmVisible ? t('With DM') : t('Without DM')}</span>
                                </span>
                            </button>
                        ))}
                    </nav>
                    <div className="min-w-0">
                        {selected && <DocumentView key={selected.id} campaign={campaign} doc={selected} isDm={isDm} onDeleted={() => setSelectedId(null)} />}
                    </div>
                </div>
            )}
            <NewDocumentDialog open={creating} onOpenChange={setCreating} campaignId={campaign.id} onCreated={doc => select(doc.id)} />
        </div>
    );
}

/** Unterreiter „Meine Notiz“: eine private Seite je Spieler, niemand sonst sieht sie (auch nicht der DM). */
export function PrivateNotePanel({ campaign }: { campaign: Campaign }) {
    const { t } = useI18n();
    const note = usePrivateDocument(campaign.id, !!campaign.grimoireId);
    if (note.isLoading) return <div className="cr-plain animate-pulse">{t('Loading data...')}</div>;
    if (!note.data) return <div className="cr-plain text-destructive">{t('The note could not be loaded.')}</div>;
    return (
        <div data-testid="private-note">
            <p className="cr-soft mb-2 flex items-center gap-1.5 text-sm"><Lock className="h-4 w-4" />{t('Only you can see this note – not even the DM.')}</p>
            <DocumentView campaign={campaign} doc={note.data} isDm={false} />
        </div>
    );
}

/** Ein Dokument: Kopf (Name, Freigabe, Versionen, Löschen), wer gerade drin ist, Editor. */
export function DocumentView({ campaign, doc, isDm, onDeleted, compact = false }: {
    campaign: Campaign;
    doc: CampaignDocument;
    isDm: boolean;
    onDeleted?: () => void;
    /** Im Fenster am Kartentisch: schmaler Kopf. */
    compact?: boolean;
}) {
    const { t } = useI18n();
    const { toast } = useToast();
    const invalidate = useInvalidate();
    const { showConfirm, confirmDialog } = useConfirmDialog();
    const identity = useDocIdentity(campaign);
    const [generation, setGeneration] = useState(doc.generation);
    const [peers, setPeers] = useState<DocPeer[]>([]);
    const [renaming, setRenaming] = useState<string | null>(null);
    const [versionsOpen, setVersionsOpen] = useState(false);
    const manage = canManageDocument({ kind: doc.kind, ownerUsername: null, dmVisible: doc.dmVisible }, { username: identity.username, isDm });

    useEffect(() => { if (doc.generation > generation) setGeneration(doc.generation); }, [doc.generation, generation]);

    const refresh = useCallback(() => {
        invalidate(doc.kind === 'private' ? queryKeys.privateDocument(campaign.id) : queryKeys.documents(campaign.id));
        invalidate(queryKeys.documentVersions(campaign.id, doc.id));
    }, [invalidate, campaign.id, doc.id, doc.kind]);
    const onReload = useCallback((next: number) => { setGeneration(next); refresh(); }, [refresh]);

    const patch = async (input: { title?: string; dmVisible?: boolean }) => {
        try {
            await updateDocument(campaign.id, doc.id, input);
            refresh();
        } catch (error) {
            toast({ variant: 'destructive', title: t('Could not save the document.'), description: errorText(error) });
        }
    };
    const rename = async () => {
        const title = renaming?.trim();
        setRenaming(null);
        if (title && title !== doc.title) await patch({ title });
    };
    const remove = () => showConfirm(t('Delete document'), t('Delete "{{title}}" for everyone? Its versions are deleted as well.', { title: doc.title }), t('Document deleted'), async () => {
        await deleteDocument(campaign.id, doc.id);
        refresh();
        onDeleted?.();
    });

    return (
        <div className={cn(compact ? 'h-full' : 'cr-pan')} data-testid="doc-view" data-doc-id={doc.id} data-doc-kind={doc.kind}>
            <div className={cn('flex flex-col gap-2', compact ? 'h-full' : 'cr-in min-h-[24rem]')}>
                {confirmDialog}
                {!compact && (
                    <div className="flex flex-wrap items-center gap-2">
                        {renaming !== null ? (
                            <Input autoFocus value={renaming} maxLength={DOCUMENT_LIMITS.title} className="h-8 max-w-xs" data-testid="doc-title-input"
                                onChange={e => setRenaming(e.target.value)} onBlur={rename}
                                onKeyDown={e => { if (e.key === 'Enter') void rename(); if (e.key === 'Escape') setRenaming(null); }} />
                        ) : (
                            <h3 className="text-lg font-bold" data-testid="doc-title">{doc.kind === 'private' ? t('My note') : doc.title}</h3>
                        )}
                        {manage && renaming === null && (
                            <button type="button" className="doc-tool" title={t('Rename')} aria-label={t('Rename')} data-testid="doc-rename" onClick={() => setRenaming(doc.title)}>
                                <Pencil className="h-4 w-4" />
                            </button>
                        )}
                        <span className="flex-1" />
                        {manage && (
                            <label className="flex items-center gap-2 text-sm">
                                <Switch checked={doc.dmVisible} onCheckedChange={value => patch({ dmVisible: value })} data-testid="doc-dm-visible" />
                                {doc.dmVisible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                                {t('Visible to the DM')}
                            </label>
                        )}
                        <Button variant="outline" size="sm" className="cr-btn" onClick={() => setVersionsOpen(true)} data-testid="doc-versions-open">
                            <History className="h-4 w-4" />{t('Versions')}
                        </Button>
                        {manage && (
                            <Button variant="outline" size="sm" className="cr-btn" onClick={remove} data-testid="doc-delete" aria-label={t('Delete document')}>
                                <Trash2 className="h-4 w-4" />
                            </Button>
                        )}
                    </div>
                )}
                {peers.length > 0 && (
                    <div className="doc-peers" data-testid="doc-peers" aria-label={t('In the document right now')}>
                        <span className="cr-soft text-xs">{t('In the document right now')}:</span>
                        {peers.map(peer => (
                            <span key={peer.client} className="doc-peer" data-testid="doc-peer" data-name={peer.name} data-focusing={peer.focusing}
                                style={{ '--peer': peer.color } as React.CSSProperties}>{peer.name}</span>
                        ))}
                    </div>
                )}
                <div className="min-h-0 flex-1 rounded-md border border-border bg-background/60">
                    <LiveDocEditor key={`${doc.id}:${generation}`} campaignId={campaign.id} docId={doc.id} generation={generation}
                        name={identity.name} color={identity.color} onPeers={setPeers} onReload={onReload} />
                </div>
                {compact && (
                    <div className="flex justify-end">
                        <Button variant="ghost" size="sm" onClick={() => setVersionsOpen(true)} data-testid="doc-versions-open"><History className="h-4 w-4" />{t('Versions')}</Button>
                    </div>
                )}
            </div>
            <VersionsDialog open={versionsOpen} onOpenChange={setVersionsOpen} campaign={campaign} doc={doc} onRestored={onReload} />
        </div>
    );
}

export function NewDocumentDialog({ open, onOpenChange, campaignId, onCreated }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    campaignId: string;
    onCreated: (doc: CampaignDocument) => void;
}) {
    const { t } = useI18n();
    const { toast } = useToast();
    const invalidate = useInvalidate();
    const [title, setTitle] = useState('');
    const [dmVisible, setDmVisible] = useState(true);
    const [busy, setBusy] = useState(false);
    useEffect(() => { if (open) { setTitle(''); setDmVisible(true); } }, [open]);

    const submit = async () => {
        if (!title.trim() || busy) return;
        setBusy(true);
        try {
            const doc = await createDocument(campaignId, { title: title.trim(), dmVisible });
            invalidate(queryKeys.documents(campaignId));
            onCreated(doc);
            onOpenChange(false);
        } catch (error) {
            toast({ variant: 'destructive', title: t('Could not create the document.'), description: errorText(error) });
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent data-testid="doc-new-dialog">
                <DialogHeader>
                    <DialogTitle>{t('New document')}</DialogTitle>
                    <DialogDescription>{t('Everyone in the group can write in it at the same time.')}</DialogDescription>
                </DialogHeader>
                <div className="space-y-3">
                    <div className="space-y-1">
                        <Label htmlFor="doc-new-title">{t('Title')}</Label>
                        <Input id="doc-new-title" autoFocus value={title} maxLength={DOCUMENT_LIMITS.title} data-testid="doc-new-title"
                            onChange={e => setTitle(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void submit(); }} />
                    </div>
                    <label className="flex items-center gap-2 text-sm">
                        <Checkbox checked={dmVisible} onCheckedChange={value => setDmVisible(value === true)} data-testid="doc-new-dm-visible" />
                        {t('Visible to the DM')}
                    </label>
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>{t('Cancel')}</Button>
                    <Button onClick={submit} disabled={!title.trim() || busy} data-testid="doc-new-submit">{t('Create')}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

/** Versionen der letzten drei Tage mit Änderungen: ansehen und zurückholen. */
function VersionsDialog({ open, onOpenChange, campaign, doc, onRestored }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    campaign: Campaign;
    doc: CampaignDocument;
    onRestored: (generation: number) => void;
}) {
    const { t, language: locale } = useI18n();
    const { toast } = useToast();
    const versions = useDocumentVersions(campaign.id, doc.id, open);
    const [viewing, setViewing] = useState<{ version: DocumentVersion; state: string } | null>(null);
    const [busy, setBusy] = useState(false);
    const identity = useDocIdentity(campaign);
    useEffect(() => { if (!open) setViewing(null); }, [open]);

    const days = useMemo(() => {
        const groups = new Map<string, DocumentVersion[]>();
        for (const version of [...(versions.data ?? [])].sort((a, b) => b.createdAt - a.createdAt)) {
            const day = documentDay(version.createdAt, DOCUMENT_TIME_ZONE);
            groups.set(day, [...(groups.get(day) ?? []), version]);
        }
        return [...groups.entries()];
    }, [versions.data]);

    const dayLabel = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
    const time = (ms: number) => new Date(ms).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

    const view = async (version: DocumentVersion) => {
        try {
            const full = await getDocumentVersion(campaign.id, doc.id, version.id);
            setViewing({ version, state: full.state });
        } catch (error) {
            toast({ variant: 'destructive', title: t('Could not load the version.'), description: errorText(error) });
        }
    };
    const restore = async () => {
        if (!viewing || busy) return;
        setBusy(true);
        try {
            const restored = await restoreDocumentVersion(campaign.id, doc.id, viewing.version.id);
            onRestored(restored.generation);
            onOpenChange(false);
            toast({ title: t('Version restored') });
        } catch (error) {
            toast({ variant: 'destructive', title: t('Could not restore the version.'), description: errorText(error) });
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-3xl" data-testid="doc-versions">
                <DialogHeader>
                    <DialogTitle>{t('Versions')}</DialogTitle>
                    <DialogDescription>{t('A version is saved after 10 minutes of writing or 10 minutes after the last change. Versions of the last three days with changes are kept.')}</DialogDescription>
                </DialogHeader>
                {viewing ? (
                    <div className="space-y-3" data-testid="doc-version-preview">
                        <p className="text-sm font-medium">{dayLabel(documentDay(viewing.version.createdAt, DOCUMENT_TIME_ZONE))}, {time(viewing.version.createdAt)}</p>
                        <div className="max-h-[55vh] overflow-auto rounded-md border border-border">
                            <LiveDocEditor key={viewing.version.id} campaignId={campaign.id} docId={doc.id} generation={doc.generation}
                                name={identity.name} color={identity.color} staticState={viewing.state} onReload={() => undefined} testId="doc-version-editor" />
                        </div>
                        <DialogFooter>
                            <Button variant="outline" onClick={() => setViewing(null)} data-testid="doc-version-back">{t('Back')}</Button>
                            <Button onClick={restore} disabled={busy} data-testid="doc-version-restore"><RotateCcw className="h-4 w-4" />{t('Restore this version')}</Button>
                        </DialogFooter>
                    </div>
                ) : versions.isLoading ? (
                    <p className="animate-pulse">{t('Loading data...')}</p>
                ) : days.length === 0 ? (
                    <p className="text-muted-foreground" data-testid="doc-versions-empty">{t('No versions yet.')}</p>
                ) : (
                    <div className="max-h-[60vh] space-y-4 overflow-auto">
                        {days.map(([day, list]) => (
                            <section key={day} data-testid="doc-version-day" data-day={day}>
                                <h4 className="mb-1 text-sm font-semibold">{dayLabel(day)}</h4>
                                <ul className="space-y-1">
                                    {list.map(version => (
                                        <li key={version.id} className="flex items-center gap-3 rounded border border-border px-3 py-1.5" data-testid="doc-version">
                                            <span className="tabular-nums">{time(version.createdAt)}</span>
                                            <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
                                                {version.beforeRestore ? t('Before restoring') : version.authors.join(', ')}
                                            </span>
                                            <Button size="sm" variant="outline" onClick={() => view(version)} data-testid="doc-version-view">{t('View')}</Button>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        ))}
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
