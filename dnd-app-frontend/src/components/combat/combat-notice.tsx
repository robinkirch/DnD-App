'use client';

import { Swords } from 'lucide-react';
import type { Combat } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { useCombat } from '@/lib/queries';
import './combat.css';

/** Knopf „Kampf läuft“, wenn man gerade woanders ist (andere Karte oder anderer Reiter); führt zur Karte des Kampfs. */
export function CombatNoticeButton({ combat, onOpen }: { combat: Combat; onOpen: () => void }) {
    const { t } = useI18n();
    const myTurn = combat.phase === 'running' && combat.participants.some(p => p.mine && p.id === combat.currentId);
    const mustRoll = combat.phase === 'initiative' && combat.participants.some(p => p.mine && !p.ready);
    const text = myTurn ? t("It's your turn!") : mustRoll ? t('A fight begins! Roll your initiative.')
        : combat.phase === 'initiative' ? t('Initiative is being rolled') : `${t('Combat')} · ${t('combat_round')} ${combat.round}`;
    return (
        <button type="button" className="cb-notice" onClick={onOpen} title={t('Go to the map "{{name}}"', { name: combat.mapName })} data-testid="combat-notice" data-my-turn={myTurn}>
            <Swords className="h-5 w-5" /><span>{text}</span><span className="underline">{t('To the map')}</span>
        </button>
    );
}

/**
 * Kampagnenseite: unten in der Mitte, solange ein Kampf läuft und die Karte nicht offen ist. Solange nur Initiative gewürfelt wird,
 * erscheint nichts: Das gehört auf die Karte (Wunsch des Users), wer sie öffnet, wird dort gefragt.
 */
export function CampaignCombatNotice({ campaignId, enabled, onOpen }: { campaignId: string; enabled: boolean; onOpen: (mapId: string) => void }) {
    const combat = useCombat(campaignId, enabled).data?.combat;
    if (!enabled || !combat || combat.phase === 'initiative') return null;
    return <div className="fixed inset-x-0 bottom-5 z-40 flex justify-center px-20 pointer-events-none [&>*]:pointer-events-auto"><CombatNoticeButton combat={combat} onOpen={() => onOpen(combat.mapId)} /></div>;
}
