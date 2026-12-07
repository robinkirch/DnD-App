'use client';

import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Grimoire, Recipe } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { RecipeFormDialog } from '@/components/dialogs/recipe-form-dialog';
import { deleteRecipe, saveRecipe } from '@/lib/data-service';
import { queryKeys, useInvalidate } from '@/lib/queries';
import { logger } from '@/lib/logger';
import { toast } from './use-toast';
import { useConfirmDialog } from './use-confirm-dialog';

const log = logger.scope('grimoire');

/** Suche über Name, Aliase, Beschreibung, Zutaten und Kategorien. */
export function recipeMatcher(grimoire: Grimoire, searchTerm: string): (recipe: Recipe) => boolean {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return () => true;
    const names = new Map([...grimoire.recipes, ...grimoire.categories].map(x => [x.id, x.name.toLowerCase()]));
    const has = (text: string | null | undefined) => (text ?? '').toLowerCase().includes(term);
    return recipe => has(recipe.name) || has(recipe.aliases) || has(recipe.description)
        || recipe.components.some(c => names.get(c.recipeId)?.includes(term)) || recipe.categoryIds.some(id => names.get(id)?.includes(term));
}

/** Rezepte anlegen, bearbeiten und löschen. `dialogs` einmal in die Seite einsetzen. */
export function useRecipeEditor(grimoire: Grimoire | null) {
    const { t } = useI18n();
    const queryClient = useQueryClient();
    const invalidate = useInvalidate();
    const { showConfirm, confirmDialog } = useConfirmDialog();
    const [isFormOpen, setFormOpen] = useState(false);
    const [editing, setEditing] = useState<Recipe | null>(null);
    const [isSaving, setIsSaving] = useState(false);

    /** Rezeptliste im Cache aktualisieren (Grimoire-Verwaltung und Kampagnensicht). */
    const updateRecipes = (update: (recipes: Recipe[]) => Recipe[]) => {
        const id = grimoire!.id;
        const apply = (g: Grimoire | undefined) => g && { ...g, recipes: update(g.recipes) };
        queryClient.setQueryData<Grimoire>(queryKeys.grimoire(id), apply);
        queryClient.setQueriesData<Grimoire>({ predicate: q => q.queryKey[0] === 'campaign' && q.queryKey[2] === 'grimoire' }, g => g?.id === id ? apply(g) : g);
    };

    const save = async (recipe: Recipe) => {
        setIsSaving(true);
        try {
            const stored = await saveRecipe(grimoire!.id, recipe);
            updateRecipes(recipes => recipes.some(r => r.id === stored.id) ? recipes.map(r => r.id === stored.id ? stored : r) : [...recipes, stored]);
            // Komponenten/Kategorien können serverseitig ergänzt sein → im Hintergrund neu laden
            invalidate(queryKeys.grimoire(grimoire!.id));
            setFormOpen(false);
            setEditing(null);
        } catch (error) {
            log.error('Failed to save recipe', { grimoireId: grimoire!.id, error });
            toast({ title: t('Error'), description: t('Failed to save recipe.'), variant: 'destructive' });
        } finally {
            setIsSaving(false);
        }
    };

    const dialogs: ReactNode = grimoire && (
        <>
            {confirmDialog}
            <RecipeFormDialog isOpen={isFormOpen} onOpenChange={setFormOpen} onSave={save} recipe={editing} grimoire={grimoire} />
        </>
    );

    return {
        dialogs,
        isSaving,
        add: () => { setEditing(null); setFormOpen(true); },
        edit: (id: string) => {
            const recipe = grimoire?.recipes.find(r => r.id === id);
            if (recipe) { setEditing(recipe); setFormOpen(true); }
        },
        remove: (id: string) => showConfirm(
            t('Delete Recipe'),
            t('Are you sure you want to delete this recipe? This cannot be undone.'),
            t('Success'),
            async () => {
                await deleteRecipe(grimoire!.id, id);
                updateRecipes(recipes => recipes.filter(r => r.id !== id));
            },
        ),
    };
}
