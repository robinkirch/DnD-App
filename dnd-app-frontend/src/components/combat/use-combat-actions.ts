'use client';

import { useCallback, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Combat, CombatParticipantInput, CombatParticipantUpdate, CombatSpendInput, CombatStartInput, CombatState } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import {
    addCombatParticipants, beginCombat, moveCombatTurn, removeCombatParticipant, rollCombatInitiative, spendCombatAction, startCombat, updateCombatParticipant,
} from '@/lib/data-service';
import { queryKeys } from '@/lib/queries';
import { useDiceOverlay } from '@/components/dice/dice-overlay';

/**
 * Schreibaktionen des Kampfs. Der Server antwortet mit dem ganzen Stand, der direkt in den Cache geht.
 * Eine Aktion nach der anderen (`busy`), damit doppelte Klicks nichts doppelt tun. Rückgabe: hat es geklappt?
 */
export function useCombatActions(campaignId: string) {
    const { t } = useI18n();
    const client = useQueryClient();
    const dice = useDiceOverlay();
    const [busy, setBusy] = useState(false);
    const running = useRef(false);

    const run = useCallback(async (action: () => Promise<CombatState | void>): Promise<boolean> => {
        if (running.current) return false;
        running.current = true;
        setBusy(true);
        const key = queryKeys.combat(campaignId);
        try {
            const state = await action();
            // Eine noch laufende ältere Abfrage darf den neuen Stand nicht überschreiben
            await client.cancelQueries({ queryKey: key });
            client.setQueryData<CombatState>(key, state ?? { combat: null });
            return true;
        } catch (error) {
            toast({ title: t('Error'), description: errorText(error), variant: 'destructive' });
            void client.invalidateQueries({ queryKey: key });
            return false;
        } finally {
            running.current = false;
            setBusy(false);
        }
    }, [campaignId, client, t]);
    /** Aktion, bei der der Server sichtbare Würfe macht: 3D-Würfel rollen dann gleich hier. */
    const rolling = useCallback((action: () => Promise<CombatState | void>) => { dice?.claim(); return run(action); }, [dice, run]);

    return {
        busy,
        start: (input: CombatStartInput) => rolling(() => startCombat(campaignId, input)),
        add: (participants: CombatParticipantInput[], rollHitPoints: boolean) => run(() => addCombatParticipants(campaignId, participants, rollHitPoints)),
        update: (participantId: string, input: CombatParticipantUpdate) => run(() => updateCombatParticipant(campaignId, participantId, input)),
        remove: (participantId: string) => run(() => removeCombatParticipant(campaignId, participantId)),
        roll: (participantId: string) => rolling(() => rollCombatInitiative(campaignId, participantId)),
        spend: (participantId: string, input: CombatSpendInput) => run(() => spendCombatAction(campaignId, participantId, input)),
        begin: () => rolling(() => beginCombat(campaignId)),
        turn: (combat: Pick<Combat, 'currentId' | 'round'>, direction: 'next' | 'back' = 'next') =>
            run(() => moveCombatTurn(campaignId, { direction, currentId: combat.currentId, round: combat.round })),
    };
}

export type CombatActions = ReturnType<typeof useCombatActions>;
