/**
 * Verweise auf Kampagnen-Inhalte in Texten (Kampagnenprotokoll und Session-Notizen).
 *
 * Zwei Schreibweisen, gleiche Typen:
 * - **Protokoll** (`Logs.message`, vom Backend geschrieben): Platzhalter `{{recipe:<id>|<Name>}}`.
 *   Der Name ist eine Momentaufnahme (für gelöschte Einträge). Spieler: `{{user:<Grimoire-Users.id>}}`.
 * - **Session-Notizen** (Markdown, vom DM geschrieben): Link `[Name](#ref/recipe/<id>)`.
 *   Spieler werden dort über den **Username** verwiesen (`#ref/user/<username>`), da das Frontend die
 *   Grimoire-IDs der Spieler nicht kennt. Ein `#`-Anker bleibt in Editor und react-markdown erhalten.
 *
 * Ob ein Verweis für den Betrachter ein Link wird, entscheidet das Backend (`ResolvedRef.access`).
 */

export const REF_TYPES = ['user', 'recipe', 'monster', 'note', 'quest'] as const;
export type RefType = (typeof REF_TYPES)[number];

export interface RefTarget {
    type: RefType;
    id: string;
}

/** Vom Backend für einen Betrachter aufgelöster Verweis. */
export interface ResolvedRef extends RefTarget {
    /** Aktueller Name; bei gelöschten Einträgen der gespeicherte Name. */
    name: string;
    /** Eintrag existiert (noch). */
    exists: boolean;
    /** Betrachter darf den Eintrag sehen (sonst nur Text, rot hinterlegt). */
    access: boolean;
    /** Bild (nur Spieler: Charakter- bzw. Benutzerbild). */
    image?: string | null;
}

/** Protokoll-Text in Teilen: Text und aufgelöste Verweise. */
export type LogPart = { kind: 'text'; text: string } | { kind: 'ref'; ref: ResolvedRef };

export const refKey = (target: RefTarget) => `${target.type}:${target.id}`;

const isRefType = (value: string): value is RefType => (REF_TYPES as readonly string[]).includes(value);

// ----------------------------------------------------------------------------- Protokoll-Platzhalter

/** Zeichen, die den Platzhalter beenden würden, werden kodiert. */
const encodeName = (name: string) => name.replace(/[%|{}]/g, c => encodeURIComponent(c));
const decodeName = (raw: string) => {
    try {
        return decodeURIComponent(raw);
    } catch {
        return raw;
    }
};

/** Platzhalter für das Protokoll, z. B. `logRef('recipe', id, 'Heiltrank')`. */
export const logRef = (type: RefType, id: string, name?: string | null) =>
    `{{${type}:${id}${name ? `|${encodeName(name)}` : ''}}}`;

const LOG_REF = /\{\{(user|recipe|monster|note|quest):([^|}]+)(?:\|([^}]*))?\}\}/g;

export type RawLogPart = { kind: 'text'; text: string } | { kind: 'ref'; type: RefType; id: string; name: string | null };

/** Protokoll-Text in Text und (noch nicht aufgelöste) Verweise zerlegen. */
export function splitLogMessage(message: string | null | undefined): RawLogPart[] {
    const text = message ?? '';
    const parts: RawLogPart[] = [];
    let last = 0;
    for (const match of text.matchAll(LOG_REF)) {
        const index = match.index ?? 0;
        if (index > last) parts.push({ kind: 'text', text: text.slice(last, index) });
        parts.push({ kind: 'ref', type: match[1] as RefType, id: match[2], name: match[3] !== undefined ? decodeName(match[3]) : null });
        last = index + match[0].length;
    }
    if (last < text.length) parts.push({ kind: 'text', text: text.slice(last) });
    return parts;
}

// ----------------------------------------------------------------------------- Markdown-Links (Session-Notizen)

const HREF_PREFIX = '#ref/';

export const refHref = (type: RefType, id: string) => `${HREF_PREFIX}${type}/${encodeURIComponent(id)}`;

/** `#ref/<typ>/<id>` → Ziel, sonst null. */
export function parseRefHref(href: string | null | undefined): RefTarget | null {
    if (!href?.startsWith(HREF_PREFIX)) return null;
    const [type, ...rest] = href.slice(HREF_PREFIX.length).split('/');
    const id = rest.join('/');
    if (!isRefType(type) || !id) return null;
    try {
        return { type, id: decodeURIComponent(id) };
    } catch {
        return null;
    }
}

/** Markdown-Link für einen Verweis (Linktext maskiert). */
export const refMarkdown = (type: RefType, id: string, name: string) =>
    `[${name.replace(/([\\[\]])/g, '\\$1')}](${refHref(type, id)})`;

const MARKDOWN_REF = /\]\((#ref\/[^)\s]+)\)/g;

/** Alle Verweise in einem Markdown-Text (ohne Duplikate). */
export function findMarkdownRefs(markdown: string | null | undefined): RefTarget[] {
    const seen = new Map<string, RefTarget>();
    for (const match of (markdown ?? '').matchAll(MARKDOWN_REF)) {
        const target = parseRefHref(match[1]);
        if (target) seen.set(refKey(target), target);
    }
    return [...seen.values()];
}

/** Markdown als schlichter Text: ohne Link-Ziele und Formatzeichen. */
export const markdownPlainText = (markdown: string | null | undefined) =>
    (markdown ?? '').replace(/\]\([^)\s]*\)/g, '').replace(/<\/?u>|\*\*|==|~~|[\\*_`[]/g, '').replace(/^\s*(#+|>)\s+/gm, '');

/** Markdown für die Textsuche. */
export const markdownSearchText = (markdown: string | null | undefined) => markdownPlainText(markdown).toLowerCase();
