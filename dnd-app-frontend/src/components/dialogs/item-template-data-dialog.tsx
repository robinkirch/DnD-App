'use client';

import { useEffect, useState } from 'react';
import { DEFAULT_TEMPLATE_ID, equipSlotsFor, type ItemTemplateData } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import { deleteGrimoireItemData, saveGrimoireItemData } from '@/lib/data-service';
import { queryKeys, useGrimoireItemData, useInvalidate, useTemplate, useTemplates } from '@/lib/queries';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { cleanItemData, ItemDataEditor } from '@/components/character/item-data-editor';

/**
 * Systemwerte eines Grimoire-Items (Modifikatoren, Aktionen, Felder, weitere belegte Plätze) – eine Fassung für alle
 * Vorlagen. Die gewählte Vorlage liefert nur die Namen (Ziele, Proben, Plätze); Werte, die sie nicht kennt, bleiben erhalten.
 * Den Platz bestimmt die Kategorie (Zuordnung in der Vorlage bzw. den Kampagnen-Einstellungen). Kampagnen können überschreiben.
 */
export function ItemTemplateDataDialog({ open, onOpenChange, grimoireId, recipe }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    grimoireId: string;
    /** `categories` = aktuell gewählte Kategorien (für die Anzeige der erlaubten Plätze). */
    recipe: { id: string; name: string; categories?: { id: string; name: string }[] };
}) {
    const { t } = useI18n();
    const invalidate = useInvalidate();
    const templates = useTemplates(open);
    const [templateId, setTemplateId] = useState<string>(DEFAULT_TEMPLATE_ID);
    const template = useTemplate(templateId, open);
    const data = useGrimoireItemData(grimoireId, open);
    const [value, setValue] = useState<ItemTemplateData>({});
    const [busy, setBusy] = useState(false);
    useEffect(() => { setValue(data.data?.[recipe.id] ?? {}); }, [data.data, recipe.id]);

    const published = template.data?.published;
    const save = async () => {
        setBusy(true);
        try {
            await saveGrimoireItemData(grimoireId, recipe.id, cleanItemData(value));
            await invalidate(queryKeys.grimoireItemData(grimoireId));
            toast({ title: t('System values saved') });
            onOpenChange(false);
        } catch (error) {
            toast({ title: t('Could not save'), description: errorText(error), variant: 'destructive' });
        } finally { setBusy(false); }
    };
    const remove = async () => {
        await deleteGrimoireItemData(grimoireId, recipe.id);
        await invalidate(queryKeys.grimoireItemData(grimoireId));
        setValue({});
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="item-template-data-dialog">
                <DialogHeader>
                    <DialogTitle>{t('System values: {{name}}', { name: recipe.name })}</DialogTitle>
                    <DialogDescription>{t('Modifiers, actions and fields of this item. They apply in every game template; the selected template only provides the names.')}</DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-1.5">
                    <Label>{t('Show with template')}</Label>
                    <Select value={templateId} onValueChange={setTemplateId}>
                        <SelectTrigger aria-label={t('Game template')}><SelectValue /></SelectTrigger>
                        <SelectContent>{(templates.data ?? []).filter(x => x.latestVersion).map(x => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}</SelectContent>
                    </Select>
                </div>
                {published && !data.isPending ? <ItemDataEditor template={published} value={value} onChange={setValue}
                    allowedSlots={recipe.categories ? equipSlotsFor(published, undefined, { recipeId: recipe.id, categories: recipe.categories }) : undefined} /> : <Skeleton className="h-48" />}
                <DialogFooter>
                    {data.data?.[recipe.id] && <Button variant="ghost" className="mr-auto text-destructive" onClick={remove}>{t('Remove values')}</Button>}
                    <Button variant="outline" onClick={() => onOpenChange(false)}>{t('Cancel')}</Button>
                    <Button onClick={save} disabled={busy || !published} data-testid="item-template-data-save">{t('Save')}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
