'use client';

import { useEffect, useState } from 'react';
import { DEFAULT_TEMPLATE_ID, type ItemTemplateData } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import { deleteGrimoireTemplateData, saveGrimoireTemplateData } from '@/lib/data-service';
import { queryKeys, useGrimoireTemplateData, useInvalidate, useTemplate, useTemplates } from '@/lib/queries';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { cleanItemData, ItemDataEditor } from '@/components/character/item-data-editor';

/**
 * Systemwerte eines Grimoire-Items je Spielvorlage (Platz, Modifikatoren, Aktionen, Felder).
 * Gleiches Item, andere Vorlage → andere Werte. Kampagnen können sie zusätzlich überschreiben.
 */
export function ItemTemplateDataDialog({ open, onOpenChange, grimoireId, recipe }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    grimoireId: string;
    recipe: { id: string; name: string };
}) {
    const { t } = useI18n();
    const invalidate = useInvalidate();
    const templates = useTemplates(open);
    const [templateId, setTemplateId] = useState<string>(DEFAULT_TEMPLATE_ID);
    const template = useTemplate(templateId, open);
    const data = useGrimoireTemplateData(grimoireId, templateId, open);
    const [value, setValue] = useState<ItemTemplateData>({});
    const [busy, setBusy] = useState(false);
    useEffect(() => { setValue(data.data?.[recipe.id] ?? {}); }, [data.data, recipe.id]);

    const published = template.data?.published;
    const save = async () => {
        setBusy(true);
        try {
            await saveGrimoireTemplateData(grimoireId, recipe.id, templateId, cleanItemData(value));
            await invalidate(queryKeys.grimoireTemplateData(grimoireId, templateId));
            toast({ title: t('System values saved') });
            onOpenChange(false);
        } catch (error) {
            toast({ title: t('Could not save'), description: errorText(error), variant: 'destructive' });
        } finally { setBusy(false); }
    };
    const remove = async () => {
        await deleteGrimoireTemplateData(grimoireId, recipe.id, templateId);
        await invalidate(queryKeys.grimoireTemplateData(grimoireId, templateId));
        setValue({});
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="item-template-data-dialog">
                <DialogHeader>
                    <DialogTitle>{t('System values: {{name}}', { name: recipe.name })}</DialogTitle>
                    <DialogDescription>{t('Equipment slot, modifiers and actions of this item for a game template.')}</DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-1.5">
                    <Label>{t('Game template')}</Label>
                    <Select value={templateId} onValueChange={setTemplateId}>
                        <SelectTrigger aria-label={t('Game template')}><SelectValue /></SelectTrigger>
                        <SelectContent>{(templates.data ?? []).filter(x => x.latestVersion).map(x => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}</SelectContent>
                    </Select>
                </div>
                {published && !data.isPending ? <ItemDataEditor template={published} value={value} onChange={setValue} /> : <Skeleton className="h-48" />}
                <DialogFooter>
                    {data.data?.[recipe.id] && <Button variant="ghost" className="mr-auto text-destructive" onClick={remove}>{t('Remove values')}</Button>}
                    <Button variant="outline" onClick={() => onOpenChange(false)}>{t('Cancel')}</Button>
                    <Button onClick={save} disabled={busy || !published} data-testid="item-template-data-save">{t('Save')}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
