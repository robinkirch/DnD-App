import { documentedRouter } from '../http/documentedRouter';
import { schemas } from '../docs/openapi';
import { getItemPackage, listItemPackages } from '../services/itemPackages';

/** Mitgelieferte Item-Pakete (`item-packages/*.json`) zum Import in Grimoires. Lesen: jeder angemeldete User. */
const r = documentedRouter('/item-packages', { tags: ['Item packages'] });

r.get('/', {
    summary: 'Mitgelieferte Item-Pakete',
    response: { schema: schemas.ItemPackageSummary.array() },
}, async (_req, res) => {
    res.json(listItemPackages());
});

r.get('/:packageKey', {
    summary: 'Item-Paket vollständig (für die Vorschau)',
    response: { schema: schemas.ItemPackage },
    errors: [404],
}, async (req, res) => {
    res.json(getItemPackage((req.params as { packageKey: string }).packageKey));
});

export default r.router;
