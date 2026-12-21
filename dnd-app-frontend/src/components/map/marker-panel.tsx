'use client';

import { useEffect, useState } from 'react';
import { Eye, Link2, Link2Off, Moon, RotateCcw, ScrollText, Trash2 } from 'lucide-react';
import { BODY_SIZES, BODY_SIZE_LABELS, MAP_MARKER_COLORS, MAP_STAMPS, isTokenMarker, type BodySize, type MapStamp } from '@tavern/shared';
import type { MapMarker, MapMarkerSight, MapMarkerUpdate } from '@tavern/shared/schemas';
import type { ResolvedRef } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { useQuestboards } from '@/lib/queries';
import type { Questboard } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { RefChip } from '@/components/refs/ref-chip';
import { RefPickerDialog } from '@/components/refs/ref-picker-dialog';
import { MarkerIcon, STAMP_LABELS, StampIcon } from './stamps';
import { IconPickerDialog } from './icon-picker';
import { gameIcon } from './game-icons';


/**
 * Details der ausgewählten Markierung: Text, Stempel, Farbe, Verweis (Kampagnen-Inhalt oder Questbrett), Sichtbarkeit.
 * Wer nicht ändern darf, sieht nur die Angaben. Änderungen gehen sofort an den Server (Text beim Verlassen des Feldes).
 */
export function MarkerPanel({ campaignId, marker, isDm, allowedStamps, onChange, onDelete, onOpenQuestboard, linkedBoards = [], onStatBlock }: {
    campaignId: string;
    marker: MapMarker | null;
    isDm: boolean;
    /** Stempel, die der Betrachter wählen darf (DM: alle). */
    allowedStamps: MapStamp[];
    onChange: (markerId: string, patch: MapMarkerUpdate) => void;
    onDelete: (marker: MapMarker) => void;
    onOpenQuestboard?: (boardId: string, questId?: string) => void;
    /** Mit der Karte verknüpfte Questbretter (ihre Aufträge lassen sich direkt verknüpfen). */
    linkedBoards?: Questboard[];
    /** Wertekasten einer Monsterfigur öffnen (nur DM). */
    onStatBlock?: (creatureId: string, shownAs: string) => void;
}) {
    const { t, language } = useI18n();
    const [label, setLabel] = useState(marker?.label ?? '');
    const [pickerOpen, setPickerOpen] = useState(false);
    const [iconOpen, setIconOpen] = useState(false);
    const boards = useQuestboards(campaignId, !!marker);
    useEffect(() => { setLabel(marker?.label ?? ''); }, [marker?.id, marker?.label]);

    if (!marker) {
        return (
            <div className="rounded-lg border bg-card p-4 text-sm text-muted-foreground" data-testid="marker-panel">
                <p className="font-headline text-lg text-foreground">{t('Marker')}</p>
                <p className="mt-1">{t('Click a figure or symbol on the map, or add one from the tool bar.')}</p>
            </div>
        );
    }
    const edit = marker.editable;
    // Spieler- und Monsterfigur: Art und Verweis stehen fest
    const isToken = isTokenMarker(marker.type);
    const stamps = MAP_STAMPS.filter(s => allowedStamps.includes(s) || s === marker.type);
    const questBoard = marker.ref?.type === 'quest' ? (boards.data ?? []).find(b => b.quests.some(q => q.id === marker.ref!.id)) : undefined;
    const linkedQuests = linkedBoards.flatMap(b => b.quests.map(q => ({ id: q.id, name: q.name, board: b.cityName })));
    // Monstersammlung: Spieler bekommen nur das Bild, der DM den Wertekasten
    const creature = marker.ref?.type === 'creature' ? marker.ref : null;
    const saveLabel = () => {
        // Eine Monsterfigur ohne Eintrag hat nur ihren Namen
        if (marker.type === 'monster' && !marker.ref && !label.trim()) { setLabel(marker.label ?? ''); return; }
        if ((marker.label ?? '') !== label.trim()) onChange(marker.id, { label: label.trim() || null });
    };

    return (
        <div className="space-y-3 rounded-lg border bg-card p-4" data-testid="marker-panel">
            <div className="flex items-center gap-2">
                <MarkerIcon marker={marker} size={32} />
                <div className="min-w-0">
                    <p className="font-headline text-lg leading-tight">{marker.type === 'icon' && gameIcon(marker.icon) ? (language === 'de' ? gameIcon(marker.icon)!.de : gameIcon(marker.icon)!.en) : t(STAMP_LABELS[marker.type])}</p>
                    <p className="text-xs text-muted-foreground">{t('Placed by {{name}}', { name: marker.creatorName || '–' })}</p>
                </div>
            </div>

            <div className="space-y-1">
                <Label htmlFor="marker-label">{t('Text')}</Label>
                <Input id="marker-label" value={label} maxLength={60} disabled={!edit} data-testid="marker-label"
                    onChange={e => setLabel(e.target.value)} onBlur={saveLabel} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
            </div>

            {isDm && isToken && (
                <div className="space-y-1">
                    <Label htmlFor="marker-size">{t('combat_size')}</Label>
                    <Select value={marker.size ?? 'medium'} onValueChange={v => onChange(marker.id, { size: v as BodySize })}>
                        <SelectTrigger id="marker-size" data-testid="marker-size"><SelectValue /></SelectTrigger>
                        <SelectContent>{BODY_SIZES.map(size => <SelectItem key={size} value={size}>{BODY_SIZE_LABELS[size][language === 'de' ? 'de' : 'en']}</SelectItem>)}</SelectContent>
                    </Select>
                </div>
            )}

            {isDm && marker.type === 'monster' && <TokenHitPoints marker={marker} onChange={onChange} />}
            {isDm && creature && (creature.exists
                ? <Button size="sm" variant="secondary" className="w-full" onClick={() => onStatBlock?.(creature.id, marker.label || t('Monster'))} data-testid="marker-stat-block"><ScrollText className="mr-2 h-4 w-4 shrink-0" /><span className="truncate">{t('Stat block')}: {creature.name}</span></Button>
                : <p className="text-sm text-muted-foreground">{t('This entry no longer exists.')}</p>)}

            {edit && !isToken && (
                <div className="space-y-1">
                    <Label>{t('Stamp')}</Label>
                    <div className="flex flex-wrap gap-1">
                        {stamps.map(s => (
                            <button key={s} type="button" title={t(STAMP_LABELS[s])} aria-label={t(STAMP_LABELS[s])} aria-pressed={s === marker.type}
                                onClick={() => (s === 'icon' ? setIconOpen(true) : s !== marker.type && onChange(marker.id, { type: s }))} data-testid={`marker-stamp-${s}`}
                                className={`rounded-md border p-0.5 ${s === marker.type ? 'border-primary bg-primary/10' : 'border-transparent hover:border-border'}`}>
                                <StampIcon stamp={s} color={marker.color} size={26} icon={s === 'icon' ? marker.icon : undefined} />
                            </button>
                        ))}
                    </div>
                    {marker.type === 'icon' && <Button size="sm" variant="secondary" onClick={() => setIconOpen(true)} data-testid="marker-change-icon">{t('Change symbol')}</Button>}
                    <IconPickerDialog open={iconOpen} onOpenChange={setIconOpen} initialIcon={marker.icon} initialColor={marker.color}
                        onPick={(icon, color) => onChange(marker.id, { type: 'icon', icon, color })} />
                </div>
            )}

            {edit && (
                <div className="space-y-1">
                    <Label>{t('Color')}</Label>
                    <div className="flex flex-wrap gap-1.5">
                        {MAP_MARKER_COLORS.map(c => (
                            <button key={c} type="button" aria-label={c} aria-pressed={c === marker.color} onClick={() => onChange(marker.id, { color: c })}
                                className={`h-7 w-7 rounded-full border-2 ${c === marker.color ? 'border-foreground' : 'border-transparent'}`} style={{ background: c }} />
                        ))}
                    </div>
                </div>
            )}

            {!creature && !(marker.type === 'monster' && !marker.ref) && <div className="space-y-1">
                <Label>{t('Link')}</Label>
                {marker.ref ? (
                    <div className="flex items-center gap-2">
                        {marker.ref.type === 'questboard' ? (
                            marker.ref.exists
                                ? !onOpenQuestboard ? <span className="text-sm">{t('Questboard')}: {marker.ref.name}</span> : <Button size="sm" variant="secondary" onClick={() => onOpenQuestboard(marker.ref!.id)} data-testid="marker-open-questboard">{t('Questboard')}: {marker.ref.name}</Button>
                                : <span className="text-sm text-muted-foreground">{t('This entry no longer exists.')}</span>
                        ) : <RefChip refData={marker.ref as ResolvedRef} />}
                        {edit && !isToken && <Button size="icon" variant="ghost" aria-label={t('Remove link')} onClick={() => onChange(marker.id, { ref: null })}><Link2Off className="h-4 w-4" /></Button>}
                    </div>
                ) : null}
                {marker.ref && questBoard && onOpenQuestboard ? (
                    <Button size="sm" variant="secondary" className="w-full" onClick={() => onOpenQuestboard?.(questBoard.id, marker.ref!.id)} data-testid="marker-open-quest">
                        <ScrollText className="mr-2 h-4 w-4" />{t('Open in questboard')}
                    </Button>
                ) : !marker.ref && !edit && <p className="text-sm text-muted-foreground">{t('No link')}</p>}
                {edit && !isToken && (
                    <div className="flex flex-col gap-2">
                        {linkedQuests.length > 0 && (
                            <Select value="" onValueChange={id => {
                                const quest = linkedQuests.find(q => q.id === id);
                                onChange(marker.id, { ref: { type: 'quest', id }, ...(quest && !label.trim() ? { label: quest.name.slice(0, 60) } : {}) });
                            }}>
                                <SelectTrigger aria-label={t('Link a quest of this map')} data-testid="marker-quest"><SelectValue placeholder={t('Link a quest of this map')} /></SelectTrigger>
                                <SelectContent>{linkedQuests.map(q => <SelectItem key={q.id} value={q.id}>{q.name} · {q.board}</SelectItem>)}</SelectContent>
                            </Select>
                        )}
                        <Button size="sm" variant="outline" onClick={() => setPickerOpen(true)} data-testid="marker-link"><Link2 className="mr-2 h-4 w-4" />{t('Link an entry')}</Button>
                        {(boards.data ?? []).length > 0 && (
                            <Select value="" onValueChange={id => onChange(marker.id, { ref: { type: 'questboard', id } })}>
                                <SelectTrigger aria-label={t('Link a questboard')} data-testid="marker-questboard"><SelectValue placeholder={t('Link a questboard')} /></SelectTrigger>
                                <SelectContent>{(boards.data ?? []).map(b => <SelectItem key={b.id} value={b.id}>{b.cityName}</SelectItem>)}</SelectContent>
                            </Select>
                        )}
                    </div>
                )}
            </div>}

            {isDm && (
                <div className="space-y-1">
                    <Label htmlFor="marker-visibility">{t('Visible to')}</Label>
                    <Select value={marker.visibility} onValueChange={v => onChange(marker.id, { visibility: v as 'all' | 'dm' })}>
                        <SelectTrigger id="marker-visibility" data-testid="marker-visibility"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">{t('All players')}</SelectItem>
                            <SelectItem value="dm">{t('DM only')}</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
            )}

            {isDm && (marker.type === 'player'
                ? <p className="text-xs text-muted-foreground" data-testid="marker-players-move-hint">{t('All players may move player tokens.')}</p>
                : (
                    <label className="flex items-center gap-2 text-sm">
                        <Checkbox checked={marker.playersMove} onCheckedChange={v => onChange(marker.id, { playersMove: v === true })} data-testid="marker-players-move" />
                        {t('Players may move it')}
                    </label>
                ))}

            {isDm && marker.sight && (
                <label className="flex items-start gap-2 text-sm" title={t('For example truesight or a torch: dark areas count as bright for this token.')}>
                    <Switch checked={marker.seesDark} onCheckedChange={v => onChange(marker.id, { seesDark: v })} data-testid="marker-sees-dark" className="mt-0.5" />
                    <span><span className="flex items-center gap-1.5"><Moon className="h-4 w-4" />{t('Sees normally in the dark')}</span>
                        <span className="block text-xs text-muted-foreground">{t('Without it, only darkvision and light sources help in dark areas.')}</span></span>
                </label>
            )}

            {isDm && marker.sight && <SenseOverride sense="sight" marker={marker} sight={marker.sight} onChange={onChange} />}
            {isDm && marker.darkvision && <SenseOverride sense="darkvision" marker={marker} sight={marker.darkvision} onChange={onChange} />}

            {edit
                ? <Button variant="outline" className="w-full text-destructive" onClick={() => onDelete(marker)} data-testid="marker-delete"><Trash2 className="mr-2 h-4 w-4" />{t('Delete marker')}</Button>
                : <p className="text-xs text-muted-foreground">{marker.movable ? t('You may move this marker. Only the DM or the creator can change it.') : t('Only the DM or the creator can change this marker.')}</p>}

            <RefPickerDialog open={pickerOpen} onOpenChange={setPickerOpen} onPick={entry => { onChange(marker.id, { ref: { type: entry.type, id: entry.id } }); setPickerOpen(false); }} />
        </div>
    );
}

/** Eigene Trefferpunkte einer Monsterfigur (nur DM): gelten, wenn sie in einen Kampf kommt; leer = aus der Sammlung. */
function TokenHitPoints({ marker, onChange }: { marker: MapMarker; onChange: (markerId: string, patch: MapMarkerUpdate) => void }) {
    const { t } = useI18n();
    const shown = marker.hitPoints === null ? '' : String(marker.hitPoints);
    const [draft, setDraft] = useState(shown);
    useEffect(() => { setDraft(shown); }, [shown, marker.id]);
    const save = () => {
        const value = draft.trim() === '' ? null : Math.round(Number(draft));
        if (value !== null && !(value > 0 && value <= 100_000)) setDraft(shown);
        else if (value !== marker.hitPoints) onChange(marker.id, { hitPoints: value });
    };
    return (
        <div className="space-y-1">
            <Label htmlFor="marker-hp">{t('Hit points at the start of a combat')}</Label>
            <Input id="marker-hp" inputMode="numeric" value={draft} placeholder={marker.ref ? t('from the monster') : '–'} onChange={e => setDraft(e.target.value)} onBlur={save}
                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} data-testid="marker-hp" />
        </div>
    );
}

/** Sichtweite oder Dunkelsicht einer Spielerfigur (nur DM): aktueller Wert mit Herkunft, vorübergehend überschreiben oder zurücksetzen. */
function SenseOverride({ sense, marker, sight, onChange }: { sense: 'sight' | 'darkvision'; marker: MapMarker; sight: MapMarkerSight; onChange: (markerId: string, patch: MapMarkerUpdate) => void }) {
    const { t } = useI18n();
    const title = sense === 'sight' ? t('Sight range') : t('Darkvision');
    const Icon = sense === 'sight' ? Eye : Moon;
    const override = (next: MapMarkerUpdate['sightOverride']) => onChange(marker.id, sense === 'sight' ? { sightOverride: next } : { darkvisionOverride: next });
    const format = (n: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(n);
    const [draft, setDraft] = useState(format(sight.distance));
    useEffect(() => { setDraft(format(sight.distance)); }, [sight.distance, marker.id]);
    const value = Number(draft.replace(',', '.'));
    const valid = draft.trim() !== '' && Number.isFinite(value) && value >= 0 && value <= 100_000;
    const apply = () => { if (valid) override({ distance: value, unit: sight.unit }); };
    const source = sight.source === 'override' ? t('temporarily overridden') : sight.source === 'template' ? t('from the character sheet') : t('default');
    return (
        <div className="space-y-1.5 rounded-md border p-2 text-sm" data-testid={`marker-${sense}`} data-source={sight.source}>
            <p className="flex items-center gap-1.5 font-medium"><Icon className="h-4 w-4" />{title}</p>
            <p className="text-xs text-muted-foreground" data-testid={`marker-${sense}-current`}>
                {format(sight.distance)} {sight.unit} · {source}
                {sight.source === 'override' && <> ({t('normally {{value}}', { value: `${format(sight.base.distance)} ${sight.base.unit}` })})</>}
            </p>
            <div className="flex items-center gap-1.5">
                <Input value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') apply(); }} inputMode="decimal"
                    className="h-8 w-20" aria-label={title} data-testid={`marker-${sense}-input`} />
                <span className="text-xs">{sight.unit}</span>
                <Button size="sm" variant="outline" className="h-8" disabled={!valid} onClick={apply} data-testid={`marker-${sense}-apply`}>{t('Override')}</Button>
                {sight.source === 'override' && (
                    <Button size="sm" variant="ghost" className="h-8" onClick={() => override(null)} data-testid={`marker-${sense}-reset`}
                        title={t('Back to the value from the character sheet')}><RotateCcw className="h-4 w-4" /></Button>
                )}
            </div>
        </div>
    );
}
