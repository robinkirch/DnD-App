'use client';
import { useState, useMemo } from 'react';
import type { Recipe, Grimoire, Category, PermissionLevel, PlayerPermissions } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { useAuth } from '@/context/auth-context';
import { CardSelection } from './recipe-card';
import { Input } from './ui/input';
import { PlusCircle, Search } from 'lucide-react';
import { Button } from './ui/button';
import { RecipeFormDialog } from './dialogs/recipe-form-dialog';
import { saveRecipe, deleteRecipe } from '@/lib/data-service';
import { queryKeys, useGrimoire, useInvalidate } from '@/lib/queries';
import { useQueryClient } from '@tanstack/react-query';
import { Skeleton } from './ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { toast } from '@/hooks/use-toast';
import { recipePermission } from '@tavern/shared';
import { logger } from '@/lib/logger';

const log = logger.scope('grimoire');

interface RecipeGridProps {
  /**
   * Bereits geladenes Grimoire (z. B. aus Kampagnensicht, nach Rechten gefiltert). Änderungen werden übernommen.
   * Fehlt es, lädt die Komponente das vollständige Grimoire selbst über `grimoireId` (nur Editoren).
   */
  grimoire?: Grimoire;
  grimoireId: string;
  canEdit: boolean;
  userPermissions?: PlayerPermissions;
}

export function RecipeGrid({ canEdit, grimoire, grimoireId, userPermissions }: RecipeGridProps) {
  const { t } = useI18n();
  const { user } = useAuth();

  const selfLoading = grimoire === undefined;
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [isFormOpen, setFormOpen] = useState(false);
  const [editingRecipe, setEditingRecipe] = useState<Recipe | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Ohne übergebenes Grimoire das vollständige selbst laden (Grimoire-Verwaltung, nur Editoren)
  const grimoireQuery = useGrimoire(grimoireId, selfLoading);
  const grim: Grimoire | null = selfLoading ? grimoireQuery.data ?? null : grimoire;
  const isLoading = isSaving || (selfLoading && grimoireQuery.isPending);
  const queryClient = useQueryClient();
  const invalidate = useInvalidate();

  /** Rezeptliste im Cache aktualisieren (Grimoire-Verwaltung bzw. Kampagnensicht). */
  const updateRecipes = (update: (recipes: Recipe[]) => Recipe[]) => {
    const apply = (g: Grimoire | undefined) => g && { ...g, recipes: update(g.recipes) };
    queryClient.setQueryData<Grimoire>(queryKeys.grimoire(grimoireId), apply);
    queryClient.setQueriesData<Grimoire>({ predicate: q => q.queryKey[0] === 'campaign' && q.queryKey[2] === 'grimoire' }, g => g?.id === grimoireId ? apply(g) : g);
  };

  const getRecipeName = (recipeId: string) => {
    return grim?.recipes.find(r => r.id === recipeId)?.name.toLowerCase() || '';
  };

  const getCategoryName = (categoryId: string) => {
    return grim?.categories.find(c => c.id === categoryId)?.name.toLowerCase() || '';
  }

  // Spieler bekommen vom Backend bereits gefilterte Rezepte mit `permissionLevel`.
  // Fehlt das Feld (ältere Antworten), gilt dieselbe Regel aus @tavern/shared.
  const getPermissionForRecipe = (recipe: Recipe): PermissionLevel => {
    if (canEdit) return 'full';
    return recipe.permissionLevel ?? recipePermission(recipe, userPermissions);
  };

  const filteredRecipes = useMemo(() => {
     if (!grim) return [];

     return grim.recipes.filter(recipe => {
        const term = searchTerm.toLowerCase();
        const permission = getPermissionForRecipe(recipe);

        if (permission === 'none') return false;

        const categoryFilter = selectedCategory === 'all' || recipe.categoryIds.includes(selectedCategory);
        
        const searchFilter = (
          recipe.name.toLowerCase().includes(term) ||
          (recipe.aliases ?? '').toLowerCase().includes(term) ||
          (recipe.description ?? '').toLowerCase().includes(term) ||
          recipe.components.some(c => getRecipeName(c.recipeId).includes(term)) ||
          recipe.categoryIds.some(c => getCategoryName(c).includes(term))
        );
        
        return categoryFilter && searchFilter;
      });
  }, [grim, searchTerm, selectedCategory, canEdit, user, userPermissions]);

  
  const handleAddRecipe = () => {
    setEditingRecipe(null);
    setFormOpen(true);
  };

  const handleEditRecipe = (id: string) => {
    const recipeToEdit = grim?.recipes.find(r => r.id === id);
    if(recipeToEdit) {
        setEditingRecipe(recipeToEdit);
        setFormOpen(true);
    }
  };

  const { showConfirm, confirmDialog } = useConfirmDialog();

  const handleDeleteRecipe = async (id: string) => {
    showConfirm(
          t('Delete Recipe'),
          t('Are you sure you want to delete this recipe? This cannot be undone.'),
          t('Success'),
          async () => {
              await deleteRecipe(grim!.id, id);
              updateRecipes(recipes => recipes.filter(r => r.id !== id));
          }
      );
  };

  const handleSaveRecipe = async (savedRecipe: Recipe) => {
    try {
      setIsSaving(true);
      const stored = await saveRecipe(grim!.id, savedRecipe);
      updateRecipes(recipes => recipes.some(r => r.id === stored.id)
        ? recipes.map(r => r.id === stored.id ? stored : r)
        : [...recipes, stored]);
      // Komponenten/Kategorien können serverseitig ergänzt sein → im Hintergrund neu laden
      invalidate(queryKeys.grimoire(grimoireId));

      setFormOpen(false);
      setEditingRecipe(null);

    } catch (error) {
      log.error('Failed to save recipe', { grimoireId, error });
      toast({ title: t('Error'), description: t("Failed to save recipe."), variant: 'destructive' });
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
       <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
         <Skeleton className="h-96 rounded-lg" />
         <Skeleton className="h-96 rounded-lg" />
         <Skeleton className="h-96 rounded-lg" />
       </div>
    )
  }

  if (!grim) {
    return (
      <div className="flex flex-col items-center justify-center text-center py-16 border-2 border-dashed rounded-lg">
        <h3 className="font-headline text-2xl">{t('Grimoire Not Found')}</h3>
        <p className="text-muted-foreground">{t('This collection of recipes could not be loaded.')}</p>
      </div>
    )
  }

  return (
    <>
      {confirmDialog}
      <RecipeFormDialog
        isOpen={isFormOpen}
        onOpenChange={setFormOpen}
        onSave={handleSaveRecipe}
        recipe={editingRecipe}
        grimoire={grim}
      />
      <div>
        <div className="flex flex-col md:flex-row gap-4 justify-between items-center mb-6">
          <div className="flex gap-2 w-full flex-col sm:flex-row">
            <div className="relative w-full sm:max-w-xs">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                <Input
                placeholder={t('Search recipes or ingredients...')}
                className="pl-10"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                />
            </div>
            <Select onValueChange={setSelectedCategory} value={selectedCategory}>
                <SelectTrigger className='w-full sm:max-w-[200px]'>
                    <SelectValue placeholder={t('Filter by category...')} />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="all">{t('All Categories')}</SelectItem>
                    {grim.categories.map((cat: Category) => (
                        <SelectItem key={cat.id} value={cat.id}>{cat.name}</SelectItem>
                    ))}
                </SelectContent>
            </Select>
          </div>
          {canEdit && (
            <Button onClick={handleAddRecipe} className='w-full mt-2 md:mt-0 md:w-auto flex-shrink-0'>
                <PlusCircle className="mr-2 h-4 w-4"/>
                {t('Create New Recipe')}
            </Button>
          )}
        </div>

        {filteredRecipes.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredRecipes.map(recipe => (
              <CardSelection key={recipe.id} recipe={recipe} grimoire={grim} canEdit={canEdit} permissionLevel={getPermissionForRecipe(recipe)} onEdit={handleEditRecipe} onDelete={handleDeleteRecipe} />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center text-center py-16 border-2 border-dashed rounded-lg">
            <h3 className="font-headline text-2xl">{t('No Recipes Found')}</h3>
            <p className="text-muted-foreground">
              {searchTerm ? t('No recipes match "{{searchTerm}}".', { searchTerm }) : t("This grimoire is empty.")}
            </p>
            {canEdit && !searchTerm && (
              <Button onClick={handleAddRecipe} className="mt-4">
                <PlusCircle className="mr-2 h-4 w-4"/>
                {t('Create the First Recipe')}
              </Button>
            )}
          </div>
        )}
      </div>
    </>
  );
}
