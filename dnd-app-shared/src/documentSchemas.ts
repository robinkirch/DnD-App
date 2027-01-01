import { z } from 'zod';
import { DOCUMENT_KINDS, DOCUMENT_LIMITS } from './documents';
import { REF_TYPES } from './refs';

/** API-Schemas der Dokumente (über `@tavern/shared/schemas`). Regeln: `documents.ts`. */

/** Base64 (Standard-Alphabet), höchstens `bytes` Bytes Inhalt. */
const base64 = (bytes: number) => z.string().max(Math.ceil(bytes / 3) * 4 + 4).regex(/^[A-Za-z0-9+/]*={0,2}$/, 'Invalid base64.');

const title = z.string().trim().min(1).max(DOCUMENT_LIMITS.title);

/** POST /campaigns/:id/documents – gemeinsames Dokument anlegen (nur Spieler). */
export const documentCreateSchema = z.object({ title, dmVisible: z.boolean().default(true) });

/** PATCH /campaigns/:id/documents/:docId – umbenennen, für den DM freigeben/verbergen (nur Spieler). */
export const documentPatchSchema = z.object({
    title: title.optional(),
    dmVisible: z.boolean().optional(),
}).refine(value => value.title !== undefined || value.dmVisible !== undefined, 'Nothing to change.');

/**
 * POST /campaigns/:id/documents/:docId/sync – Änderung senden und/oder Stand abgleichen.
 * `update` = eigene Änderungen (Yjs-Update), `stateVector` = eigener Stand: dann antwortet der Server mit allem, was fehlt.
 * Passt `generation` nicht (alter Stand wurde zurückgeholt), antwortet er mit 409 und der neuen `generation`.
 */
export const documentSyncSchema = z.object({
    generation: z.number().int().min(0),
    update: base64(DOCUMENT_LIMITS.updateBytes).optional(),
    stateVector: base64(64 * 1024).optional(),
    /** Yjs-clientID des Absenders (die anderen überspringen eigene Änderungen nicht, Yjs ist idempotent; nur für Fehlersuche). */
    client: z.number().int().min(0).optional(),
});

export const documentSyncResponseSchema = z.object({
    generation: z.number().int(),
    /** Was dem Absender fehlt (nur mit `stateVector`). */
    update: z.string().nullable(),
    /** Stand des Servers. */
    stateVector: z.string(),
});

/** POST /campaigns/:id/documents/:docId/awareness – Schreibmarke melden (flüchtig). */
export const documentAwarenessSchema = z.object({
    generation: z.number().int().min(0),
    client: z.number().int().min(0),
    state: z.record(z.string(), z.unknown()).nullable(),
});

export const documentResponseSchema = z.object({
    id: z.string(),
    title: z.string(),
    kind: z.enum(DOCUMENT_KINDS),
    dmVisible: z.boolean(),
    generation: z.number().int(),
    createdAt: z.number(),
    /** Anzeigename (Charaktername, sonst Username). */
    createdBy: z.string(),
    updatedAt: z.number(),
    updatedBy: z.string(),
});

export const documentVersionSchema = z.object({
    id: z.string(),
    createdAt: z.number(),
    /** Wer seit der vorigen Version geschrieben hat (Anzeigenamen). */
    authors: z.array(z.string()),
    /** Entstand beim Zurückholen eines alten Stands (Sicherung des Stands davor). */
    beforeRestore: z.boolean(),
});

export const documentVersionStateSchema = documentVersionSchema.extend({ state: z.string() });

/** POST /campaigns/:id/refs/resolve – Verweise für den Betrachter auflösen (Dokumente; Spieler per Username). */
export const refsResolveSchema = z.object({
    refs: z.array(z.object({ type: z.enum(REF_TYPES), id: z.string().min(1).max(255) })).max(300),
});

export const resolvedRefSchema = z.object({
    type: z.enum(REF_TYPES),
    id: z.string(),
    name: z.string(),
    exists: z.boolean(),
    access: z.boolean(),
    image: z.string().nullable().optional(),
});

export type CampaignDocument = z.output<typeof documentResponseSchema>;
export type DocumentVersion = z.output<typeof documentVersionSchema>;
export type DocumentVersionState = z.output<typeof documentVersionStateSchema>;
export type DocumentSyncInput = z.input<typeof documentSyncSchema>;
export type DocumentSyncResponse = z.output<typeof documentSyncResponseSchema>;
