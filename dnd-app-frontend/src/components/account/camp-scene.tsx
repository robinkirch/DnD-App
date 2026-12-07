'use client';

import { useEffect, useRef, useState, type ComponentType, type CSSProperties } from 'react';
import { Backpack, Dices, Hammer, Map as MapIcon, Shield, type LucideIcon } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { BagPreview, CraftPreview, DicePreview, GearPreview, MapPreview } from './camp-previews';
import { CAMP_SCENE_MARKUP } from './camp-scene-markup';

const SCENE = { width: 1440, height: 900 };
/** Größe der Infokarte ab 900 px (siehe camp-scene.css). */
const CARD = { width: 264, height: 236, gap: 30, margin: 12 };

interface Spot {
    id: string;
    icon: LucideIcon;
    /** Fläche der Figur und Mittelpunkt des Symbols in SVG-Einheiten. */
    area: [left: number, top: number, right: number, bottom: number];
    marker: [x: number, y: number];
    Preview: ComponentType;
}

const SPOTS: Spot[] = [
    { id: 'craft', icon: Hammer, area: [245, 435, 520, 650], marker: [385, 490], Preview: CraftPreview },
    { id: 'gear', icon: Shield, area: [525, 375, 725, 625], marker: [748, 425], Preview: GearPreview },
    { id: 'bag', icon: Backpack, area: [60, 650, 400, 865], marker: [305, 655], Preview: BagPreview },
    { id: 'draw', icon: MapIcon, area: [645, 625, 940, 865], marker: [872, 574], Preview: MapPreview },
    { id: 'dice', icon: Dices, area: [405, 825, 640, 895], marker: [601, 818], Preview: DicePreview },
];

/** Abenteurerlager im Morgenrot. Symbole an den Figuren öffnen beim Zeigen, Antippen oder per Tastatur eine Infokarte zum passenden Bereich der App. */
export default function CampScene() {
    const { t } = useI18n();
    const root = useRef<HTMLDivElement>(null);
    const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const [active, setActive] = useState<{ id: string; x: number; y: number } | null>(null);

    const texts: Record<string, { title: string; text: string }> = {
        craft: { title: t('Workbench'), text: t('Make potions, weapons and more from your ingredients. The workbench shows what you can craft right now.') },
        draw: { title: t('Maps'), text: t('Explore maps together, place markers and draw your route.') },
        bag: { title: t('Inventory'), text: t('Keep track of loot, supplies and gold, and share them with the group.') },
        gear: { title: t('Equipment'), text: t('Put on armor and weapons. Their values count on your character sheet right away.') },
        dice: { title: t('Dice'), text: t('Roll 3D dice across the screen. Everyone in the campaign sees the same roll.') },
    };

    const open = (id: string, button: HTMLElement) => {
        clearTimeout(closeTimer.current);
        const box = root.current?.getBoundingClientRect();
        const marker = button.querySelector('.camp-marker')?.getBoundingClientRect();
        if (!box || !marker) return;
        // Über das Symbol, damit die Figur sichtbar bleibt; ohne Platz nach oben daneben. Ab zwei Dritteln der Breite liegt die Login-Karte.
        const centerX = marker.left + marker.width / 2 - box.left;
        const limit = window.innerWidth >= 1180 ? box.width * 2 / 3 : box.width;
        const centerY = marker.top + marker.height / 2 - box.top;
        const above = centerY - CARD.gap - CARD.height;
        const right = centerX + CARD.gap;
        const x = above >= CARD.margin ? centerX - CARD.width / 2 : right + CARD.width <= limit ? right : centerX - CARD.gap - CARD.width;
        setActive({
            id,
            x: Math.max(CARD.margin, Math.min(x, limit - CARD.width - CARD.margin)),
            y: Math.max(CARD.margin, above),
        });
    };
    const closeSoon = () => {
        clearTimeout(closeTimer.current);
        closeTimer.current = setTimeout(() => setActive(null), 150);
    };

    useEffect(() => () => clearTimeout(closeTimer.current), []);
    useEffect(() => {
        if (!active) return;
        const onPointerDown = (e: PointerEvent) => { if (!(e.target as Element).closest?.('.camp-hotspot')) setActive(null); };
        const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setActive(null); };
        document.addEventListener('pointerdown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [active]);

    const current = SPOTS.find(spot => spot.id === active?.id);
    return (
        <div ref={root} className="camp-view" data-testid="camp-scene">
            <div className="camp-stage">
                {/* Nur eigenes, festes Markup – keine Nutzereingaben */}
                <div role="img" aria-label={t('An adventuring party in camp at dawn')} dangerouslySetInnerHTML={{ __html: CAMP_SCENE_MARKUP }} />
                {SPOTS.map(({ id, icon: Icon, area: [left, top, right, bottom], marker: [x, y] }) => (
                    <button
                        key={id}
                        type="button"
                        className="camp-hotspot"
                        style={{ left: `${left / SCENE.width * 100}%`, top: `${top / SCENE.height * 100}%`, width: `${(right - left) / SCENE.width * 100}%`, height: `${(bottom - top) / SCENE.height * 100}%` }}
                        aria-label={texts[id].title}
                        aria-expanded={active?.id === id}
                        aria-describedby={active?.id === id ? 'camp-card' : undefined}
                        data-testid={`camp-hotspot-${id}`}
                        onPointerEnter={e => { if (e.pointerType === 'mouse') open(id, e.currentTarget); }}
                        onPointerLeave={e => { if (e.pointerType === 'mouse') closeSoon(); }}
                        onFocus={e => open(id, e.currentTarget)}
                        onBlur={closeSoon}
                        onClick={e => open(id, e.currentTarget)}
                    >
                        <span className="camp-marker" style={{ left: `${(x - left) / (right - left) * 100}%`, top: `${(y - top) / (bottom - top) * 100}%` }}>
                            <Icon aria-hidden="true" />
                        </span>
                    </button>
                ))}
            </div>
            {active && current && (
                <div
                    key={active.id}
                    id="camp-card"
                    role="tooltip"
                    className="camp-card"
                    data-testid="camp-card"
                    data-low={current.marker[1] > 600}
                    style={{ '--x': `${active.x}px`, '--y': `${active.y}px` } as CSSProperties}
                >
                    <div className="camp-preview" aria-hidden="true"><current.Preview /></div>
                    <div>
                        <p className="font-headline text-lg font-bold leading-tight text-primary">{texts[active.id].title}</p>
                        <p className="mt-1 text-sm leading-snug">{texts[active.id].text}</p>
                    </div>
                </div>
            )}
        </div>
    );
}
