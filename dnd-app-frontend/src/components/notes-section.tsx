'use client';
import { useMemo, useState } from 'react';
import { handleImageError } from '@/lib/image-expiry';
import { queryKeys, useInvalidate, useNotes } from '@/lib/queries';
import { errorText } from '@/lib/api-error';
import type { Campaign, Note } from '@/lib/types';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { deleteNote, saveNote } from '@/lib/data-service';
import { useToast } from '@/hooks/use-toast';
import { Button } from './ui/button';
import { PageHead } from './character/sheet-art';
import { BookMarked, PlusCircle, Trash2, Pencil, MapPin, ScanSearch, StickyNote, Eye, EyeOff } from 'lucide-react';
import { NoteFormDialog } from './dialogs/note-form-dialog';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './ui/card';
import Image from 'next/image';
import { Badge } from './ui/badge';
import { ListBody, ListToolbar, NameCell, TileContent, useList } from './list/list-view';
import { thumbnailUrl } from '@/lib/image-url';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from './ui/dialog';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { Skeleton } from './ui/skeleton';
import { RichText } from './refs/ref-editor';
import { isCampaignDm, markdownPlainText, markdownSearchText } from '@tavern/shared';

interface NotesSectionProps {
    campaign: Campaign;
}

export function NotesSection({ campaign }: NotesSectionProps) {
    const { user } = useAuth();
    const { t } = useI18n();
    const { toast } = useToast();

    const [isFormOpen, setFormOpen] = useState(false);
    const [editingNote, setEditingNote] = useState<Note | null>(null);
    const [detailId, setDetailId] = useState<string | null>(null);
    const isDm = isCampaignDm(campaign, user?.username);

    // Ohne Grimoire gibt es keine Inhalte-DB (Backend: 404).
    const notes = useNotes(campaign.id, !!campaign.grimoireId).data ?? null;
    const invalidate = useInvalidate();
    const reloadNotes = () => invalidate(queryKeys.notes(campaign.id));

    const handleOpenForm = (note?: Note) => {
        setEditingNote(note || null);
        setDetailId(null);
        setFormOpen(true);
    };

    const handleSaveNote = async (noteData: Omit<Note, 'id' | 'creatorUsername'>) => {
        if (!user || !campaign.grimoireId) return;

        try {
            const noteToSave: Note = editingNote 
                ? { ...editingNote, ...noteData }
                : { 
                    id: `note-${Date.now()}`, 
                    creatorUsername: user.username, 
                    ...noteData 
                };

            await saveNote(campaign.id, noteToSave);

            await reloadNotes();
            setFormOpen(false);
            toast({ title: t('Success') });
        } catch (error) {
            toast({ title: t('Error'), description: errorText(error), variant: 'destructive' });
        }
    };

    const { showConfirm, confirmDialog } = useConfirmDialog();

    /** Nur DM: Notiz sofort verbergen bzw. aufdecken. */
    const toggleHidden = async (note: Note) => {
        try {
            await saveNote(campaign.id, { ...note, hidden: !note.hidden });
            await reloadNotes();
            toast({ title: note.hidden ? t('The note is now visible to players') : t('The note is hidden from players') });
        } catch (error) {
            toast({ title: t('Error'), description: errorText(error), variant: 'destructive' });
        }
    };

    const handleDeleteNote = async (noteId: string) => {
        if (!user || !campaign.grimoireId) return;
        showConfirm(
            t('Delete Note'),
            t('Are you sure you want to delete this note? This cannot be undone.'),
            t('Note Removed'),
            async () => {
                await deleteNote(campaign.id, noteId);
                await reloadNotes();
            }
        ); 
    };

    // Neueste zuerst
    const items = useMemo(() => [...notes ?? []].reverse(), [notes]);
    const list = useList<Note>({
        id: 'notes',
        items,
        defaultOrder: t('Newest first'),
        matcher: term => note => note.title.toLowerCase().includes(term) || markdownSearchText(note.content).includes(term)
            || note.location.toLowerCase().includes(term) || note.tags.some(tag => tag.toLowerCase().includes(term)),
        filters: [
            { key: 'tag', label: t('Tags'), values: n => n.tags },
            { key: 'location', label: t('Place'), values: n => [n.location] },
            { key: 'creator', label: t('Added by'), values: n => [n.creatorName || n.creatorUsername] },
            ...(isDm ? [{
                key: 'visibility', label: t('Visibility'),
                options: [{ value: 'hidden', label: t('Hidden from players') }, { value: 'visible', label: t('Visible to players') }],
                values: (n: Note) => [n.hidden ? 'hidden' : 'visible'],
            }] : []),
        ],
        columns: [
            {
                key: 'title', label: t('Title'), sort: n => n.title,
                cell: n => <span className="flex items-center gap-2"><NameCell name={n.title} fallback={<StickyNote className="h-4 w-4" />} muted={n.hidden}
                    image={n.image ? <img src={thumbnailUrl(n.image)} onError={handleImageError} alt="" loading="lazy" className="h-full w-full object-cover" /> : undefined} />{n.hidden && dmOnly}</span>,
            },
            { key: 'location', label: t('Place'), className: 'hidden sm:table-cell', sort: n => n.location, cell: n => n.location },
            { key: 'tags', label: t('Tags'), className: 'hidden md:table-cell', sort: n => n.tags.join(', '), cell: n => <span className="flex flex-wrap gap-1">{n.tags.map(tag => <Badge key={tag} variant="secondary">{tag}</Badge>)}</span> },
        ],
    });

    const dmOnly = <Badge className="shrink-0 gap-1 border-transparent bg-[hsl(25_40%_16%)] px-2 py-0 text-[11px] uppercase tracking-wide text-[hsl(45_80%_92%)] hover:bg-[hsl(25_40%_16%)]" data-testid="note-dm-only"><EyeOff className="h-3 w-3" />{t('DM only')}</Badge>;

    if (notes === null) {
        return (
			<div className="min-h-screen flex flex-col">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    <Skeleton className="h-96 rounded-lg" />
                    <Skeleton className="h-96 rounded-lg" />
                    <Skeleton className="h-96 rounded-lg" />
                </div>
			</div>
		);
    }

    const actions = (note: Note) => (note.creatorUsername === user?.username || isDm) && (
        <div className="flex gap-1">
            {isDm && (
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => void toggleHidden(note)} data-testid="note-visibility-toggle" data-hidden={note.hidden ? '' : undefined}
                    aria-label={note.hidden ? t('Reveal to players') : t('Hide from players')} title={note.hidden ? t('Reveal to players') : t('Hide from players')}>
                    {note.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
            )}
            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t('Edit')} onClick={() => handleOpenForm(note)}><Pencil className="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" aria-label={t('Delete')} onClick={() => handleDeleteNote(note.id)}><Trash2 className="h-4 w-4" /></Button>
        </div>
    );

    /** Karte im Detailraster und als geöffneter Eintrag. */
    const card = (note: Note) => (
        <Card key={note.id} className={`flex flex-col ${note.hidden ? 'border-dashed' : ''}`} data-testid="note-card" data-hidden={note.hidden ? '' : undefined}>
            {note.image && (
                <Dialog>
                    <DialogTrigger asChild>
                        <button className="relative h-48 w-full cursor-pointer overflow-hidden rounded-t-lg group">
                            <Image onError={handleImageError}
                                src={note.image} 
                                alt={note.title} 
                                fill 
                                className="object-cover transition-transform duration-300 group-hover:scale-105" 
                                loading="lazy"
                            />
                            <ScanSearch className="absolute right-2 top-2 h-7 w-7 rounded bg-background/70 p-1" />
                        </button>
                    </DialogTrigger>
                    <DialogContent className="max-w-4xl h-auto p-2">
                        <div className="relative w-full h-[80vh]">
                            <Image onError={handleImageError} src={note.image} alt={note.title} fill className="object-contain rounded-md" />
                        </div>
                    </DialogContent>
                </Dialog>
            )}
            <CardHeader>
                <div className="flex justify-between items-start">
                    <CardTitle className={`font-headline text-2xl ${note.hidden ? 'opacity-70' : ''}`}>{note.title}</CardTitle>
                    {note.hidden && dmOnly}
                </div>
                <CardDescription className="flex items-center gap-2 pt-1 text-xs">
                    <MapPin className="h-4 w-4" />
                    <span>{note.location}</span>
                </CardDescription>
            </CardHeader>
            <CardContent className="flex-grow">
                {note.content && <RichText markdown={note.content} refs={note.refs} />}
            </CardContent>
            <CardFooter className="flex-col items-start gap-4 mt-4">
                 <div className="flex flex-wrap gap-2">
                    {note.tags.map(tag => (
                        <Badge key={tag} variant="secondary">{tag}</Badge>
                    ))}
                 </div>
                 <div className="flex justify-between items-center w-full">
                    <p className="text-xs text-muted-foreground">{t('Added by')}: {note.creatorName || note.creatorUsername}</p>
                    {actions(note)}
                 </div>
            </CardFooter>
        </Card>
    );

    return (
        <>
            {confirmDialog}
            <NoteFormDialog
                isOpen={isFormOpen}
                onOpenChange={setFormOpen}
                onSave={handleSaveNote}
                note={editingNote}
                isDm={isDm}
            />
            <div>
                <PageHead icon={BookMarked} title={t('Books & Notes')}><Button className="cr-btn" onClick={() => handleOpenForm()}><PlusCircle className="h-4 w-4"/>{t('Add Note')}</Button></PageHead>
                <ListToolbar
                    list={list}
                    placeholder={t('Search by title, content, location, or tag...')}
                />

                {list.visible.length > 0 ? (
                    <ListBody list={list} rowKey={n => n.id} rowName={n => n.title} opened={detailId} onOpen={setDetailId} actions={actions}
                        tile={n => <TileContent name={n.title} image={n.image ? thumbnailUrl(n.image) : undefined} fallback={<StickyNote />} muted={n.hidden}
                            meta={<>{n.hidden && dmOnly}{n.location && <span>{n.location}</span>}{n.tags.map(tag => <Badge key={tag} variant="outline">{tag}</Badge>)}</>}
                            text={markdownPlainText(n.content)} />}
                        detail={n => card(n)}
                        card={n => card(n)} />
                ) : (
                    <div className="cr-plain text-center py-16">
                        <p className="text-muted-foreground">{list.isFiltered ? t('No notes match your search.') : t('No notes have been added yet. Add the first one!')}</p>
                    </div>
                )}
            </div>
        </>
    );
}
