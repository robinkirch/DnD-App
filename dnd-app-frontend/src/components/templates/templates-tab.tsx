'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { labelText, type GameTemplate } from '@tavern/shared';
import { Copy, Download, FileUp, LayoutTemplate, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { errorText } from '@/lib/api-error';
import { createTemplate, deleteTemplate, getTemplate, type TemplateSummary } from '@/lib/data-service';
import { queryKeys, useInvalidate, useTemplates } from '@/lib/queries';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

/** JSON-Datei herunterladen (Export einer Vorlage). */
export function downloadJson(name: string, data: unknown) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name.replace(/[^a-z0-9äöüß_-]+/gi, '_') || 'template'}.json`;
    a.click();
    URL.revokeObjectURL(url);
}

/**
 * Reiter „Spielvorlagen“ auf der Startseite (nur globale Rolle DM): mitgelieferte und eigene Vorlagen,
 * neu anlegen (leer oder als Kopie), JSON importieren/exportieren, bearbeiten im Builder, löschen.
 */
export function TemplatesTab() {
    const { t } = useI18n();
    const router = useRouter();
    const invalidate = useInvalidate();
    const templates = useTemplates();
    const { showConfirm, confirmDialog } = useConfirmDialog();
    const [createOpen, setCreateOpen] = useState(false);
    const [name, setName] = useState('');
    const [copyFrom, setCopyFrom] = useState('builtin-empty');
    const [busy, setBusy] = useState(false);
    const fileInput = useRef<HTMLInputElement>(null);

    const create = async (input: { name: string; copyFrom?: string; template?: unknown }) => {
        setBusy(true);
        try {
            const created = await createTemplate(input);
            await invalidate(queryKeys.templates);
            setCreateOpen(false);
            router.push(`/templates/${created.id}`);
        } catch (error) {
            toast({ title: t('Could not create template'), description: errorText(error), variant: 'destructive' });
        } finally { setBusy(false); }
    };

    const importFile = async (file: File) => {
        try {
            const json = JSON.parse(await file.text()) as GameTemplate;
            const importedName = labelText(json?.meta?.name) || file.name.replace(/\.json$/i, '');
            await create({ name: importedName, template: json });
        } catch (error) {
            toast({ title: t('Import failed'), description: error instanceof SyntaxError ? t('The file is not valid JSON.') : errorText(error), variant: 'destructive' });
        }
    };

    const exportTemplate = async (summary: TemplateSummary) => {
        try {
            const detail = await getTemplate(summary.id);
            const data = detail.draft ?? detail.published;
            if (!data) return;
            downloadJson(summary.name, data);
        } catch (error) {
            toast({ title: t('Export failed'), description: errorText(error), variant: 'destructive' });
        }
    };

    const list = templates.data ?? [];
    return (
        <div className="flex flex-col gap-4" data-testid="templates-list">
            {confirmDialog}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-muted-foreground text-sm max-w-2xl">{t('Game templates describe the character sheet of a system: values, rolls, lists, equipment slots, progression and layout. Each campaign uses a fixed version.')}</p>
                <div className="flex gap-2">
                    <input ref={fileInput} type="file" accept="application/json,.json" className="hidden" data-testid="template-import-input"
                        onChange={e => { const file = e.target.files?.[0]; if (file) void importFile(file); e.target.value = ''; }} />
                    <Button variant="outline" onClick={() => fileInput.current?.click()}><FileUp className="mr-2 h-4 w-4" />{t('Import JSON')}</Button>
                    <Button onClick={() => { setName(''); setCopyFrom('builtin-empty'); setCreateOpen(true); }} data-testid="template-new"><Plus className="mr-2 h-4 w-4" />{t('New template')}</Button>
                </div>
            </div>

            {templates.isPending ? (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3"><Skeleton className="h-40" /><Skeleton className="h-40" /><Skeleton className="h-40" /></div>
            ) : (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                    {list.map(item => (
                        <Card key={item.id} className="flex flex-col" data-testid="template-card" data-template-id={item.id}>
                            <CardHeader>
                                <CardTitle className="flex items-center gap-2 text-lg">
                                    <LayoutTemplate className="h-5 w-5 text-muted-foreground" />{item.name}
                                    {item.builtin && <Lock className="h-4 w-4 text-muted-foreground" aria-label={t('Built-in')} />}
                                </CardTitle>
                                <CardDescription>
                                    {[item.system, item.latestVersion ? t('Version {{version}}', { version: String(item.latestVersion) }) : t('Not published yet'), item.hasDraft ? t('Draft') : null].filter(Boolean).join(' · ')}
                                </CardDescription>
                            </CardHeader>
                            <CardContent className="flex-1 text-sm text-muted-foreground">
                                {item.builtin ? t('Built-in template. Create a copy to adapt it.') : t('Last changed {{date}}', { date: new Date(item.updatedAt).toLocaleDateString() })}
                            </CardContent>
                            <CardFooter className="flex flex-wrap gap-2">
                                <Button size="sm" variant="outline" onClick={() => router.push(`/templates/${item.id}`)}>
                                    <Pencil className="mr-1 h-4 w-4" />{item.builtin ? t('View') : t('Edit')}
                                </Button>
                                <Button size="sm" variant="outline" onClick={() => create({ name: t('{{name}} (Copy)', { name: item.name }), copyFrom: item.id })} disabled={busy || !item.latestVersion}>
                                    <Copy className="mr-1 h-4 w-4" />{t('Copy')}
                                </Button>
                                <Button size="sm" variant="ghost" onClick={() => exportTemplate(item)} aria-label={t('Export JSON')}><Download className="h-4 w-4" /></Button>
                                {!item.builtin && (
                                    <Button size="sm" variant="ghost" aria-label={t('Delete')}
                                        onClick={() => showConfirm(t('Delete template'), t('Delete "{{name}}"? Campaigns using it must switch first.', { name: item.name }), t('Template deleted'), async () => {
                                            await deleteTemplate(item.id);
                                            await invalidate(queryKeys.templates);
                                        })}>
                                        <Trash2 className="h-4 w-4" />
                                    </Button>
                                )}
                            </CardFooter>
                        </Card>
                    ))}
                </div>
            )}

            <Dialog open={createOpen} onOpenChange={setCreateOpen}>
                <DialogContent data-testid="template-create-dialog">
                    <DialogHeader>
                        <DialogTitle>{t('New template')}</DialogTitle>
                        <DialogDescription>{t('Start empty or from a copy. You can change everything later.')}</DialogDescription>
                    </DialogHeader>
                    <div className="flex flex-col gap-3">
                        <div className="flex flex-col gap-1.5"><Label htmlFor="template-name">{t('Name')}</Label><Input id="template-name" value={name} onChange={e => setName(e.target.value)} /></div>
                        <div className="flex flex-col gap-1.5">
                            <Label>{t('Start from')}</Label>
                            <Select value={copyFrom} onValueChange={setCopyFrom}>
                                <SelectTrigger aria-label={t('Start from')}><SelectValue /></SelectTrigger>
                                <SelectContent>{list.filter(x => x.latestVersion).map(x => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}</SelectContent>
                            </Select>
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setCreateOpen(false)}>{t('Cancel')}</Button>
                        <Button disabled={busy || !name.trim()} onClick={() => create({ name: name.trim(), copyFrom })} data-testid="template-create">{t('Create')}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
