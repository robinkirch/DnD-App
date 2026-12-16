import fs from 'fs';
import path from 'path';
import type { Pool } from 'mysql2/promise';
import { packageCreatureId, packageCreaturePresence, type CreatureValues } from '@tavern/shared';
import { creaturePackageSchema, type CreatureImportResult, type CreaturePackage, type CreaturePackageContent, type CreaturePackageSummary } from '@tavern/shared/schemas';
import { withTransaction } from '../db';
import { badRequest, notFound } from '../httpError';
import logger from '../logger';
import { creatureData } from './creatures';

/**
 * Monster-Pakete: vorgefertigte Wertekästen für die Monstersammlung.
 * Mitgeliefert: jede `monster-packages/<key>.json` (neue Datei = neues Paket, keine Code-Änderung).
 */
const PACKAGE_DIR = path.join(__dirname, '../../monster-packages');

let cache: Map<string, CreaturePackage> | null = null;

/** Liest alle Pakete (einmal pro Prozess; ungültige Dateien werden geloggt und ausgelassen). */
function packages(): Map<string, CreaturePackage> {
    if (cache) return cache;
    const found = new Map<string, CreaturePackage>();
    let files: string[] = [];
    try {
        files = fs.readdirSync(PACKAGE_DIR);
    } catch (error) {
        logger.error('Monster package folder not readable', { dir: PACKAGE_DIR, error });
    }
    for (const file of files.filter(f => f.endsWith('.json')).sort()) {
        try {
            const pkg = creaturePackageSchema.parse(JSON.parse(fs.readFileSync(path.join(PACKAGE_DIR, file), 'utf8')));
            found.set(pkg.key, pkg);
        } catch (error) {
            logger.error('Built-in monster package is invalid', { file, error });
        }
    }
    cache = found;
    return found;
}

function packageOf(key: string): CreaturePackage {
    const pkg = packages().get(key);
    if (!pkg) throw notFound('Monster package not found.');
    return pkg;
}

const summaryOf = ({ key, meta, creatures }: CreaturePackage): CreaturePackageSummary =>
    ({ key, name: meta.name, description: meta.description, system: meta.system, license: meta.license, creatureCount: creatures.length });

export const listCreaturePackages = (): CreaturePackageSummary[] => [...packages().values()].map(summaryOf);

/** Inhalt eines Pakets ohne Wertekästen. */
export function creaturePackageContent(key: string): CreaturePackageContent {
    const pkg = packageOf(key);
    return {
        ...summaryOf(pkg), types: pkg.types,
        creatures: pkg.creatures.map(({ key: creatureKey, nameEn, type, cr, creature }) =>
            ({ key: creatureKey, name: creature.name, nameEn, type, cr, size: creature.size, hitPoints: creature.hitPoints })),
    };
}

/** Wertekasten eines Monsters aus dem Paket (Vorschau). */
export function packageCreature(key: string, creatureKey: string): CreatureValues {
    const found = packageOf(key).creatures.find(c => c.key === creatureKey);
    if (!found) throw notFound('Creature not found.');
    return found.creature;
}

const BATCH = 50;

/** Übernimmt Monster in die Sammlung; vorhandene (gleiche ID oder gleicher Name) bleiben unverändert. */
export async function importCreaturePackage(pool: Pool, key: string, creatureKeys?: string[]): Promise<CreatureImportResult> {
    const pkg = packageOf(key);
    const wanted = new Set(creatureKeys ?? pkg.creatures.map(c => c.key));
    const chosen = pkg.creatures.filter(c => wanted.has(c.key));
    if (chosen.length !== wanted.size) throw badRequest('Unknown creature keys.');
    return withTransaction(pool, async conn => {
        const [rows]: any = await conn.execute('SELECT id, name FROM Creatures');
        const isPresent = packageCreaturePresence(key, rows as { id: string; name: string }[]);
        const fresh = chosen.filter(c => !isPresent({ key: c.key, name: c.creature.name }));
        const now = Date.now();
        let created = 0;
        for (let start = 0; start < fresh.length; start += BATCH) {
            const batch = fresh.slice(start, start + BATCH);
            // IGNORE: zwei Importe gleichzeitig legen nichts doppelt an
            const [result]: any = await conn.execute(
                `INSERT IGNORE INTO Creatures (id, name, alias, size, data, imageKey, updatedAt) VALUES ${batch.map(() => '(?, ?, ?, ?, ?, NULL, ?)').join(', ')}`,
                batch.flatMap(c => [packageCreatureId(key, c.key), c.creature.name, c.creature.alias, c.creature.size, creatureData(c.creature), now]));
            created += Number(result.affectedRows);
        }
        return { created, skipped: chosen.length - created };
    });
}
