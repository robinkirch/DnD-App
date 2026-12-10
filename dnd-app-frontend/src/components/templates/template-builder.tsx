'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
    computeSheet, diffTemplates, generateDefaultLayout, labelText, TEMPLATE_STEPS, trackStatus, validateTemplate,
    type CharacterData, type GameTemplate, type TemplateStep, type TrackStatus,
} from '@tavern/shared';
import { AlertTriangle, ArrowLeft, Check, Copy, Dices, Download, Eye, Lock, Monitor, Save, Smartphone, Upload } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { errorText } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import { createTemplate, discardTemplateDraft, publishTemplate, saveTemplateDraft, type TemplateDetail } from '@/lib/data-service';
import { queryKeys, useInvalidate } from '@/lib/queries';
import { Button } from '@/components/ui/button';
import { TavernFloor } from '@/components/tavern/tavern-room';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { CharacterSheet } from '@/components/character/character-sheet';
import {
    AdvancementStep, AmmoStep, ChecksStep, DerivedStep, InputValuesStep, LayoutStep, ListsStep, MetaStep, ProgressionStep, ResourcesStep, Section, SlotsStep,
} from './builder-steps';
import { CatalogsStep } from './catalogs-step';
import { downloadJson } from './templates-tab';
import { useTourPage } from '@/components/tour/tour-provider';
import { sampleCharacterData } from './sample-data';

/**
 * Vorlagen-Builder: 12 feste Schritte (für alle Systeme gleich), rechts Testcharakter, Prüfung und Versionen.
 * Entwurf speichern (Struktur wird geprüft) und als neue Version veröffentlichen (Inhalt wird geprüft).
 * Mitgelieferte Vorlagen sind schreibgeschützt (nur ansehen, kopieren).
 */
export function TemplateBuilder({ detail }: { detail: TemplateDetail }) {
    const { t, language } = useI18n();
    const router = useRouter();
    const invalidate = useInvalidate();
    const { showConfirm, confirmDialog } = useConfirmDialog();
    const readOnly = !detail.editable;
    const initial = (detail.draft ?? detail.published) as GameTemplate;
    const [template, setTemplate] = useState<GameTemplate>(initial);
    const [dirty, setDirty] = useState(false);
    const [step, setStep] = useState<TemplateStep>('meta');
    const [busy, setBusy] = useState(false);
    const [preview, setPreview] = useState<'desktop' | 'phone' | null>(null);
    // Beispielwerte (1–12, Regeln der Vorlage) + eigene Eingaben im Testcharakter (haben Vorrang)
    const [seed, setSeed] = useState(1);
    const [overrides, setOverrides] = useState<CharacterData | null>(null);
    const sampleData = useMemo(() => sampleCharacterData(template, seed), [template, seed]);
    const testData: CharacterData = useMemo(() => overrides ? {
        ...sampleData,
        values: { ...sampleData.values, ...overrides.values },
        lists: { ...sampleData.lists, ...overrides.lists },
        resources: { ...sampleData.resources, ...overrides.resources },
    } : sampleData, [sampleData, overrides]);
    const setTestData = (next: CharacterData) => setOverrides(next);

    useEffect(() => {
        if (!dirty) setTemplate((detail.draft ?? detail.published) as GameTemplate);
    }, [detail]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        const warn = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); } };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [dirty]);

    useTourPage('templateBuilder', { ready: true, isDm: true });
    const change = (next: GameTemplate) => { setTemplate(next); setDirty(true); };
    const issues = useMemo(() => validateTemplate(template), [template]);
    const errors = issues.filter(i => i.level === 'error');
    const sheet = useMemo(() => computeSheet(template, testData, [], language), [template, testData, language]);
    const tracks = useMemo(() => {
        const result: Record<string, TrackStatus> = {};
        for (const p of template.progression ?? []) { try { result[p.key] = trackStatus(template, p.key, testData); } catch { /* ungültige Spur */ } }
        return result;
    }, [template, testData]);
    const diff = useMemo(() => (detail.published ? diffTemplates(detail.published, template) : null), [detail.published, template]);

    const save = async () => {
        setBusy(true);
        try {
            const saved = await saveTemplateDraft(detail.id, template);
            setDirty(false);
            await invalidate(queryKeys.template(detail.id), queryKeys.templates);
            toast({ title: t('Draft saved') });
            return saved;
        } catch (error) {
            toast({ title: t('Could not save'), description: errorText(error), variant: 'destructive' });
            return null;
        } finally { setBusy(false); }
    };

    const publish = async () => {
        if (dirty && !(await save())) return;
        setBusy(true);
        try {
            const published = await publishTemplate(detail.id);
            await invalidate(queryKeys.template(detail.id), queryKeys.templates);
            toast({ title: t('Version {{version}} published', { version: String(published.latestVersion) }) });
        } catch (error) {
            toast({ title: t('Could not publish'), description: errorText(error), variant: 'destructive' });
        } finally { setBusy(false); }
    };

    const copy = async () => {
        try {
            const created = await createTemplate({ name: t('{{name}} (Copy)', { name: detail.name }), copyFrom: detail.id });
            await invalidate(queryKeys.templates);
            router.push(`/templates/${created.id}`);
        } catch (error) {
            toast({ title: t('Could not create template'), description: errorText(error), variant: 'destructive' });
        }
    };

    const stepIssues = (s: TemplateStep) => issues.filter(i => i.level === 'error' && pathStep(i.path, template) === s).length;
    const stepProps = { template, onChange: change, readOnly };
    const testInputs = (template.values ?? []).filter(v => v.kind === 'input' && (v.type ?? 'number') === 'number').slice(0, 9);

    return (
        <div className="flex flex-1 flex-col" data-testid="template-builder">
            {confirmDialog}
            <div className="tv-bar"><div className="tv-wrap">
                <div className="tv-title">
                    <button type="button" className="tv-back" aria-label={t('Back')} title={t('Back')} onClick={() => router.push('/')}><ArrowLeft className="h-5 w-5" aria-hidden="true" /></button>
                    <div className="min-w-0">
                    <h1 className="font-headline">{labelText(template.meta.name, language) || detail.name}{readOnly && <Lock className="h-5 w-5 shrink-0" aria-hidden="true" />}</h1>
                    <p className="text-[15px]">
                        {[detail.latestVersion ? t('Published: version {{version}}', { version: String(detail.latestVersion) }) : t('Not published yet'),
                            readOnly ? t('Built-in template – view only') : detail.draft || dirty ? t('Draft') : null].filter(Boolean).join(' · ')}
                    </p>
                    </div>
                </div>
                <div className="tv-actions" data-tour="builder-actions">
                    <button type="button" className="tv-alt" onClick={() => downloadJson(detail.name, template)}><Download className="h-5 w-5" aria-hidden="true" />{t('Export JSON')}</button>
                    <button type="button" className="tv-alt" onClick={() => setPreview('desktop')} data-testid="builder-preview" data-tour="builder-preview"><Eye className="h-5 w-5" aria-hidden="true" />{t('Preview')}</button>
                    {readOnly ? (
                        <button type="button" className="tv-cta" onClick={copy}><Copy className="h-5 w-5" aria-hidden="true" />{t('Create copy')}</button>
                    ) : (
                        <>
                            <button type="button" className="tv-alt" onClick={save} disabled={busy || !dirty} data-testid="builder-save"><Save className="h-5 w-5" aria-hidden="true" />{t('Save draft')}</button>
                            <button type="button" className="tv-cta" onClick={publish} disabled={busy || errors.length > 0 || (!dirty && !detail.draft)} data-testid="builder-publish">
                                <Upload className="h-5 w-5" aria-hidden="true" />{t('Publish version {{version}}', { version: String((detail.latestVersion ?? 0) + 1) })}
                            </button>
                        </>
                    )}
                </div>
            </div></div>

            <div className="tv-area tv-workshop flex-1"><TavernFloor /><div className="tv-wrap tv-build">
                <nav aria-label={t('Steps')} data-tour="builder-steps" className="tv-steps">
                    {TEMPLATE_STEPS.map((s, i) => {
                        const count = stepIssues(s);
                        return (
                            <button key={s} type="button" onClick={() => setStep(s)} data-testid={`builder-step-${s}`} aria-current={step === s ? 'step' : undefined}>
                                <span className="tv-nr">{i + 1}</span>
                                <span className="flex-1">{t(`step_${s}` as any)}</span>
                                {count > 0 && <span className="rounded-full bg-[#9c3429] px-2 text-xs font-bold text-white">{count}</span>}
                            </button>
                        );
                    })}
                </nav>

                <section className="tv-sheet tv-work" data-tour="builder-main">
                    <span className="tv-pin" />
                    <h2 className="font-headline">{t('Step {{n}} · {{name}}', { n: String(TEMPLATE_STEPS.indexOf(step) + 1), name: t(`step_${step}` as any) })}</h2>
                    {step === 'meta' && <MetaStep {...stepProps} />}
                    {step === 'values' && <InputValuesStep {...stepProps} />}
                    {step === 'catalogs' && <CatalogsStep {...stepProps} />}
                    {step === 'derived' && <DerivedStep {...stepProps} />}
                    {step === 'checks' && <ChecksStep {...stepProps} />}
                    {step === 'lists' && <ListsStep {...stepProps} />}
                    {step === 'resources' && <ResourcesStep {...stepProps} />}
                    {step === 'slots' && <SlotsStep {...stepProps} />}
                    {step === 'ammo' && <AmmoStep {...stepProps} />}
                    {step === 'progression' && <ProgressionStep {...stepProps} />}
                    {step === 'advancement' && <AdvancementStep {...stepProps} />}
                    {step === 'layout' && (
                        <LayoutStep {...stepProps} onGenerate={() => showConfirm(t('Generate default sheet'), t('Replaces the current layout with a sheet generated from all values and lists.'), t('Layout generated'), async () => change({ ...template, layout: generateDefaultLayout(template) }))} />
                    )}
                    {step === 'publish' && (
                        <div className="flex flex-col gap-6">
                            <Section title={t('Check')} description={t('Errors prevent publishing, warnings do not.')}>
                                <IssueList issues={issues} onJump={path => setStep(pathStep(path, template))} />
                            </Section>
                            {diff && (
                                <Section title={t('Changes compared to version {{version}}', { version: String(detail.latestVersion) })}>
                                    <ul className="text-sm list-disc ml-5">
                                        {diff.added.length > 0 && <li>{t('New')}: {diff.added.join(', ')}</li>}
                                        {diff.removed.length > 0 && <li className="text-red-700 dark:text-red-400">{t('Removed (values of these keys are no longer used)')}: {diff.removed.join(', ')}</li>}
                                        {diff.changed.length > 0 && <li>{t('Changed')}: {diff.changed.join(', ')}</li>}
                                        {!diff.added.length && !diff.removed.length && !diff.changed.length && <li>{t('No changes.')}</li>}
                                    </ul>
                                    <p className="text-xs text-muted-foreground">{t('After publishing, DMs of campaigns using this template see an update hint and switch with one click.')}</p>
                                </Section>
                            )}
                            {!readOnly && detail.draft && detail.latestVersion && (
                                <Button variant="ghost" className="self-start text-destructive" onClick={() => showConfirm(t('Discard draft'), t('Return to the published version?'), t('Draft discarded'), async () => {
                                    const reset = await discardTemplateDraft(detail.id);
                                    setTemplate(reset.published as GameTemplate);
                                    setDirty(false);
                                    await invalidate(queryKeys.template(detail.id), queryKeys.templates);
                                })}>{t('Discard draft')}</Button>
                            )}
                        </div>
                    )}
                </section>

                <aside className="tv-notes">
                    <section className="tv-sheet" data-tour="builder-test">
                        <span className="tv-pin" />
                        <h3 className="font-headline">{t('Test character')}</h3>
                        <p className="text-xs text-muted-foreground mb-2">{t('Sample values 1–12, change them to try out formulas – not saved.')}</p>
                        <div className="grid grid-cols-3 gap-2">
                            {testInputs.map(v => (
                                <label key={v.key} className="flex flex-col gap-1 text-xs text-muted-foreground">
                                    {v.short || labelText(v.label, language)}
                                    <Input className="h-8" type="number" value={String(testData.values[v.key] ?? '')}
                                        onChange={e => setTestData({ ...testData, values: { ...testData.values, [v.key]: Number(e.target.value) } })} />
                                </label>
                            ))}
                        </div>
                        <dl className="mt-3 flex flex-col gap-1 text-sm">
                            {(template.values ?? []).filter(v => v.kind === 'derived').slice(0, 12).map(v => (
                                <div key={v.key} className="flex justify-between gap-2">
                                    <dt className="text-muted-foreground truncate">{labelText(v.label, language) || v.key}</dt>
                                    <dd className={cn('font-mono', sheet.values[v.key]?.error && 'text-destructive')}>{sheet.values[v.key]?.error ? '!' : String(sheet.values[v.key]?.value ?? '–')}</dd>
                                </div>
                            ))}
                        </dl>
                    </section>
                    <section className="tv-sheet" data-testid="builder-issues" data-tour="builder-issues">
                        <span className="tv-pin" />
                        <h3 className="font-headline">{t('Check')}</h3>
                        {errors.length === 0 ? <p className="text-sm text-emerald-700 dark:text-emerald-400 flex items-center gap-1"><Check className="h-4 w-4" />{t('All formulas valid')}</p> : null}
                        <IssueList issues={issues.slice(0, 8)} compact onJump={path => setStep(pathStep(path, template))} />
                    </section>
                    <section className="tv-sheet">
                        <span className="tv-pin" />
                        <h3 className="font-headline">{t('Versions')}</h3>
                        <ul className="text-sm flex flex-col gap-1">
                            {(dirty || detail.draft) && !readOnly && <li className="flex justify-between"><span>{t('Draft')}</span><span className="text-amber-800 dark:text-amber-400">{dirty ? t('unsaved') : t('saved')}</span></li>}
                            {[...detail.versions].reverse().map(v => (
                                <li key={v.version} className="flex justify-between"><span>v{v.version}</span><span className="text-muted-foreground">{new Date(v.publishedAt).toLocaleDateString(language)}</span></li>
                            ))}
                            {detail.versions.length === 0 && <li className="text-muted-foreground">{t('Not published yet')}</li>}
                        </ul>
                    </section>
                </aside>
            </div></div>

            <Dialog open={!!preview} onOpenChange={open => !open && setPreview(null)}>
                <DialogContent className="max-w-[95vw] w-[1200px] max-h-[90vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle className="flex flex-wrap items-center gap-2 pr-6">{t('Preview')}
                            <Button size="sm" variant={preview === 'desktop' ? 'default' : 'outline'} onClick={() => setPreview('desktop')}><Monitor className="mr-1 h-4 w-4" />{t('Desktop')}</Button>
                            <Button size="sm" variant={preview === 'phone' ? 'default' : 'outline'} onClick={() => setPreview('phone')}><Smartphone className="mr-1 h-4 w-4" />{t('Phone')}</Button>
                            <Button size="sm" variant="outline" onClick={() => { setSeed(s => s + 1); setOverrides(null); }} data-testid="preview-reroll"><Dices className="mr-1 h-4 w-4" />{t('New sample values')}</Button>
                        </DialogTitle>
                    </DialogHeader>
                    <div className={cn('mx-auto', preview === 'phone' ? 'w-[390px] max-w-full' : 'w-full')}>
                        <CharacterSheet template={template} data={testData} sheet={sheet} tracks={tracks} editing={false} isDm readOnly singleColumn={preview === 'phone'}
                            onChange={update => setTestData(update(testData))} renderEquipment={() => <p className="text-sm text-muted-foreground">{(template.slots ?? []).map(s => labelText(s.label, language)).join(' · ') || '–'}</p>} />
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
}

function IssueList({ issues, compact, onJump }: { issues: { level: string; path: string; message: string }[]; compact?: boolean; onJump?: (path: string) => void }) {
    const { t } = useI18n();
    if (!issues.length) return compact ? null : <p className="text-sm text-emerald-700 dark:text-emerald-400">{t('No problems found.')}</p>;
    return (
        <ul className="flex flex-col gap-1 text-sm">
            {issues.map((issue, i) => (
                <li key={i} className={cn('flex gap-1.5', issue.level === 'error' ? 'text-red-700 dark:text-red-400' : 'text-amber-800 dark:text-amber-400')}>
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    {onJump ? (
                        <button type="button" className="min-w-0 break-words text-left hover:underline" onClick={() => onJump(issue.path)} title={t('Go to step')}>
                            <span className="font-mono text-xs">{issue.path}</span>: {issue.message}
                        </button>
                    ) : <span className="min-w-0 break-words"><span className="font-mono text-xs">{issue.path}</span>: {issue.message}</span>}
                </li>
            ))}
        </ul>
    );
}

/** Zu welchem Schritt gehört ein Fehlerpfad? (Zähler in der Schrittliste) */
function pathStep(path: string, template: GameTemplate): TemplateStep {
    const head = path.split(/[.[]/)[0];
    if (head === 'values') {
        const m = /^values\[(\d+)\]/.exec(path);
        const key = m ? template.values[Number(m[1])]?.kind : path.startsWith('values.') ? template.values.find(v => v.key === path.split('.')[1])?.kind : undefined;
        return key === 'input' ? 'values' : 'derived';
    }
    const map: Record<string, TemplateStep> = {
        catalogs: 'catalogs', functions: 'derived', tables: 'derived', checks: 'checks', lists: 'lists', resources: 'resources', events: 'resources', slots: 'slots',
        progression: 'progression', advancement: 'advancement', layout: 'layout',
    };
    return map[head] ?? 'publish';
}
