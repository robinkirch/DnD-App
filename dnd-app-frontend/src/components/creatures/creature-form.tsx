'use client';

import { useRef, useState, type ReactNode } from 'react';
import { Plus, Trash2, Upload } from 'lucide-react';
import { BODY_SIZES, BODY_SIZE_LABELS, CREATURE_LIMITS as LIMITS, normalizeDice, type BodySize, type CreatureSection, type CreatureValues } from '@tavern/shared';
import type { CreatureInput } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import { resizeImage } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

const textOf = (value: number | null | undefined) => (value === null || value === undefined ? '' : String(value).replace('.', ','));
/** Zahl aus einem Textfeld; leer oder Unsinn = null. */
const numberFrom = (value: string) => {
    const n = Number(value.trim().replace(',', '.').replace('−', '-').replace(/^\+/, ''));
    return value.trim() !== '' && Number.isFinite(n) ? n : null;
};
const wholeFrom = (value: string) => { const n = numberFrom(value); return n === null ? null : Math.round(n); };
/** Eintrag einer Liste ändern bzw. entfernen. */
const patchAt = <T,>(list: T[], index: number, patch: Partial<T>) => list.map((x, i) => (i === index ? { ...x, ...patch } : x));
const without = <T,>(list: T[], index: number) => list.filter((_, i) => i !== index);
const SELECT = 'h-10 w-full rounded-md border border-input bg-background px-2 text-sm';
const ABILITY_COLUMNS = [['label', 'Name'], ['score', 'Value'], ['mod', 'Modifier'], ['save', 'Saving throw']] as const;

/** Monster anlegen oder bearbeiten. Nur der Name ist Pflicht; `initial` kommt aus der Sammlung oder aus einem eingefügten Wertekasten. */
export function CreatureForm({ initial, onSave, onCancel }: {
    initial: CreatureValues & { image?: string | null };
    onSave: (input: CreatureInput) => Promise<void>;
    onCancel: () => void;
}) {
    const { t, language } = useI18n();
    const lang = language === 'en' ? 'en' : 'de';
    const file = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const [image, setImage] = useState(initial.image ?? null);
    const [draft, setDraft] = useState({
        name: initial.name, alias: initial.alias ?? '', kind: initial.kind ?? '', size: initial.size ?? '', hitPoints: textOf(initial.hitPoints), hitDice: initial.hitDice ?? '',
        initiativeBonus: textOf(initial.initiativeBonus), speed: textOf(initial.speed?.distance), unit: initial.speed?.unit ?? (lang === 'en' ? 'ft' : 'm'), notes: initial.notes ?? '',
    });
    const [facts, setFacts] = useState(initial.facts);
    const [abilities, setAbilities] = useState(() => initial.abilities.map(a => ({ label: a.label, score: textOf(a.score), mod: textOf(a.mod), save: textOf(a.save) })));
    const [sections, setSections] = useState<CreatureSection[]>(initial.sections);
    const set = (patch: Partial<typeof draft>) => setDraft(prev => ({ ...prev, ...patch }));
    const badDice = draft.hitDice.trim() !== '' && normalizeDice(draft.hitDice) === null;

    const pickImage = async (picked: File | undefined) => {
        if (!picked) return;
        try { setImage(await resizeImage(picked, 800, 800)); } catch { toast({ title: t('This image could not be read.'), variant: 'destructive' }); }
    };
    const save = async () => {
        setBusy(true);
        try {
            const speed = numberFrom(draft.speed);
            await onSave({
                name: draft.name.trim(), alias: draft.alias, kind: draft.kind, size: (draft.size || null) as BodySize | null,
                hitPoints: wholeFrom(draft.hitPoints) || null, hitDice: draft.hitDice, initiativeBonus: wholeFrom(draft.initiativeBonus),
                speed: speed === null || speed < 0 ? null : { distance: speed, unit: draft.unit }, notes: draft.notes, image,
                facts: facts.filter(f => f.label.trim() || f.value.trim()),
                abilities: abilities.filter(a => a.label.trim()).map(a => ({ label: a.label, score: wholeFrom(a.score), mod: wholeFrom(a.mod), save: wholeFrom(a.save) })),
                sections: sections.map(s => ({ ...s, entries: s.entries.filter(e => e.name.trim() || e.text.trim()) })).filter(s => s.title.trim() || s.entries.length > 0),
            });
        } catch (error) {
            toast({ title: t('Error'), description: errorText(error), variant: 'destructive' });
            setBusy(false);
        }
    };
    const patchEntries = (index: number, change: (entries: CreatureSection['entries']) => CreatureSection['entries']) =>
        setSections(prev => prev.map((s, i) => (i === index ? { ...s, entries: change(s.entries) } : s)));

    return (
        <form className="space-y-4 pb-2" data-testid="creature-form" onSubmit={e => { e.preventDefault(); if (draft.name.trim() && !badDice && !busy) void save(); }}>
            <div className="flex gap-4">
                <div className="space-y-1">
                    <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border-2 border-dashed bg-muted">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {image ? <img src={image} alt="" className="h-full w-full object-cover" /> : <span className="text-xs text-muted-foreground">–</span>}
                    </div>
                    <input ref={file} type="file" accept="image/*" className="hidden" onChange={e => { void pickImage(e.target.files?.[0]); e.target.value = ''; }} data-testid="creature-image" />
                    <Button type="button" size="sm" variant="outline" className="w-24" onClick={() => file.current?.click()}><Upload className="mr-1 h-3.5 w-3.5" />{t('Image')}</Button>
                    {image && <Button type="button" size="sm" variant="ghost" className="w-24" onClick={() => setImage(null)}>{t('Remove')}</Button>}
                </div>
                <div className="grid min-w-0 flex-1 content-start gap-3 sm:grid-cols-2">
                    <Field id="creature-name" label={t('Name')}><Input id="creature-name" value={draft.name} maxLength={LIMITS.name} autoFocus onChange={e => set({ name: e.target.value })} data-testid="creature-name" /></Field>
                    <Field id="creature-alias" label={t('Name for the players (optional)')}><Input id="creature-alias" value={draft.alias} maxLength={60} placeholder={t('e.g. "Hooded figure"')} onChange={e => set({ alias: e.target.value })} data-testid="creature-alias" /></Field>
                    <Field id="creature-kind" label={t('Kind')}><Input id="creature-kind" value={draft.kind} maxLength={LIMITS.kind} onChange={e => set({ kind: e.target.value })} /></Field>
                    <Field id="creature-size" label={t('combat_size')}>
                        <select id="creature-size" className={SELECT} value={draft.size} onChange={e => set({ size: e.target.value })} data-testid="creature-size">
                            <option value="">–</option>{BODY_SIZES.map(size => <option key={size} value={size}>{BODY_SIZE_LABELS[size][lang]}</option>)}
                        </select>
                    </Field>
                </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Field id="creature-hp" label={t('Hit points')}><Input id="creature-hp" inputMode="numeric" value={draft.hitPoints} onChange={e => set({ hitPoints: e.target.value })} data-testid="creature-hp" /></Field>
                <Field id="creature-dice" label={t('Hit point dice')}><Input id="creature-dice" value={draft.hitDice} placeholder={lang === 'en' ? '2d6+2' : '2W6+2'} aria-invalid={badDice} className={badDice ? 'border-destructive' : undefined} onChange={e => set({ hitDice: e.target.value })} data-testid="creature-dice" /></Field>
                <Field id="creature-ini" label={t('Initiative bonus')}><Input id="creature-ini" inputMode="numeric" value={draft.initiativeBonus} onChange={e => set({ initiativeBonus: e.target.value })} data-testid="creature-ini" /></Field>
                <Field id="creature-speed" label={t('Speed per turn')}>
                    <div className="flex gap-1">
                        <Input id="creature-speed" inputMode="decimal" value={draft.speed} onChange={e => set({ speed: e.target.value })} data-testid="creature-speed" />
                        <select className={`${SELECT} w-16`} value={draft.unit} onChange={e => set({ unit: e.target.value as 'm' | 'ft' })} aria-label={t('Unit')}><option value="m">m</option><option value="ft">ft</option></select>
                    </div>
                </Field>
            </div>
            {badDice && <p className="text-xs text-destructive">{t('Examples: 1d20+5, 2d6, 4d6kh3')}</p>}

            <Group title={t('Other values')} hint={t('e.g. armor class, skills, senses')} testId="creature-facts" add={facts.length < LIMITS.facts ? () => setFacts(prev => [...prev, { label: '', value: '' }]) : undefined}>
                {facts.map((f, i) => (
                    <div key={i} className="flex gap-1.5">
                        <Input className="w-2/5" value={f.label} maxLength={LIMITS.factLabel} placeholder={t('Name')} aria-label={t('Name')} onChange={e => setFacts(prev => patchAt(prev, i, { label: e.target.value }))} />
                        <Input value={f.value} maxLength={LIMITS.factValue} placeholder={t('Value')} aria-label={t('Value')} onChange={e => setFacts(prev => patchAt(prev, i, { value: e.target.value }))} />
                        <RemoveButton onClick={() => setFacts(prev => without(prev, i))} />
                    </div>
                ))}
            </Group>
            <Group title={t('Attributes')} testId="creature-abilities" add={abilities.length < LIMITS.abilities ? () => setAbilities(prev => [...prev, { label: '', score: '', mod: '', save: '' }]) : undefined}>
                {abilities.length > 0 && <div className="grid grid-cols-[1.4fr_1fr_1fr_1fr_2.5rem] gap-1.5 text-xs text-muted-foreground">{ABILITY_COLUMNS.map(([key, label]) => <span key={key}>{t(label)}</span>)}</div>}
                {abilities.map((a, i) => (
                    <div key={i} className="grid grid-cols-[1.4fr_1fr_1fr_1fr_2.5rem] gap-1.5">
                        {ABILITY_COLUMNS.map(([key, label]) => (
                            <Input key={key} value={a[key]} maxLength={key === 'label' ? LIMITS.abilityLabel : 6} aria-label={t(label)} onChange={e => setAbilities(prev => patchAt(prev, i, { [key]: e.target.value }))} />
                        ))}
                        <RemoveButton onClick={() => setAbilities(prev => without(prev, i))} />
                    </div>
                ))}
            </Group>
            <Group title={t('Attacks and abilities')} hint={t('Sections such as "Actions" with entries. Dice like 1d6+2 can be rolled with a click later.')} addLabel={t('Add section')} testId="creature-sections"
                add={sections.length < LIMITS.sections ? () => setSections(prev => [...prev, { title: prev.length === 0 ? t('Actions') : '', entries: [{ name: '', text: '' }] }]) : undefined}>
                {sections.map((section, i) => (
                    <div key={i} className="space-y-2 rounded-md border p-2">
                        <div className="flex gap-1.5">
                            <Input className="font-semibold" value={section.title} maxLength={LIMITS.sectionTitle} placeholder={t('Heading')} aria-label={t('Heading')} onChange={e => setSections(prev => patchAt(prev, i, { title: e.target.value }))} />
                            <RemoveButton onClick={() => setSections(prev => without(prev, i))} />
                        </div>
                        {section.entries.map((entry, n) => (
                            <div key={n} className="flex gap-1.5 pl-2">
                                <div className="flex-1 space-y-1">
                                    <Input value={entry.name} maxLength={LIMITS.entryName} placeholder={t('e.g. "Bite"')} aria-label={t('Name')} onChange={e => patchEntries(i, list => patchAt(list, n, { name: e.target.value }))} />
                                    <Textarea rows={Math.min(8, Math.max(2, Math.ceil(entry.text.length / 80)))} value={entry.text} maxLength={LIMITS.entryText} aria-label={t('Text')} onChange={e => patchEntries(i, list => patchAt(list, n, { text: e.target.value }))} />
                                </div>
                                <RemoveButton onClick={() => patchEntries(i, list => without(list, n))} />
                            </div>
                        ))}
                        {section.entries.length < LIMITS.entries && <Button type="button" size="sm" variant="ghost" onClick={() => patchEntries(i, list => [...list, { name: '', text: '' }])}><Plus className="mr-1 h-4 w-4" />{t('Add entry')}</Button>}
                    </div>
                ))}
            </Group>
            <Field id="creature-notes" label={t('Notes (only you see them)')}><Textarea id="creature-notes" rows={3} value={draft.notes} maxLength={LIMITS.notes} onChange={e => set({ notes: e.target.value })} data-testid="creature-notes" /></Field>
            <div className="sticky bottom-0 flex justify-end gap-2 border-t bg-background py-2">
                <Button type="button" variant="outline" onClick={onCancel}>{t('Cancel')}</Button>
                <Button type="submit" disabled={!draft.name.trim() || badDice || busy} data-testid="creature-save">{t('Save')}</Button>
            </div>
        </form>
    );
}

const Field = ({ id, label, children }: { id: string; label: string; children: ReactNode }) => <div className="space-y-1"><Label htmlFor={id}>{label}</Label>{children}</div>;

function Group({ title, hint, add, addLabel, testId, children }: { title: string; hint?: string; add?: () => void; addLabel?: string; testId: string; children: ReactNode }) {
    const { t } = useI18n();
    return (
        <fieldset className="space-y-1.5" data-testid={testId}>
            <legend className="text-sm font-semibold">{title}</legend>
            {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
            {children}
            {add && <Button type="button" size="sm" variant="outline" onClick={add}><Plus className="mr-1 h-4 w-4" />{addLabel ?? t('Add')}</Button>}
        </fieldset>
    );
}

function RemoveButton({ onClick }: { onClick: () => void }) {
    const { t } = useI18n();
    return <Button type="button" size="icon" variant="ghost" className="shrink-0" aria-label={t('Remove')} title={t('Remove')} onClick={onClick}><Trash2 className="h-4 w-4" /></Button>;
}
