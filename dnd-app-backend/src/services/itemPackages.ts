import fs from 'fs';
import path from 'path';
import type { Pool } from 'mysql2/promise';
import { labelText, type ItemTemplateData } from '@tavern/shared';
import { itemPackageSchema, type ItemPackage, type ItemPackageImportResult, type ItemPackageSummary } from '@tavern/shared/schemas';
import logger from '../logger';
import { withTransaction } from '../db';
import { badRequest, notFound } from '../httpError';
import { generateId } from '../util';
import { assertCanUseTemplate, assertValidItemData } from './templates';

/**
 * Item-Pakete: vorgefertigte Items (mit Systemwerten einer Vorlage) zum Import in ein Grimoire.
 * Mitgelieferte Pakete: jede `item-packages/<key>.json` (neue Datei = neues Paket, keine Code-Änderung).
 */
const PACKAGE_DIR = path.join(__dirname, '../../item-packages');

/** Prüft die Struktur eines Pakets (zod) und liefert eine verständliche Meldung. */
export function parseItemPackage(input: unknown): ItemPackage {
    const parsed = itemPackageSchema.safeParse(input);
    if (!parsed.success) {
        const first = parsed.error.issues.slice(0, 5).map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
        throw badRequest(`Invalid item package: ${first}`);
    }
    return parsed.data;
}

let cache: Map<string, ItemPackage> | null = null;

/** Liest alle mitgelieferten Pakete (einmal pro Prozess; ungültige Dateien werden geloggt und ausgelassen). */
function builtinPackages(): Map<string, ItemPackage> {
    if (cache) return cache;
    const packages = new Map<string, ItemPackage>();
    let files: string[] = [];
    try {
        files = fs.readdirSync(PACKAGE_DIR);
    } catch (error) {
        logger.error('Item package folder not readable', { dir: PACKAGE_DIR, error });
    }
    for (const file of files.sort()) {
        const match = /^([a-z0-9][a-z0-9_-]{0,59})\.json$/.exec(file);
        if (!match) continue;
        try {
            const pkg = parseItemPackage(JSON.parse(fs.readFileSync(path.join(PACKAGE_DIR, file), 'utf8')));
            packages.set(match[1], { ...pkg, key: match[1] });
        } catch (error) {
            logger.error('Built-in item package is invalid', { file, error });
        }
    }
    cache = packages;
    return packages;
}

export function listItemPackages(): ItemPackageSummary[] {
    return [...builtinPackages().values()].map(pkg => ({
        key: pkg.key!,
        name: pkg.meta.name,
        description: pkg.meta.description,
        system: pkg.meta.system,
        templateId: pkg.meta.templateId,
        version: pkg.meta.version,
        itemCount: pkg.items.length,
    }));
}

export function getItemPackage(key: string): ItemPackage {
    const pkg = builtinPackages().get(key);
    if (!pkg) throw notFound('Item package not found.');
    return pkg;
}

/** Kennung eines hochgeladenen Pakets: `key`, sonst aus dem Namen. */
function packageKeyOf(pkg: ItemPackage): string {
    if (pkg.key) return pkg.key;
    const name = labelText(pkg.meta.name, 'en') || labelText(pkg.meta.name, 'de');
    const slug = name.toLowerCase().normalize('NFKD').replace(/[^\x00-\x7f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
    return slug || 'package';
}

/** Rezept-ID eines Paket-Items: stabil, damit ein erneuter Import vorhandene Items erkennt (und überspringt). */
export const packageRecipeId = (packageKey: string, itemKey: string) => `${packageKey}--${itemKey}`.slice(0, 255);

/**
 * Beschränkt ein Paket auf die gewählten Items (`itemKeys`, fehlt = alle). Unbekannte Schlüssel → 400, leere Auswahl → 400.
 * Liefert das Paket mit den gewählten Items und die Zahl der abgewählten.
 */
export function selectPackageItems(pkg: ItemPackage, itemKeys?: string[]): { pkg: ItemPackage; excluded: number } {
    if (!itemKeys) return { pkg, excluded: 0 };
    const wanted = new Set(itemKeys);
    const known = new Set(pkg.items.map(item => item.key));
    const unknown = [...wanted].filter(k => !known.has(k));
    if (unknown.length) throw badRequest(`Unknown item keys: ${unknown.slice(0, 5).join(', ')}`);
    const items = pkg.items.filter(item => wanted.has(item.key));
    if (!items.length) throw badRequest('No items selected.');
    return { pkg: { ...pkg, items }, excluded: pkg.items.length - items.length };
}

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase('de') === b.trim().toLocaleLowerCase('de');

/**
 * Importiert ein Paket in ein Grimoire. Vorhandene Items (gleiche Rezept-ID) bleiben unverändert.
 * Kategorien: `categoryMap[key]` = vorhandene ID, null = neu anlegen, fehlt = über den Namen zuordnen (sonst anlegen).
 * Seltenheiten: `rarityMap[key]` = vorhandene ID, fehlt/null = neu anlegen. Systemwerte gehen an `RecipeTemplateData` für `meta.templateId`.
 */
export async function importItemPackage(
    pool: Pool, grimoireId: string, pkg: ItemPackage, rarityMap: Record<string, string | null>, username: string,
    categoryMap: Record<string, string | null> = {},
): Promise<ItemPackageImportResult> {
    const key = packageKeyOf(pkg);
    const templateId = pkg.meta.templateId;
    const withSystemValues = pkg.items.filter(i => i.systemValues);
    if (templateId && withSystemValues.length) {
        await assertCanUseTemplate(templateId, username);
        for (const item of withSystemValues) {
            try {
                await assertValidItemData(templateId, item.systemValues as ItemTemplateData);
            } catch (error) {
                throw badRequest(`Item "${item.name}": ${(error as Error).message}`);
            }
        }
    }

    const result = await withTransaction(pool, async connection => {
        const counts: ItemPackageImportResult = { created: 0, skipped: 0, categoriesCreated: 0, raritiesCreated: 0, systemValues: 0 };

        // Neue Items bestimmen (vorhandene IDs überspringen)
        const ids = pkg.items.map(item => packageRecipeId(key, item.key));
        const [existingRows]: any = await connection.query('SELECT id FROM Recipes WHERE id IN (?)', [ids]);
        const existing = new Set<string>(existingRows.map((r: any) => r.id));
        const fresh = pkg.items.filter(item => !existing.has(packageRecipeId(key, item.key)));
        counts.skipped = pkg.items.length - fresh.length;

        // Kategorien über den Namen zuordnen, fehlende anlegen (nur für neue Items)
        const neededCategories = new Set(fresh.flatMap(item => item.categories));
        const [categoryRows]: any = await connection.execute('SELECT id, name, `order` FROM Categories');
        let order = categoryRows.reduce((max: number, c: any) => Math.max(max, Number(c.order) || 0), 0);
        const categoryIds = new Map<string, string>();
        for (const category of pkg.categories.filter(c => neededCategories.has(c.key))) {
            const chosen = categoryMap[category.key];
            if (chosen) {
                if (!categoryRows.some((c: any) => c.id === chosen)) throw badRequest(`Category "${chosen}" does not exist in this grimoire.`);
                categoryIds.set(category.key, chosen);
                continue;
            }
            const found = chosen === undefined ? categoryRows.find((c: any) => sameName(c.name, category.name)) : undefined;
            if (found) { categoryIds.set(category.key, found.id); continue; }
            const id = await generateId();
            await connection.execute('INSERT INTO Categories (id, name, `order`) VALUES (?, ?, ?)', [id, category.name, ++order]);
            categoryIds.set(category.key, id);
            counts.categoriesCreated++;
        }

        // Seltenheiten: gewählte vorhandene oder neu anlegen
        const neededRarities = new Set(fresh.map(item => item.rarity).filter((r): r is string => !!r));
        const [rarityRows]: any = await connection.execute('SELECT id, `order` FROM Rarities');
        let rarityOrder = rarityRows.reduce((max: number, r: any) => Math.max(max, Number(r.order) || 0), 0);
        const rarityIds = new Map<string, string>();
        for (const rarity of pkg.rarities.filter(r => neededRarities.has(r.key))) {
            const chosen = rarityMap[rarity.key];
            if (chosen) {
                if (!rarityRows.some((r: any) => r.id === chosen)) throw badRequest(`Rarity "${chosen}" does not exist in this grimoire.`);
                rarityIds.set(rarity.key, chosen);
                continue;
            }
            const id = await generateId();
            await connection.execute('INSERT INTO Rarities (id, name, color, `order`) VALUES (?, ?, ?, ?)', [id, rarity.name, rarity.color ?? null, ++rarityOrder]);
            rarityIds.set(rarity.key, id);
            counts.raritiesCreated++;
        }

        const now = Date.now();
        for (const item of fresh) {
            const id = packageRecipeId(key, item.key);
            const metadata = item.metadata && Object.keys(item.metadata).length ? JSON.stringify(item.metadata) : null;
            await connection.execute(
                `INSERT INTO Recipes (id, name, description, secretDescription, rarityId, value, aliases, isFood, isBackpack, metadata, imageKey)
                 VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, NULL)`,
                [id, item.name, item.description ?? '', item.rarity ? rarityIds.get(item.rarity) ?? null : null,
                    item.value === undefined || item.value === null || item.value === '' ? null : String(item.value),
                    item.aliases || null, item.isFood ? 1 : 0, item.isBackpack ? 1 : 0, metadata],
            );
            for (const category of new Set(item.categories)) {
                const categoryId = categoryIds.get(category);
                if (categoryId) await connection.execute('INSERT INTO RecipeCategories (recipeId, categoryId) VALUES (?, ?)', [id, categoryId]);
            }
            if (templateId && item.systemValues) {
                await connection.execute(
                    `INSERT INTO RecipeTemplateData (recipeId, templateId, data, updatedAt) VALUES (?, ?, ?, ?)
                     ON DUPLICATE KEY UPDATE data = VALUES(data), updatedAt = VALUES(updatedAt)`,
                    [id, templateId, JSON.stringify(item.systemValues), now]);
                counts.systemValues++;
            }
            counts.created++;
        }
        return counts;
    });
    logger.info('Item package imported', { grimoireId, packageKey: key, username, ...result });
    return result;
}

/** Nur für Tests: Cache der mitgelieferten Pakete leeren. */
export function resetItemPackageCache() {
    cache = null;
}
