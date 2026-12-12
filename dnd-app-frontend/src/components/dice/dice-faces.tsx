'use client';

import { useCallback } from 'react';
import type { User } from '@tavern/shared';
import { useCampaign } from '@/lib/queries';

/**
 * 2D-Würfel für die Würfel-Ebene: Umriss je Würfelart (W4 … W100) als SVG, Farbe des Spielers, Zahl mit Kontrast.
 * Dazu die Würfelfarbe je Spieler (selbst gewählt oder automatisch).
 */

/** Spielerfarben (stabil je Username), solange niemand selbst eine gewählt hat. */
export const PLAYER_COLORS = ['#8a1c2b', '#2f6fb8', '#3f7d3a', '#c88a1c', '#5b3a8c', '#1f7a7a', '#b4532a', '#6b4f2a', '#a3356f', '#3b4a6b'];

export function playerColor(username: string): string {
    let hash = 0;
    for (let i = 0; i < username.length; i++) hash = (hash * 31 + username.charCodeAt(i)) | 0;
    return PLAYER_COLORS[Math.abs(hash) % PLAYER_COLORS.length];
}

/** Würfelfarbe in einer Kampagne: selbst gewählt (`invitedUsernames[].diceColor`), sonst automatisch aus dem Username. */
export const colorOf = (players: Pick<User, 'username' | 'diceColor'>[] | undefined, username: string): string =>
    players?.find(p => p.username === username)?.diceColor || playerColor(username);

/** `colorOf` für die Spielerliste einer Kampagne (aus dem Cache der Kampagnenabfrage). */
export function usePlayerColor(campaignId: string): (username: string) => string {
    const players = useCampaign(campaignId).data?.invitedUsernames;
    return useCallback((username: string) => colorOf(players, username), [players]);
}

/** Helle Farben bekommen dunkle Zahlen. */
export function textColorFor(hex: string): string {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? '#1c1410' : '#fdf7ea';
}

/** Umriss je Seitenzahl (Koordinaten 0–100). */
function shapeOf(sides: number): string {
    switch (sides) {
        case 4: return '50,6 95,88 5,88';
        case 6: return '10,10 90,10 90,90 10,90';
        case 8: return '50,3 95,50 50,97 5,50';
        case 10: case 100: return '50,3 94,40 50,97 6,40';
        case 12: return '50,4 94,36 77,92 23,92 6,36';
        case 20: return '50,3 92,27 92,73 50,97 8,73 8,27';
        default: return '50,4 90,22 90,78 50,96 10,78 10,22';
    }
}

export function DieFace({ sides, value, color, size = 64, dropped = false }: { sides: number; value: number | string; color: string; size?: number; dropped?: boolean }) {
    const text = textColorFor(color);
    const label = String(value);
    return (
        <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden style={{ opacity: dropped ? 0.45 : 1, filter: 'drop-shadow(2px 4px 3px rgba(0,0,0,.45))' }}>
            <polygon points={shapeOf(sides)} fill={color} stroke="rgba(0,0,0,.35)" strokeWidth="3" strokeLinejoin="round" />
            {sides === 20 && <polygon points="50,22 76,66 24,66" fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="2" />}
            <text x="50" y={sides === 4 ? 68 : 55} textAnchor="middle" dominantBaseline="middle" fill={text}
                fontSize={label.length > 2 ? 26 : 34} fontWeight="700" fontFamily="Georgia, serif">{label}</text>
            {dropped && <line x1="18" y1="82" x2="82" y2="18" stroke={text} strokeWidth="5" strokeLinecap="round" opacity=".8" />}
        </svg>
    );
}
