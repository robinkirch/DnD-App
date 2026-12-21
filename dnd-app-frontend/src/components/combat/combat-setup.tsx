'use client';

import { useEffect, useState } from 'react';
import { Check, Dices, EyeOff, Swords, UserPlus, X } from 'lucide-react';
import { COMBAT_SIDES, MAX_COMBAT_PARTICIPANTS, PLAYER_MARKER, type CombatSide } from '@tavern/shared';
import type { Combat, CombatParticipant, MapMarker } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { useCreatures, useMonsters } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { MarkerIcon, STAMP_LABELS } from '@/components/map/stamps';
import type { CombatActions } from './use-combat-actions';
import { CombatPortrait, SIDE_LABELS } from './combat-ui';

export const defaultSide = (marker: Pick<MapMarker, 'type'>): CombatSide => (marker.type === PLAYER_MARKER ? 'party' : 'foe');
/** Ganze Zahl aus einem Eingabefeld, leer oder Unsinn = undefined. */
export const numberOf = (text: string): number | undefined => {
    const value = Number(text.trim().replace(',', '.').replace('−', '-'));
    return text.trim() !== '' && Number.isFinite(value) ? Math.round(value) : undefined;
};

export function SideButtons({ value, onChange, label }: { value: CombatSide; onChange: (side: CombatSide) => void; label: string }) {
    const { t } = useI18n();
    return (
        <span role="group" aria-label={label} className="cb-sides">
            {COMBAT_SIDES.map(side => (
                <button key={side} type="button" data-side={side} aria-pressed={side === value} onClick={() => onChange(side)} data-testid={`combat-side-${side}`}>{t(SIDE_LABELS[side])}</button>
            ))}
        </span>
    );
}

/**
 * Kampf vorbereiten (DM): Was auf der Karte ausgewählt ist, steht hier und bekommt eine Seite. Mit `combat` werden nur Teilnehmer
 * nachgetragen. Initiative-Bonus und Trefferpunkte gibt es nur für Figuren ohne Bogen (Platzhalter = Wert der Figur, der Monstersammlung oder des Bestiariums).
 */
export function CombatSetupPanel({ campaignId, mapId, mapHidden, markers, combat, actions, onRemove, onSelectAll, onClose }: {
    campaignId: string;
    mapId: string;
    mapHidden: boolean;
    /** Ausgewählte Markierungen (ohne die, die schon kämpfen). */
    markers: MapMarker[];
    combat: Combat | null;
    actions: CombatActions;
    onRemove: (markerId: string) => void;
    onSelectAll: () => void;
    onClose: () => void;
}) {
    const { t } = useI18n();
    const monsters = useMonsters(campaignId).data ?? [];
    const [sides, setSides] = useState<Record<string, CombatSide>>({});
    const [bonus, setBonus] = useState<Record<string, string>>({});
    const [hp, setHp] = useState<Record<string, string>>({});
    const [playersRoll, setPlayersRoll] = useState(true);
    const [rollFoes, setRollFoes] = useState(true);
    const [groupFoes, setGroupFoes] = useState(false);
    const creatures = useCreatures(campaignId).data ?? [];
    const creatureOf = (m: MapMarker) => (m.ref?.type === 'creature' ? creatures.find(c => c.id === m.ref!.id) : undefined);
    const [rollHitPoints, setRollHitPoints] = useState(false);
    const canRollHp = markers.some(m => m.hitPoints === null && creatureOf(m)?.hitDice);

    const submit = async () => {
        const participants = markers.map(m => ({
            markerId: m.id, side: sides[m.id] ?? defaultSide(m),
            ...(m.type === PLAYER_MARKER ? {} : { bonus: numberOf(bonus[m.id] ?? ''), hpMax: numberOf(hp[m.id] ?? '') }),
        }));
        const rollHp = rollHitPoints && canRollHp;
        if (combat ? await actions.add(participants, rollHp) : await actions.start({ mapId, participants, playersRoll, rollFoes, groupFoes, rollHitPoints: rollHp })) onClose();
    };
    return (
        <section aria-label={combat ? t('Add participants') : t('Prepare combat')} className="cb-paper" data-testid="combat-setup" data-count={markers.length}>
            <div className="flex items-center gap-2">
                <h3 className="flex-1 font-headline font-bold">{combat ? t('Add participants') : t('Prepare combat')}</h3>
                <button type="button" className="cb-ball" style={{ width: 34, height: 34 }} onClick={onClose} aria-label={t('Close')}><X className="h-4 w-4" /></button>
            </div>
            <p className="cb-soft">{t('Click figures on the map or drag a frame around them. Then give each one a side.')}</p>
            {mapHidden && <p className="flex items-start gap-2 font-semibold text-[#8a2433]"><EyeOff className="mt-0.5 h-4 w-4 shrink-0" />{t('This map is hidden or locked. Players will not see the combat until you open it for them.')}</p>}

            <div className="cb-list">
                {markers.map(m => {
                    const creature = creatureOf(m);
                    const name = m.ref?.type === 'user' || !m.label ? m.ref?.name || m.label || t(STAMP_LABELS[m.type]) : m.label;
                    const base = m.hitPoints ?? creature?.hitPoints ?? creature?.hitDice ?? monsters.find(x => m.ref?.type === 'monster' && x.id === m.ref.id)?.hitPoints;
                    return (
                        <div key={m.id} className="cb-item" data-testid="combat-setup-item" data-name={name}>
                            <MarkerIcon marker={m} size={36} />
                            <span className="cb-who"><b title={name}>{name}</b>
                                {creature && creature.name !== name && <span className="cb-soft">{creature.name}</span>}
                                {m.visibility === 'dm' && <span className="cb-soft flex items-center gap-1"><EyeOff className="h-3 w-3" />{t('Hidden from players')}</span>}</span>
                            <button type="button" className="p-1 opacity-70 hover:opacity-100" onClick={() => onRemove(m.id)} aria-label={t('Remove {{name}}', { name })} title={t('Remove {{name}}', { name })}><X className="h-4 w-4" /></button>
                            <div className="flex w-full flex-wrap items-center gap-1.5">
                                <SideButtons value={sides[m.id] ?? defaultSide(m)} onChange={side => setSides(prev => ({ ...prev, [m.id]: side }))} label={t('Side of {{name}}', { name })} />
                                {m.type !== PLAYER_MARKER && (
                                    <span className="ml-auto flex gap-1">
                                        <input className="cb-input w-12 px-1 text-center" inputMode="numeric" placeholder={creature?.initiativeBonus != null ? `${creature.initiativeBonus < 0 ? '−' : '+'}${Math.abs(creature.initiativeBonus)}` : t('combat_bonus_short')} title={t('Initiative bonus')} aria-label={`${t('Initiative bonus')}: ${name}`}
                                            value={bonus[m.id] ?? ''} onChange={e => setBonus(prev => ({ ...prev, [m.id]: e.target.value }))} data-testid="combat-setup-bonus" />
                                        <input className="cb-input w-12 px-1 text-center" inputMode="numeric" placeholder={base ? String(base) : t('combat_hp_short')} title={t('Hit points')} aria-label={`${t('Hit points')}: ${name}`}
                                            value={hp[m.id] ?? ''} onChange={e => setHp(prev => ({ ...prev, [m.id]: e.target.value }))} data-testid="combat-setup-hp" />
                                    </span>
                                )}
                            </div>
                        </div>
                    );
                })}
                {markers.length === 0 && <p className="cb-soft py-2">{t('Nobody selected yet.')}</p>}
            </div>
            <button type="button" className="cb-alt" onClick={onSelectAll} data-testid="combat-setup-all"><UserPlus className="h-4 w-4" />{t('Select all figures')}</button>

            {canRollHp && <Option checked={rollHitPoints} onChange={setRollHitPoints} id="combat-roll-hp">{t('Roll the hit points of the monsters')}</Option>}
            {!combat && (
                <fieldset className="flex flex-col gap-2">
                    <legend className="mb-1 font-bold">{t('Initiative')}</legend>
                    <Option checked={playersRoll} onChange={setPlayersRoll} id="combat-players-roll">{t('Players roll themselves')}</Option>
                    <Option checked={rollFoes} onChange={setRollFoes} id="combat-roll-foes">{t('The server rolls for the others right away (hidden)')}</Option>
                    {rollFoes && <Option checked={groupFoes} onChange={setGroupFoes} id="combat-group-foes">{t('Roll once for foes of the same name')}</Option>}
                </fieldset>
            )}
            <button type="button" className="cb-cta" disabled={markers.length === 0 || markers.length > MAX_COMBAT_PARTICIPANTS || actions.busy} onClick={() => void submit()} data-testid="combat-setup-submit">
                {combat ? <><UserPlus className="h-5 w-5" />{t('Add to combat')}</> : <><Dices className="h-5 w-5" />{t('Roll for initiative')}</>}
            </button>
            <button type="button" className="cb-alt" onClick={onClose}>{t('Cancel')}</button>
        </section>
    );
}

const Option = ({ checked, onChange, id, children }: { checked: boolean; onChange: (checked: boolean) => void; id: string; children: React.ReactNode }) => (
    <label className="flex items-start gap-2">
        <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} data-testid={id} className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[#8a2433]" /><span>{children}</span>
    </label>
);

/** Initiative-Phase für den DM: wer hat gewürfelt, Werte von Hand ändern, für andere würfeln, Kampf beginnen. */
export function InitiativePanel({ combat, actions, onAdd, onEnd, onSelect }: {
    combat: Combat;
    actions: CombatActions;
    onAdd: () => void;
    onEnd: () => void;
    onSelect: (participant: CombatParticipant) => void;
}) {
    const { t } = useI18n();
    const ready = combat.participants.filter(p => p.ready).length;
    const total = combat.participants.length;
    return (
        <section aria-label={t('Initiative')} className="cb-paper" data-testid="combat-initiative" data-ready={ready}>
            <div className="flex items-baseline gap-2">
                <h3 className="flex-1 font-headline font-bold">{t('Initiative')}</h3>
                <span className="cb-soft">{t('{{ready}} of {{total}} rolled', { ready, total })}</span>
            </div>
            <span aria-hidden="true" className="block h-2 overflow-hidden rounded bg-[#dcc497]"><span className="block h-full bg-[#8a2433] transition-all" style={{ width: `${(ready / Math.max(1, total)) * 100}%` }} /></span>
            <div className="cb-list">
                {combat.participants.map(p => (
                    <div key={p.id} className={cn('cb-item', !p.ready && 'is-waiting')} data-testid="combat-initiative-row" data-name={p.name} data-ready={p.ready}>
                        <CombatPortrait of={p} width={38} />
                        <button type="button" className="cb-who text-left" onClick={() => onSelect(p)}>
                            <b title={p.name}>{p.name}</b>
                            <span className="cb-soft">{p.ready ? `${t(SIDE_LABELS[p.side])}${p.bonus !== null ? ` · ${p.bonus < 0 ? '−' : '+'}${Math.abs(p.bonus)}` : ''}` : t('waiting for the roll …')}</span>
                        </button>
                        <InitiativeInput p={p} actions={actions} />
                        <button type="button" className="cb-ball" style={{ width: 36, height: 36, borderRadius: 8 }} disabled={actions.busy} onClick={() => void actions.roll(p.id)}
                            aria-label={t('Roll for {{name}}', { name: p.name })} title={t('Roll for {{name}}', { name: p.name })} data-testid="combat-roll-for"><Dices className="h-5 w-5" /></button>
                    </div>
                ))}
            </div>
            <p className="cb-soft">{t('On a tie the higher bonus goes first. You can change every value by hand, also during the fight.')}</p>
            <button type="button" className="cb-cta" disabled={actions.busy} onClick={() => void actions.begin()} data-testid="combat-begin">
                <Swords className="h-5 w-5" />{ready < total ? t('Roll the missing ones and begin') : t('Begin combat – round 1')}
            </button>
            <div className="grid grid-cols-2 gap-2">
                <button type="button" className="cb-alt" onClick={onAdd} data-testid="combat-add"><UserPlus className="h-4 w-4" />{t('Add')}</button>
                <button type="button" className="cb-alt" onClick={onEnd} data-testid="combat-end">{t('Cancel combat')}</button>
            </div>
        </section>
    );
}

/** Initiative von Hand: übernommen beim Verlassen des Felds oder mit Enter. */
export function InitiativeInput({ p, actions }: { p: CombatParticipant; actions: CombatActions }) {
    const { t } = useI18n();
    const [draft, setDraft] = useState(p.initiative === null ? '' : String(p.initiative));
    useEffect(() => { setDraft(p.initiative === null ? '' : String(p.initiative)); }, [p.initiative]);
    const save = () => {
        const value = numberOf(draft);
        if (value === undefined) setDraft(p.initiative === null ? '' : String(p.initiative));
        else if (value !== p.initiative) void actions.update(p.id, { initiative: value });
    };
    return (
        <span className="relative">
            <input className="cb-input w-14 text-center font-headline text-lg font-bold" inputMode="numeric" value={draft} placeholder="–" aria-label={t('Initiative of {{name}}', { name: p.name })}
                onChange={e => setDraft(e.target.value)} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} data-testid="combat-initiative-input" />
            {p.ready && <Check className="absolute -right-1 -top-1 h-3.5 w-3.5 rounded-full bg-[#4f6b34] p-0.5 text-white" strokeWidth={4} />}
        </span>
    );
}
