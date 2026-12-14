import zlib from 'node:zlib';

/**
 * Minimales PDF mit Formularfeldern (wie der Export von D&D Beyond: Widgets mit /T und /V, in einem gepackten Objekt-Stream).
 * Nur für **erfundene** Testdaten – nie echte Bögen von Spielern einchecken.
 */
function pdfString(value: string): string {
    if (/^[\x20-\x7e\n]*$/.test(value)) return `(${value.replace(/[()\\]/g, m => `\\${m}`).replace(/\n/g, '\\n')})`;
    const buf = Buffer.alloc(2 + value.length * 2);
    buf.writeUInt16BE(0xfeff, 0);
    for (let i = 0; i < value.length; i++) buf.writeUInt16BE(value.charCodeAt(i), 2 + i * 2);
    return `<${buf.toString('hex').toUpperCase()}>`;
}

export function buildFormPdf(fields: Record<string, string>): Buffer {
    let header = '';
    let content = '';
    Object.entries(fields).forEach(([name, value], i) => {
        header += `${i + 1} ${content.length} `;
        content += `<< /FT /Tx /Subtype /Widget /T ${pdfString(name)} /V ${pdfString(value)} >>\n`;
    });
    const n = Object.keys(fields).length;
    const packed = zlib.deflateSync(Buffer.from(header + content, 'latin1'));
    const head = `%PDF-1.4\n${n + 1} 0 obj\n<< /Type /ObjStm /N ${n} /First ${header.length} /Filter /FlateDecode /Length ${packed.length} >>\nstream\n`;
    return Buffer.concat([Buffer.from(head, 'latin1'), packed, Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1')]);
}
