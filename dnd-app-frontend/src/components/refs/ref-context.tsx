'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { Campaign, Grimoire, ResolvedRef } from '@tavern/shared';
import { RefDetailDialog } from './ref-detail-dialog';

/**
 * Verweise in Protokoll und Session-Notizen: Kontext der Kampagnenseite.
 * Liefert die Kampagne/das Grimoire (für Detail-Fenster und Auswahldialog) und `openRef()`, das das
 * Detail-Fenster eines Verweises öffnet – unabhängig davon, in welchem Reiter man gerade ist.
 */
interface RefContextValue {
    campaign: Campaign;
    grimoire: Grimoire | null;
    openRef: (ref: ResolvedRef) => void;
}

const RefContext = createContext<RefContextValue | null>(null);

export function RefProvider({ campaign, grimoire, children }: { campaign: Campaign; grimoire: Grimoire | null; children: ReactNode }) {
    const [selected, setSelected] = useState<ResolvedRef | null>(null);
    const openRef = useCallback((ref: ResolvedRef) => setSelected(ref), []);
    const value = useMemo(() => ({ campaign, grimoire, openRef }), [campaign, grimoire, openRef]);
    return (
        <RefContext.Provider value={value}>
            {children}
            <RefDetailDialog refData={selected} campaign={campaign} grimoire={grimoire} onClose={() => setSelected(null)} />
        </RefContext.Provider>
    );
}

/** `openRef` oder null (außerhalb der Kampagnenseite: Chips sind dann nicht klickbar). */
export const useRefOpener = () => useContext(RefContext)?.openRef ?? null;

export const useRefContext = () => useContext(RefContext);
