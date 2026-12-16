import { schemas } from '../docs/openapi';
import { documentedRouter } from '../http/documentedRouter';
import { creaturePackageContent, listCreaturePackages, packageCreature } from '../services/creaturePackages';

/** Mitgelieferte Monster-Pakete (`monster-packages/*.json`). Lesen: jeder angemeldete User; Import: `POST /campaigns/:id/creatures/import`. */
const r = documentedRouter('/creature-packages', { tags: ['Creatures'] });

r.get('/', {
    summary: 'Mitgelieferte Monster-Pakete',
    response: { schema: schemas.CreaturePackageSummary.array() },
}, async (_req, res) => {
    res.json(listCreaturePackages());
});

r.get('/:packageKey', {
    summary: 'Monster eines Pakets (ohne Wertekästen)',
    response: { schema: schemas.CreaturePackageContent },
    errors: [404],
}, async (req, res) => {
    res.json(creaturePackageContent((req.params as { packageKey: string }).packageKey));
});

r.get('/:packageKey/creatures/:creatureKey', {
    summary: 'Wertekasten eines Monsters aus dem Paket (Vorschau)',
    response: { schema: schemas.CreatureValues },
    errors: [404],
}, async (req, res) => {
    const { packageKey, creatureKey } = req.params as { packageKey: string; creatureKey: string };
    res.json(packageCreature(packageKey, creatureKey));
});

export default r.router;
