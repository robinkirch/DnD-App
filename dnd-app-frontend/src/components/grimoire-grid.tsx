'use client';
import { useState, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys, useGrimoires } from '@/lib/queries';
import { errorText } from '@/lib/api-error';
import type { Grimoire, Category, Rarity } from '@/lib/types';
import { useAuth } from '@/context/auth-context';
import { createGrimoire, deleteGrimoire, getGrimoireById, saveCategory, deleteCategory, saveRarity, deleteRarity, clearCategories, clearRarities, updateGrimoire } from '@/lib/data-service';
import { useI18n } from '@/context/i18n-context';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PlusCircle, Trash2, DatabaseZap, Settings, Tags, Star, PackagePlus } from 'lucide-react';
import { RecipeGrid } from './recipe-grid';
import { GrimoireFormDialog } from './dialogs/grimoire-form-dialog';
import { Skeleton } from './ui/skeleton';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from './ui/dialog';
import { Input } from './ui/input';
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


export function GrimoireGrid() {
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

  const [isFormOpen, setFormOpen] = useState(false);
  /** Grimoire, in das gerade Items importiert werden. */
  const [importFor, setImportFor] = useState<Grimoire | null>(null);
  const [isManageOpen, setManageOpen] = useState(false);
  const [managingGrimoire, setManagingGrimoire] = useState<Grimoire | null>(null);
  const [isFetchingManageData, setIsFetchingManageData] = useState(false);

  const [newCategoryName, setNewCategoryName] = useState('');
  const [newRarityName, setNewRarityName] = useState('');
  const [newRarityColor, setNewRarityColor] = useState('#ffffff');

  const nameRef = useRef<HTMLInputElement>(null);
  const connectionRef = useRef<HTMLInputElement>(null);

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
  const handleSaveGrimoire = async (id: string, name: string) => {
    if (!user) return;
    const newGrimoire = await createGrimoire(id, name);
    setGrimoires(list => [...list, newGrimoire]);
    toast({ title: t('Grimoire created') });
  };

  const handleOpenManageDialog = async (grimoireId: string) => {
    setIsFetchingManageData(true);
    setManageOpen(true);
    try {
      const currentGrimoire = await queryClient.fetchQuery({ queryKey: queryKeys.grimoire(grimoireId), queryFn: () => getGrimoireById(grimoireId) });
      if (currentGrimoire) {
        setManagingGrimoire(currentGrimoire);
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
    const nameValue = nameRef.current?.value;
    const connectionValue = connectionRef.current?.value;

    if (!nameValue || !connectionValue || !managingGrimoire) return;
    const updatedData = { 
        ...managingGrimoire, 
        name: nameValue, 
        connectionString: connectionValue 
    };
    try {
      const updated = await updateGrimoire(updatedData);

      // 1. Die Liste aller Grimoires im Hintergrund aktualisieren
      setGrimoires(list => list.map(g => g.id === updated.id ? { ...g, ...updated } : g));
      
      toast({ title: t("Grimoire Updated") });
    } catch (error) {
      toast({ title: t("Error updating grimoire"), description: errorText(error), variant: "destructive" });
    }
  };


  if (isLoading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        <Skeleton className="h-96 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    )
  }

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
        <DialogContent className="sm:max-w-[600px]">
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
                <div className='py-2'>
                  <Label htmlFor='grimoire-name'>{t('Grimoire Name')}</Label>
                  <Input id="grimoire-name" ref={nameRef} defaultValue={managingGrimoire?.name}/>

                  <Label htmlFor='grimoire-connection'>{t('Data Source ID')}</Label>
                  <Input id="grimoire-connection" ref={connectionRef} defaultValue={managingGrimoire?.connectionString}/>
                  <div className='py-2'>
                    <Button onClick={handleUpdateGrimoire}>{t('Save Changes')}</Button>
                  </div>
                </div>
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

      <div className="flex justify-end items-center mb-6">
        <Button onClick={() => setFormOpen(true)}>
          <PlusCircle className="mr-2 h-4 w-4" />
          {t('Add Grimoire')}
        </Button>
      </div>

      {grimoires.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-start">
          {grimoires.map(grimoire => (
            <Card key={grimoire.id} className="flex flex-col h-full">
              <CardHeader>
                <div className='flex justify-between items-start'>
                  <div>
                    <CardTitle className="font-headline text-2xl mb-2 flex items-center gap-3">
                      <DatabaseZap className="h-6 w-6 text-primary" />
                      {grimoire.name}
                    </CardTitle>
                    <CardDescription>{grimoire.description}</CardDescription>
                  </div>
                  <div className="flex gap-1">
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setImportFor(grimoire)} title={t('Import items')} aria-label={t('Import items')} data-testid="import-items-button">
                      <PackagePlus className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => handleOpenManageDialog(grimoire.id)}>
                      <Settings className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" onClick={() => handleDeleteGrimoire(grimoire.id)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="flex-grow">
                <RecipeGrid
                  grimoireId={grimoire.id}
                  canEdit={true}
                />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center text-center py-16 border-2 border-dashed rounded-lg">
          <p className="text-lg text-muted-foreground">{t("You haven't added any grimoires yet.")}</p>
          <Button onClick={() => setFormOpen(true)} className="mt-4">
            <PlusCircle className="mr-2 h-4 w-4" />
            {t('Add Your First Grimoire')}
          </Button>
        </div>
      )}
    </>
  );
}
