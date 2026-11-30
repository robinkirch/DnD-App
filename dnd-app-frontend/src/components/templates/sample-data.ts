import { defaultCharacterData, optionKey, type CharacterData, type GameTemplate, type ListField } from '@tavern/shared';

/**
 * Beispieldaten für Vorschau und Testcharakter im Builder: Zahlen 1–12 (stabil je Schlüssel und `seed`),
 * begrenzt durch Minimum/Maximum der Vorlage bzw. die Summe bei Gegensatzpaaren. Auswahlfelder bekommen eine Option.
 * Nur Anzeige – wird nie gespeichert.
 */
function hash(text: string): number {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

const sample = (key: string, seed: number) => (hash(`${seed}:${key}`) % 12) + 1;

const clamp = (n: number, min?: number, max?: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));

function sampleField(field: ListField, key: string, seed: number): unknown {
    switch (field.type) {
        case 'number': return clamp(sample(key, seed), field.min, field.max);
        case 'choice': {
            const options = (field.options ?? []).map(o => (typeof o === 'number' ? o : optionKey(o)));
            return options.length ? options[hash(`${seed}:${key}`) % options.length] : null;
        }
        case 'flag': return hash(`${seed}:${key}`) % 2 === 0;
        default: return undefined;
    }
}

export function sampleCharacterData(template: GameTemplate, seed: number): CharacterData {
    const data = defaultCharacterData(template);
    for (const def of template.values ?? []) {
        if (def.kind !== 'input') continue;
        const type = def.type ?? 'number';
        if (type === 'number') data.values[def.key] = clamp(sample(def.key, seed), def.min, def.max);
        else if (type === 'choice' && def.options?.length) data.values[def.key] = optionKey(def.options[hash(`${seed}:${def.key}`) % def.options.length]);
        else if (type === 'flag') data.values[def.key] = hash(`${seed}:${def.key}`) % 2 === 0;
    }
    for (const list of template.lists ?? []) {
        if (list.type === 'pairs') {
            const sum = list.sum ?? 20;
            data.lists[list.key] = Object.fromEntries((list.entries ?? []).map(e => [e.key, { left: clamp(sample(`${list.key}.${e.key}`, seed), 0, sum) }]));
        } else if (list.type === 'entries') {
            const fields = (list.fields ?? []).filter(f => !f.fixed && f.type !== 'spellRef');
            data.lists[list.key] = Object.fromEntries((list.entries ?? []).map(e => [e.key, Object.fromEntries(
                fields.map(f => [f.key, sampleField(f, `${list.key}.${e.key}.${f.key}`, seed)]).filter(([, v]) => v !== undefined),
            )]));
        } else if (list.type === 'chips') {
            data.lists[list.key] = (list.entries ?? []).filter(e => hash(`${seed}:${list.key}.${e.key}`) % 3 === 0).map(e => e.key);
        } else if (list.type === 'table') {
            data.lists[list.key] = [Object.fromEntries((list.columns ?? []).map(c => [c.key, c.type === 'number' ? clamp(sample(`${list.key}.${c.key}`, seed), c.min, c.max) : '…']))];
        }
    }
    return data;
}
