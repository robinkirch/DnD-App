'use client';

import { GRIMOIRE_COLOR_KEYS, GRIMOIRE_COLORS, GRIMOIRE_SYMBOLS, type GrimoireColor, type GrimoireSymbol } from '@tavern/shared';
import { useI18n, type TranslationKey } from '@/context/i18n-context';

const PATHS: Record<GrimoireSymbol, string> = {
    sword: 'M19 4l-10 10M19 4h-4L7 12l4 4 8-8ZM5 13l6 6M8 16l-4 4',
    potion: 'M9 3h6M10 3v6L5 19a1.5 1.5 0 0 0 1.5 2h11a1.5 1.5 0 0 0 1.5-2L14 9V3M7.5 15h9',
    leaf: 'M5 19C5 9 11 4 20 4c0 9-5 15-15 15ZM5 19l8-8',
    anchor: 'M12 8v13M12 3a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M4 13c0 5 4 8 8 8s8-3 8-8M8 11h8',
    shield: 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6Z',
    star: 'M12 3l2.7 6 6.3.6-4.8 4.2 1.5 6.4L12 16.8 6.3 20.2l1.5-6.4L3 9.6 9.3 9Z',
    moon: 'M19 14.5A8 8 0 1 1 10 4a6.5 6.5 0 0 0 9 10.5Z',
    flame: 'M12 21c-4 0-6.5-2.6-6.5-6 0-4 4-6 4.5-12 4 2.5 8.5 7 8.5 12 0 3.4-2.5 6-6.5 6ZM12 21c-2-1-2.5-4 0-7 2.5 3 2 6 0 7',
    crown: 'M4 18h16M4 15L3 7l5 4 4-7 4 7 5-4-1 8Z',
    mountain: 'M2 19L9 6l4 7 3-4 6 10ZM7 10l2 1.5L11 10',
};
const COLOR_NAMES: Record<GrimoireColor, TranslationKey> = { wine: 'Wine red', rust: 'Rust red', ochre: 'Ochre', moss: 'Moss green', teal: 'Teal', blue: 'Blue', violet: 'Violet', plum: 'Plum', slate: 'Slate', leather: 'Leather brown' };
const SYMBOL_NAMES: Record<GrimoireSymbol, TranslationKey> = { sword: 'Sword', potion: 'Potion', leaf: 'Leaf', anchor: 'Anchor', shield: 'Shield', star: 'Star', moon: 'Moon', flame: 'Flame', crown: 'Crown', mountain: 'Mountain' };

/** Symbol als Linienzeichnung; mit `x`/`y` auch innerhalb eines anderen SVG nutzbar. */
export function GrimoireSymbolIcon({ symbol, size = 24, ...position }: { symbol: GrimoireSymbol; size?: number; x?: number; y?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...position}>
            <path d={PATHS[symbol]} />
        </svg>
    );
}

export interface GrimoireLook { color: GrimoireColor; symbol: GrimoireSymbol }

/** Goldrahmen mit Symbol und Titel auf dem Einband. */
export const CoverFace = ({ symbol, name }: { symbol: GrimoireSymbol; name: string }) => (
    <span className="tv-gild"><GrimoireSymbolIcon symbol={symbol} /><strong>{name}</strong></span>
);

/** Großes Buch als Vorschau in den Dialogen. */
export function CoverPreview({ look, name }: { look: GrimoireLook; name: string }) {
    const { t } = useI18n();
    return (
        <div className="flex flex-col items-center gap-4 pt-1.5">
            <span className="tv-book tv-cover" style={{ background: GRIMOIRE_COLORS[look.color] }} data-testid="cover-preview" data-color={look.color} data-symbol={look.symbol}>
                <CoverFace symbol={look.symbol} name={name.trim() || t('Untitled')} />
            </span>
            <span className="text-sm text-muted-foreground">{t('This is how it looks on the shelf')}</span>
        </div>
    );
}

/** Auswahl von Einbandfarbe und Symbol. `id` trennt mehrere Auswahlen auf einer Seite. */
export function LookPicker({ id, look, onChange }: { id: string; look: GrimoireLook; onChange: (look: GrimoireLook) => void }) {
    const { t } = useI18n();
    return (
        <>
            <fieldset>
                <legend className="mb-1.5 text-sm font-medium">{t('Color')}</legend>
                <div className="tv-swatches">
                    {GRIMOIRE_COLOR_KEYS.map(color => (
                        <label key={color} title={t(COLOR_NAMES[color])} style={{ background: GRIMOIRE_COLORS[color] }}>
                            <input type="radio" name={`${id}-color`} aria-label={t(COLOR_NAMES[color])} checked={look.color === color} onChange={() => onChange({ ...look, color })} />
                        </label>
                    ))}
                </div>
            </fieldset>
            <fieldset>
                <legend className="mb-1.5 text-sm font-medium">{t('Symbol')}</legend>
                <div className="tv-swatches">
                    {GRIMOIRE_SYMBOLS.map(symbol => (
                        <label key={symbol} title={t(SYMBOL_NAMES[symbol])}>
                            <GrimoireSymbolIcon symbol={symbol} size={26} />
                            <input type="radio" name={`${id}-symbol`} aria-label={t(SYMBOL_NAMES[symbol])} checked={look.symbol === symbol} onChange={() => onChange({ ...look, symbol })} />
                        </label>
                    ))}
                </div>
            </fieldset>
        </>
    );
}
