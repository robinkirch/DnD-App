'use client';
import { useState } from 'react';
import { handleImageError } from '@/lib/image-expiry';
import { queryKeys, useDamageTypes, useInvalidate, useMonsters } from '@/lib/queries';
import { errorText } from '@/lib/api-error';
import type { Campaign, Monster, DamageType } from '@/lib/types';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { deleteMonster, saveMonster } from '@/lib/data-service';
import { useToast } from '@/hooks/use-toast';
import { Button } from './ui/button';
import { PageHead } from './character/sheet-art';
import { Swords, PlusCircle, Trash2, Pencil, Skull } from 'lucide-react';
import { CreatureLibrary } from '@/components/creatures/creature-library';
import { MonsterFormDialog } from './dialogs/monster-form-dialog';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './ui/card';
import Image from 'next/image';
import { Badge } from './ui/badge';
import { ListBody, ListToolbar, NameCell, TileContent, useList } from './list/list-view';
import { thumbnailUrl } from '@/lib/image-url';
import monsterplaceholder from '../images/monster_placeholder.png'
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { isCampaignDm, markdownPlainText, markdownSearchText } from '@tavern/shared';
import { RichText } from './refs/ref-editor';
import { logger } from '@/lib/logger';

const log = logger.scope('bestiary');

interface BestiaryProps {
    campaign: Campaign;
}

export function Bestiary({ campaign }: BestiaryProps) {
    const { user } = useAuth();
    const { t } = useI18n();
    const { toast } = useToast();
    // DM oder Spieler mit „Bestiarium bearbeiten“: auch fremde Einträge ändern/löschen
    const isDm = isCampaignDm(campaign, user?.username);
    const canEditAll = isDm
        || (!!user && campaign.userPermissions?.[user.username]?.canEditBestiary === true);

    const [isFormOpen, setFormOpen] = useState(false);
    const [libraryOpen, setLibraryOpen] = useState(false);
    const [editingMonster, setEditingMonster] = useState<Monster | null>(null);
    const [detailId, setDetailId] = useState<string | null>(null);

    // Ohne Grimoire gibt es keine Inhalte-DB (Backend: 404).
    const hasGrimoire = !!campaign.grimoireId;
    const bestiary = useMonsters(campaign.id, hasGrimoire).data ?? null;
    const damageTypes: DamageType[] = useDamageTypes(campaign.id, hasGrimoire).data ?? [];
    const invalidate = useInvalidate();
    const reloadMonsters = () => invalidate(queryKeys.monsters(campaign.id));

    const handleOpenForm = (monster?: Monster) => {
        setEditingMonster(monster || null);
        setDetailId(null);
        setFormOpen(true);
    };

    const handleSaveMonster = async (monsterData: Omit<Monster, 'id' | 'creatorUsername'>) => {
        if (!user || !campaign.grimoireId) return;

        try {
            const monsterToSave: Monster = editingMonster 
                ? { ...editingMonster, ...monsterData }
                : { 
                    id: `monster-${Date.now()}`, 
                    creatorUsername: user.username, 
                    ...monsterData 
                } as Monster;

            await saveMonster(campaign.id, monsterToSave);

            await reloadMonsters();
            setFormOpen(false);
            
            toast({ title: editingMonster ? t('Monster Updated') : t('Monster Added') });
        } catch (error) {
            toast({ title: t('Error'), description: errorText(error), variant: 'destructive' });
        }
    };

    const { showConfirm, confirmDialog } = useConfirmDialog();

    const handleDeleteMonster = async (monsterId: string) => {
        if (!user || !campaign.grimoireId) return;
        showConfirm(
            t('Delete Monster'),
            t('Are you sure you want to remove this creature from the bestiary?'),
            t('Monster Removed'),
            async () => {
                await deleteMonster(campaign.id, monsterId);
                await reloadMonsters();
            }
        );
    }

    const formatDamageTypes = (ids: number[] = []) => {
        if (!ids || ids.length === 0) return null;

        if (!Array.isArray(ids)) {
            log.warn('Expected array for damage types', { ids });
            return "";
        }

        return ids
            .map(id => {
                const dt = damageTypes.find(d => d.id === id);
                if (!dt) return null;
                const name = t(dt.name as any);
                const category = dt.category !== 'special' ? ` (${t(dt.category as any)})` : '';
                return `${name}${category}`;
            })
            .filter(Boolean)
            .join(', ');
    };

    const getBehaviorVariant = (behavior: Monster['behavior']): 'destructive' | 'secondary' | 'default' => {
        switch (behavior) {
            case 'aggressive': return 'destructive';
            case 'neutral': return 'secondary';
            case 'friendly': return 'default';
            default: return 'secondary';
        }
    }

    const list = useList<Monster>({
        id: 'bestiary',
        items: bestiary ?? [],
        matcher: term => monster => monster.name.toLowerCase().includes(term)
            || markdownSearchText(monster.description).includes(term) || !!monster.location?.toLowerCase().includes(term),
        filters: [
            { key: 'type', label: t('Type'), options: [{ value: 'monster', label: t('Monster') }, { value: 'npc', label: t('NPC') }], values: m => [m.isNPC ? 'npc' : 'monster'] },
            { key: 'behavior', label: t('Behavior'), options: (['aggressive', 'neutral', 'friendly'] as const).map(value => ({ value, label: t(value) })), values: m => [m.behavior] },
            { key: 'location', label: t('Place'), values: m => [m.location ?? ''] },
        ],
        columns: [
            {
                key: 'name', label: t('Name'), sort: m => m.name,
                cell: m => <NameCell name={m.name} fallback={null} image={<img src={m.image ? thumbnailUrl(m.image) : monsterplaceholder.src} onError={handleImageError} alt="" loading="lazy" className="h-full w-full object-cover" />} />,
            },
            { key: 'type', label: t('Type'), sort: m => m.isNPC ? t('NPC') : t('Monster'), cell: m => m.isNPC ? t('NPC') : t('Monster') },
            { key: 'behavior', label: t('Behavior'), className: 'hidden sm:table-cell', sort: m => m.behavior && t(m.behavior), cell: m => m.behavior && <Badge variant={getBehaviorVariant(m.behavior)}>{t(m.behavior)}</Badge> },
            { key: 'hp', label: t('HP'), className: 'hidden sm:table-cell', sort: m => m.hitPoints, cell: m => m.hitPoints },
            { key: 'location', label: t('Place'), className: 'hidden md:table-cell', sort: m => m.location, cell: m => m.location },
        ],
    });

    const actions = (monster: Monster) => (monster.creatorUsername === user?.username || canEditAll) && (
        <div className="flex gap-1">
            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t('Edit')} onClick={() => handleOpenForm(monster)}><Pencil className="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" aria-label={t('Delete')} onClick={() => handleDeleteMonster(monster.id)}><Trash2 className="h-4 w-4" /></Button>
        </div>
    );

    /** Karte im Detailraster und (`open`) als geöffneter Eintrag. */
    const card = (monster: Monster, open = false) => (
        <Card key={monster.id} className="flex flex-col shadow-sm hover:shadow-md transition-shadow relative">
            <div className="relative h-48 w-full">
                <Image onError={handleImageError} src={monster.image ?? monsterplaceholder} alt={monster.name} fill className="object-cover rounded-t-lg" />
                <Badge variant="secondary" className="absolute top-2 left-2"style={{ backgroundColor: "hsla(196.8, 100%, 25.9%, 0.97)", color: 'white' }}>
                    {monster.isNPC ? t('NPC') : t('Monster')}
                </Badge>
            </div>
            
            <CardHeader className="pb-2">
                <div className="flex justify-between items-start">
                    <CardTitle className="font-headline text-xl">{monster.name}</CardTitle>
                    <div>
                    <Badge variant={getBehaviorVariant(monster.behavior)}>{t(monster.behavior as any)}</Badge>
                    {monster.location && (
                        <Badge variant="outline" className="bg-background/80 backdrop-blur-sm">
                            {monster.location}
                        </Badge>
                    )}
                    </div>
                </div>
                {monster.hitPoints && (
                    <CardDescription className="flex items-center text-red-600 font-bold">
                        ❤️ {monster.hitPoints} {t('HP')}
                    </CardDescription>
                )}
            </CardHeader>
            <CardContent className="flex-grow space-y-4">
                {monster.description && <RichText markdown={monster.description} refs={monster.refs} clamp={!open} />}
                
                <div className="grid grid-cols-1 gap-2 text-xs border-t pt-2">
                    {[
                        { label: 'Resistances', ids: monster.resistances },
                        { label: 'Immunities', ids: monster.immunities },
                        { label: 'Vulnerabilities', ids: monster.vulnerabilities }
                    ].map(group => {
                        const formatted = formatDamageTypes(group.ids);
                        return formatted ? (
                            <div key={group.label}>
                                <span className="font-bold text-primary block">{t(group.label as any)}:</span>
                                <span className="text-muted-foreground">{formatted}</span>
                            </div>
                        ) : null;
                    })}
                </div>
            </CardContent>
            <CardFooter className="flex justify-between items-center bg-muted/10 py-2 border-t">
                <p className="text-xs text-muted-foreground">{t('Added by')} {monster.creatorName || monster.creatorUsername}</p>
                {actions(monster)}
            </CardFooter>
        </Card>
    );

    return (
        <>
            {confirmDialog}
            {isDm && <CreatureLibrary campaignId={campaign.id} open={libraryOpen} onOpenChange={setLibraryOpen} />}
            <MonsterFormDialog
                isOpen={isFormOpen}
                onOpenChange={setFormOpen}
                onSave={handleSaveMonster}
                monster={editingMonster}
                campaignId={campaign.id}
            />

            <div>
                <PageHead icon={Swords} title={t('Bestiary')}>{isDm && hasGrimoire && <Button className="cr-btn" onClick={() => setLibraryOpen(true)} data-testid="open-creature-library"><Skull className="h-4 w-4" />{t('Monster collection')}</Button>}<Button className="cr-btn" onClick={() => handleOpenForm()}><PlusCircle className="h-4 w-4"/>{t('Add Creature')}</Button></PageHead>
                <ListToolbar
                    list={list}
                    placeholder={t('Search by name, description or location...')}
                />

                {list.visible.length > 0 ? (
                    <ListBody list={list} rowKey={m => m.id} rowName={m => m.name} opened={detailId} onOpen={setDetailId} actions={actions}
                        tile={m => <TileContent name={m.name} image={m.image ? thumbnailUrl(m.image) : monsterplaceholder.src} fallback={null}
                            meta={<><Badge variant={getBehaviorVariant(m.behavior)}>{t(m.behavior as any)}</Badge><Badge variant="outline">{m.isNPC ? t('NPC') : t('Monster')}</Badge>{m.hitPoints ? <span>{m.hitPoints} {t('HP')}</span> : null}{m.location && <span>{m.location}</span>}</>}
                            text={markdownPlainText(m.description)} />}
                        detail={m => card(m, true)}
                        card={m => card(m)} />
                ) : (
                    <div className="cr-plain text-center py-16">
                        <p className="text-muted-foreground">
                            {list.isFiltered ? t('No creatures found matching your filters.') : t('The bestiary is empty. Add the first creature!')}
                        </p>
                    </div>
                )}
            </div>
        </>
    );
}
