import { importItemPackageSchema, type z } from '@tavern/shared/schemas';
import { getGrimoirePoolUnchecked } from '../../grimoirePoolManager';
import { documentedRouter } from '../../http/documentedRouter';
import { schemas } from '../../docs/openapi';
import { getItemPackage, importItemPackage, parseItemPackage, selectPackageItems } from '../../services/itemPackages';

/** Item-Pakete in ein Grimoire importieren (Router hängt hinter `requireGrimoireEditor`). */
const r = documentedRouter('/grimoires/:grimoireId', { tags: ['Grimoire content'] });

r.post('/item-packages/import', {
    live: 'grimoire',
    summary: 'Item-Paket importieren',
    description: 'Mitgeliefertes Paket (`packageKey`) oder hochgeladenes JSON (`package`). Vorhandene Items (gleiche ID `<paket>--<item>`) werden übersprungen. '
        + '`categoryMap`: Paket-Kategorie → vorhandene Kategorie-ID, null = neu anlegen, fehlt = über den Namen zuordnen (sonst anlegen). `rarityMap`: Paket-Seltenheit → vorhandene Seltenheits-ID; fehlt/null = neu anlegen. '
        + '`itemKeys`: nur diese Items importieren (fehlt = alle; abgewählte zählen als `excluded`). '
        + 'Systemwerte werden für `meta.templateId` gespeichert (Vorlage muss lesbar sein).',
    body: importItemPackageSchema,
    response: { schema: schemas.ItemPackageImportResult },
    errors: [403, 404],
}, async (req, res) => {
    const { grimoireId } = req.params as { grimoireId: string };
    const input = req.body as z.output<typeof importItemPackageSchema>;
    const full = input.packageKey ? getItemPackage(input.packageKey) : parseItemPackage(input.package);
    const { pkg, excluded } = selectPackageItems(full, input.itemKeys);
    const pool = await getGrimoirePoolUnchecked(grimoireId);
    const result = await importItemPackage(pool, grimoireId, pkg, input.rarityMap, req.user!.username, input.categoryMap);
    res.json({ ...result, excluded });
});

export default r.router;
