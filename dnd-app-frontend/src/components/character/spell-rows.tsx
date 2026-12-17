'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { labelText, spellCast, spellLevel, spellSlotsOf, type ComputedSheet, type GameTemplate, type RollSource, type SpellSlot } from '@tavern/shared';
import { Check, ChevronDown, Dices, RotateCcw } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import type { SpellRecord } from '@/lib/data-service';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { signed } from './sheet-utils';
import './spell-rows.css';

/** Zauber wirken: Schlüssel und Zauberplatz (Ressource), `null` = ohne. true = hat geklappt. */
export type CastHandler = (spell: string, slot: string | null) => Promise<boolean>;

export interface SpellRowItem {
    spell: SpellRecord;
    /** Eintrag am Charakter */
    entry?: string;
    /** Bedienelemente am Ende der Zeile (vorbereitet, entfernen) */
    controls?: ReactNode;
}

/** Wirkung ohne Schaden (laut Art in der Vorlage): der Knopf heißt dann nach der Art, z. B. „Heilung 2d8“. */
const NO_DAMAGE = /heil|heal|bonus|abzug|penalty|tempor|weniger|less/i;

/** Laufendes Wirken: Grad und Platz sind verbraucht, weitere Würfe kosten nichts. */
interface Active { level: number | null; turn?: string }

const omit = <T,>(all: Record<string, T>, key: string): Record<string, T> => Object.fromEntries(Object.entries(all).filter(([k]) => k !== key));

/**
 * Zauber zum Würfeln: Treffer (falls nötig) und Schaden. Der erste Wurf ist das Wirken: er verbraucht Zauberplatz und Aktion, weitere
 * Würfe gehören dazu, bis „Neu wirken“ oder der Zug wechselt. Welche Felder zählen, sagt die Vorlage (`combat.spells`). Wie viel zu
 * sehen ist, hängt von der Breite des Bereichs ab (Container-Abfragen in spell-rows.css): schmal Zeilen, breit eine Tabelle.
 * `sections`: nach Grad getrennt, mit freien Zauberplätzen und Filterknöpfen (Zauberliste); sonst nur die Zeilen („Im Kampf“).
 */
export function SpellRows({ template, sheet, items, sections = false, turnKey, outdated = false, onRoll, onCast, onShowSpell }: {
    template: GameTemplate;
    sheet: ComputedSheet;
    items: SpellRowItem[];
    sections?: boolean;
    /** Aktueller Zug im Kampf; wechselt er, beginnt das Wirken neu (Zauber mit Konzentration u. Ä. wirken weiter). */
    turnKey?: string;
    /** Die Kampagne nutzt eine ältere Version der Vorlage. */
    outdated?: boolean;
    onRoll?: (source: RollSource) => void;
    onCast?: CastHandler;
    onShowSpell?: (spell: SpellRecord) => void;
}) {
    const { t, language } = useI18n();
    const rule = template.combat?.spells;
    const fields = template.spells?.fields ?? [];
    const flags = (rule?.noteFields ?? []).flatMap(key => fields.filter(f => f.key === key && f.type === 'flag'));
    const notes = (rule?.noteFields ?? []).filter(key => !flags.some(f => f.key === key));
    const slots = useMemo(() => spellSlotsOf(template, sheet, language), [template, sheet, language]);
    const [filter, setFilter] = useState<string | null>(null);
    /** Gewählter Zauberplatz je Zauber (`null` = ohne); fehlt = der niedrigste freie. */
    const [chosen, setChosen] = useState<Record<string, string | null>>({});
    const [casts, setCasts] = useState<Record<string, Active>>({});
    const [busy, setBusy] = useState(false);

    const levelOf = (s: SpellRecord) => spellLevel(template, s);
    const levelText = (level: number) => t('Level {{level}}', { level: String(level) });
    const levels = [...new Set(items.map(i => levelOf(i.spell)))].sort((a, b) => (a ?? -1) - (b ?? -1));
    const filters = sections && items.length > 6 ? [
        ...(levels.length > 1 ? levels.flatMap(l => (l === null ? [] : [{ key: `l${l}`, text: String(l), label: levelText(l) }])) : []),
        ...flags.filter(f => items.some(i => i.spell.data[f.key] === true)).map(f => {
            const label = labelText(f.label, language) || f.key;
            return { key: `f${f.key}`, text: label.charAt(0), label };
        }),
    ] : [];
    const active = filters.find(f => f.key === filter)?.key ?? null;
    const shown = items.filter(i => !active || (active[0] === 'l' ? `l${levelOf(i.spell)}` === active : i.spell.data[active.slice(1)] === true));

    const activeOf = (spell: SpellRecord): Active | undefined => {
        const cast = casts[spell.key];
        return cast && (cast.turn === turnKey || flags.some(f => spell.data[f.key] === true)) ? cast : undefined;
    };
    /** Platz für das nächste Wirken; null = keiner nötig, keiner frei oder bewusst ohne. */
    const slotFor = (spell: SpellRecord): SpellSlot | null => {
        const own = levelOf(spell);
        if (!own || chosen[spell.key] === null) return null;
        const free = slots.filter(s => s.level >= own && s.current > 0);
        return free.find(s => s.resource === chosen[spell.key]) ?? free[0] ?? null;
    };
    const restart = (spell: SpellRecord) => setCasts(prev => omit(prev, spell.key));

    /** Wirken (Platz und Aktion verbrauchen), danach gleich würfeln. */
    const cast = async (spell: SpellRecord, part?: 'attack' | 'effect') => {
        if (!onCast || busy) return;
        const own = levelOf(spell);
        const slot = slotFor(spell);
        setBusy(true);
        try {
            if (!await onCast(spell.key, slot?.resource ?? null)) return;
            if (!part) return;
            setCasts(prev => ({ ...prev, [spell.key]: { level: slot?.level ?? own, turn: turnKey } }));
            onRoll?.({ type: 'spell', spell: spell.key, part, cast: true, ...(slot && own !== null && slot.level > own ? { level: slot.level } : {}) });
        } finally { setBusy(false); }
    };

    const row = (item: SpellRowItem) => {
        const { spell } = item;
        const own = levelOf(spell);
        const running = activeOf(spell);
        const level = running ? running.level : slotFor(spell)?.level ?? own;
        const values = spellCast(template, sheet, spell, level, language);
        const text = (key?: string) => (key ? String(spell.data[key] ?? '').trim() : '');
        const time = text(rule?.time);
        const range = text(rule?.rangeField);
        // Materialangaben in Klammern stehen nur im Detailfenster
        const note = notes.map(key => text(key).replace(/\s*\([^)]*\)/g, '')).filter(Boolean).join(' · ');
        const raised = own !== null && level !== null && level > own;
        const roll = (part: 'attack' | 'effect') => {
            // Zaubertricks kosten keinen Platz (die Aktion hakt der Server ab); Schaden nach einem Angriff gehört immer zum Angriff
            if (own && !running && onCast && (part === 'attack' || !values.attack?.check)) return void cast(spell, part);
            onRoll?.({ type: 'spell', spell: spell.key, part, ...(raised ? { level } : {}), ...(running ? { cast: true } : {}) });
        };
        const rolls = !!onRoll && (!!values.attack?.check || !!values.effect);
        const damage = !!values.effect && !NO_DAMAGE.test(values.effect.type ?? '');
        const effectLabel = damage ? t('Damage') : values.effect?.type || t('Effect');
        return (
            <div key={item.entry ?? spell.key} className="sp-row" role="listitem" data-testid={item.entry ? 'sheet-entry' : 'turn-spell'} data-key={spell.key} data-entry={item.entry}>
                <span className="sp-name">
                    {onShowSpell
                        ? <button type="button" className="sp-title" onClick={() => onShowSpell(spell)} title={t('Show description')} data-testid="spell-title">{spell.label}</button>
                        : <b>{spell.label}</b>}
                    {!sections && own !== null && <span className="sp-tag" title={levelText(own)}>{own}</span>}
                    {flags.filter(f => spell.data[f.key] === true).map(f => {
                        const label = labelText(f.label, language) || f.key;
                        return <abbr key={f.key} className="sp-tag" title={label}>{label.charAt(0)}</abbr>;
                    })}
                </span>
                <span className="sp-info">
                    {range && <span className="sp-range" title={range}><span className="sp-lbl">{t('Range')} </span>{range}</span>}
                    {time && <span className="sp-time" title={time}>{time.split(',')[0]}</span>}
                    {note && <span className="sp-note" title={note}>{note}</span>}
                </span>
                <span className="sp-rolls">
                    <span className="sp-hit">
                        {values.attack && (onRoll && values.attack.check
                            ? <button type="button" className="sp-btn" disabled={busy} onClick={() => roll('attack')} aria-label={`${t('Hit')}: ${spell.label} ${signed(values.attack.bonus)}`} data-testid="spell-attack-roll"><Dices aria-hidden="true" /><span className="sp-lbl">{t('Hit')}</span>{signed(values.attack.bonus)}</button>
                            : <b>{signed(values.attack.bonus)}</b>)}
                        {values.save && <span className="sp-save" title={t('Saving throw of the target')} data-testid="spell-save">{values.save.label} <b>{t('DC {{dc}}', { dc: String(values.save.dc) })}</b></span>}
                    </span>
                    <span className="sp-effect">
                        {values.effect && (onRoll
                            ? <button type="button" className="sp-btn is-damage" disabled={busy} onClick={() => roll('effect')} aria-label={`${effectLabel}: ${spell.label} ${values.effect.dice} ${values.effect.type}`} data-testid="spell-effect-roll"><span className={damage ? 'sp-lbl' : undefined}>{effectLabel}</span>{values.effect.dice}</button>
                            : <b>{values.effect.dice}</b>)}
                        {damage && values.effect?.type && <span className="sp-type">{values.effect.type}</span>}
                        {/* Nichts zu würfeln: ein Knopf zum Wirken */}
                        {onCast && !rolls && <button type="button" className="sp-btn is-damage" disabled={busy} onClick={() => void cast(spell)} aria-label={`${t('Cast')}: ${spell.label}`} data-testid="spell-cast">{t('Cast')}</button>}
                    </span>
                </span>
                {onCast && <span className="sp-cast">{castControls(spell, own, running)}</span>}
                {item.controls && <span className="sp-controls">{item.controls}</span>}
            </div>
        );
    };

    /** Zauberplatz fürs nächste Wirken; läuft es schon: Grad und „Neu wirken“. */
    const castControls = (spell: SpellRecord, own: number | null, running?: Active) => {
        const usable = own ? slots.filter(s => s.level >= own) : [];
        const slot = slotFor(spell);
        if (running) {
            return (
                <button type="button" className="sp-slot is-on" onClick={() => restart(spell)} data-testid="spell-recast"
                    title={t('Cast. More rolls cost nothing. Click to cast it again with a new slot.')}>
                    <Check aria-hidden="true" />{running.level === null ? '' : levelText(running.level)}<RotateCcw aria-label={t('Cast again')} />
                </button>
            );
        }
        if (usable.length === 0) return null;
        return (
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <button type="button" className="sp-slot" disabled={busy} aria-label={t('Choose the spell slot for {{name}}', { name: spell.label })} data-testid="spell-slot" data-slot={slot?.resource ?? ''}
                            title={slot ? t('Uses: {{slot}} ({{n}} left)', { slot: slot.label, n: String(slot.current) }) : t('Uses no spell slot')}>
                            {slot ? levelText(slot.level) : chosen[spell.key] === null ? t('no slot') : t('no slot left')}<ChevronDown aria-hidden="true" />
                        </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="z-[80]">
                        {usable.map(s => (
                            <DropdownMenuItem key={s.resource} disabled={s.current <= 0} onSelect={() => setChosen(prev => ({ ...prev, [spell.key]: s.resource }))} data-testid="spell-slot-option" data-slot={s.resource}>
                                {s.label}<span className="ml-auto pl-4 tabular-nums text-muted-foreground">{s.current} / {s.max}</span>
                            </DropdownMenuItem>
                        ))}
                        <DropdownMenuItem onSelect={() => setChosen(prev => ({ ...prev, [spell.key]: null }))} data-testid="spell-slot-option" data-slot="">{t('Without a spell slot (ritual, item, feature)')}</DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
        );
    };

    const head = (
        <div className="sp-head" aria-hidden="true">
            <span>{t('Name')}</span><span>{t('Range')}</span><span>{t('Time')}</span><span>{t('Hit / DC')}</span><span>{t('Damage')}</span><span className="sp-note">{t('Notes')}</span>
        </div>
    );
    return (
        <div className={cn('sp-box', items.some(i => i.controls) && 'has-controls')} data-testid="spell-rows">
            {outdated && !rule?.effectField && items.length > 0 && (
                <p className="sp-old" data-testid="spell-outdated">{t('Hit, damage and range are missing because this campaign uses an older version of the game template. The DM updates it in the campaign settings under "Game template".')}</p>
            )}
            {filters.length > 0 && (
                <div className="sp-filter" role="group" aria-label={t('Filter')}>
                    <button type="button" aria-pressed={!active} onClick={() => setFilter(null)}>{t('All')}</button>
                    {filters.map(f => <button key={f.key} type="button" aria-pressed={active === f.key} title={f.label} aria-label={f.label} onClick={() => setFilter(active === f.key ? null : f.key)} data-testid="spell-filter" data-filter={f.key}>{f.text}</button>)}
                </div>
            )}
            {!sections
                ? <>{head}<div role="list">{shown.map(row)}</div></>
                : levels.filter(l => shown.some(i => levelOf(i.spell) === l)).map((level, n) => (
                    <section key={String(level)} className="sp-level" data-testid="spell-level" data-level={level ?? ''}>
                        <h4>
                            {level === 0 ? t('Cantrips') : level === null ? t('Without a level') : levelText(level)}
                            {slots.filter(s => !!level && s.level === level).map(s => {
                                const label = t('{{slot}}: {{n}} of {{max}} left', { slot: s.label, n: String(s.current), max: String(s.max) });
                                return (
                                    <span key={s.resource} className="sp-pips" title={label} role="img" aria-label={label}>
                                        {Array.from({ length: Math.min(12, s.max) }, (_, i) => <i key={i} data-used={i >= s.current} />)}
                                    </span>
                                );
                            })}
                        </h4>
                        {n === 0 && head}
                        <div role="list">{shown.filter(i => levelOf(i.spell) === level).map(row)}</div>
                    </section>
                ))}
        </div>
    );
}
