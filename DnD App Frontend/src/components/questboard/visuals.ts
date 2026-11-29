import type { Quest } from '@/lib/types';

/**
 * Zufällige, aber stabile Optik je Quest (gleiche ID → gleicher Zettel): Neigung, gerissene Kante, Fleckenlage.
 */
function seeded(id: string): () => number {
    let h = 2166136261;
    for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return () => {
        h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909);
        return (h >>> 0) / 4294967296;
    };
}

/** Neigung in Grad (−2,7 … +2,7). */
export function noteRotation(id: string): number {
    const r = seeded(id + 'r');
    return Math.round((r() * 2 - 1) * 27) / 10;
}

/** Gerissene Kante als clip-path: je Seite 9 Punkte mit leichtem Versatz. */
export function tornEdge(id: string): string {
    const r = seeded(id);
    const j = (amount: number) => r() * amount;
    const pct = (n: number) => `${n.toFixed(2)}%`;
    const pts: string[] = [];
    for (let i = 0; i <= 9; i++) pts.push(`${pct(i * 100 / 9)} ${pct(j(2.2))}`);
    for (let i = 1; i <= 9; i++) pts.push(`${pct(100 - j(1.8))} ${pct(i * 100 / 9)}`);
    for (let i = 8; i >= 0; i--) pts.push(`${pct(i * 100 / 9)} ${pct(100 - j(2.2))}`);
    for (let i = 8; i >= 1; i--) pts.push(`${pct(j(1.8))} ${pct(i * 100 / 9)}`);
    return `polygon(${pts.join(',')})`;
}

export function stainPosition(id: string): string {
    const r = seeded(id + 's');
    return `${Math.round(r() * 400)}px ${Math.round(r() * 400)}px`;
}

export type QuestType = Quest['type'];
export type QuestStatus = Quest['status'];

/** Siegelfarbe je Typ (CSS-Variable aus questboard.css). */
export const SEAL_COLOR: Record<QuestType, string> = {
    guild: 'var(--qb-seal-guild)',
    main: 'var(--qb-seal-main)',
    personal: 'var(--qb-seal-personal)',
    other: 'var(--qb-seal-other)',
};

/** Reihenfolge am Brett: angenommen vor offen vor erledigt vor abgelehnt; innerhalb Hauptquest zuerst. */
const STATUS_ORDER: Record<QuestStatus, number> = { accepted: 0, none: 1, done: 2, declined: 3 };
const TYPE_ORDER: Record<QuestType, number> = { main: 0, guild: 1, personal: 2, other: 3 };
export const byBoardOrder = (a: Quest, b: Quest) =>
    STATUS_ORDER[a.status ?? 'none'] - STATUS_ORDER[b.status ?? 'none'] || TYPE_ORDER[a.type ?? 'other'] - TYPE_ORDER[b.type ?? 'other'];
