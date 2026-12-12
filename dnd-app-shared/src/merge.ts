/**
 * Dreiwege-Zusammenführung für JSON-Daten (z. B. Charakterbogen bei gleichzeitigem Bearbeiten).
 *
 * `base` = Stand, auf dem beide Seiten beruhen; `mine` = eigener Entwurf; `theirs` = inzwischen gespeicherter Stand.
 * Einfache Objekte werden Feld für Feld verglichen, alles andere (Zahlen, Texte, Listen) als Ganzes.
 * Ein Konflikt liegt vor, wenn beide Seiten dasselbe Feld unterschiedlich geändert haben.
 */

type Json = unknown;
export type MergePath = string[];

const isPlainObject = (value: Json): value is Record<string, Json> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

export const jsonEqual = (a: Json, b: Json): boolean => {
    if (a === b) return true;
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((value, i) => jsonEqual(value, b[i]));
    if (isPlainObject(a) && isPlainObject(b)) {
        const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
        for (const key of keys) if (!jsonEqual(a[key], b[key])) return false;
        return true;
    }
    return false;
};

export interface MergeConflict {
    path: MergePath;
    mine: Json;
    theirs: Json;
}

export interface MergeResult<T> {
    /** Zusammengeführt; bei Konflikten gilt `prefer`. */
    merged: T;
    conflicts: MergeConflict[];
}

/** `prefer` entscheidet bei Konflikten (Standard: eigener Wert). `choices` legt je Pfad (`a.b.c`) fest, welche Seite gilt. */
export function threeWayMerge<T>(base: T, mine: T, theirs: T, options: { prefer?: 'mine' | 'theirs'; choices?: Record<string, 'mine' | 'theirs'> } = {}): MergeResult<T> {
    const conflicts: MergeConflict[] = [];
    const prefer = options.prefer ?? 'mine';
    const walk = (b: Json, m: Json, t: Json, path: MergePath): Json => {
        if (jsonEqual(m, t)) return m;
        if (jsonEqual(b, m)) return t;      // nur die anderen haben geändert
        if (jsonEqual(b, t)) return m;      // nur ich habe geändert
        if (isPlainObject(m) && isPlainObject(t)) {
            const baseObj = isPlainObject(b) ? b : {};
            const out: Record<string, Json> = {};
            for (const key of new Set([...Object.keys(m), ...Object.keys(t)])) {
                const value = walk(baseObj[key], m[key], t[key], [...path, key]);
                if (value !== undefined) out[key] = value;
            }
            return out;
        }
        conflicts.push({ path, mine: m, theirs: t });
        return (options.choices?.[path.join('.')] ?? prefer) === 'mine' ? m : t;
    };
    return { merged: walk(base, mine, theirs, []) as T, conflicts };
}
