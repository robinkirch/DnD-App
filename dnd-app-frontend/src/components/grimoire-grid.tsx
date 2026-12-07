'use client';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { GRIMOIRE_COLORS, grimoireLook } from '@tavern/shared';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys, useGrimoires } from '@/lib/queries';
import { errorText } from '@/lib/api-error';
import type { Campaign, Grimoire, Category, Rarity } from '@/lib/types';
import { useAuth } from '@/context/auth-context';
import { createGrimoire, deleteGrimoire, getGrimoireById, saveCategory, deleteCategory, saveRarity, deleteRarity, clearCategories, clearRarities, updateGrimoire } from '@/lib/data-service';
import { useI18n } from '@/context/i18n-context';

import { Button } from '@/components/ui/button';
import { Plus, Trash2, Settings, Tags, Star } from 'lucide-react';
import { CoverFace, CoverPreview, LookPicker, type GrimoireLook } from './tavern/grimoire-cover';
import { GrimoireBook } from './tavern/grimoire-book';
import { GrimoireFormDialog, type NewGrimoire } from './dialogs/grimoire-form-dialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from './ui/dialog';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { Label } from './ui/label';
import { useToast } from '@/hooks/use-toast';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { ImportItemsDialog } from './dialogs/import-items-dialog';

/** Felder des Verwaltungsdialogs, die erst mit „Änderungen speichern“ gelten. */
interface Draft extends GrimoireLook { name: string; description: string; connectionString: string }

/** Reiter „Grimoires“ der Startseite: Bücher im Regal, das gewählte liegt aufgeschlagen darunter. */
export function GrimoireGrid({ actionSlot, campaigns }: { actionSlot: HTMLElement | null; campaigns: Campaign[] }) {
  const { user } = useAuth();
  const { t } = useI18n();
  const { toast } = useToast();
  const grimoiresQuery = useGrimoires(!!user);
  const grimoires = grimoiresQuery.data ?? [];
  const isLoading = grimoiresQuery.isPending;
  const queryClient = useQueryClient();

  /** Grimoire-Liste im Cache ändern. */
  const setGrimoires = (update: (list: Grimoire[]) => Grimoire[]) =>
    queryClient.setQueryData<Grimoire[]>(queryKeys.grimoires, list => update(list ?? []));

  /** Geändertes Grimoire (Kategorien/Seltenheiten) in Dialog, Liste und Rezeptansicht übernehmen. */
  const syncGrimoire = (updated: Grimoire) => {
    setManagingGrimoire(updated);
    setGrimoires(list => list.map(g => g.id === updated.id ? updated : g));
    queryClient.setQueryData<Grimoire>(queryKeys.grimoire(updated.id), prev => prev ? { ...prev, categories: updated.categories, rarities: updated.rarities } : prev);
  };

  const [openId, setOpenId] = useState<string | null>(null);
  const [isFormOpen, setFormOpen] = useState(false);
  /** Grimoire, in das gerade Items importiert werden. */
  const [importFor, setImportFor] = useState<Grimoire | null>(null);
  const [isManageOpen, setManageOpen] = useState(false);
  const [managingGrimoire, setManagingGrimoire] = useState<Grimoire | null>(null);
  const [isFetchingManageData, setIsFetchingManageData] = useState(false);

  const [newCategoryName, setNewCategoryName] = useState('');
  const [newRarityName, setNewRarityName] = useState('');
  const [newRarityColor, setNewRarityColor] = useState('#ffffff');

  const [draft, setDraft] = useState<Draft | null>(null);

  const { showConfirm, confirmDialog } = useConfirmDialog();

  const handleDeleteGrimoire = (id: string) => {
    showConfirm(
      t('Remove Data Source'),
      t('Are you sure you want to remove this data source? This does not delete the data itself.'),
      t('Success'),
      async () => {
        await deleteGrimoire(id);
        setGrimoires(list => list.filter(g => g.id !== id));
      }
    );
  };

  /** Fehler (ungültige oder nicht erreichbare Datenquelle) zeigt der Dialog an. */
  const handleSaveGrimoire = async (input: NewGrimoire) => {
    const newGrimoire = await createGrimoire(input);
    setGrimoires(list => [...list, newGrimoire]);
    setOpenId(newGrimoire.id);
    toast({ title: t('Grimoire created') });
  };

  const handleOpenManageDialog = async (grimoireId: string) => {
    setIsFetchingManageData(true);
    setManageOpen(true);
    try {
      const currentGrimoire = await queryClient.fetchQuery({ queryKey: queryKeys.grimoire(grimoireId), queryFn: () => getGrimoireById(grimoireId) });
      if (currentGrimoire) {
        setManagingGrimoire(currentGrimoire);
        setDraft({ name: currentGrimoire.name, description: currentGrimoire.description ?? '', connectionString: currentGrimoire.connectionString ?? '', ...grimoireLook(currentGrimoire) });
      } else {
        toast({ title: t("Error"), description: t("Could not load grimoire data."), variant: "destructive" });
        setManageOpen(false);
      }
    } catch (error) {
      toast({ title: t("Error"), description: t("Could not load grimoire data."), variant: "destructive" });
      setManageOpen(false);
    } finally {
      setIsFetchingManageData(false);
    }
  }

  const handleAddCategory = async () => {
    if (!managingGrimoire || !newCategoryName.trim()) return;

    const newCategory: Category = {
      id: `cat-${newCategoryName.trim().toLowerCase().replace(/\s+/g, '-')}-${Date.now()}`,
      name: newCategoryName.trim(),
      'order': managingGrimoire.categories?.length || 0,
    };

    try {
      const savedCategory: Category = await saveCategory(managingGrimoire.id, newCategory);

      const updatedCategories = [...(managingGrimoire.categories || []), savedCategory]
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

      const updatedGrimoire = { ...managingGrimoire, categories: updatedCategories };

      syncGrimoire(updatedGrimoire);
      setNewCategoryName('');
      toast({ title: t("Category Added"), description: t("\"{{categoryName}}\" has been added.", { categoryName: savedCategory.name }) });
    } catch (error) {
      toast({ title: t("Error adding category"), variant: "destructive" });
    }
  };


  const handleDeleteCategory = (categoryId: string) => {
    if (!managingGrimoire) return;
    showConfirm(
      t('Delete Category'),
      t('Are you sure you want to delete this category?'),
      t('Category Deleted'),
      async () => {
        await deleteCategory(managingGrimoire.id, categoryId);

        const updatedCategories = (managingGrimoire.categories || []).filter(c => c.id !== categoryId);
        const updatedGrimoire = { ...managingGrimoire, categories: updatedCategories };

        syncGrimoire(updatedGrimoire);
      }
    );
  };


  const handleClearCategories = () => {
    if (!managingGrimoire) return;
    showConfirm(
      t('Delete All Categories'),
      t('Are you sure you want to delete all categories?'),
      t('All Categories Deleted'),
      async () => {
        await clearCategories(managingGrimoire.id);
        const updatedGrimoire = { ...managingGrimoire, categories: [] };
        syncGrimoire(updatedGrimoire);
      }
    );
  };


  const handleAddRarity = async () => {
    if (!managingGrimoire || !newRarityName.trim()) return;

    const newRarity: Rarity = {
      id: `rarity-${newRarityName.trim().toLowerCase().replace(/\s+/g, '-')}-${Date.now()}`,
      name: newRarityName.trim(),
      color: newRarityColor,
      'order': managingGrimoire.rarities?.length || 0,
    };

    try {
      const savedRarity: Rarity = await saveRarity(managingGrimoire.id, newRarity);

      const updatedRarities = [...(managingGrimoire.rarities || []), savedRarity]
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

      const updatedGrimoire = { ...managingGrimoire, rarities: updatedRarities };

      syncGrimoire(updatedGrimoire);
      setNewRarityName('');
      setNewRarityColor('#ffffff');
      toast({ title: t("Rarity Added"), description: t("\"{{rarityName}}\" has been added.", { rarityName: savedRarity.name }) });
    } catch (error) {
      toast({ title: t("Error adding rarity"), variant: "destructive" });
    }
  };


  const handleDeleteRarity = (rarityId: string) => {
    if (!managingGrimoire) return;
    showConfirm(
      t('Delete Rarity'),
      t('Are you sure you want to delete this rarity?'),
      t('Rarity Deleted'),
      async () => {
        await deleteRarity(managingGrimoire.id, rarityId);

        const updatedRarities = (managingGrimoire.rarities || []).filter(r => r.id !== rarityId);
        const updatedGrimoire = { ...managingGrimoire, rarities: updatedRarities };

        syncGrimoire(updatedGrimoire);
      }
    );
  };


  const handleClearRarities = () => {
    if (!managingGrimoire) return;
    showConfirm(
      t('Delete All Rarities'),
      t('Are you sure you want to delete all rarities?'),
      t('All Rarities Deleted'),
      async () => {
        await clearRarities(managingGrimoire.id);
        const updatedGrimoire = { ...managingGrimoire, rarities: [] };
        syncGrimoire(updatedGrimoire);
      }
    );
  };

  const handleUpdateGrimoire = async () => {
    if (!managingGrimoire || !draft?.name.trim() || !draft.connectionString.trim()) return;
    try {
      const updated = await updateGrimoire({ id: managingGrimoire.id, ...draft, name: draft.name.trim() });
      setManagingGrimoire(prev => prev && { ...prev, ...updated });
      setGrimoires(list => list.map(g => g.id === updated.id ? { ...g, ...updated } : g));
      queryClient.setQueryData<Grimoire>(queryKeys.grimoire(updated.id), prev => prev && { ...prev, ...updated, connectionString: draft.connectionString });
      toast({ title: t("Grimoire Updated") });
    } catch (error) {
      toast({ title: t("Error updating grimoire"), description: errorText(error), variant: "destructive" });
    }
  };

  const opened = grimoires.find(g => g.id === openId) ?? grimoires[0];

  if (isLoading) return <div className="tv-case"><div className="tv-wrap tv-shelf" /></div>;

  return (
    <>
      <GrimoireFormDialog
        isOpen={isFormOpen}
        onOpenChange={setFormOpen}
        onSave={handleSaveGrimoire}
      />

      {confirmDialog}

      {importFor && (
        <ImportItemsDialog grimoireId={importFor.id} grimoireName={importFor.name} open={!!importFor} onOpenChange={open => { if (!open) setImportFor(null); }} />
      )}

      <Dialog open={isManageOpen} onOpenChange={setManageOpen}>
        <DialogContent className="sm:max-w-[900px]" data-testid="manage-grimoire-dialog">
          <DialogHeader>
            <DialogTitle className="font-headline">{t('Manage: {{grimoireName}}', { grimoireName: managingGrimoire?.name || '' })}</DialogTitle>
            <DialogDescription>
              {t('Add new categories to this grimoire. Rarities are standardized across all grimoires.')}
            </DialogDescription>
          </DialogHeader>
          {isFetchingManageData ? (
            <div className="flex flex-col items-center justify-center p-8">
              <span className="animate-spin h-8 w-8 text-primary" />
              <p className="mt-4 text-muted-foreground">{t('Loading data...')}</p>
            </div>
          ) : (
            <div className="py-4 space-y-8 max-h-[60vh] overflow-y-auto pr-4">
              {/* Basic Management */}
              <div>
                <div className="flex justify-between items-center">
                  <h4 className='font-headline text-lg flex items-center gap-2'><Settings className='h-5 w-5 text-primary' /> {t('Grimoire Settings')}</h4>
                </div>
                {draft && (
                  <div className="mt-3 grid gap-8 md:grid-cols-[230px_minmax(0,1fr)]">
                    <CoverPreview look={draft} name={draft.name} />
                    <div className="space-y-4 p-1">
                      <div className="space-y-1.5">
                        <Label htmlFor='grimoire-name'>{t('Grimoire Name')}</Label>
                        <Input id="grimoire-name" value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor='grimoire-description'>{t('Text')}</Label>
                        <Textarea id="grimoire-description" rows={3} value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} />
                      </div>
                      <LookPicker id="manage" look={draft} onChange={look => setDraft({ ...draft, ...look })} />
                      <div className="space-y-1.5">
                        <Label htmlFor='grimoire-connection'>{t('Data Source ID')}</Label>
                        <Input id="grimoire-connection" value={draft.connectionString} onChange={e => setDraft({ ...draft, connectionString: e.target.value })} />
                      </div>
                      <Button onClick={handleUpdateGrimoire} disabled={!draft.name.trim() || !draft.connectionString.trim()}>{t('Save Changes')}</Button>
                    </div>
                  </div>
                )}
              </div>
              {/* Category Management */}
              <div className='space-y-4'>
                <div className="flex justify-between items-center">
                  <h4 className='font-headline text-lg flex items-center gap-2'><Tags className='h-5 w-5 text-primary' /> {t('Categories')}</h4>
                  {managingGrimoire?.categories?.length != undefined && managingGrimoire?.categories?.length > 0 && (
                    <Button variant="destructive" size="sm" onClick={handleClearCategories}><Trash2 className='mr-2 h-4 w-4' /> {t('Delete All')}</Button>
                  )}
                </div>
                <div className='space-y-2'>
                  <Label htmlFor='new-category'>{t('Add New Category')}</Label>
                  <div className='flex gap-2'>
                    <Input id="new-category" value={newCategoryName} onChange={(e) => setNewCategoryName(e.target.value)} placeholder={t("e.g. Potions, Herbs")} />
                    <Button onClick={handleAddCategory}>{t('Add')}</Button>
                  </div>
                </div>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('Name')}</TableHead>
                      <TableHead className="text-right">{t('Actions')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {managingGrimoire?.categories
                      ?.slice()
                      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
                      .map(cat => (
                        <TableRow key={cat.id}>
                          <TableCell className="font-medium">{cat.name}</TableCell>
                          <TableCell className="text-right">
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" onClick={() => handleDeleteCategory(cat.id)}>
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                  </TableBody>
                </Table>
              </div>

              {/* Rarity Management */}
              <div className='space-y-4'>
                <div className="flex justify-between items-center">
                  <h4 className='font-headline text-lg flex items-center gap-2'><Star className='h-5 w-5 text-primary' /> {t('Rarities')}</h4>
                  {managingGrimoire?.rarities?.length != undefined && managingGrimoire?.rarities?.length > 0 && (
                    <Button variant="destructive" size="sm" onClick={handleClearRarities}><Trash2 className='mr-2 h-4 w-4' /> {t('Delete All')}</Button>
                  )}
                </div>
                <div className='space-y-2'>
                  <Label>{t('Add New Rarity')}</Label>
                  <div className='flex gap-2 items-end'>
                    <div className='flex-grow'>
                      <Label htmlFor="new-rarity-name" className='sr-only'>{t('Rarity Name')}</Label>
                      <Input id="new-rarity-name" value={newRarityName} onChange={(e) => setNewRarityName(e.target.value)} placeholder={t("e.g. Mythical")} />
                    </div>
                    <div>
                      <Label htmlFor="new-rarity-color" className='sr-only'>{t('Rarity Color')}</Label>
                      <Input id="new-rarity-color" type="color" value={newRarityColor} onChange={(e) => setNewRarityColor(e.target.value)} className='h-10 w-16 p-1' />
                    </div>
                    <Button onClick={handleAddRarity}>{t('Add')}</Button>
                  </div>
                </div>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('Color')}</TableHead>
                      <TableHead>{t('Name')}</TableHead>
                      <TableHead className="text-right">{t('Actions')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {managingGrimoire?.rarities
                      ?.slice()
                      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
                      .map(rarity => (
                        <TableRow key={rarity.id}>
                          <TableCell><div className='h-5 w-5 rounded-full border' style={{ backgroundColor: rarity.color }} /></TableCell>
                          <TableCell className="font-medium">{rarity.name}</TableCell>
                          <TableCell className="text-right">
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" onClick={() => handleDeleteRarity(rarity.id)}>
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setManageOpen(false)}>{t('Close')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {actionSlot && createPortal(
        <button type="button" className="tv-cta" onClick={() => setFormOpen(true)}><Plus className="h-5 w-5" aria-hidden="true" />{t('Add Grimoire')}</button>,
        actionSlot,
      )}

      <div className="tv-case">
        <div className="tv-wrap tv-shelf" role="group" aria-label={t('Grimoires')}>
          {grimoires.map(grimoire => {
            const look = grimoireLook(grimoire);
            return (
              <button key={grimoire.id} type="button" className="tv-book" style={{ background: GRIMOIRE_COLORS[look.color] }} aria-pressed={grimoire.id === opened?.id} onClick={() => setOpenId(grimoire.id)} data-testid="grimoire-spine">
                <CoverFace symbol={look.symbol} name={grimoire.name} />
              </button>
            );
          })}
          {grimoires.length < 6 && <ShelfDecoration />}
        </div>
      </div>
      <div className="tv-board" />

      <div className="tv-wrap">
        {opened ? (
          <GrimoireBook
            key={opened.id}
            grimoire={opened}
            usedIn={campaigns.filter(c => c.grimoireId === opened.id).map(c => c.name)}
            onImport={() => setImportFor(opened)}
            onManage={() => handleOpenManageDialog(opened.id)}
            onDelete={() => handleDeleteGrimoire(opened.id)}
          />
        ) : (
          <div className="tv-empty">
            <p className="text-lg">{t("You haven't added any grimoires yet.")}</p>
            <button type="button" className="tv-cta mt-5" onClick={() => setFormOpen(true)}><Plus className="h-5 w-5" aria-hidden="true" />{t('Add Your First Grimoire')}</button>
          </div>
        )}
      </div>
    </>
  );
}

/** Kerze, Globus, Pflanze und Kästchen im freien Teil des Regals. */
const ShelfDecoration = () => (
  <svg className="tv-deco" aria-hidden="true" viewBox="0 0 400 170">
    <path d="M20,170 v-52 h30 v52Z" fill="#f3e3c4" /><path className="tv-gl" d="M35,114 q-9,-13 0,-28 q9,15 0,28Z" fill="#ffc558" /><path d="M8,170 v-8 h54 v8Z" fill="#c98f3c" />
    <circle cx="160" cy="84" r="46" fill="#4a7f9c" /><path d="M128,62 q20,-22 44,-14 q-4,16 -20,18 q-4,20 -20,14Z M166,92 q22,-10 34,4 q-8,24 -26,28 q-12,-14 -8,-32Z" fill="#8fb573" />
    <path d="M196,34 a60,60 0 1 1 -86,84" fill="none" stroke="#d9a441" strokeWidth="6" /><path d="M160,142 v16 M128,170 q32,-24 64,0Z" stroke="#d9a441" strokeWidth="6" fill="#d9a441" />
    <path d="M262,170 l-8,-44 h64 l-8,44Z" fill="#b5623c" /><path d="M286,126 q-40,-20 -38,-62 q34,12 38,62 q-10,-60 18,-90 q20,44 -18,90 q16,-44 50,-44 q-4,36 -50,44" fill="#5f9263" />
    <path d="M352,170 v-30 h40 v30Z" fill="#80304a" /><path d="M346,140 v-16 h44 v16Z" fill="#b07a34" />
  </svg>
);
