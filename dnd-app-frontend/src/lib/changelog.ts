/**
 * Changelog für Nutzer („Was ist neu?“) aus Markdown-Dateien unter `public/changelog/<sprache>.md`.
 *
 * Format: je Version eine Überschrift `## <version> – <datum>` (neueste oben), darunter beliebiges Markdown.
 * Text vor der ersten Versionsüberschrift wird ignoriert (Platz für Hinweise an Autoren).
 */

export interface ChangelogEntry {
    version: string;
    /** Rest der Überschrift (z. B. Datum), ohne Trennstrich. */
    label: string;
    body: string;
}

const HEADING = /^##\s+v?(\d+\.\d+\.\d+)\s*(?:[–—-]\s*(.*))?$/;

export function parseChangelog(markdown: string): ChangelogEntry[] {
    const entries: ChangelogEntry[] = [];
    let currentEntry: ChangelogEntry | null = null;
    const lines: string[] = [];
    const flush = () => {
        if (currentEntry) entries.push({ ...currentEntry, body: lines.join('\n').trim() });
        lines.length = 0;
    };
    for (const line of markdown.replace(/\r\n/g, '\n').split('\n')) {
        const match = HEADING.exec(line.trim());
        if (match) {
            flush();
            currentEntry = { version: match[1], label: (match[2] ?? '').trim(), body: '' };
        } else if (currentEntry) {
            lines.push(line);
        }
    }
    flush();
    return entries.sort((a, b) => compareVersions(b.version, a.version));
}

/** Vergleicht „x.y.z“ numerisch (negativ: a < b). */
export function compareVersions(a: string, b: string): number {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);
    for (let i = 0; i < 3; i++) {
        const diff = (pa[i] || 0) - (pb[i] || 0);
        if (diff !== 0) return diff;
    }
    return 0;
}

/** Ist der Eintrag neu für jemanden, der zuletzt `lastSeen` gelesen hat? (null = nie geöffnet → alles neu) */
export const isNewEntry = (version: string, lastSeen: string | null | undefined) =>
    !lastSeen || compareVersions(version, lastSeen) > 0;

/** Lädt die Datei der Sprache (Fallback: Deutsch). */
export async function fetchChangelog(language: string): Promise<ChangelogEntry[]> {
    for (const lang of [language, 'de']) {
        const res = await fetch(`/changelog/${lang}.md`, { cache: 'no-cache' });
        if (res.ok) return parseChangelog(await res.text());
    }
    return [];
}
