'use client';

import { useState } from 'react';
import { Ellipsis, Eye, EyeOff, Scaling, ScrollText, Shield, Trash2, UserMinus, X } from 'lucide-react';
import { BODY_SIZES, BODY_SIZE_LABELS, COMBAT_CONDITION_MAX, MAX_COMBAT_CONDITIONS, isTokenMarker, type BodySize } from '@tavern/shared';
import type { CombatParticipant, MapMarker } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import type { CombatActions } from './use-combat-actions';
import { HpBar, SIDE_LABELS } from './combat-ui';
import { CONDITIONS, ConditionBadge, POSITIVE_PREFIX, isKnownCondition, splitConditions, useConditionName, type ConditionTone } from './condition-badges';
import { InitiativeInput, SideButtons, numberOf } from './combat-setup';

type Part = 'condition' | 'side' | 'size' | 'more';

/**
 * Pergament an der ausgewählten Figur (nur DM): Schaden und Heilung, Zustände, verbergen, Seite, Größe und „Mehr“
 * (Initiative, Trefferpunkte, besiegt, Details der Markierung); unten direkt: aus dem Kampf nehmen oder ganz von der Karte.
 */
export function CombatTokenMenu({ p, marker, actions, onMarker, onDelete, onDetails, onStatBlock }: {
    p: CombatParticipant;
    marker: MapMarker;
    actions: CombatActions;
    onMarker: (patch: { visibility?: 'all' | 'dm'; size?: BodySize }) => void;
    /** Markierung samt Teilnehmer löschen (fragt nach). */
    onDelete: () => void;
    onDetails: () => void;
    /** Wertekasten aus der Monstersammlung öffnen. */
    onStatBlock: (creatureId: string, shownAs: string) => void;
}) {
    const { t, language } = useI18n();
    const conditionName = useConditionName();
    const lang = language === 'en' ? 'en' : 'de';
    const [amount, setAmount] = useState('');
    const [part, setPart] = useState<Part | null>(null);
    const [condition, setCondition] = useState('');
    /** Eigener Zustand: positiv oder negativ (bekannte Namen bringen ihre Art mit). */
    const [tone, setTone] = useState<ConditionTone>('negative');
    const [hpMax, setHpMax] = useState('');
    const toggle = (next: Part) => setPart(prev => (prev === next ? null : next));
    const value = Math.abs(numberOf(amount) ?? 1);
    const change = (sign: 1 | -1) => { if (value > 0) void actions.update(p.id, { hpDelta: sign * value }).then(ok => { if (ok) setAmount(''); }); };
    const has = (name: string) => p.conditions.some(c => conditionName(c) === name);
    const addCondition = (text: string, own = false) => {
        // Bekannte Zustände einheitlich schreiben („vergiftet“ → „Vergiftet“), damit keiner doppelt erscheint
        const name = conditionName(text.trim().slice(0, COMBAT_CONDITION_MAX - POSITIVE_PREFIX.length));
        if (!name || has(name)) return;
        const stored = own && tone === 'positive' && !isKnownCondition(name) ? `${POSITIVE_PREFIX}${name}` : name;
        void actions.update(p.id, { conditions: [...p.conditions, stored] });
        setCondition('');
    };
    const suggestions = splitConditions(CONDITIONS.map(c => t(c.label)).filter(name => !has(name)));
    const ownChips = splitConditions(p.conditions);
    const isToken = isTokenMarker(marker.type);
    const hidden = marker.visibility === 'dm';

    return (
        <section aria-label={p.name} className="cb-paper" style={{ padding: 12, gap: 10 }} data-testid="combat-token-menu" data-name={p.name}>
            <div className="flex items-center gap-2">
                <h3 className="min-w-0 flex-1 truncate font-headline font-bold" title={p.name}>{p.name}</h3>
                {p.hp && <span className="whitespace-nowrap text-[17px] font-bold" data-testid="combat-hp">{p.hp.current}{p.hp.temp > 0 && ` + ${p.hp.temp}`} / {p.hp.max} {t('combat_hp_short')}</span>}
            </div>
            {p.hp && (
                <>
                    <HpBar hp={p.hp} width="100%" />
                    <div className="flex items-center gap-2">
                        <button type="button" className="cb-ball text-[#8a2a1c]" disabled={actions.busy} onClick={() => change(-1)} aria-label={t('Damage')} title={t('Damage')} data-testid="combat-damage">−</button>
                        <input className="cb-input flex-1 text-center text-base font-bold" inputMode="numeric" value={amount} placeholder="1" aria-label={t('Amount of hit points')}
                            onChange={e => setAmount(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') change(-1); }} title={t('Enter = damage')} data-testid="combat-hp-amount" />
                        <button type="button" className="cb-ball text-[#3d6a2c]" disabled={actions.busy} onClick={() => change(1)} aria-label={t('Heal')} title={t('Heal')} data-testid="combat-heal">+</button>
                    </div>
                </>
            )}
            {p.creature && (
                <button type="button" className="cb-alt" onClick={() => onStatBlock(p.creature!.id, p.name)} data-testid="combat-stat-block">
                    <ScrollText className="h-4 w-4 shrink-0" /><span className="truncate">{p.name.startsWith(p.creature.name) ? t('Stat block') : `${t('Stat block')}: ${p.creature.name}`}</span>
                </button>
            )}
            <div className="flex flex-wrap gap-1.5">
                {[...ownChips.negative, ...ownChips.positive].map(name => (
                    <button key={name} type="button" className="cb-chip" onClick={() => void actions.update(p.id, { conditions: p.conditions.filter(c => c !== name) })}
                        title={t('Remove {{name}}', { name: conditionName(name) })} data-testid="combat-condition"><ConditionBadge name={name} size={20} className="-ml-1.5" />{conditionName(name)}<X className="h-3 w-3" /></button>
                ))}
                {p.conditions.length < MAX_COMBAT_CONDITIONS && (
                    <button type="button" className="cb-chip is-add" aria-expanded={part === 'condition'} onClick={() => toggle('condition')} data-testid="combat-condition-add">+ {t('combat_condition')}</button>
                )}
            </div>
            {part === 'condition' && (
                <div className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-1.5">
                        <input className="cb-input min-w-0 flex-1" autoFocus value={condition} maxLength={COMBAT_CONDITION_MAX - POSITIVE_PREFIX.length} placeholder={t('Type a condition and press Enter')} aria-label={t('combat_condition')}
                            onChange={e => setCondition(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') addCondition(condition, true); }} data-testid="combat-condition-input" />
                        <div className="flex shrink-0 overflow-hidden rounded border border-[#a67b49] text-xs font-semibold" role="group" aria-label={t('combat_condition')}>
                            {(['negative', 'positive'] as const).map(value => (
                                <button key={value} type="button" aria-pressed={tone === value} onClick={() => setTone(value)}
                                    className={tone === value ? (value === 'positive' ? 'bg-[#3a7a44] px-2 py-1 text-white' : 'bg-[#8a2a1c] px-2 py-1 text-white') : 'px-2 py-1'}
                                    data-testid={`combat-condition-tone-${value}`}>{t(value === 'positive' ? 'condition_tone_positive' : 'condition_tone_negative')}</button>
                            ))}
                        </div>
                    </div>
                    {(['negative', 'positive'] as const).map(group => suggestions[group].length > 0 && (
                        <div key={group} className="flex flex-col gap-1" data-testid="combat-condition-suggestions" data-tone={group}>
                            <span className="text-[11px] font-bold uppercase tracking-wide opacity-70">{t(group === 'positive' ? 'Positive conditions' : 'Negative conditions')}</span>
                            <div className="flex flex-wrap gap-1.5">
                                {suggestions[group].map(name => (
                                    <button key={name} type="button" className="cb-chip is-add" disabled={actions.busy} onClick={() => addCondition(name)}><ConditionBadge name={name} size={20} className="-ml-1.5" />{name}</button>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            )}
            <div className="cb-acts">
                <button type="button" onClick={() => onMarker({ visibility: hidden ? 'all' : 'dm' })} aria-pressed={hidden} data-testid="combat-hide">
                    {hidden ? <Eye className="h-[18px] w-[18px]" /> : <EyeOff className="h-[18px] w-[18px]" />}{hidden ? t('combat_show') : t('Hide')}
                </button>
                <button type="button" onClick={() => toggle('side')} aria-expanded={part === 'side'} title={t(SIDE_LABELS[p.side])} data-testid="combat-side"><Shield className="h-[18px] w-[18px]" />{t('combat_side')}</button>
                <button type="button" onClick={() => toggle('size')} aria-expanded={part === 'size'} disabled={!isToken} className="disabled:opacity-40" data-testid="combat-size"><Scaling className="h-[18px] w-[18px]" />{t('combat_size')}</button>
                <button type="button" onClick={() => toggle('more')} aria-expanded={part === 'more'} data-testid="combat-more"><Ellipsis className="h-[18px] w-[18px]" />{t('More')}</button>
            </div>
            {part === 'side' && <SideButtons value={p.side} onChange={side => void actions.update(p.id, { side })} label={t('combat_side')} />}
            {part === 'size' && (
                <select className="cb-input w-full" value={marker.size ?? 'medium'} onChange={e => onMarker({ size: e.target.value as BodySize })} aria-label={t('combat_size')} data-testid="combat-size-select">
                    {BODY_SIZES.map(size => <option key={size} value={size}>{BODY_SIZE_LABELS[size][lang]}</option>)}
                </select>
            )}
            {part === 'more' && (
                <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2"><span className="flex-1 font-semibold">{t('Initiative')}</span><InitiativeInput p={p} actions={actions} /></div>
                    {!p.username && (
                        <div className="flex items-center gap-2"><span className="flex-1 font-semibold">{t('Maximum hit points')}</span>
                            <input className="cb-input w-14 text-center" inputMode="numeric" value={hpMax} placeholder={p.hp ? String(p.hp.max) : '–'} aria-label={t('Maximum hit points')} onChange={e => setHpMax(e.target.value)}
                                onBlur={() => { const max = numberOf(hpMax); if (max !== undefined && max >= 0) void actions.update(p.id, { hpMax: max || null }); setHpMax(''); }}
                                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} data-testid="combat-hp-max" /></div>
                    )}
                    <button type="button" className="cb-alt" disabled={actions.busy} onClick={() => void actions.update(p.id, { defeated: !p.defeated })} data-testid="combat-defeated">{p.defeated ? t('Back in the fight') : t('Defeated')}</button>
                    <button type="button" className="cb-alt" onClick={onDetails} data-testid="combat-marker-details">{t('Marker details')}</button>
                </div>
            )}
            <div className="grid grid-cols-2 gap-2 border-t-2 border-dotted border-[#a67b49] pt-2.5">
                <button type="button" className="cb-alt !px-1 !text-[13px]" disabled={actions.busy} onClick={() => void actions.remove(p.id)} title={t('The figure stays on the map.')} data-testid="combat-remove"><UserMinus className="h-4 w-4 shrink-0" />{t('Out of the fight')}</button>
                <button type="button" className="cb-alt !px-1 !text-[13px] !text-[#9c1f14]" disabled={actions.busy} onClick={onDelete} data-testid="combat-delete"><Trash2 className="h-4 w-4 shrink-0" />{t('Off the map')}</button>
            </div>
        </section>
    );
}
