import fs from 'fs';
import { describe, expect, it } from 'vitest';
import { OPENAPI_FILE, renderOpenApi } from '../src/scripts/exportOpenApi';

describe('API-Dokumentation', () => {
    it('docs/openapi.json ist aktuell (sonst: npm run docs:export)', () => {
        expect(fs.readFileSync(OPENAPI_FILE, 'utf8')).toBe(renderOpenApi());
    });

    it('jede Operation hat Zusammenfassung, Tag und eine Erfolgsantwort', () => {
        const doc = JSON.parse(renderOpenApi());
        for (const [path, operations] of Object.entries<Record<string, any>>(doc.paths)) {
            for (const [method, op] of Object.entries<any>(operations)) {
                expect(op.summary, `${method} ${path}`).toBeTruthy();
                expect(op.tags?.length, `${method} ${path}`).toBeGreaterThan(0);
                expect(Object.keys(op.responses).some(code => code.startsWith('2')), `${method} ${path}`).toBe(true);
            }
        }
    });
});
