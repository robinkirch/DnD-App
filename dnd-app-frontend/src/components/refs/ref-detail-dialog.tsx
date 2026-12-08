'use client';

import Image from 'next/image';
import type { Campaign, Grimoire, ResolvedRef } from '@tavern/shared';
import { MapPin, Coins } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { CardSelection } from '@/components/recipe-card';
import { useQuestLabels } from '@/components/questboard/quest-note';
import { useMonsters, useNotes, useQuestboards } from '@/lib/queries';
import { useI18n } from '@/context/i18n-context';
import { handleImageError } from '@/lib/image-expiry';
import { RichText } from './ref-editor';
import monsterplaceholder from '../../images/monster_placeholder.png';

interface Props {
    refData: ResolvedRef | null;
    campaign: Campaign;
    grimoire: Grimoire | null;
    onClose: () => void;
}

/** Detail-Fenster eines Verweises (Rezept, Monster/NPC, Notiz, Quest). Daten aus dem vorhandenen Query-Cache. */
export function RefDetailDialog({ refData, campaign, grimoire, onClose }: Props) {
    const type = refData?.type;
    const hasGrimoire = !!campaign.grimoireId;
    const monsters = useMonsters(campaign.id, hasGrimoire && type === 'monster');
    const notes = useNotes(campaign.id, hasGrimoire && type === 'note');
    const boards = useQuestboards(campaign.id, hasGrimoire && type === 'quest');
    const { t } = useI18n();
    const labels = useQuestLabels();

    const open = !!refData && type !== 'user';
    const close = (value: boolean) => { if (!value) onClose(); };

    if (type === 'recipe') {
        const recipe = grimoire?.recipes.find(r => r.id === refData!.id);
        return (
            <Dialog open={open} onOpenChange={close}>
                <DialogContent className="max-w-md p-0 overflow-hidden border-none bg-transparent shadow-none" data-testid="ref-detail">
                    <DialogTitle className="sr-only">{refData!.name}</DialogTitle>
                    {recipe
                        ? <CardSelection recipe={recipe} grimoire={grimoire} permissionLevel={recipe.permissionLevel ?? 'full'} canEdit={false} canOpenMore={false} />
                        : <NotFound name={refData!.name} />}
                </DialogContent>
            </Dialog>
        );
    }

    let body: React.ReactNode = null;
    let loading = false;
    if (type === 'monster') {
        loading = monsters.isPending;
        const monster = monsters.data?.find(m => m.id === refData!.id);
        if (monster) body = (
            <>
                <div className="relative h-48 w-full overflow-hidden rounded-md">
                    <Image onError={handleImageError} src={monster.image ?? monsterplaceholder} alt={monster.name} fill className="object-cover" />
                </div>
                <div className="flex flex-wrap gap-2">
                    <Badge variant="secondary">{monster.isNPC ? t('NPC') : t('Monster')}</Badge>
                    {monster.behavior && <Badge variant="outline">{t(monster.behavior as any)}</Badge>}
                    {monster.hitPoints != null && <Badge variant="outline" className="text-red-600">❤️ {monster.hitPoints} {t('HP')}</Badge>}
                </div>
                {monster.location && <p className="flex items-center gap-1 text-sm text-muted-foreground"><MapPin className="h-4 w-4" />{monster.location}</p>}
                {monster.description && <RichText markdown={monster.description} refs={monster.refs} />}
            </>
        );
    } else if (type === 'note') {
        loading = notes.isPending;
        const note = notes.data?.find(n => n.id === refData!.id);
        if (note) body = (
            <>
                {note.image && (
                    <div className="relative h-48 w-full overflow-hidden rounded-md">
                        <Image onError={handleImageError} src={note.image} alt={note.title} fill className="object-cover" />
                    </div>
                )}
                {note.location && <p className="flex items-center gap-1 text-sm text-muted-foreground"><MapPin className="h-4 w-4" />{note.location}</p>}
                {note.content && <RichText markdown={note.content} refs={note.refs} />}
                {note.tags?.length > 0 && <div className="flex flex-wrap gap-1">{note.tags.map(tag => <Badge key={tag} variant="outline">{tag}</Badge>)}</div>}
            </>
        );
    } else if (type === 'quest') {
        loading = boards.isPending;
        const board = boards.data?.find(b => b.quests.some(q => q.id === refData!.id));
        const quest = board?.quests.find(q => q.id === refData!.id);
        if (quest && board) body = (
            <>
                <div className="flex flex-wrap gap-2">
                    <Badge variant="secondary">{board.cityName}</Badge>
                    <Badge variant="outline">{labels.type(quest.type)}</Badge>
                    <Badge variant="outline">{labels.status(quest.status)}</Badge>
                </div>
                {quest.reward && <p className="flex items-center gap-1 text-sm font-semibold text-amber-600"><Coins className="h-4 w-4" />{quest.reward}</p>}
                {quest.description && <p className="whitespace-pre-wrap text-sm">{quest.description}</p>}
            </>
        );
    }

    return (
        <Dialog open={open} onOpenChange={close}>
            <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto" data-testid="ref-detail">
                <DialogHeader>
                    <DialogTitle className="font-headline text-2xl">{refData?.name}</DialogTitle>
                    <DialogDescription className="sr-only">{refData?.name}</DialogDescription>
                </DialogHeader>
                <div className="space-y-3">
                    {body ?? (loading ? <p className="text-sm text-muted-foreground animate-pulse">{t('Loading data...')}</p> : <NotFound name={refData?.name ?? ''} />)}
                </div>
            </DialogContent>
        </Dialog>
    );
}

function NotFound({ name }: { name: string }) {
    const { t } = useI18n();
    return <p className="rounded-md bg-background p-4 text-sm text-muted-foreground">{t('This entry no longer exists.')} ({name})</p>;
}
