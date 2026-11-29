import fs from 'node:fs';
import path from 'node:path';

/** Deutsche UI-Texte aus der Locale-Datei, damit Tests nicht an festen Strings hängen. */
const de: Record<string, string> = JSON.parse(fs.readFileSync(path.join(__dirname, '../../src/locales/de.json'), 'utf8'));

export function T(key: string, vars: Record<string, string | number> = {}): string {
    const text = de[key];
    if (text === undefined) throw new Error(`Übersetzung fehlt in de.json: "${key}"`);
    return Object.entries(vars).reduce((s, [k, v]) => s.replace(`{{${k}}}`, String(v)), text);
}
