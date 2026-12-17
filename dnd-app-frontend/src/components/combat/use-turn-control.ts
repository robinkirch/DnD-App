'use client';

import { useMemo } from 'react';
import type { TurnUse } from '@tavern/shared';
import { useCombat } from '@/lib/queries';
import { useCombatActions } from './use-combat-actions';

/** Was der Charakter im laufenden Kampf schon verbraucht hat, und was sich gerade nutzen lässt. */
export interface TurnControl {
    busy: boolean;
    /** Wechselt mit jedem Zug. */
    key: string;
    /** Er ist gerade dran. */
    isTurn: boolean;
    useOf: (action: string) => TurnUse | undefined;
    /** Geht diese Aktion gerade (eigener Zug, oder sie geht auch im Zug anderer)? */
    open: (action: string) => boolean;
    /** Aktion einmal nutzen. */
    spend: (action: string) => void;
    /** Zusätzliche Aktion für diesen Zug. */
    extra: (action: string) => void;
}

/** Zug eines Charakters im laufenden Kampf; null = kein Kampf, nicht dabei oder nicht der eigene Charakter (DM: alle). */
export function useTurnControl(campaignId: string, username: string | undefined, isDm: boolean): TurnControl | null {
    const combat = useCombat(campaignId, !!username).data?.combat ?? null;
    const { busy, spend } = useCombatActions(campaignId);
    return useMemo(() => {
        if (!combat || combat.phase !== 'running' || !username) return null;
        const own = combat.participants.filter(p => p.username === username && (p.mine || isDm) && !p.defeated && p.budget);
        const p = own.find(x => x.id === combat.currentId) ?? own[0];
        if (!p) return null;
        const isTurn = p.id === combat.currentId;
        return {
            busy, isTurn, key: `${combat.id}:${combat.round}:${isTurn}`,
            useOf: action => p.budget?.uses.find(u => u.key === action),
            open: action => isTurn || !!combat.actions.find(a => a.key === action)?.anytime,
            spend: action => void spend(p.id, { action, used: true }),
            extra: action => void spend(p.id, { action, extra: 1 }),
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [combat, username, isDm, busy, campaignId]);
}
