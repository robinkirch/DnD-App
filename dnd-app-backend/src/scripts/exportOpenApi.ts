/**
 * Schreibt die OpenAPI-Spezifikation nach docs/openapi.json (für das Frontend ohne laufendes Backend).
 * Aufruf: npm run docs:export – nach jeder API-Änderung ausführen (ein Test prüft die Aktualität).
 */
import fs from 'fs';
import path from 'path';
import '../app';
import { generateOpenApiDocument } from '../docs/openapi';

export const OPENAPI_FILE = path.join(__dirname, '../../docs/openapi.json');

export function renderOpenApi(): string {
    const document = generateOpenApiDocument();
    // Version nicht in die Datei schreiben, sonst ändert sich die Datei bei jedem Versionssprung
    return `${JSON.stringify({ ...document, info: { ...document.info, version: 'see package.json' } }, null, 2)}\n`;
}

if (typeof require !== "undefined" && require.main === module) {
    fs.writeFileSync(OPENAPI_FILE, renderOpenApi());
    const doc = JSON.parse(fs.readFileSync(OPENAPI_FILE, 'utf8'));
    const operations = Object.values(doc.paths as Record<string, object>).reduce((n, p) => n + Object.keys(p).length, 0);
    console.log(`OpenAPI geschrieben: ${path.relative(process.cwd(), OPENAPI_FILE)} (${Object.keys(doc.paths).length} Pfade, ${operations} Operationen)`);
    process.exit(0);
}
