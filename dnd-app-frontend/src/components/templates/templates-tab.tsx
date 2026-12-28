'use client';

import { useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { labelText, type GameTemplate } from '@tavern/shared';
import { Copy, Download, Eye, FileUp, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { JsonHelpButton } from '@/components/json-help';
import { TEMPLATE_EXAMPLE, TEMPLATE_ROWS } from '@/lib/json-examples';
import { toast } from '@/hooks/use-toast';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { errorText } from '@/lib/api-error';
import { createTemplate, deleteTemplate, getTemplate, type TemplateSummary } from '@/lib/data-service';
import { queryKeys, useInvalidate, useTemplates } from '@/lib/queries';
import { Button } from '@/components/ui/button';
import { TemplateSketch } from '@/components/tavern/template-sketch';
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
export function TemplatesTab({ actionSlot }: { actionSlot: HTMLElement | null }) {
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
    const copy = (item: TemplateSummary) => create({ name: t('{{name}} (Copy)', { name: item.name }), copyFrom: item.id });
    const iconButton = (label: string, icon: ReactNode, onClick: () => void, disabled = false) => (
        <button type="button" className="tv-icon-btn" aria-label={label} title={label} onClick={onClick} disabled={disabled}>{icon}</button>
    );
    const version = (item: TemplateSummary) => item.latestVersion ? t('Version {{version}}', { version: String(item.latestVersion) }) : t('Not published yet');
    const own = list.filter(x => !x.builtin);
    return (
        <div className="tv-wrap tv-desk" data-testid="templates-list">
            {confirmDialog}
            {actionSlot && createPortal(
                <>
                    <input ref={fileInput} type="file" accept="application/json,.json" className="hidden" data-testid="template-import-input"
                        onChange={e => { const file = e.target.files?.[0]; if (file) void importFile(file); e.target.value = ''; }} />
                    <button type="button" className="tv-alt" onClick={() => fileInput.current?.click()}><FileUp className="h-5 w-5" aria-hidden="true" />{t('Import JSON')}</button>
                    <JsonHelpButton
                        title={t('Template file')}
                        intro={t('jsonhelp_template_intro')}
                        rows={TEMPLATE_ROWS}
                        example={TEMPLATE_EXAMPLE}
                        fileName="beispiel-vorlage.json"
                        testId="template-import-help"
                        className="self-center"
                    />
                    <button type="button" className="tv-cta" onClick={() => { setName(''); setCopyFrom('builtin-empty'); setCreateOpen(true); }} data-testid="template-new"><Plus className="h-5 w-5" aria-hidden="true" />{t('New template')}</button>
                </>,
                actionSlot,
            )}

            <div className="tv-plate"><h2 className="font-headline">{t('Your own templates')}</h2><p>{t('A template describes the character sheet of a system. Each campaign uses a fixed version.')}</p></div>
            {own.length === 0 && !templates.isPending && <p className="mb-11 rounded-lg bg-background p-6 text-center">{t('No templates of your own yet. Copy a built-in one or start empty.')}</p>}
            {templates.isPending ? <div className="tv-own"><Skeleton className="h-72" /><Skeleton className="h-72" /></div> : own.length > 0 && (
                <div className="tv-own">
                    {own.map(item => (
                        <article key={item.id} className="tv-sheet" data-testid="template-card" data-template-id={item.id}>
                            <span className="tv-pin" />
                            <TemplateSketch template={item} />
                            <div className="flex items-center justify-between gap-2.5">
                                <h3 className="font-headline">{item.name}</h3>
                                {item.hasDraft && <span className="rounded-full bg-[#2f5f94] px-2.5 py-0.5 text-sm font-bold text-white">{t('Draft')}</span>}
                            </div>
                            <p className="text-muted-foreground">{[item.system, version(item)].filter(Boolean).join(' · ')}<br />{t('Last changed {{date}}', { date: new Date(item.updatedAt).toLocaleDateString() })}</p>
                            <div className="tv-foot">
                                <Button className="h-11 text-base font-bold" onClick={() => router.push(`/templates/${item.id}`)}><Pencil aria-hidden="true" />{t('Edit')}</Button>
                                <span>
                                    {iconButton(t('Copy'), <Copy className="h-5 w-5" />, () => copy(item), busy || !item.latestVersion)}
                                    {iconButton(t('Export JSON'), <Download className="h-5 w-5" />, () => exportTemplate(item))}
                                    {iconButton(t('Delete'), <Trash2 className="h-5 w-5" />, () => showConfirm(t('Delete template'), t('Delete "{{name}}"? Campaigns using it must switch first.', { name: item.name }), t('Template deleted'), async () => {
                                        await deleteTemplate(item.id);
                                        await invalidate(queryKeys.templates);
                                    }))}
                                </span>
                            </div>
                        </article>
                    ))}
                </div>
            )}

            <div className="tv-plate"><h2 className="font-headline">{t('Built-in')}</h2><p>{t('Create a copy to adapt one.')}</p></div>
            <div className="tv-fix">
                {templates.isPending && [0, 1, 2, 3].map(i => <Skeleton key={i} className="h-60" />)}
                {list.filter(x => x.builtin).map(item => (
                    <article key={item.id} className="tv-sheet tv-small" data-testid="template-card" data-template-id={item.id}>
                        <span className="tv-seal" title={t('Built-in')}><Lock className="h-[18px] w-[18px]" aria-hidden="true" /></span>
                        <TemplateSketch template={item} />
                        <h3 className="font-headline">{item.name}</h3>
                        <p className="text-muted-foreground">{version(item)}</p>
                        <div className="tv-foot">
                            <button type="button" className="tv-ghost" onClick={() => copy(item)} disabled={busy || !item.latestVersion}><Copy className="h-[18px] w-[18px]" aria-hidden="true" />{t('Copy')}</button>
                            <span>
                                {iconButton(t('View'), <Eye className="h-5 w-5" />, () => router.push(`/templates/${item.id}`))}
                                {iconButton(t('Export JSON'), <Download className="h-5 w-5" />, () => exportTemplate(item))}
                            </span>
                        </div>
                    </article>
                ))}
            </div>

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
