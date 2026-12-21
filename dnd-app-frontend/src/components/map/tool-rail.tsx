'use client';

import { useRef, type ReactNode } from 'react';
import { BoxSelect, CloudFog, Eraser, Hand, Lightbulb, MapPin, Music, Pencil, Ruler, Users, X } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { shapeOfTool, type MapTool } from './drawing';
import './tool-rail.css';

/** Fächer neben der Leiste: Hinzufügen (Figuren/Symbole), Stift, Flächen, Radierer und (nur DM) Nebel, Sound. */
export type RailPanel = 'figures' | 'pen' | 'shapes' | 'eraser' | 'fog' | 'light' | 'sound';

/** Kegel als Kreisausschnitt (kein passendes Lucide-Symbol). */
export function ConeIcon({ className }: { className?: string }) {
    return <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" aria-hidden><path d="M4 12 19 5a10 10 0 0 1 0 14Z" /></svg>;
}

/** Werkzeuge im Fach „Licht“ (die Pinsel laufen über den Nebel-Endpunkt). */
const LIGHT_TOOLS: readonly MapTool[] = ['fogDark', 'fogBright', 'lightPlace'];

interface RailItem { key: string; label: string; hint?: string; icon: ReactNode; testId: string; tour?: string; pressed: boolean; dot?: boolean; onClick: () => void }

/**
 * Werkzeugleiste neben der Karte (Kartentisch und Kampagnenseite, mit und ohne Kampf): ein Knopf je Werkzeug, alles Weitere steht im
 * Fächer daneben (`children` = Inhalt des offenen Fächers). Noch einmal auf das aktive Werkzeug = zurück zu „Bewegen“;
 * das X schließt nur den Fächer, das Werkzeug bleibt. Auf dem Handy liegt die Leiste waagerecht über der Karte.
 */
export function ToolRail({ isDm, onTable, tool, onTool, panel, onPanel, canPlace, fogOn, darkOn = false, soundOn, title, children }: {
    isDm: boolean;
    onTable: boolean;
    tool: MapTool;
    onTool: (tool: MapTool) => void;
    panel: RailPanel | null;
    onPanel: (panel: RailPanel | null) => void;
    /** Darf der Betrachter überhaupt etwas auf die Karte setzen? */
    canPlace: boolean;
    fogOn: boolean;
    /** Es gibt dunkle Bereiche oder Lichtquellen. */
    darkOn?: boolean;
    soundOn: boolean;
    title: string;
    children: ReactNode;
}) {
    const { t } = useI18n();
    const lastShape = useRef<MapTool>('shapeCone');
    /** Knopf mit Fächer; `start` = Werkzeug beim Öffnen. */
    const withPanel = (key: RailPanel, active: boolean, start: () => MapTool) => ({
        pressed: active || panel === key,
        onClick: () => {
            if (shapeOfTool(tool)) lastShape.current = tool;
            if (panel === key) { onTool('move'); onPanel(null); return; }
            if (!active) onTool(start());
            onPanel(key);
        },
    });
    const plain = (key: MapTool) => ({
        pressed: tool === key && !(key === 'move' && panel),
        onClick: () => { onPanel(null); onTool(tool === key ? 'move' : key); },
    });
    const move = () => 'move' as const;

    const figures: RailItem = isDm
        ? { key: 'figures', label: t('Figures'), hint: t('Put monsters, players and symbols on the map'), icon: <Users />, testId: 'map-rail-figures', tour: 'map-figures', ...withPanel('figures', false, move) }
        : { key: 'figures', label: t('Symbols'), icon: <MapPin />, testId: 'map-rail-figures', tour: 'map-stamps', ...withPanel('figures', false, move) };
    const groups: RailItem[][] = [
        [
            { key: 'move', label: t('rail_move'), hint: t('Move map'), icon: <Hand />, testId: 'map-tool-move', ...plain('move') },
            ...(canPlace ? [figures] : []),
        ],
        [
            { key: 'select', label: t('rail_select'), hint: t('Select several: click markers or drag a frame (also Shift + click / Shift + drag)'), icon: <BoxSelect />, testId: 'map-tool-select', ...plain('select') },
            { key: 'pen', label: t('Draw'), icon: <Pencil />, testId: 'map-tool-pen', tour: 'map-draw', ...withPanel('pen', tool === 'pen', () => 'pen') },
            { key: 'shapes', label: t('Areas'), icon: <ConeIcon />, testId: 'map-rail-shapes', tour: 'map-shapes', ...withPanel('shapes', !!shapeOfTool(tool), () => lastShape.current) },
            { key: 'eraser', label: t('Eraser'), icon: <Eraser />, testId: 'map-tool-eraser', ...withPanel('eraser', tool === 'eraser', () => 'eraser') },
            { key: 'measure', label: t('rail_measure'), hint: t('Measuring tape'), icon: <Ruler />, testId: 'map-tool-measure', ...plain('measure') },
        ],
        ...(isDm ? [[
            { key: 'fog', label: t('Fog'), hint: t('Fog of war'), icon: <CloudFog />, testId: 'map-rail-fog', tour: 'map-fog', dot: fogOn, ...withPanel('fog', tool.startsWith('fog') && !LIGHT_TOOLS.includes(tool), move) },
            { key: 'light', label: t('Light'), hint: t('Dark areas and light sources'), icon: <Lightbulb />, testId: 'map-rail-light', tour: 'map-light', dot: darkOn, ...withPanel('light', LIGHT_TOOLS.includes(tool), move) },
            { key: 'sound', label: t('Sound'), hint: t('Soundboard'), icon: <Music />, testId: 'soundboard-toggle', tour: 'map-sound', dot: soundOn, ...withPanel('sound', false, move) },
        ]] : []),
    ];

    return (
        <div className={cn('tr', onTable && 'is-table')}>
            <div className="tr-bar" role="toolbar" aria-label={t('Tools')} data-testid="map-tool-rail">
                {groups.flatMap((group, i) => [
                    ...(i > 0 ? [<span key={`sep-${i}`} className="tr-sep" aria-hidden />] : []),
                    ...group.map(item => (
                        <button key={item.key} type="button" aria-pressed={item.pressed} title={item.hint} onClick={item.onClick} data-testid={item.testId} data-tour={item.tour}>
                            {item.icon}{item.label}{item.dot && <span className="tr-dot" aria-hidden />}
                        </button>
                    )),
                ])}
            </div>
            {panel && (
                <section className="tr-panel" aria-label={title} data-rail-panel={panel} data-testid="map-rail-panel">
                    <header>
                        <h3 className="font-headline">{title}</h3>
                        <button type="button" onClick={() => onPanel(null)} aria-label={t('Close')} title={t('Close')} data-testid="map-rail-close"><X className="h-4 w-4" /></button>
                    </header>
                    {children}
                </section>
            )}
        </div>
    );
}
