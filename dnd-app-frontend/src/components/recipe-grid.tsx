'use client';
import { useState, useMemo } from 'react';
import type { Recipe, Grimoire, PermissionLevel, PlayerPermissions } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { CardSelection } from './recipe-card';
import { BookHeart, BookOpen, Pencil, PlusCircle, Trash2 } from 'lucide-react';
import { PageHead } from './character/sheet-art';
import { Button } from './ui/button';
import { useGrimoire } from '@/lib/queries';
import { Skeleton } from './ui/skeleton';
import { Badge } from './ui/badge';
import { ListBody, ListToolbar, NameCell, TileContent, useList } from './list/list-view';
import { handleImageError } from '@/lib/image-expiry';
import { thumbnailUrl } from '@/lib/image-url';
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

  const selfLoading = grimoire === undefined;
  const [detailId, setDetailId] = useState<string | null>(null);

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

  const recipes = useMemo(() => grim?.recipes.filter(recipe => getPermissionForRecipe(recipe) !== 'none') ?? [], [grim, canEdit, userPermissions]);
  const categories = new Map(grim?.categories.map(c => [c.id, c.name]));
  const rarities = new Map(grim?.rarities.map((r, index) => [r.id, { ...r, index }]));
  const categoryNames = (recipe: Recipe) => recipe.categoryIds.flatMap(id => categories.get(id) ?? []);

  const list = useList<Recipe>({
    id: 'recipes',
    items: recipes,
    matcher: term => grim ? recipeMatcher(grim, term) : () => true,
    filters: [
      { key: 'category', label: t('Category'), options: grim?.categories.map(c => ({ value: c.id, label: c.name })), values: r => r.categoryIds },
      { key: 'rarity', label: t('Rarity'), options: grim?.rarities.map(r => ({ value: r.id, label: r.name, color: r.color })), values: r => [r.rarityId ?? ''] },
    ],
    columns: [
      {
        key: 'name', label: t('Name'), sort: r => r.name,
        cell: r => <NameCell name={r.name} fallback={<BookOpen className="h-4 w-4" />}
          image={r.image ? <img src={thumbnailUrl(r.image)} onError={handleImageError} alt="" loading="lazy" className="h-full w-full object-cover" /> : undefined} />,
      },
      { key: 'category', label: t('Category'), className: 'hidden md:table-cell', sort: r => categoryNames(r).join(', '), cell: r => categoryNames(r).join(', ') },
      {
        key: 'rarity', label: t('Rarity'), sort: r => rarities.get(r.rarityId ?? '')?.index,
        cell: r => { const rarity = rarities.get(r.rarityId ?? ''); return rarity && <Badge style={{ backgroundColor: rarity.color }} className="text-white">{rarity.name}</Badge>; },
      },
      { key: 'ingredients', label: t('Ingredients'), className: 'hidden xl:table-cell', sort: r => r.components.length || null, cell: r => r.components.length || '' },
      { key: 'value', label: t('Value'), className: 'hidden whitespace-nowrap sm:table-cell', sort: r => r.value, cell: r => r.value },
    ],
  });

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
      <div className="cr-plain flex flex-col items-center justify-center text-center py-16">
        <h3 className="font-headline text-2xl">{t('Grimoire Not Found')}</h3>
        <p className="text-muted-foreground">{t('This collection of recipes could not be loaded.')}</p>
      </div>
    )
  }

  return (
    <>
      {editor.dialogs}
      <div>
        <PageHead icon={BookHeart} title={grim.name}>
          {canEdit && <Button className="cr-btn" onClick={editor.add}><PlusCircle className="h-4 w-4"/>{t('Create New Recipe')}</Button>}
        </PageHead>
        <ListToolbar
          list={list}
          placeholder={t('Search recipes or ingredients...')}
        />
        {list.visible.length > 0 ? (
          <ListBody
            list={list}
            rowKey={r => r.id}
            rowName={r => r.name}
            opened={detailId}
            onOpen={setDetailId}
            tile={r => {
              const rarity = rarities.get(r.rarityId ?? '');
              return <TileContent name={r.name} image={r.image ? thumbnailUrl(r.image) : undefined} fallback={<BookOpen />} color={rarity?.color}
                meta={<>{rarity && <Badge style={{ backgroundColor: rarity.color }} className="text-white">{rarity.name}</Badge>}{categoryNames(r).map(name => <Badge key={name} variant="outline">{name}</Badge>)}</>}
                text={getPermissionForRecipe(r) === 'partial' ? t('Your knowledge of this recipe is incomplete.') : r.description} />;
            }}
            detail={r => <CardSelection recipe={r} grimoire={grim} canEdit={false} canOpenMore={false} permissionLevel={getPermissionForRecipe(r)} />}
            card={r => <CardSelection key={r.id} recipe={r} grimoire={grim} canEdit={canEdit} permissionLevel={getPermissionForRecipe(r)} onEdit={editor.edit} onDelete={editor.remove} />}
            actions={canEdit ? r => (
              <>
                <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t('Edit')} onClick={() => editor.edit(r.id)}><Pencil className="h-4 w-4" /></Button>
                <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" aria-label={t('Delete')} onClick={() => editor.remove(r.id)}><Trash2 className="h-4 w-4" /></Button>
              </>
            ) : undefined}
          />
        ) : (
          <div className="cr-plain flex flex-col items-center justify-center text-center py-16">
            <h3 className="font-headline text-2xl">{t('No Recipes Found')}</h3>
            <p className="text-muted-foreground">
              {list.isFiltered ? t('No entries match your search.') : t("This grimoire is empty.")}
            </p>
            {canEdit && !list.isFiltered && (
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
