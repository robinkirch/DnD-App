import { z } from 'zod';

/** API-Schemas der Live-Updates (über `@tavern/shared/schemas`). Grundlagen: `live.ts`. */

const id = z.string().min(1).max(255);
/** Verbindung, für die gemeldet wird (`connectionId` aus `hello`). */
const connectionId = z.string().min(1).max(64);

export const livePresenceWhereSchema = z.object({
    tab: z.string().max(40).optional(),
    section: z.string().max(40).optional(),
    mapId: id.optional(),
    sheet: id.optional(),
    book: z.string().max(40).optional(),
});

/** PUT /campaigns/:id/live/presence – wo die Verbindung gerade ist (ersetzt den bisherigen Ort). */
export const livePresenceSchema = z.object({ connectionId, where: livePresenceWhereSchema });

/** GET /campaigns/:id/live/presence – wer online ist. `where` nur für den DM; Spieler sehen nur `mapId`. */
export const livePresenceResponseSchema = z.array(z.object({
    username: z.string(),
    name: z.string(),
    image: z.string().nullable(),
    isDm: z.boolean(),
    /** Offene Karte (für Spieler nie eine verborgene). */
    mapId: z.string().nullable(),
    where: livePresenceWhereSchema.optional(),
}));

export type LivePresenceEntry = z.output<typeof livePresenceResponseSchema>[number];
export type LivePresenceInput = z.input<typeof livePresenceSchema>;
