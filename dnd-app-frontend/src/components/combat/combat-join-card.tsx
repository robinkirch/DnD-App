'use client';

import { useState } from 'react';
import { Swords } from 'lucide-react';
import type { CombatSide } from '@tavern/shared';
import type { MapMarker } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import type { CombatActions } from './use-combat-actions';
import { SideButtons, defaultSide } from './combat-setup';

/** Frisch gesetzte Figur im Kampf (DM): gleich mitkämpfen lassen (für Figuren ohne Spieler würfelt der Server die Initiative) oder nur hinstellen. */
export function CombatJoinCard({ marker, actions, onDone }: { marker: MapMarker; actions: CombatActions; onDone: () => void }) {
    const { t } = useI18n();
    const [side, setSide] = useState<CombatSide>(defaultSide(marker));
    const name = marker.label || marker.ref?.name || '';
    const join = async () => { if (await actions.add([{ markerId: marker.id, side }], false)) onDone(); };
    return (
        <section aria-label={t('Add {{name}} to the fight?', { name })} className="cb-paper" style={{ padding: 12, gap: 10 }} data-testid="combat-join" data-name={name}>
            <h3 className="font-headline font-bold" style={{ fontSize: 19 }}>{t('Add {{name}} to the fight?', { name })}</h3>
            <SideButtons value={side} onChange={setSide} label={t('combat_side')} />
            <button type="button" className="cb-cta" disabled={actions.busy} onClick={() => void join()} data-testid="combat-join-yes"><Swords className="h-5 w-5" />{t('Join the fight')}</button>
            <button type="button" className="cb-alt" onClick={onDone} data-testid="combat-join-no">{t('Just put it there')}</button>
        </section>
    );
}
