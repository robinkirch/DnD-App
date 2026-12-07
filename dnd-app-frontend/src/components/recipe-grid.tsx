'use client';
import { useState, useMemo } from 'react';
import type { Recipe, Grimoire, Category, PermissionLevel, PlayerPermissions } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { useAuth } from '@/context/auth-context';
import { CardSelection } from './recipe-card';
import { Input } from './ui/input';
import { PlusCircle, Search } from 'lucide-react';
import { Button } from './ui/button';
import { useGrimoire } from '@/lib/queries';
import { Skeleton } from './ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { recipeMatcher, useRecipeEditor } from '@/hooks/use-recipe-editor';
import { recipePermission } from '@tavern/shared';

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

  // Ohne übergebenes Grimoire das vollständige selbst laden (Grimoire-Verwaltung, nur Editoren)
  const grimoireQuery = useGrimoire(grimoireId, selfLoading);
  const grim: Grimoire | null = selfLoading ? grimoireQuery.data ?? null : grimoire;
  const editor = useRecipeEditor(grim);
  const isLoading = editor.isSaving || (selfLoading && grimoireQuery.isPending);

  // Spieler bekommen vom Backend bereits gefilterte Rezepte mit `permissionLevel`.
  // Fehlt das Feld (ältere Antworten), gilt dieselbe Regel aus @tavern/shared.
  const getPermissionForRecipe = (recipe: Recipe): PermissionLevel => {
    if (canEdit) return 'full';
    return recipe.permissionLevel ?? recipePermission(recipe, userPermissions);
  };

  const filteredRecipes = useMemo(() => {
     if (!grim) return [];

     const matches = recipeMatcher(grim, searchTerm);
     return grim.recipes.filter(recipe => getPermissionForRecipe(recipe) !== 'none'
        && (selectedCategory === 'all' || recipe.categoryIds.includes(selectedCategory)) && matches(recipe));
  }, [grim, searchTerm, selectedCategory, canEdit, user, userPermissions]);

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
      {editor.dialogs}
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
            <Button onClick={editor.add} className='w-full mt-2 md:mt-0 md:w-auto flex-shrink-0'>
                <PlusCircle className="mr-2 h-4 w-4"/>
                {t('Create New Recipe')}
            </Button>
          )}
        </div>

        {filteredRecipes.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredRecipes.map(recipe => (
              <CardSelection key={recipe.id} recipe={recipe} grimoire={grim} canEdit={canEdit} permissionLevel={getPermissionForRecipe(recipe)} onEdit={editor.edit} onDelete={editor.remove} />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center text-center py-16 border-2 border-dashed rounded-lg">
            <h3 className="font-headline text-2xl">{t('No Recipes Found')}</h3>
            <p className="text-muted-foreground">
              {searchTerm ? t('No recipes match "{{searchTerm}}".', { searchTerm }) : t("This grimoire is empty.")}
            </p>
            {canEdit && !searchTerm && (
              <Button onClick={editor.add} className="mt-4">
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
