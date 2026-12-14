import zlib from 'node:zlib';

/**
 * Liest die Formularfelder (Name → Wert) aus einer PDF, ohne Bibliothek: Objekte im Klartext und in Objekt-Streams
 * (FlateDecode), Felder mit `/T` (Name) und `/V` (Wert, Text, Hex-Text, Name oder Verweis). Feldnamen werden
 * getrimmt und Leerraum zusammengefasst (`CLASS  LEVEL` → `CLASS LEVEL`). Gedacht für Exporte wie den Charakterbogen
 * von D&D Beyond; verschlüsselte PDFs werden nicht unterstützt.
 */

export class PdfFormError extends Error {}

const MAX_OBJECTS = 50_000;

/** Bytes → Text (1 Zeichen je Byte), damit Byte-Positionen erhalten bleiben. */
const latin1 = (buf: Buffer) => buf.toString('latin1');

/** Text einer PDF-Zeichenkette dekodieren: UTF-16BE mit BOM, UTF-8 mit BOM, sonst PDFDocEncoding (≈ Latin-1). */
export function decodePdfText(raw: string): string {
    if (raw.startsWith('\xfe\xff')) {
        const bytes = Buffer.from(raw.slice(2), 'latin1');
        // UTF-16BE → UTF-16LE tauschen
        const swapped = Buffer.alloc(bytes.length - (bytes.length % 2));
        for (let i = 0; i + 1 < bytes.length; i += 2) { swapped[i] = bytes[i + 1]; swapped[i + 1] = bytes[i]; }
        return swapped.toString('utf16le');
    }
    if (raw.startsWith('\xef\xbb\xbf')) return Buffer.from(raw.slice(3), 'latin1').toString('utf8');
    return raw;
}

/** Liest eine Literal-Zeichenkette ab `start` (Zeichen `(`), mit Klammer-Schachtelung und Escapes. */
export function readLiteral(text: string, start: number): { value: string; end: number } {
    let depth = 0;
    let out = '';
    for (let i = start; i < text.length; i++) {
        const ch = text[i];
        if (ch === '\\') {
            const next = text[i + 1];
            if (next === undefined) break;
            if (/[0-7]/.test(next)) {
                let oct = next;
                while (oct.length < 3 && /[0-7]/.test(text[i + 1 + oct.length] ?? '')) oct += text[i + 1 + oct.length];
                out += String.fromCharCode(parseInt(oct, 8) & 0xff);
                i += oct.length;
                continue;
            }
            const map: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
            if (next === '\r' || next === '\n') {
                // Zeilenfortsetzung
                i += next === '\r' && text[i + 2] === '\n' ? 2 : 1;
                continue;
            }
            out += map[next] ?? next;
            i++;
            continue;
        }
        if (ch === '(') {
            if (depth > 0) out += ch;
            depth++;
            continue;
        }
        if (ch === ')') {
            depth--;
            if (depth === 0) return { value: out, end: i + 1 };
            out += ch;
            continue;
        }
        if (depth > 0) out += ch;
    }
    throw new PdfFormError('Unterminated string');
}

/** Wert hinter einem Schlüssel (`/V`, `/T`) eines Objekts lesen. */
function readValue(body: string, key: string, objects: Map<number, string>, depth = 0): string | null {
    const re = new RegExp(`/${key}(?![A-Za-z])\\s*`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(body))) {
        const at = m.index + m[0].length;
        const ch = body[at];
        if (ch === '(') return decodePdfText(readLiteral(body, at).value);
        if (ch === '<' && body[at + 1] !== '<') {
            const close = body.indexOf('>', at);
            if (close < 0) return null;
            const hex = body.slice(at + 1, close).replace(/\s+/g, '');
            return decodePdfText(Buffer.from(hex.length % 2 ? `${hex}0` : hex, 'hex').toString('latin1'));
        }
        if (ch === '/') return body.slice(at + 1).match(/^[^\s/<>[\]()]+/)?.[0] ?? null;
        const ref = body.slice(at).match(/^(\d+)\s+(\d+)\s+R/);
        if (ref && depth < 3) {
            const target = objects.get(Number(ref[1]));
            if (target === undefined) return null;
            const trimmed = target.trim();
            if (trimmed.startsWith('(')) return decodePdfText(readLiteral(trimmed, 0).value);
            if (trimmed.startsWith('<') && !trimmed.startsWith('<<')) return readValue(`/X ${trimmed}`, 'X', objects, depth + 1);
            return null;
        }
        return null;
    }
    return null;
}

/** Inhalt eines Streams (zwischen `stream` und `endstream`), ggf. entpackt. */
function streamData(raw: string, dict: string): Buffer | null {
    const start = raw.search(/stream\r?\n/);
    if (start < 0) return null;
    const dataStart = start + raw.slice(start).match(/stream\r?\n/)![0].length;
    const end = raw.lastIndexOf('endstream');
    if (end < dataStart) return null;
    const data = Buffer.from(raw.slice(dataStart, end).replace(/\r?\n$/, ''), 'latin1');
    if (/\/Filter\s*\/FlateDecode|\/Filter\s*\[\s*\/FlateDecode\s*\]/.test(dict)) {
        try {
            return zlib.inflateSync(data);
        } catch {
            try { return zlib.inflateSync(data, { finishFlush: zlib.constants.Z_SYNC_FLUSH }); } catch { return null; }
        }
    }
    return /\/Filter/.test(dict) ? null : data;
}

/** Alle Objekte (Nummer → Inhalt), auch aus Objekt-Streams. */
export function readPdfObjects(buf: Buffer): Map<number, string> {
    const text = latin1(buf);
    if (!text.startsWith('%PDF-')) throw new PdfFormError('Not a PDF file');
    if (/\/Encrypt\s/.test(text)) throw new PdfFormError('Encrypted PDFs are not supported');
    const objects = new Map<number, string>();
    const re = /(\d+)\s+(\d+)\s+obj\b([\s\S]*?)\bendobj\b/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) && objects.size < MAX_OBJECTS) objects.set(Number(m[1]), m[3]);
    // Objekt-Streams entpacken
    for (const body of [...objects.values()]) {
        if (!/\/Type\s*\/ObjStm/.test(body)) continue;
        const dictEnd = body.indexOf('stream');
        const dict = body.slice(0, dictEnd);
        const n = Number(dict.match(/\/N\s+(\d+)/)?.[1] ?? 0);
        const first = Number(dict.match(/\/First\s+(\d+)/)?.[1] ?? 0);
        const data = streamData(body, dict);
        if (!data || !n) continue;
        const content = data.toString('latin1');
        const header = content.slice(0, first).trim().split(/\s+/).map(Number);
        for (let i = 0; i < n && i * 2 + 1 < header.length; i++) {
            const num = header[i * 2];
            const offset = first + header[i * 2 + 1];
            const next = i + 1 < n ? first + header[(i + 1) * 2 + 1] : content.length;
            if (!objects.has(num) && objects.size < MAX_OBJECTS) objects.set(num, content.slice(offset, next));
        }
    }
    return objects;
}

const normalizeName = (name: string) => name.replace(/\s+/g, ' ').trim();

/** Formularfelder Name → Wert (nur Felder mit Wert). Kind-Widgets ohne eigenen Namen nutzen den Namen des Elternfelds. */
export function readPdfFormFields(buf: Buffer): Record<string, string> {
    const objects = readPdfObjects(buf);
    const fields: Record<string, string> = {};
    for (const body of objects.values()) {
        if (!/\/FT\s*\/|\/Subtype\s*\/Widget|\/T\s*[(<]/.test(body)) continue;
        let name = readValue(body, 'T', objects);
        let value = readValue(body, 'V', objects);
        if (name === null) {
            const parent = body.match(/\/Parent\s+(\d+)\s+\d+\s+R/);
            const parentBody = parent ? objects.get(Number(parent[1])) : undefined;
            if (!parentBody) continue;
            name = readValue(parentBody, 'T', objects);
            value ??= readValue(parentBody, 'V', objects);
        }
        if (name === null || value === null) continue;
        const key = normalizeName(name);
        if (!key || value === '' || fields[key]) continue;
        fields[key] = value.replace(/\r\n?/g, '\n');
    }
    return fields;
}
