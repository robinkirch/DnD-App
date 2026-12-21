import { VIEW_AS_HEADER } from '@tavern/shared';

/**
 * Spielersicht des DMs (`/campaigns/[id]/map/player`, eigener Browser-Tab): Anfragen dieser Seite tragen `X-View-As: player`.
 * Der Server antwortet dann wie einem Spieler und lehnt jede Änderung ab. Abgeleitet aus der Adresse, damit es keinen Zustand gibt,
 * der auf andere Seiten übergreift. Verlassen deshalb immer mit vollem Laden (kein `Link`), sonst blieben Spielerdaten im Cache.
 */
export const isPlayerView = () => typeof window !== 'undefined' && /^\/campaigns\/[^/]+\/map\/player\/?$/.test(window.location.pathname);

export const viewHeaders = (): Record<string, string> => (isPlayerView() ? { [VIEW_AS_HEADER]: 'player' } : {});
