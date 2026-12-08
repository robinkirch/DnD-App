'use client';

import { useSyncExternalStore } from 'react';
import { useI18n, type TranslationKey } from '@/context/i18n-context';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

/** Wo die 3D-Würfel rollen: eigenes Fenster (verschiebbar, Größe ziehbar) oder über den ganzen Bildschirm. */
export type DiceView = 'window' | 'screen';
/** `table` = Karte im eigenen Tab (Kartentisch), `campaign` = alle anderen Kampagnenseiten. */
export type DicePlace = 'table' | 'campaign';

const STORAGE_PREFIX = 'tavern-dice-view:';
const CHANGED = 'tavern-dice-view';
// Gilt auch, wenn der Speicher gesperrt ist (dann bis zum Neuladen)
const chosen: Partial<Record<DicePlace, DiceView>> = {};

function read(place: DicePlace): DiceView {
    try { return localStorage.getItem(STORAGE_PREFIX + place) === 'screen' ? 'screen' : 'window'; } catch { return chosen[place] ?? 'window'; }
}

function setDiceView(place: DicePlace, view: DiceView) {
    chosen[place] = view;
    try { localStorage.setItem(STORAGE_PREFIX + place, view); } catch { /* gilt bis zum Neuladen */ }
    window.dispatchEvent(new Event(CHANGED));
}

// `storage`: in einem anderen Tab umgestellt (Kartentisch und Kampagne sind oft gleichzeitig offen)
const subscribe = (onChange: () => void) => {
    window.addEventListener(CHANGED, onChange);
    window.addEventListener('storage', onChange);
    return () => { window.removeEventListener(CHANGED, onChange); window.removeEventListener('storage', onChange); };
};

/** Eigene Einstellung in diesem Browser. */
export const useDiceView = (place: DicePlace): DiceView => useSyncExternalStore(subscribe, () => read(place), () => 'window');

const PLACES: readonly (readonly [DicePlace, TranslationKey])[] = [['campaign', 'In the campaign'], ['table', 'At the map table']];

/** Auswahl je Ort; steht im Profil (beide) und am Würfel-Knopf (nur der aktuelle Ort). */
export function DiceViewSettings({ only }: { only?: DicePlace }) {
    return <div className="space-y-2">{PLACES.filter(([place]) => !only || place === only).map(([place, label]) => <PlaceRow key={place} place={place} label={label} />)}</div>;
}

function PlaceRow({ place, label }: { place: DicePlace; label: TranslationKey }) {
    const { t } = useI18n();
    return (
        <div className="flex items-center justify-between gap-3 text-sm">
            <span>{t(label)}</span>
            <Select value={useDiceView(place)} onValueChange={value => setDiceView(place, value as DiceView)}>
                <SelectTrigger className="h-9 w-40" aria-label={`${t('Where the dice roll')}: ${t(label)}`} data-testid={`dice-view-${place}`}><SelectValue /></SelectTrigger>
                <SelectContent className="z-[80]">
                    <SelectItem value="window">{t('Dice window')}</SelectItem>
                    <SelectItem value="screen">{t('Whole screen')}</SelectItem>
                </SelectContent>
            </Select>
        </div>
    );
}
