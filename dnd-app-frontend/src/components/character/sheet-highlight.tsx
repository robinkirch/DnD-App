'use client';

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { affectedTargets, type ComputedSheet, type GameTemplate } from '@tavern/shared';

/**
 * Hervorheben im Bogen: Fährt man über ein ausgerüstetes Item, leuchten alle Werte, auf die es wirkt – direkt
 * (Modifikator, Nachteil …) oder über Formeln (Kettenhemd → RK-Basis → RK). Quelle = Name des Items, wie in der
 * Herleitung (`DerivationPart.source`).
 */
interface HighlightState {
    template: GameTemplate;
    sheet: ComputedSheet;
    affected: Set<string>;
    setSource: (source: string | null) => void;
}

const HighlightContext = createContext<HighlightState | null>(null);

export function SheetHighlightProvider({ template, sheet, children }: { template: GameTemplate; sheet: ComputedSheet; children: ReactNode }) {
    const [source, setSource] = useState<string | null>(null);
    const affected = useMemo(() => (source ? affectedTargets(sheet, source) : new Set<string>()), [sheet, source]);
    const value = useMemo(() => ({ template, sheet, affected, setSource }), [template, sheet, affected]);
    return <HighlightContext.Provider value={value}>{children}</HighlightContext.Provider>;
}

/** Vorlage und Bogen dieses Bereichs (für die Herleitung über mehrere Stufen); `null` außerhalb des Bogens. */
export function useSheetContext(): { template: GameTemplate; sheet: ComputedSheet } | null {
    const state = useContext(HighlightContext);
    return state ? { template: state.template, sheet: state.sheet } : null;
}

/** Wirkt die gerade gezeigte Quelle auf dieses Ziel? */
export function useAffected(target: string | undefined): boolean {
    const state = useContext(HighlightContext);
    return !!target && !!state?.affected.has(target);
}

/** Props für ein Element, das beim Hovern seine Wirkung zeigt (außerhalb des Bogens ohne Wirkung). */
export function useHighlightSource(source: string | null | undefined) {
    const state = useContext(HighlightContext);
    if (!state || !source) return {};
    return {
        onMouseEnter: () => state.setSource(source),
        onMouseLeave: () => state.setSource(null),
        onFocus: () => state.setSource(source),
        onBlur: () => state.setSource(null),
    };
}
