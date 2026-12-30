'use client';

import type { CSSProperties } from 'react';
import { Crown, EyeOff, MoreHorizontal, Shield, User as UserIcon } from 'lucide-react';
import type { Quest } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { thumbnailUrl } from '@/lib/image-url';
import { handleImageError } from '@/lib/image-expiry';
import { noteRotation, SEAL_COLOR, stainPosition, tornEdge, type QuestType } from './visuals';

export const SEAL_ICON: Record<QuestType, typeof Shield> = { guild: Shield, main: Crown, personal: UserIcon, other: MoreHorizontal };

/** Typ-Bezeichnung (vorhandene Schlüssel: guild, main, personal, other). */
export function useQuestLabels() {
    const { t } = useI18n();
    return {
        type: (type: QuestType) => t(type),
        status: (status: Quest['status']) => status === 'accepted' ? t('Accepted') : status === 'done' ? t('Done') : status === 'declined' ? t('Declined') : t('Open'),
    };
}

export function TakerAvatar({ person }: { person: NonNullable<Quest['acceptedBy']> }) {
    return (
        <span className="qb-av" aria-hidden="true">
            {person.image
                ? <img src={thumbnailUrl(person.image)} alt="" onError={handleImageError} />
                : person.name.slice(0, 1).toUpperCase()}
        </span>
    );
}

/** Ein Aushang am Brett: Pergament mit gerissener Kante, Wachssiegel (Typ), Stempel (Status), Belohnungsband. */
export function QuestNote({ quest, onOpen }: { quest: Quest; onOpen: () => void }) {
    const { t } = useI18n();
    const labels = useQuestLabels();
    const type = quest.type ?? 'other';
    const status = quest.status ?? 'none';
    const Icon = SEAL_ICON[type];

    return (
        <div className="qb-note-wrap" data-type={type} data-status={status} data-hidden={quest.hidden ? '' : undefined} style={{ '--rot': `${noteRotation(quest.id)}deg` } as CSSProperties}>
            <span className="qb-pin" />
            <button
                type="button"
                onClick={onOpen}
                className="qb-note qb-paper"
                data-testid="quest-note"
                data-quest-name={quest.name}
                data-status={status}
                data-hidden={quest.hidden ? '' : undefined}
                aria-label={`${quest.name}, ${labels.type(type)}, ${labels.status(status)}${quest.hidden ? `, ${t('Hidden from players')}` : ''}`}
                style={{ '--clip': tornEdge(quest.id), '--stain-pos': stainPosition(quest.id) } as CSSProperties}
            >
                <span className="qb-seal" style={{ '--seal': SEAL_COLOR[type] } as CSSProperties} title={labels.type(type)}>
                    <Icon size={15} strokeWidth={2} />
                </span>
                <span className="qb-kind">{labels.type(type)}</span>
                {quest.hidden && <span className="qb-dm-only" data-testid="quest-dm-only" title={t('Hidden from players')}><EyeOff size={13} />{t('DM only')}</span>}
                <h3>{quest.name}</h3>
                {quest.description && <p>{quest.description}</p>}
                {quest.acceptedBy && status !== 'none' && status !== 'declined' && (
                    <span className="qb-taker"><TakerAvatar person={quest.acceptedBy} />{quest.acceptedBy.name}</span>
                )}
                {quest.reward && <span className="qb-ribbon">{quest.reward}</span>}
                {status !== 'none' && <span className="qb-stamp" data-status={status}>{labels.status(status)}</span>}
            </button>
        </div>
    );
}
