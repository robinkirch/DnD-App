'use client';

import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import {
    BODY_SIZE_LABELS, blockVariant, campaignDesign, customFeatureList, layoutBands, layoutBlocks, MOVEMENT_MODE_LABELS, catalogOf, indexTemplate, itemSpellsOf, optionKey, optionLabel, pendingStartItems, resolveDiceText, scopeFromSheet, turnGroups, valueOptions,
    type BodySize, type CampaignDesign, type CharacterCustomFeature, type CharacterData, type ComputedChip, type ComputedSheet, type EquippedItem, type GameTemplate, type LayoutBlock, type ListField, type RollSource, type TemplateList,
    type DerivationPart, type TemplateValue, type TrackStatus,
} from '@tavern/shared';
import { Check, ChevronsDownUp, ChevronsUpDown, Feather, List, Minus, Pencil, Plus, Sparkles, Undo2, Waves, X } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { conditionTone, isKnownCondition } from '@/components/combat/condition-badges';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import type { SpellRecord } from '@/lib/data-service';
import { designImage } from '@/components/campaign-room/campaign-room';
import { blockIcon, D20, LevelShield, Portrait, softHyphens, valueIcon, type PortraitProps } from './sheet-art';
import { bonusOf, canEditValue, choiceIcon, derivationLines, derivationTree, display, edit, hasDerivation, L, newEntryKey, sheetEmblem, signed, valueText, type Lang } from './sheet-utils';
import { SheetHighlightProvider, useAffected, useSheetContext } from './sheet-highlight';
import { TemplateIconView } from '@/components/templates/template-icon';
import { CatalogDetailDialog } from './catalog-detail';
import type { TurnControl } from '@/components/combat/use-turn-control';
import { SpellRows, type CastHandler } from './spell-rows';
import { TurnOptions } from './turn-options';
import { ChoicesButton, ChoicesDialog, EffectBadge, FeatureRow, type PickHandler } from './choice-picker';
import { CustomFeatureDialog, CustomRolls, removeCustomFeature, upsertCustomFeature } from './custom-feature';

/**
 * Charakterbogen aus dem Layout der Vorlage (Spalten mit Blöcken, auf dem Handy untereinander).
 * Pergament-Aussehen aus components/campaign-room/room.css (`cr-…`), die Breite des Bogens bestimmt die Spaltenzahl.
 * Reine Darstellung: Änderungen gehen als Funktion an `onChange`, Würfe als Quelle an `onRoll` (der Server würfelt).
 */
export interface CharacterSheetProps {
    template: GameTemplate;
    data: CharacterData;
    sheet: ComputedSheet;
    tracks: Record<string, TrackStatus>;
    editing: boolean;
    isDm: boolean;
    /** Nur Anzeige (Vorschau im Builder). */
    readOnly?: boolean;
    spells?: SpellRecord[];
    /** Ausgerüstete Items (Angriffe im Bereich „Im Kampf“). */
    equipped?: EquippedItem[];
    onChange: (update: (d: CharacterData) => CharacterData) => void;
    onRoll?: (source: RollSource) => void;
    onCast?: CastHandler;
    /** Ladungen eines Items von Hand setzen (Inventar-ID, verbleibende Ladungen). */
    onCharges?: (itemId: string, current: number) => void;
    /** Zug des Charakters im laufenden Kampf. */
    turn?: TurnControl | null;
    /** Für die Kampagne gibt es eine neuere Version der Vorlage. */
    outdated?: boolean;
    onEvent?: (event: string) => void;
    onAdvance?: (track: string) => void;
    onRequestApproval?: (track: string) => void;
    onApprove?: (track: string, approve: boolean) => void;
    /** Letzter Aufstieg, der sich rückgängig machen lässt (aus `CharacterRecord.lastAdvance`). */
    lastAdvance?: { track: string; fromLevel: number; toLevel: number } | null;
    onUndoAdvance?: () => void;
    onPickSpell?: (list: string) => void;
    onShowSpell?: (spell: SpellRecord) => void;
    renderEquipment?: () => ReactNode;
    /** Startausrüstung eines Katalog-Eintrags übernehmen (`<katalog>:<eintrag>`). */
    onTakeStartItems?: (id: string) => void;
    design?: CampaignDesign;
    /** Charakterbild im Rahmen neben den Angaben; `undefined` = kein Rahmen (Vorschau im Builder). */
    portrait?: PortraitProps;
    /** Immer eine Spalte (Handy-Vorschau im Builder). */
    singleColumn?: boolean;
}

export function CharacterSheet(props: CharacterSheetProps) {
    const { template, isDm } = props;
    const bands = layoutBands(template.layout);
    const design = campaignDesign(props.design);
    // Das Bild sitzt neben den Angaben im ersten Block, sonst in einem eigenen Feld darüber
    // Erste Werteliste als Tabelle (in Lesereihenfolge); ohne eine steht das Bild für sich oben links
    const first = layoutBlocks(template.layout).map(x => x.block).find(block => (!block.dmOnly || isDm) && block.block === 'valueList' && blockVariant(block) === 'rows');
    const beside = !!first;
    const { language } = useI18n();
    // Klassen-Medaillon o. Ä. aus der Vorlage am Bild
    const emblem = useMemo(() => sheetEmblem(template, props.data, language as Lang), [template, props.data, language]);
    const portrait = props.portrait ? { ...props.portrait, emblem } : undefined;
    return (
        <TooltipProvider delayDuration={150}>
            <SheetHighlightProvider template={template} sheet={props.sheet}>
            <div data-tour="character-sheet" className="cr-sheet" data-testid="character-sheet">
                <div className="cr-bands">
                    {(bands.length ? bands : [{ split: '1-1-1' as const, columns: [[]] }]).map((band, i) => (
                        <div key={i} className="cr-cols" data-split={props.singleColumn ? '3' : band.split} data-testid="sheet-band"
                            data-cols={props.singleColumn ? 1 : Math.min(3, band.columns.length)}>
                            {band.columns.map((column, c) => (
                                <div key={c} className="cr-col">
                                    {i === 0 && c === 0 && portrait && !beside && (
                                        <div className="cr-portrait-card"><Card><div className="cr-info"><Portrait design={design} {...portrait} /><b className="self-center text-xl">{portrait.name}</b></div></Card></div>
                                    )}
                                    {column.filter(block => !block.dmOnly || isDm).map((block, b) => (
                                        <Block key={`${c}-${b}`} block={block} {...props} design={design} portrait={block === first && beside ? portrait : undefined} />
                                    ))}
                                </div>
                            ))}
                        </div>
                    ))}
                </div>
            </div>
            </SheetHighlightProvider>
        </TooltipProvider>
    );
}

/** Ein Bereich des Bogens zum einzelnen Anzeigen (Fenster am Kartentisch). `key` bleibt gleich, solange die Vorlage den Bereich hat. */
export interface SheetSection { key: string; block: LayoutBlock; title: string }

/** Alle Bereiche des Bogens in Lesereihenfolge (Spalte für Spalte), ohne die nur für den DM, wenn `isDm` fehlt. */
export function sheetSections(template: GameTemplate, isDm: boolean, lang: Lang, t: (key: any) => string): SheetSection[] {
    const idx = indexTemplate(template);
    const seen = new Map<string, number>();
    const out: SheetSection[] = [];
    for (const { block } of layoutBlocks(template.layout)) {
        {
            if (block.dmOnly && !isDm) continue;
            const base = `${block.block}:${sources(block).join(',')}`;
            const n = (seen.get(base) ?? 0) + 1;
            seen.set(base, n);
            const list = idx.lists.get(sources(block)[0] ?? '');
            // Ohne Titel: Namen der ersten Werte bzw. Ressourcen des Bereichs, sonst die Art
            const names = sources(block).map(k => idx.values.get(k)?.label ?? idx.resources.get(k)?.label).filter(Boolean).map(l => L(l, lang)).filter(Boolean);
            const fromSources = names.length ? names.slice(0, 2).join(' · ') + (names.length > 2 ? ' …' : '') : '';
            const title = L(block.title, lang) || (list ? L(list.label, lang) : '') || fromSources || t(`block_${block.block}`);
            out.push({ key: n > 1 ? `${base}#${n}` : base, block, title });
        }
    }
    return out;
}

/** Ein einzelner Bereich des Bogens (gleiche Darstellung wie im Bogen, Bild neben der ersten Werteliste). */
export function SheetSectionView(props: CharacterSheetProps & { block: LayoutBlock }) {
    const design = campaignDesign(props.design);
    const { language } = useI18n();
    const emblem = useMemo(() => sheetEmblem(props.template, props.data, language as Lang), [props.template, props.data, language]);
    const withPortrait = props.portrait && props.block.block === 'valueList' && blockVariant(props.block) === 'rows';
    return (
        <TooltipProvider delayDuration={150}>
            <SheetHighlightProvider template={props.template} sheet={props.sheet}>
                <div className="cr-sheet" data-testid="sheet-section" data-block={props.block.block}>
                    <Block {...props} design={design} portrait={withPortrait ? { ...props.portrait!, emblem } : undefined} />
                </div>
            </SheetHighlightProvider>
        </TooltipProvider>
    );
}

const sources = (block: LayoutBlock): string[] => (block.source === undefined ? [] : Array.isArray(block.source) ? block.source : [block.source]);

function Card({ title, block, children, testId, tour }: { title?: string; block?: LayoutBlock; children: ReactNode; testId?: string; tour?: string }) {
    const Icon = block && blockIcon(block);
    return (
        <section className="cr-pan" data-testid={testId} data-tour={tour} data-size={block?.size && block.size !== 'md' ? block.size : undefined}
            data-variant={block ? blockVariant(block) || undefined : undefined}>
            <div className="cr-in">
                {title && <h3 className="cr-rib">{block?.icon ? <TemplateIconView icon={block.icon} className="cr-rib-icon" fallback={Icon && <Icon />} testId="block-icon" /> : Icon && <Icon />}{title}</h3>}
                {children}
            </div>
        </section>
    );
}

/**
 * Wert mit Herleitung im Tooltip (sobald etwas darauf wirkt, auch über gelesene Werte: RK ← RK-Basis ← Kettenhemd).
 * `target` = Wert `<key>` oder Eintrag `<liste>.<eintrag>`; leuchtet, wenn das gerade überfahrene Item darauf wirkt.
 */
function Derived({ target, parts, children }: { target?: string; parts?: DerivationPart[]; children: ReactNode }) {
    const { t, language } = useI18n();
    const ctx = useSheetContext();
    const affected = useAffected(target);
    const show = ctx ? hasDerivation(ctx.sheet, target, parts) : (parts?.length ?? 0) > 1;
    if (!show) return <span className={cn(affected && 'cr-affected')} data-affected={affected || undefined}>{children}</span>;
    const lines = ctx && target
        ? derivationTree(ctx.template, ctx.sheet, target, parts ?? [], language as Lang, t)
        : derivationLines(parts ?? [], t).map(line => ({ ...line, depth: 0 }));
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <span className={cn('cr-derived', affected && 'cr-affected')} data-affected={affected || undefined}>{children}</span>
            </TooltipTrigger>
            <TooltipContent className="max-w-sm" data-testid="derivation">
                <p className="font-semibold mb-1">{t('How this value is made up')}</p>
                {lines.map((line, i) => (
                    <div key={i} className={cn('flex justify-between gap-4 text-xs', line.depth > 0 && 'text-muted-foreground')} style={{ paddingLeft: `${line.depth * 0.6}rem` }}
                        data-testid="derivation-line" data-depth={line.depth}>
                        <span>{line.label}</span><span className="font-mono">{line.value}</span>
                    </div>
                ))}
            </TooltipContent>
        </Tooltip>
    );
}

/** Kurzes Zeichen vor dem Wert, wenn eine Probe abgewandelt würfelt (z. B. „Nachteil“ auf Heimlichkeit durch eine Rüstung). */
function VariantTag({ template, sheet, target, lang }: { template: GameTemplate; sheet: ComputedSheet; target: string; lang: Lang }) {
    const list = sheet.variantSources?.[target] ?? [];
    if (!list.length) return null;
    const value = list[list.length - 1].value;
    const variant = (template.checks ?? []).flatMap(c => c.variants ?? []).find(v => v.key === value);
    const label = L(variant?.label, lang) || value;
    return (
        <span className="cr-variant mr-1.5 align-middle text-[0.65rem] font-semibold uppercase" title={list.map(v => `${v.source}: ${L((template.checks ?? []).flatMap(c => c.variants ?? []).find(x => x.key === v.value)?.label, lang) || v.value}`).join('\n')}
            data-testid="sheet-variant" data-variant={value}>{label}</span>
    );
}

function Block(props: CharacterSheetProps & { block: LayoutBlock }) {
    const { block, template } = props;
    const { language } = useI18n();
    const lang = language as Lang;
    const idx = indexTemplate(template);
    const title = L(block.title, lang);
    switch (block.block) {
        case 'grid': return <GridBlock {...props} title={title} lang={lang} />;
        case 'valueList': return <ValueListBlock {...props} title={title} lang={lang} />;
        case 'list': {
            const list = idx.lists.get(sources(block)[0] ?? '');
            return list ? <ListBlock {...props} list={list} title={title || L(list.label, lang)} lang={lang} /> : null;
        }
        case 'pairs': {
            const list = idx.lists.get(sources(block)[0] ?? '');
            return list ? <PairsBlock {...props} list={list} title={title || L(list.label, lang)} lang={lang} /> : null;
        }
        case 'table': {
            const list = idx.lists.get(sources(block)[0] ?? '');
            return list ? <TableBlock {...props} list={list} title={title || L(list.label, lang)} lang={lang} /> : null;
        }
        case 'chips': return <ChipsBlock {...props} title={title} lang={lang} />;
        case 'counters': return <CountersBlock {...props} title={title} lang={lang} />;
        case 'bar': return <BarBlock {...props} title={title} lang={lang} />;
        case 'progress': return <ProgressBlock {...props} title={title} lang={lang} />;
        case 'actions': return <ActionsBlock {...props} title={title} lang={lang} />;
        case 'equipment': return <Card title={title} block={block} testId="sheet-equipment" tour="sheet-equipment">{props.renderEquipment?.() ?? null}</Card>;
        case 'text': return <TextBlock {...props} title={title} lang={lang} />;
        default: return null;
    }
}

type BlockProps = CharacterSheetProps & { block: LayoutBlock; title: string; lang: Lang };

/** „Im Kampf“: Angriffe, Merkmale und Zauber nach Aktion, Bonusaktion, Reaktion … (Regeln der Vorlage). */
function ActionsBlock({ block, template, sheet, equipped, spells, readOnly, turn, outdated, onRoll, onCast, onShowSpell, isDm, onChange, title, lang }: BlockProps) {
    const { t } = useI18n();
    const groups = useMemo(() => turnGroups(template, sheet, equipped ?? [], spells ?? [], lang), [template, sheet, equipped, spells, lang]);
    return (
        <Card title={title || t('In combat')} block={block} testId="sheet-actions">
            <TurnOptions template={template} sheet={sheet} groups={groups} spells={spells ?? []} turn={readOnly ? null : turn} outdated={outdated}
                onRoll={readOnly ? undefined : onRoll} onCast={readOnly ? undefined : onCast} onShowSpell={onShowSpell} isDm={isDm} onChange={readOnly ? undefined : onChange} />
        </Card>
    );
}

/** Eingabefeld für einen Eingabewert. */
interface ValueInputProps { def: TemplateValue; value: unknown; onValue: (v: unknown) => void; lang: Lang; disabled?: boolean; template: GameTemplate; data: CharacterData }

function ValueInput(props: ValueInputProps) {
    const { def, value, onValue, lang, disabled } = props;
    const type = def.type ?? 'number';
    if (type === 'choice') return <ChoiceInput {...props} />;
    if (type === 'flag') return <Checkbox checked={value === true} onCheckedChange={v => onValue(v === true)} disabled={disabled} aria-label={L(def.label, lang)} />;
    return (
        <Input
            className="h-8"
            aria-label={L(def.label, lang)}
            type={type === 'number' ? 'number' : 'text'}
            value={value === null || value === undefined ? '' : String(value)}
            min={def.min}
            max={def.max}
            disabled={disabled}
            onChange={e => onValue(type === 'number' ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value)}
        />
    );
}

const CUSTOM = '__custom__';

/** Auswahl aus Optionen oder Katalog (Einträge mit Elternteil nur passend zur Auswahl darüber, z. B. Unterklassen zur Klasse); erlaubt der Katalog es, auch eigener Text. */
function ChoiceInput({ def, value, onValue, lang, disabled, template, data }: ValueInputProps) {
    const { t } = useI18n();
    const catalog = catalogOf(template, def.key);
    const parentValue = catalog?.parent ? String(data.values?.[catalog.parent] ?? '') : null;
    const options = valueOptions(template, def).filter(o => parentValue === null || !o.parent || o.parent === parentValue);
    const text = value === null || value === undefined ? '' : String(value);
    const known = options.some(o => o.key === text) || valueOptions(template, def).some(o => o.key === text);
    const [free, setFree] = useState(!!catalog?.allowCustom && text !== '' && !known);
    // Unterkatalog ohne Einträge für den gewählten Elternwert (z. B. Abstammung beim Menschen): nichts zu wählen
    if (!free && catalog?.parent && options.length === 0 && text === '') {
        return <span className="text-sm text-muted-foreground" data-testid={`choice-none-${def.key}`}>–</span>;
    }
    if (free) {
        return (
            <div className="flex items-center gap-1">
                <Input className="h-8" aria-label={L(def.label, lang)} value={text} disabled={disabled} onChange={e => onValue(e.target.value)} data-testid={`choice-custom-${def.key}`} />
                <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" disabled={disabled} title={t('Choose from list')} aria-label={t('Choose from list')}
                    onClick={() => { setFree(false); onValue(''); }}><List className="h-4 w-4" /></Button>
            </div>
        );
    }
    return (
        <Select value={known ? text : ''} onValueChange={v => { if (v === CUSTOM) { setFree(true); onValue(''); } else onValue(v); }} disabled={disabled}>
            <SelectTrigger className="h-8" aria-label={L(def.label, lang)} data-testid={`choice-${def.key}`}><SelectValue placeholder="–" /></SelectTrigger>
            <SelectContent>
                {options.map(o => (
                    <SelectItem key={o.key} value={o.key}>
                        <span className="flex items-center gap-1.5"><TemplateIconView icon={o.icon} className="h-4 w-4" />{optionLabel(o, lang)}</span>
                    </SelectItem>
                ))}
                {catalog?.allowCustom && <SelectItem value={CUSTOM}>{t('Own text …')}</SelectItem>}
            </SelectContent>
        </Select>
    );
}

/** Werte ohne ausgeschalteten Katalog (z. B. Spezies in Systemen ohne Spezies). */
const visibleDefs = (template: GameTemplate, keys: string[]) => {
    const idx = indexTemplate(template);
    return keys.map(key => idx.values.get(key)).filter((d): d is TemplateValue => !!d && !catalogOf(template, d.key)?.disabled);
};

const boxes = (n: number) => ({ '--n': n }) as CSSProperties;

function BoxCaption({ def, lang }: { def: TemplateValue; lang: Lang }) {
    const label = def.short || L(def.label, lang);
    const Icon = valueIcon(def.key);
    const long = label.length > 8;
    return <span className={cn('cr-cap', long && 'cr-long')}>{Icon && !long && <Icon />}{long ? softHyphens(label) : label}</span>;
}

function GridBlock({ block, template, sheet, data, editing, isDm, readOnly, onChange, onRoll, title, lang }: BlockProps) {
    const defs = visibleDefs(template, sources(block));
    return (
        <Card title={title} block={block}>
            <div className="cr-boxes" style={boxes(defs.length > 4 ? 3 : Math.max(2, defs.length))}>
                {defs.map(def => {
                    const computed = sheet.values[def.key];
                    const big = block.show === 'mod' ? signed(bonusOf(template, sheet, def)) : display(computed?.value);
                    const rollable = !!def.check && !!onRoll && !readOnly;
                    const content = (
                        <>
                            <BoxCaption def={def} lang={lang} />
                            <b><Derived target={def.key} parts={computed?.parts}>{big}</Derived></b>
                            {block.show === 'mod' && <span className="block text-sm leading-tight">({display(computed?.value)})</span>}
                        </>
                    );
                    return (
                        <div key={def.key} data-testid={`sheet-value-${def.key}`}>
                            {rollable ? (
                                <button type="button" onClick={() => onRoll!({ type: 'value', key: def.key })} title={L(def.label, lang)}>
                                    {content}
                                </button>
                            ) : content}
                            {editing && def.kind === 'input' && (
                                <ValueInput def={def} value={data.values?.[def.key]} template={template} data={data} lang={lang} disabled={!canEditValue(template, def, isDm)} onValue={v => onChange(edit.value(def.key, v))} />
                            )}
                        </div>
                    );
                })}
            </div>
        </Card>
    );
}

function ValueListBlock({ block, template, sheet, data, editing, isDm, readOnly, onChange, onRoll, title, lang, design, portrait, onTakeStartItems }: BlockProps) {
    const defs = visibleDefs(template, sources(block));
    const variant = blockVariant(block);
    // Kompakt: kleine Pillen nebeneinander (beim Bearbeiten als Zeilen, die Eingaben brauchen Platz)
    if (variant === 'compact' && !editing) {
        return (
            <Card title={title} block={block}>
                <div className="cr-pills">
                    {defs.map(def => {
                        const computed = sheet.values[def.key];
                        const rollable = !!def.check && !!onRoll && !readOnly;
                        const value = def.check && !def.checkBonus && def.kind === 'derived' && typeof computed?.value === 'number' ? signed(computed.value) : valueText(def, computed?.value, lang, template);
                        const inner = (
                            <>
                                <span className="cr-pill-n">{def.short || L(def.label, lang)}</span>
                                <b><Derived target={def.key} parts={computed?.parts}>{value}</Derived></b>
                            </>
                        );
                        return (
                            <div key={def.key} className="cr-pill" data-testid={`sheet-value-${def.key}`} title={L(def.label, lang)}>
                                {rollable ? <button type="button" onClick={() => onRoll!({ type: 'value', key: def.key })}>{inner}</button> : inner}
                            </div>
                        );
                    })}
                </div>
            </Card>
        );
    }
    if (variant === 'tiles') {
        return (
            <Card title={title} block={block}>
                <div className="cr-boxes" style={boxes(Math.max(2, Math.min(4, defs.length)))}>
                    {defs.map(def => {
                        const computed = sheet.values[def.key];
                        const rollable = !!def.check && !!onRoll && !readOnly;
                        // Abgeleiteter Wert, mit dem direkt gewürfelt wird (Initiative, Zauberangriff), ist ein Bonus → mit Vorzeichen
                        const value = def.check && !def.checkBonus && def.kind === 'derived' && typeof computed?.value === 'number' ? signed(computed.value) : valueText(def, computed?.value, lang, template);
                        const inner = (
                            <>
                                <BoxCaption def={def} lang={lang} />
                                <b className={cn(String(value).length > 5 && 'cr-word')}><Derived target={def.key} parts={computed?.parts}>{value}</Derived></b>
                            </>
                        );
                        return (
                            <div key={def.key} data-testid={`sheet-value-${def.key}`} title={L(def.label, lang)}>
                                {rollable ? <button type="button" onClick={() => onRoll!({ type: 'value', key: def.key })}>{inner}</button> : inner}
                                {editing && def.kind === 'input' && <div className="mt-1"><ValueInput def={def} value={data.values?.[def.key]} template={template} data={data} lang={lang} disabled={!canEditValue(template, def, isDm)} onValue={v => onChange(edit.value(def.key, v))} /></div>}
                            </div>
                        );
                    })}
                </div>
            </Card>
        );
    }
    const rows = (
            <dl>
                {defs.map(def => {
                    const computed = sheet.values[def.key];
                    return (
                        <div key={def.key} className="cr-kv" data-testid={`sheet-value-${def.key}`}>
                            <dt>
                                {def.check && onRoll && !readOnly
                                    ? <button type="button" className="hover:underline" onClick={() => onRoll({ type: 'value', key: def.key })}>{L(def.label, lang)}</button>
                                    : L(def.label, lang)}
                            </dt>
                            <dd>
                                {editing && def.kind === 'input'
                                    ? <div className="cr-field"><ValueInput def={def} value={data.values?.[def.key]} template={template} data={data} lang={lang} disabled={!canEditValue(template, def, isDm)} onValue={v => onChange(edit.value(def.key, v))} /></div>
                                    : sheet.catalogs?.[def.key]
                                        ? <CatalogValue template={template} def={def} sheet={sheet} data={data} lang={lang} onTakeStartItems={readOnly ? undefined : onTakeStartItems}
                                            isDm={isDm} onPick={readOnly ? undefined : (id, keys, removed) => onChange(edit.choice(id, keys, removed))} />
                                        : <Derived target={def.key} parts={computed?.parts}><ChoiceEmblem template={template} def={def} value={computed?.value} />{valueText(def, computed?.value, lang, template)}</Derived>}
                            </dd>
                        </div>
                    );
                })}
                {portrait && <SizeRow sheet={sheet} editing={editing && !readOnly} lang={lang} onChange={onChange} />}
                {portrait && <MovementRow sheet={sheet} readOnly={!!readOnly} lang={lang} onChange={onChange} />}
            </dl>
    );
    return (
        <Card title={title} block={block}>
            {portrait ? (
                <div className="cr-info">
                    <Portrait design={campaignDesign(design)} {...portrait} />
                    <div>
                        {!editing && defs.length < 6 && <img className="cr-wm" src={designImage(campaignDesign(design), 'wm1')} alt="" />}
                        {rows}
                    </div>
                </div>
            ) : rows}
        </Card>
    );
}

/** Körpergröße (für die Karte): fest aus Spezies/Volk oder wählbar, wenn mehrere erlaubt sind. */
function SizeRow({ sheet, editing, lang, onChange }: { sheet: ComputedSheet; editing: boolean; lang: Lang; onChange: (fn: (d: CharacterData) => CharacterData) => void }) {
    const { t } = useI18n();
    const { size, options, source } = sheet.size;
    const label = BODY_SIZE_LABELS[size][lang === 'en' ? 'en' : 'de'];
    return (
        <div className="cr-kv" data-testid="sheet-size" data-size={size}>
            <dt>{t('Body size')}</dt>
            <dd>
                {editing && options.length > 1 ? (
                    <div className="cr-field">
                        <Select value={size} onValueChange={v => onChange(edit.size(v as BodySize))}>
                            <SelectTrigger className="h-8" data-testid="sheet-size-select"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                {options.map(o => <SelectItem key={o} value={o} data-testid={`sheet-size-${o}`}>{BODY_SIZE_LABELS[o][lang === 'en' ? 'en' : 'de']}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                ) : (
                    <span title={source ? t('From {{source}}', { source }) : t('Default size')}>{label}</span>
                )}
            </dd>
        </div>
    );
}

/** Schalter für Bewegungsarten (Fliegen, Schwimmen): nur, wenn der Charakter es kann; umschaltbar auch ohne Bearbeiten. */
function MovementRow({ sheet, readOnly, lang, onChange }: { sheet: ComputedSheet; readOnly: boolean; lang: Lang; onChange: (fn: (d: CharacterData) => CharacterData) => void }) {
    const { t } = useI18n();
    if (!sheet.movement?.length) return null;
    const l = lang === 'en' ? 'en' : 'de';
    return (
        <div className="cr-kv" data-testid="sheet-movement">
            <dt>{t('Movement')}</dt>
            <dd className="flex flex-wrap justify-end gap-1">
                {sheet.movement.map(m => {
                    const Icon = m.mode === 'fly' ? Feather : Waves;
                    return (
                        <button key={m.mode} type="button" disabled={readOnly} aria-pressed={m.active}
                            title={m.active ? t('Active – click to stop') : t('Click to start')}
                            onClick={() => onChange(edit.movement(m.mode, !m.active))}
                            className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-colors',
                                m.active ? 'border-sky-700 bg-sky-700 text-white' : 'border-current/40 opacity-80 hover:opacity-100',
                                readOnly && 'cursor-default')}
                            data-testid={`sheet-movement-${m.mode}`} data-active={m.active || undefined}>
                            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                            {m.active ? MOVEMENT_MODE_LABELS[m.mode].active[l] : MOVEMENT_MODE_LABELS[m.mode][l]} · {m.speed} m
                        </button>
                    );
                })}
            </dd>
        </div>
    );
}

/** Kleines Symbol vor einem Auswahlwert, wenn die Vorlage der Option eins gibt. */
function ChoiceEmblem({ template, def, value }: { template: GameTemplate; def: TemplateValue; value: unknown }) {
    const icon = choiceIcon(template, def, value);
    return icon ? <TemplateIconView icon={icon} className="cr-emblem-sm" testId="sheet-emblem-inline" /> : null;
}

/** Wert aus einem Katalog (Klasse, Spezies …): Klick öffnet die Details mit Merkmalen und Startausrüstung. */
function CatalogValue({ template, def, sheet, data, lang, onTakeStartItems, isDm, onPick }: {
    template: GameTemplate; def: TemplateValue; sheet: ComputedSheet; data: CharacterData; lang: Lang; onTakeStartItems?: (id: string) => void; isDm: boolean; onPick?: PickHandler;
}) {
    const [open, setOpen] = useState(false);
    const computed = sheet.catalogs[def.key];
    const pending = useMemo(() => pendingStartItems(template, data, lang), [template, data, lang]);
    const id = computed.key ? `${def.key}:${computed.key}` : '';
    const hasPending = pending.some(p => p.id === id);
    const openChoices = computed.features.reduce((n, f) => n + (f.choiceId && f.active ? sheet.choices.find(c => c.id === f.choiceId)?.missing ?? 0 : 0), 0);
    if (!computed.value) return <>–</>;
    return (
        <>
            <button type="button" className={cn('cr-catalog inline-flex items-center gap-0 text-left hover:underline', computed.parentMismatch && 'line-through decoration-amber-600')}
                onClick={() => setOpen(true)} data-testid={`catalog-value-${def.key}`} data-pending={hasPending || undefined}>
                <ChoiceEmblem template={template} def={def} value={computed.key ?? computed.value} />
                {computed.label}
                {hasPending && onTakeStartItems && <span className="ml-1 inline-block h-2 w-2 rounded-full bg-amber-600" aria-hidden="true" />}
                {openChoices > 0 && <span className="ml-1 rounded-full bg-amber-600 px-1.5 text-[10px] font-bold leading-4 text-white" data-testid={`catalog-open-${def.key}`}>{openChoices}</span>}
            </button>
            {open && (
                <CatalogDetailDialog template={template} catalogKey={def.key} computed={computed} open onOpenChange={setOpen} sheet={sheet} isDm={isDm} onPick={onPick}
                    pendingStartItems={hasPending} onTakeStartItems={onTakeStartItems && (itemId => { onTakeStartItems(itemId); setOpen(false); })} />
            )}
        </>
    );
}

/** Punkte-Anzeige für Auswahlfelder (●○, z. B. Übung/Expertise). */
function Dots({ field, value, onValue, disabled }: { field: ListField; value: unknown; onValue: (v: unknown) => void; disabled: boolean }) {
    const options = (field.options ?? []).map(o => (typeof o === 'number' ? o : optionKey(o)));
    const index = Math.max(0, options.findIndex(o => String(o) === String(value)));
    const max = options.length - 1;
    const next = () => onValue(options[(index + 1) % options.length]);
    return (
        <button type="button" disabled={disabled} onClick={next} className={cn('cr-dots', disabled && 'cursor-default')}
            aria-label={String(value ?? '')}>
            {Array.from({ length: Math.max(0, max) }, (_, i) => <i key={i} data-on={i < index} />)}
        </button>
    );
}

/**
 * Zauber ausgerüsteter Items unter der ersten Zauberliste: je Item eine Gruppe mit Ladungen (von Hand änderbar) und den Zauberzeilen.
 */
function ItemSpellGroups({ template, sheet, equipped, spells, readOnly, turn, outdated, onRoll, onCast, onCharges, onShowSpell }: BlockProps) {
    const { t } = useI18n();
    const spellMap = useMemo(() => new Map((spells ?? []).map(s => [s.key, s])), [spells]);
    const groups = useMemo(() => {
        const infos = itemSpellsOf(template, sheet, equipped ?? []);
        const byItem = new Map<string, typeof infos>();
        for (const info of infos) byItem.set(info.itemId, [...(byItem.get(info.itemId) ?? []), info]);
        return [...byItem.values()];
    }, [template, sheet, equipped]);
    if (!groups.length) return null;
    return (
        <>
            {groups.map(infos => {
                const first = infos[0];
                const items = infos.flatMap(info => {
                    const spell = spellMap.get(info.spell);
                    return spell ? [{ spell, viaItem: info }] : [];
                });
                const charges = first.charges;
                const label = charges ? t('{{n}} of {{max}} charges', { n: String(charges.current), max: String(charges.max) }) : '';
                return (
                    <section key={first.itemId} className="sp-level" data-testid="item-spell-group" data-item={first.itemId}>
                        <h4>
                            {t('From item: {{name}}', { name: first.itemName })}
                            {charges && (
                                <span className="sp-pips" title={label} role="img" aria-label={label} data-testid="item-charges-pips" data-current={charges.current} data-max={charges.max}>
                                    {charges.max <= 12
                                        ? Array.from({ length: charges.max }, (_, i) => <i key={i} data-used={i >= charges.current} />)
                                        : <span className="tabular-nums">{charges.current} / {charges.max}</span>}
                                </span>
                            )}
                            {charges && onCharges && !readOnly && (
                                <span className="ml-auto flex items-center gap-1">
                                    <button type="button" className="sp-slot" disabled={charges.current <= 0} onClick={() => onCharges(first.itemId, charges.current - 1)}
                                        aria-label={t('One charge less')} data-testid="item-charges-minus">−</button>
                                    <button type="button" className="sp-slot" disabled={charges.current >= charges.max} onClick={() => onCharges(first.itemId, charges.current + 1)}
                                        aria-label={t('One charge more')} data-testid="item-charges-plus">+</button>
                                </span>
                            )}
                        </h4>
                        {items.length > 0
                            ? <SpellRows template={template} sheet={sheet} items={items} itemTag={false} turnKey={turn?.key} outdated={outdated} onRoll={readOnly ? undefined : onRoll} onCast={readOnly ? undefined : onCast} onShowSpell={onShowSpell} />
                            : <p className="text-sm text-muted-foreground">{t('The spells of this item are unknown in this campaign.')}</p>}
                    </section>
                );
            })}
        </>
    );
}

function ListBlock(props: BlockProps & { list: TemplateList }) {
    const { list, block, template, sheet, editing, isDm, readOnly, spells, turn, outdated, onChange, onRoll, onCast, onPickSpell, onShowSpell, title, lang } = props;
    const { t } = useI18n();
    const [newLabel, setNewLabel] = useState('');
    const entries = sheet.entries[list.key] ?? [];
    const locked = readOnly || (list.editableBy === 'dm' && !isDm);
    const spellField = (list.fields ?? []).find(f => f.type === 'spellRef');
    const dotFields = (list.fields ?? []).filter(f => f.display === 'dots');
    const flagFields = (list.fields ?? []).filter(f => f.type === 'flag' && !f.fixed);
    const numberFields = (list.fields ?? []).filter(f => f.type === 'number' && !f.fixed);
    const textFields = (list.fields ?? []).filter(f => (f.type === 'text' || f.type === 'dice') && !f.fixed);
    const refField = (list.fields ?? []).find(f => f.type === 'valueRef');
    const showSigned = !!refField;
    const idx = indexTemplate(template);
    const rollable = !!list.check && !!onRoll && !readOnly;
    const spellMap = useMemo(() => new Map((spells ?? []).map(s => [s.key, s])), [spells]);
    // Kompakt: Pillen nebeneinander, nur Name und Wert (beim Bearbeiten als Zeilen)
    const compact = blockVariant(block) === 'compact' && !editing;
    /** Kurzer Name: heißt der Eintrag wie sein Bezugswert (Rettungswurf „Stärke“), dessen Kürzel. */
    const shortLabel = (entry: { label: string; fields: Record<string, unknown> }) => {
        const ref = refField ? idx.values.get(String(entry.fields[refField.key] ?? '')) : undefined;
        return ref?.short && L(ref.label, lang) === entry.label ? ref.short : entry.label;
    };

    const addCustom = () => {
        if (!newLabel.trim()) return;
        onChange(edit.entryField(list.key, newEntryKey(), 'label', newLabel.trim()));
        setNewLabel('');
    };

    // Zauber als eigene Zeilen (wirken, würfeln); was die Zauberliste nicht kennt, bleibt ein normaler Eintrag
    const spellOf = (entry: typeof entries[number]) => (spellField ? spellMap.get(String(entry.fields[spellField.key] ?? '')) : undefined);
    const spellRule = template.combat?.spells;
    const spellItems = entries.flatMap(entry => {
        const spell = spellOf(entry);
        if (!spell) return [];
        // Grad 0 ist immer bereit: kein Haken „vorbereitet“
        const free = !!spellRule?.level && Number(spell.data[spellRule.level] ?? NaN) === 0;
        const shownFlags = flagFields.filter(f => !(free && f.key === spellRule?.prepared));
        const removable = entry.custom && !locked;
        const inputs = editing && !locked ? [...textFields, ...numberFields] : [];
        const controls = shownFlags.length > 0 || removable || inputs.length > 0 ? (
            <>
                {shownFlags.map(f => (
                    <label key={f.key} className="flex items-center gap-1 text-xs text-muted-foreground" title={L(f.label, lang)}>
                        <Checkbox checked={entry.fields[f.key] === true} disabled={locked} aria-label={`${L(f.label, lang)}: ${spell.label}`}
                            onCheckedChange={v => onChange(edit.entryField(list.key, entry.key, f.key, v === true))} />
                        <span className="sp-wide-hide">{L(f.label, lang)}</span>
                    </label>
                ))}
                {inputs.map(f => (
                    <Input key={f.key} type={f.type === 'number' ? 'number' : 'text'} className="h-7 w-16" aria-label={L(f.label, lang)} value={String(entry.fields[f.key] ?? '')}
                        onChange={e => onChange(edit.entryField(list.key, entry.key, f.key, f.type !== 'number' ? e.target.value : e.target.value === '' ? null : Number(e.target.value)))} />
                ))}
                {removable && (
                    <button type="button" onClick={() => onChange(edit.removeEntry(list.key, entry.key))} aria-label={`${t('Remove')}: ${spell.label}`} title={t('Remove')} className="text-muted-foreground hover:text-destructive">
                        <X className="h-4 w-4" />
                    </button>
                )}
            </>
        ) : undefined;
        return [{ spell, entry: entry.key, controls }];
    }).sort((a, b) => a.spell.label.localeCompare(b.spell.label, lang));

    return (
        <Card title={title} block={block} testId={`sheet-list-${list.key}`}>
            {spellItems.length > 0 && (
                <SpellRows template={template} sheet={sheet} items={spellItems} sections turnKey={turn?.key} outdated={outdated} onRoll={readOnly ? undefined : onRoll} onCast={readOnly ? undefined : onCast} onShowSpell={onShowSpell} />
            )}
            {/* Zauber der Items einmal, unter der ersten Zauberliste */}
            {spellField && (template.lists ?? []).find(l => (l.fields ?? []).some(f => f.type === 'spellRef'))?.key === list.key && <ItemSpellGroups {...props} />}
            <div className={compact ? 'cr-pills' : 'cr-entries'} data-cols={!compact && block.columns === 2 ? 2 : undefined}>
                {entries.filter(entry => !spellOf(entry)).map(entry => {
                    const label = entry.label;
                    const highlight = list.highlightFrom !== undefined && typeof entry.value === 'number' && entry.value >= list.highlightFrom;
                    if (compact) {
                        const name = shortLabel(entry);
                        return (
                            <div key={entry.key} className="cr-pill" data-roll={rollable} data-testid="sheet-entry" data-entry={entry.key} title={label}>
                                {dotFields.slice(0, 1).map(f => <Dots key={f.key} field={f} value={entry.fields[f.key]} disabled onValue={() => {}} />)}
                                <span className="cr-pill-n">
                                    {rollable
                                        ? <button type="button" className={cn(highlight && 'cr-hot')} onClick={() => onRoll!({ type: 'entry', list: list.key, entry: entry.key })}>{name}</button>
                                        : <span className={cn(highlight && 'cr-hot')}>{name}</span>}
                                </span>
                                {entry.value !== null && !spellField && (
                                    <b className="tabular-nums">
                                        <VariantTag template={template} sheet={sheet} target={`${list.key}.${entry.key}`} lang={lang} />
                                        <Derived target={`${list.key}.${entry.key}`} parts={entry.parts}>{showSigned ? signed(entry.value) : display(entry.value)}</Derived>
                                    </b>
                                )}
                            </div>
                        );
                    }
                    return (
                        <div key={entry.key} className="cr-entry" data-roll={rollable} data-testid="sheet-entry" data-entry={entry.key}>
                            {list.checkmarks && (
                                <button type="button" disabled={readOnly} onClick={() => onChange(edit.entryField(list.key, entry.key, 'check', entry.check ? undefined : true))}
                                    className="cr-check"
                                    aria-label={t('Experience check')} aria-pressed={entry.check}>
                                    {entry.check && <Check className="h-3.5 w-3.5" />}
                                </button>
                            )}
                            {dotFields.map(f => (
                                <Dots key={f.key} field={f} value={entry.fields[f.key]} disabled={locked || !editing} onValue={v => onChange(edit.entryField(list.key, entry.key, f.key, v))} />
                            ))}
                            {refField && <span className="cr-ab">{idx.values.get(String(entry.fields[refField.key] ?? ''))?.short}</span>}
                            <span className="cr-n">
                                {rollable ? (
                                    <button type="button" className={cn(highlight && 'cr-hot')} onClick={() => onRoll!({ type: 'entry', list: list.key, entry: entry.key })}>
                                        {label}
                                    </button>
                                ) : <span className={cn(highlight && 'cr-hot')}>{label}</span>}
                            </span>
                            {flagFields.map(f => (
                                <label key={f.key} className="flex items-center gap-1 text-xs text-muted-foreground">
                                    <Checkbox checked={entry.fields[f.key] === true} disabled={locked} onCheckedChange={v => onChange(edit.entryField(list.key, entry.key, f.key, v === true))} />
                                    {L(f.label, lang)}
                                </label>
                            ))}
                            {editing && !locked && textFields.map(f => (
                                <Input key={f.key} className="h-7 w-24" aria-label={L(f.label, lang)} value={String(entry.fields[f.key] ?? '')}
                                    onChange={e => onChange(edit.entryField(list.key, entry.key, f.key, e.target.value))} />
                            ))}
                            {editing && !locked && numberFields.length > 0 ? numberFields.map(f => (
                                <Input key={f.key} type="number" className="h-7 w-16" aria-label={L(f.label, lang)} value={entry.fields[f.key] === null || entry.fields[f.key] === undefined ? '' : String(entry.fields[f.key])}
                                    min={f.min} max={f.max} onChange={e => onChange(edit.entryField(list.key, entry.key, f.key, e.target.value === '' ? null : Number(e.target.value)))} />
                            )) : entry.value !== null && !spellField && (
                                <span className="font-bold tabular-nums">
                                    <VariantTag template={template} sheet={sheet} target={`${list.key}.${entry.key}`} lang={lang} />
                                    <Derived target={`${list.key}.${entry.key}`} parts={entry.parts}>{showSigned ? signed(entry.value) : display(entry.value)}</Derived>
                                </span>
                            )}
                            {rollable && (
                                <button type="button" className="cr-die" tabIndex={-1} aria-hidden="true" onClick={() => onRoll!({ type: 'entry', list: list.key, entry: entry.key })}><D20 /></button>
                            )}
                            {(entry.custom && (editing || spellField) && !locked) && (
                                <button type="button" onClick={() => onChange(edit.removeEntry(list.key, entry.key))} aria-label={t('Remove')} className="text-muted-foreground hover:text-destructive">
                                    <X className="h-4 w-4" />
                                </button>
                            )}
                        </div>
                    );
                })}
                {entries.length === 0 && <p className="text-sm text-muted-foreground">{t('No entries yet.')}</p>}
            </div>
            {spellField && onPickSpell && !locked && (
                <Button variant="outline" size="sm" className="cr-btn cr-sm mt-2" onClick={() => onPickSpell(list.key)} data-testid="add-spell"><Plus className="mr-1 h-4 w-4" />{t('Add spell')}</Button>
            )}
            {list.allowCustom && editing && !locked && !spellField && (
                <div className="mt-2 flex gap-2">
                    <Input className="h-8" placeholder={t('New entry')} value={newLabel} onChange={e => setNewLabel(e.target.value)} onKeyDown={e => e.key === 'Enter' && addCustom()} />
                    <Button size="sm" variant="outline" onClick={addCustom} aria-label={t('Add')}><Plus className="h-4 w-4" /></Button>
                </div>
            )}
        </Card>
    );
}

function PairsBlock({ block, list, sheet, editing, isDm, readOnly, onChange, onRoll, title }: BlockProps & { list: TemplateList }) {
    const { t } = useI18n();
    const sum = list.sum ?? 20;
    const locked = readOnly || (list.editableBy === 'dm' && !isDm);
    const CheckBox = ({ on, onToggle }: { on: boolean; onToggle: () => void }) => list.checkmarks ? (
        <button type="button" disabled={readOnly} onClick={onToggle} aria-pressed={on} aria-label={t('Experience check')} className="cr-check">
            {on && <Check className="h-3.5 w-3.5" />}
        </button>
    ) : <span />;
    return (
        <Card title={title} block={block} testId={`sheet-pairs-${list.key}`}>
            <div>
                {(sheet.pairs[list.key] ?? []).map(pair => {
                    const hl = (v: number) => list.highlightFrom !== undefined && v >= list.highlightFrom;
                    const roll = (side: 'left' | 'right') => onRoll && !readOnly && onRoll({ type: 'entry', list: list.key, entry: pair.key, side });
                    return (
                        <div key={pair.key} className="cr-pair" data-testid="sheet-pair" data-entry={pair.key}>
                            <CheckBox on={pair.check} onToggle={() => onChange(edit.pair(list.key, pair.key, { check: !pair.check || undefined }))} />
                            <button type="button" className={cn('text-left', hl(pair.left) && 'cr-hot font-bold')} onClick={() => roll('left')}>{pair.leftLabel}</button>
                            {editing && !locked
                                ? <Input type="number" className="h-7 px-1 text-right" min={0} max={sum} value={pair.left} aria-label={pair.leftLabel}
                                    onChange={e => onChange(edit.pair(list.key, pair.key, { left: Math.max(0, Math.min(sum, Number(e.target.value) || 0)) }))} />
                                : <span className="text-right font-semibold tabular-nums"><Derived target={`${list.key}.${pair.key}`} parts={pair.parts}>{pair.left}</Derived></span>}
                            <div className="cr-meter"><i style={{ width: `${(pair.left / sum) * 100}%` }} /></div>
                            <span className="font-semibold tabular-nums">{pair.right}</span>
                            <button type="button" className={cn('text-right', hl(pair.right) && 'cr-hot font-bold')} onClick={() => roll('right')}>{pair.rightLabel}</button>
                            <CheckBox on={pair.checkRight} onToggle={() => onChange(edit.pair(list.key, pair.key, { checkRight: !pair.checkRight || undefined }))} />
                        </div>
                    );
                })}
            </div>
        </Card>
    );
}

function TableBlock({ block, list, sheet, editing, isDm, readOnly, onChange, title, lang }: BlockProps & { list: TemplateList }) {
    const { t } = useI18n();
    const rows = sheet.tables[list.key] ?? [];
    const columns = list.columns ?? [];
    const locked = readOnly || (list.editableBy === 'dm' && !isDm);
    const setRows = (next: Record<string, unknown>[]) => onChange(edit.listArray(list.key, next));
    return (
        <Card title={title} block={block} testId={`sheet-table-${list.key}`}>
            <div className="overflow-x-auto">
                <table className="cr-table">
                    <thead><tr>{columns.map(c => <th key={c.key}>{L(c.label, lang) || c.key}</th>)}{editing && !locked && <th />}</tr></thead>
                    <tbody>
                        {rows.map((row, i) => (
                            <tr key={i}>
                                {columns.map(c => (
                                    <td key={c.key}>
                                        {editing && !locked ? (
                                            <Input className="h-7" type={c.type === 'number' ? 'number' : 'text'} aria-label={L(c.label, lang) || c.key} value={row[c.key] === null || row[c.key] === undefined ? '' : String(row[c.key])}
                                                onChange={e => setRows(rows.map((r, j) => (j === i ? { ...r, [c.key]: c.type === 'number' ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value } : r)))} />
                                        ) : display(row[c.key])}
                                    </td>
                                ))}
                                {editing && !locked && (
                                    <td><button type="button" aria-label={t('Remove')} onClick={() => setRows(rows.filter((_, j) => j !== i))} className="text-muted-foreground hover:text-destructive"><X className="h-4 w-4" /></button></td>
                                )}
                            </tr>
                        ))}
                    </tbody>
                </table>
                {rows.length === 0 && !editing && <p className="text-sm text-muted-foreground">{t('No entries yet.')}</p>}
            </div>
            {editing && !locked && <Button size="sm" variant="outline" className="cr-btn cr-sm mt-2" onClick={() => setRows([...rows, {}])}><Plus className="mr-1 h-4 w-4" />{t('Add row')}</Button>}
        </Card>
    );
}

/** Merkmale standardmäßig auf- oder zugeklappt (Knopf „Alle aufklappen“ im Bogen), gilt für alle Bögen dieses Browsers. */
const FEATURES_OPEN_KEY = 'tavern-features-open';

function readFeaturesOpen(): boolean {
    try { return localStorage.getItem(FEATURES_OPEN_KEY) === '1'; } catch { return false; }
}

function ChipsBlock({ block, template, sheet, data, editing, isDm, readOnly, onChange, onRoll, title, lang, design }: BlockProps) {
    const { t } = useI18n();
    const [free, setFree] = useState<Record<string, string>>({});
    const [overview, setOverview] = useState(false);
    // eigenes Merkmal anlegen (leer) oder bearbeiten (nur DM)
    const [customDialog, setCustomDialog] = useState<{ feature?: CharacterCustomFeature } | null>(null);
    const customList = customFeatureList(template);
    const mayCustom = isDm && !readOnly;
    // aufgeklappt = Standard (alle auf/zu) außer den einzeln umgeschalteten Zeilen
    const [allOpen, setAllOpen] = useState(readFeaturesOpen);
    const [flipped, setFlipped] = useState<Set<string>>(() => new Set());
    const idx = indexTemplate(template);
    const lists = sources(block).map(key => idx.lists.get(key)).filter((l): l is TemplateList => !!l && l.type === 'chips');
    // Merkmal-Liste (Katalog-Merkmale/Talente landen hier) → Auswahlen und Details
    const featureBlock = lists.some(l => (template.catalogs ?? []).some(c => c.featureList === l.key && !c.disabled)) && sheet.choices.length > 0;
    const onPick: PickHandler | undefined = readOnly ? undefined : (id, keys, removed) => onChange(edit.choice(id, keys, removed));
    const openChips = (chip: ComputedChip) => (chip.choiceIds ?? []).reduce((n, id) => n + (sheet.choices.find(c => c.id === id && c.active)?.missing ?? 0), 0);
    const detailedOf = (chip: ComputedChip) => !!(chip.custom || chip.description || chip.effect || chip.choiceIds?.length);
    const anyDetailed = lists.some(list => (sheet.chips[list.key] ?? []).some(detailedOf));
    const rowKey = (listKey: string, chip: ComputedChip, i: number) => `${listKey}:${chip.key}:${chip.source ?? ''}:${i}`;
    const toggleAll = () => {
        const next = !allOpen;
        setAllOpen(next);
        setFlipped(new Set());
        try { localStorage.setItem(FEATURES_OPEN_KEY, next ? '1' : '0'); } catch { /* privater Modus */ }
    };
    const toggleRow = (key: string) => setFlipped(prev => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key); else next.add(key);
        return next;
    });
    return (
        <Card title={title} block={block}>
            {lists.length > 1 && !editing && <img className="cr-wm bottom-0 right-0 w-24" src={designImage(campaignDesign(design), 'wm2')} alt="" />}
            {(featureBlock || anyDetailed) && (
                <div className="mb-2 flex flex-wrap justify-end gap-2">
                    {anyDetailed && (
                        <Button size="sm" variant="outline" className="cr-btn cr-sm" onClick={toggleAll} data-testid="sheet-chips-toggle-all" data-open={allOpen}>
                            {allOpen ? <ChevronsDownUp className="mr-1 h-4 w-4" /> : <ChevronsUpDown className="mr-1 h-4 w-4" />}
                            {allOpen ? t('Collapse all') : t('Expand all')}
                        </Button>
                    )}
                    {featureBlock && <ChoicesButton pending={sheet.pendingChoices} onClick={() => setOverview(true)} />}
                </div>
            )}
            {overview && <ChoicesDialog template={template} sheet={sheet} isDm={isDm} readOnly={readOnly} onPick={onPick} onOpenChange={setOverview} />}
            {customDialog && (
                <CustomFeatureDialog template={template} sheet={sheet} feature={customDialog.feature}
                    onSave={f => onChange(upsertCustomFeature(f))} onDelete={id => onChange(removeCustomFeature(id))} onOpenChange={o => { if (!o) setCustomDialog(null); }} />
            )}
            <div className="flex flex-col gap-3">
                {lists.map(list => {
                    const own = Array.isArray(data.lists?.[list.key]) ? (data.lists[list.key] as string[]) : [];
                    const chips = sheet.chips[list.key] ?? [];
                    const locked = readOnly || (list.editableBy === 'dm' && !isDm);
                    // eigener Chip oder alter Talent-Eintrag (zählt als gewählt): im Bearbeiten-Modus entfernbar
                    const removableOf = (chip: ComputedChip) => editing && !locked
                        && (!chip.source || sheet.picks.some(p => p.key === chip.key && p.id === `legacy:${list.key}`));
                    const removeButton = (chip: ComputedChip) => (
                        <button type="button" aria-label={t('Remove')} onClick={() => onChange(edit.listArray(list.key, own.filter(o => o !== chip.key)))}><X className="h-3 w-3" /></button>
                    );
                    // Zustandsliste (enthält bekannte Zustände der App): negative und positive getrennt
                    const conditionList = (list.entries ?? []).some(e => isKnownCondition(e.key) || isKnownCondition(L(e.label, lang)));
                    const toneOf = (key: string, label: string) => conditionTone(isKnownCondition(key) ? key : label);
                    const all = chips.map((chip, i) => ({ chip, i }));
                    const groups = conditionList
                        ? (['negative', 'positive'] as const).map(tone => ({ tone, items: all.filter(({ chip }) => toneOf(chip.key, chip.label) === tone) })).filter(g => g.items.length > 0)
                        : [{ tone: null, items: all }];
                    const renderChips = (items: typeof all) => {
                        const rows = items.filter(({ chip }) => detailedOf(chip));
                        const plain = items.filter(({ chip }) => !detailedOf(chip));
                        return (
                            <>
                                {rows.length > 0 && (
                                    <div className="mb-1.5 flex flex-col gap-1">
                                        {rows.map(({ chip, i }) => {
                                            const key = rowKey(list.key, chip, i);
                                            return (
                                                <FeatureRow key={key} chip={chip} sheet={sheet} isDm={isDm} readOnly={readOnly} onPick={onPick}
                                                    open={allOpen !== flipped.has(key)} onToggle={() => toggleRow(key)} openCount={openChips(chip)}
                                                    removeButton={removableOf(chip) ? removeButton(chip) : undefined}
                                                    extra={chip.custom ? (
                                                        <>
                                                            <CustomRolls template={template} sheet={sheet} id={chip.custom} onRoll={readOnly ? undefined : onRoll} />
                                                            {mayCustom && (
                                                                <button type="button" className="inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-muted" aria-label={t('Edit')} data-testid="sheet-custom-edit"
                                                                    onClick={() => { const feature = sheet.customFeatures.find(c => c.id === chip.custom); if (feature) setCustomDialog({ feature }); }}><Pencil className="h-3.5 w-3.5" /></button>
                                                            )}
                                                        </>
                                                    ) : undefined} />
                                            );
                                        })}
                                    </div>
                                )}
                                {plain.length > 0 && (
                                    <div className="flex flex-wrap gap-1.5">
                                        {plain.map(({ chip, i }) => (
                                            <span key={`${chip.key}-${i}`} className="cr-chip" data-testid="sheet-chip" data-key={chip.key}>
                                                {chip.label}{chip.source && <span className="font-normal">· {chip.source}</span>}
                                                {removableOf(chip) && removeButton(chip)}
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </>
                        );
                    };
                    const available = (list.entries ?? []).filter(e => !own.includes(e.key));
                    const availableGroups = conditionList
                        ? (['negative', 'positive'] as const).map(tone => ({ tone, entries: available.filter(e => toneOf(e.key, L(e.label, lang)) === tone) })).filter(g => g.entries.length > 0)
                        : [];
                    return (
                        <div key={list.key} data-testid={`sheet-chips-${list.key}`}>
                            {lists.length > 1 && <p className="cr-soft mb-1">{L(list.label, lang)}</p>}
                            {groups.map(group => (
                                <div key={group.tone ?? 'all'} className={group.tone ? 'mb-1.5' : undefined} data-testid={group.tone ? 'sheet-condition-group' : undefined} data-tone={group.tone ?? undefined}>
                                    {group.tone && <p className="mb-0.5 text-[11px] font-bold uppercase tracking-wide opacity-70">{t(group.tone === 'positive' ? 'Positive conditions' : 'Negative conditions')}</p>}
                                    {renderChips(group.items)}
                                </div>
                            ))}
                            {chips.length === 0 && !editing && <span className="text-sm text-muted-foreground">–</span>}
                            {mayCustom && list.key === customList && (
                                <Button size="sm" variant="outline" className="cr-btn cr-sm mt-2" onClick={() => setCustomDialog({})} data-testid="sheet-custom-add">
                                    <Plus className="mr-1 h-4 w-4" />{t('Own feature')}
                                </Button>
                            )}
                            {editing && !locked && (
                                <div className="mt-2 flex flex-wrap gap-2">
                                    {available.length > 0 && (
                                        <Select value="" onValueChange={v => onChange(edit.listArray(list.key, [...own, v]))}>
                                            <SelectTrigger className="h-8 w-44" aria-label={t('Add')}><SelectValue placeholder={t('Add…')} /></SelectTrigger>
                                            <SelectContent>
                                                {availableGroups.length > 0
                                                    ? availableGroups.map(g => (
                                                        <SelectGroup key={g.tone}>
                                                            <SelectLabel>{t(g.tone === 'positive' ? 'Positive conditions' : 'Negative conditions')}</SelectLabel>
                                                            {g.entries.map(e => <SelectItem key={e.key} value={e.key}>{L(e.label, lang) || e.key}</SelectItem>)}
                                                        </SelectGroup>
                                                    ))
                                                    : available.map(e => <SelectItem key={e.key} value={e.key}>{L(e.label, lang) || e.key}</SelectItem>)}
                                            </SelectContent>
                                        </Select>
                                    )}
                                    {list.allowCustom && (
                                        <div className="flex gap-1">
                                            <Input className="h-8 w-36" placeholder={t('Free text')} value={free[list.key] ?? ''} onChange={e => setFree({ ...free, [list.key]: e.target.value })}
                                                onKeyDown={e => { if (e.key === 'Enter' && free[list.key]?.trim()) { onChange(edit.listArray(list.key, [...own, free[list.key].trim()])); setFree({ ...free, [list.key]: '' }); } }} />
                                            <Button size="sm" variant="outline" aria-label={t('Add')} onClick={() => { if (free[list.key]?.trim()) { onChange(edit.listArray(list.key, [...own, free[list.key].trim()])); setFree({ ...free, [list.key]: '' }); } }}><Plus className="h-4 w-4" /></Button>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </Card>
    );
}

function EventButtons({ events, template, onEvent, readOnly, lang }: { events?: string[]; template: GameTemplate; onEvent?: (e: string) => void; readOnly?: boolean; lang: Lang }) {
    const defs = (events ?? []).map(key => (template.events ?? []).find(e => e.key === key)).filter(Boolean) as NonNullable<GameTemplate['events']>;
    if (!defs.length || !onEvent || readOnly) return null;
    return (
        <div className="mt-3 flex flex-wrap gap-2">
            {defs.map(e => <Button key={e.key} size="sm" variant="outline" className="cr-btn cr-sm flex-1" onClick={() => onEvent(e.key)} data-testid={`event-${e.key}`}>{L(e.label, lang)}</Button>)}
        </div>
    );
}

function CountersBlock({ block, template, sheet, readOnly, onChange, onEvent, title, lang }: BlockProps) {
    const idx = indexTemplate(template);
    const resources = sources(block).map(key => idx.resources.get(key)).filter((r): r is NonNullable<typeof r> => !!r);
    const visible = resources.filter(r => (sheet.resources[r.key]?.max ?? 0) > 0);
    if (!visible.length && !(block.events ?? []).length) return null;
    return (
        <Card title={title} block={block}>
            <div>
                {visible.map(r => {
                    const state = sheet.resources[r.key];
                    const set = (current: number) => onChange(edit.resource(r.key, { current: Math.max(0, Math.min(state.max, current)) }));
                    return (
                        <div key={r.key} className="cr-line" data-testid={`sheet-resource-${r.key}`}>
                            <span className="min-w-0">{L(r.label, lang)}{r.type === 'pool' && r.dice && <span className="ml-1 text-xs text-muted-foreground">({diceText(r.dice, template, sheet)})</span>}</span>
                            {r.type === 'counter' && state.max <= 12 ? (
                                <span className="cr-pips" role="group" aria-label={L(r.label, lang)}>
                                    {Array.from({ length: state.max }, (_, i) => (
                                        <button key={i} type="button" disabled={readOnly} onClick={() => set(i < state.current ? i : i + 1)}
                                            className="cr-pip" data-on={i < state.current}
                                            aria-label={`${i + 1}`} />
                                    ))}
                                </span>
                            ) : (
                                <span className="flex items-center gap-1">
                                    {!readOnly && <Button size="icon" variant="ghost" className="cr-btn cr-sm" onClick={() => set(state.current - 1)} aria-label="−"><Minus className="h-3.5 w-3.5" /></Button>}
                                    <span className="tabular-nums font-medium">{state.current} / {state.max}</span>
                                    {!readOnly && <Button size="icon" variant="ghost" className="cr-btn cr-sm" onClick={() => set(state.current + 1)} aria-label="+"><Plus className="h-3.5 w-3.5" /></Button>}
                                </span>
                            )}
                        </div>
                    );
                })}
            </div>
            <EventButtons events={block.events} template={template} onEvent={onEvent} readOnly={readOnly} lang={lang} />
        </Card>
    );
}

/** Würfel eines Pools als Text (Formel wie `lookup(trefferwuerfel, klasse)` aufgelöst). */
function diceText(dice: string, template: GameTemplate, sheet: ComputedSheet): string {
    try { return resolveDiceText(dice, scopeFromSheet(template, sheet)); } catch { return '?'; }
}

function BarBlock({ block, template, sheet, readOnly, onChange, onEvent, title, lang }: BlockProps) {
    const { t } = useI18n();
    const [amount, setAmount] = useState('1');
    const resource = indexTemplate(template).resources.get(sources(block)[0] ?? '');
    if (!resource) return null;
    const state = sheet.resources[resource.key] ?? { current: 0, max: 0, temp: 0 };
    const pct = state.max > 0 ? Math.min(100, (state.current / state.max) * 100) : 0;
    const n = Math.max(1, Math.floor(Number(amount) || 1));
    const damage = () => {
        let rest = n;
        const temp = Math.max(0, state.temp - rest);
        rest = Math.max(0, rest - state.temp);
        onChange(edit.resource(resource.key, { current: Math.max(0, state.current - rest), ...(resource.temp ? { temp } : {}) }));
    };
    const heal = () => onChange(edit.resource(resource.key, { current: Math.min(state.max, state.current + n) }));
    const markers = (resource.markers ?? []).map(m => {
        const at = m.at === '0' ? 0 : Number((sheet.values as any)[m.at]?.value ?? m.at);
        return { label: L(m.label, lang), at };
    }).filter(m => Number.isFinite(m.at));
    const meter = <div className="cr-meter"><i style={{ width: `${pct}%`, background: pct > 50 ? '#3f8a55' : pct > 25 ? '#c98a24' : '#b03030' }} /></div>;
    const compact = blockVariant(block) === 'compact';
    return (
        <Card title={title || L(resource.label, lang)} block={block} testId={`sheet-bar-${resource.key}`}>
            {compact ? (
                <div className="cr-bar-line">
                    <span className="text-xl font-bold tabular-nums" data-testid="bar-value">{state.current} / {state.max}</span>
                    {resource.temp && state.temp > 0 && <span className="text-sm">+{state.temp}</span>}
                    {meter}
                </div>
            ) : (
                <>
                    <div className="flex items-baseline justify-between text-sm">
                        <span className="text-3xl font-bold tabular-nums" data-testid="bar-value">{state.current} / {state.max}</span>
                        {resource.temp && state.temp > 0 && <span>+{state.temp} {t('temporary')}</span>}
                    </div>
                    {meter}
                </>
            )}
            {markers.length > 0 && <p className="cr-soft">{markers.map(m => `${m.label}: ${m.at}`).join(' · ')}</p>}
            {!readOnly && (
                <div className="mt-2 flex items-center gap-2">
                    <Button size="sm" variant="outline" onClick={damage} className="cr-btn cr-sm" aria-label={t('Damage')}><Minus className="h-4 w-4" /></Button>
                    <Input type="number" min={1} className="h-8 w-16 text-center" value={amount} onChange={e => setAmount(e.target.value)} aria-label={t('Amount')} />
                    <Button size="sm" variant="outline" onClick={heal} className="cr-btn cr-sm" aria-label={t('Heal')}><Plus className="h-4 w-4" /></Button>
                    {resource.temp && (
                        <Button size="sm" variant="ghost" className="cr-btn cr-sm" onClick={() => onChange(edit.resource(resource.key, { temp: n }))} title={t('Set temporary hit points')}>
                            {t('Temp.')}
                        </Button>
                    )}
                </div>
            )}
            <EventButtons events={block.events} template={template} onEvent={onEvent} readOnly={readOnly} lang={lang} />
        </Card>
    );
}

function ProgressBlock({ block, template, sheet, tracks, isDm, readOnly, onAdvance, onRequestApproval, onApprove, lastAdvance, onUndoAdvance, data, title, lang }: BlockProps) {
    const { t } = useI18n();
    const idx = indexTemplate(template);
    const key = sources(block)[0] ?? '';
    const track = idx.tracks.get(key);
    if (!track) {
        const def = idx.values.get(key);
        return def ? <Card title={title || L(def.label, lang)} block={block}><p className="text-xl font-semibold">{display(sheet.values[key]?.value)}</p></Card> : null;
    }
    const status = tracks[key];
    const valueLabel = track.value ? L(idx.values.get(track.value)?.label, lang) : '';
    const levelLabel = track.level ? L(idx.values.get(track.level)?.label, lang) : '';
    const prev = status?.prevThreshold ?? 0;
    const next = status?.nextThreshold;
    const pct = status?.points !== null && status?.points !== undefined && next ? Math.min(100, Math.max(0, ((status.points - prev) / Math.max(1, next - prev)) * 100)) : status?.available ? 100 : 0;
    const requested = !!data.progression?.[key]?.requested;
    // Mit Stufe: Schild statt Überschrift (die Stufe nennt der Text daneben)
    const level = track.mode !== 'checkmarks' ? status?.level : undefined;
    const body = (
        <div className="min-w-0">
            {track.mode === 'checkmarks' ? (
                <p className="text-sm text-muted-foreground">{t('Experience checks are rolled in the phase started by the DM.')}</p>
            ) : (
                <>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                        {status?.level !== null && status?.level !== undefined && <span className="font-semibold">{levelLabel} {status.level}</span>}
                        {status?.points !== null && status?.points !== undefined && (
                            <span className="tabular-nums">{valueLabel} {status.points.toLocaleString(lang)}{next ? ` / ${next.toLocaleString(lang)}` : ''}</span>
                        )}
                    </div>
                    {(track.mode === 'xp' || track.mode === 'thresholds') && (
                        <div className="cr-meter"><i style={{ width: `${pct}%`, ...(status?.available ? { background: '#3f8a55' } : {}) }} /></div>
                    )}
                    {!readOnly && status?.available ? (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                            {status.canAdvance && onAdvance && (
                                <Button size="sm" onClick={() => onAdvance(key)} className="cr-btn cr-sm" data-testid="advance-button">
                                    <Sparkles className="mr-1 h-4 w-4" />{t('Advance')}
                                </Button>
                            )}
                            {status.awaitingApproval && !isDm && (
                                requested
                                    ? <span className="text-sm text-muted-foreground">{t('Waiting for the DM')}</span>
                                    : <Button size="sm" variant="outline" className="cr-btn cr-sm" onClick={() => onRequestApproval?.(key)}>{t('Ask for approval')}</Button>
                            )}
                            {status.awaitingApproval && isDm && onApprove && (
                                <>
                                    <span className="text-sm text-muted-foreground">{requested ? t('Player asks for approval') : t('Advancement possible')}</span>
                                    <Button size="sm" variant="outline" className="cr-btn cr-sm" onClick={() => onApprove(key, false)}>{t('Later')}</Button>
                                    <Button size="sm" className="cr-btn cr-sm" onClick={() => onApprove(key, true)} data-testid="approve-advance">{t('Approve')}</Button>
                                </>
                            )}
                        </div>
                    ) : null}
                    {!readOnly && onUndoAdvance && lastAdvance?.track === key && (
                        <div className="mt-2">
                            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={onUndoAdvance} data-testid="undo-advance">
                                <Undo2 className="mr-1 h-3.5 w-3.5" />{t('Undo advancement to {{level}}', { level: String(lastAdvance.toLevel) })}
                            </Button>
                        </div>
                    )}
                </>
            )}
        </div>
    );
    return (
        <Card title={title || (typeof level === 'number' ? '' : L(track.label, lang))} block={block} testId={`sheet-progress-${key}`} tour="sheet-progress">
            {typeof level === 'number' ? <div className="cr-level"><LevelShield level={level} />{body}</div> : body}
        </Card>
    );
}

function TextBlock({ block, data, editing, readOnly, onChange, title }: BlockProps) {
    const { t } = useI18n();
    const key = sources(block)[0] || 'notes';
    const value = data.notes?.[key] ?? '';
    const extra = Object.entries(data.notes ?? {}).filter(([k, v]) => key === 'notes' && k.startsWith('advancement_') && v);
    return (
        <Card title={title} block={block}>
            {editing && !readOnly
                ? <Textarea rows={5} value={value} onChange={e => onChange(edit.note(key, e.target.value))} aria-label={title || t('Notes')} />
                : <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{value || <span className="text-muted-foreground">–</span>}</p>}
            {extra.map(([k, v]) => (
                <div key={k} className="mt-2 rounded bg-muted/50 p-2 text-sm whitespace-pre-wrap"><span className="font-semibold">{t('Advancement notes')}</span>{'\n'}{v}</div>
            ))}
        </Card>
    );
}

