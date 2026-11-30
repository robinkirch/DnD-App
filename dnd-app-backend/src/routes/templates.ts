import { labelText, validateTemplate, type GameTemplate } from '@tavern/shared';
import { createTemplateSchema, saveTemplateDraftSchema, type z } from '@tavern/shared/schemas';
import logger from '../logger';
import { mainPool, getGrimoirePoolUnchecked } from '../grimoirePoolManager';
import { badRequest, HttpError } from '../httpError';
import { requireDmRole } from '../middleware/auth';
import { documentedRouter } from '../http/documentedRouter';
import { schemas } from '../docs/openapi';
import { placeholders } from '../db';
import { parseJson } from '../util';
import {
    assertCanEditTemplate, assertCanReadTemplate, getTemplateRow, latestVersionOf, listTemplates, loadTemplateVersion, newTemplateId,
    parseTemplate, toSummary, BUILTIN_FILES, type TemplateRow,
} from '../services/templates';
import { BUILTIN_TEMPLATE_IDS } from '@tavern/shared';

/**
 * Spielvorlagen verwalten (Reiter „Spielvorlagen“ auf der Startseite).
 * Lesen: mitgelieferte Vorlagen alle, eigene der Ersteller. Anlegen: globale Rolle `dm`.
 * Ändern/Veröffentlichen/Löschen: nur der Ersteller (mitgelieferte sind schreibgeschützt).
 * Ein Entwurf wird beim Speichern nur strukturell geprüft, beim Veröffentlichen zusätzlich inhaltlich (`validateTemplate`).
 */
const r = documentedRouter('/templates', { tags: ['Templates'] });

async function detail(row: TemplateRow, username: string) {
    const editable = !row.builtin && row.creatorUsername === username;
    const [versions]: any = await mainPool.execute('SELECT version, publishedAt FROM TemplateVersions WHERE templateId = ? ORDER BY version', [row.id]);
    const latest = versions.length ? Number(versions[versions.length - 1].version) : null;
    const published = latest ? (await loadTemplateVersion(row.id, latest)).template : null;
    return {
        ...toSummary({ ...row, latestVersion: latest }),
        draft: editable ? parseJson(row.draft, null) : null,
        versions: versions.map((v: any) => ({ version: Number(v.version), publishedAt: Number(v.publishedAt) })),
        published,
        editable,
    };
}

r.get('/', {
    summary: 'Vorlagen (mitgelieferte und eigene)',
    response: { schema: schemas.TemplateSummary.array() },
}, async (req, res) => {
    res.json(await listTemplates(req.user!.username));
});

r.post('/', {
    summary: 'Vorlage anlegen',
    description: 'Nur globale Rolle `dm`. Leer (Kopie der leeren Vorlage), als Kopie (`copyFrom`, neueste veröffentlichte Version) oder aus importiertem JSON (`template`). Ergebnis ist ein Entwurf.',
    body: createTemplateSchema,
    response: { status: 201, schema: schemas.TemplateDetail },
    errors: [403],
    middleware: [requireDmRole],
}, async (req, res) => {
    const input = req.body as z.output<typeof createTemplateSchema>;
    const username = req.user!.username;
    let template: GameTemplate;
    if (input.template !== undefined) {
        template = parseTemplate(input.template);
    } else {
        const sourceId = input.copyFrom ?? BUILTIN_TEMPLATE_IDS.empty;
        const source = await getTemplateRow(sourceId);
        assertCanReadTemplate(source, username);
        template = JSON.parse(JSON.stringify((await loadTemplateVersion(sourceId)).template));
    }
    template.meta = { ...template.meta, name: input.name };
    const id = await newTemplateId();
    const now = Date.now();
    await mainPool.execute(
        'INSERT INTO Templates (id, creatorUsername, name, builtin, `system`, draft, createdAt, updatedAt) VALUES (?, ?, ?, 0, ?, ?, ?, ?)',
        [id, username, input.name, template.meta.system ?? null, JSON.stringify(template), now, now]);
    logger.info('Template created', { templateId: id, username, copyFrom: input.copyFrom ?? null, imported: input.template !== undefined });
    res.status(201).json(await detail(await getTemplateRow(id), username));
});

r.post('/validate', {
    summary: 'Vorlage prüfen (ohne zu speichern)',
    description: 'Struktur (400 bei Fehlern) und Inhalt (Liste der Fehler und Warnungen).',
    body: saveTemplateDraftSchema,
    response: { schema: schemas.TemplateIssue.array() },
}, async (req, res) => {
    const template = parseTemplate((req.body as z.output<typeof saveTemplateDraftSchema>).template);
    res.json(validateTemplate(template));
});

r.get('/:templateId', {
    summary: 'Vorlage mit Versionen und Entwurf',
    description: 'Entwurf nur für den Ersteller.',
    response: { schema: schemas.TemplateDetail },
}, async (req, res) => {
    const { templateId } = req.params as { templateId: string };
    const row = await getTemplateRow(templateId);
    assertCanReadTemplate(row, req.user!.username);
    res.json(await detail(row, req.user!.username));
});

r.put('/:templateId/draft', {
    summary: 'Entwurf speichern',
    description: 'Nur der Ersteller. Struktur wird geprüft (400), der Name kommt aus `meta.name`.',
    body: saveTemplateDraftSchema,
    response: { schema: schemas.TemplateDetail },
    errors: [403],
}, async (req, res) => {
    const { templateId } = req.params as { templateId: string };
    const row = await getTemplateRow(templateId);
    assertCanEditTemplate(row, req.user!.username);
    const template = parseTemplate((req.body as z.output<typeof saveTemplateDraftSchema>).template);
    const json = JSON.stringify(template);
    if (json.length > 4_000_000) throw badRequest('Template too large.');
    const name = labelText(template.meta.name).slice(0, 255) || row.name;
    await mainPool.execute('UPDATE Templates SET draft = ?, name = ?, `system` = ?, updatedAt = ? WHERE id = ?',
        [json, name, template.meta.system ?? null, Date.now(), templateId]);
    res.json(await detail(await getTemplateRow(templateId), req.user!.username));
});

r.delete('/:templateId/draft', {
    summary: 'Entwurf verwerfen',
    description: 'Nur der Ersteller und nur, wenn es eine veröffentlichte Version gibt.',
    response: { schema: schemas.TemplateDetail },
    errors: [403, 409],
}, async (req, res) => {
    const { templateId } = req.params as { templateId: string };
    const row = await getTemplateRow(templateId);
    assertCanEditTemplate(row, req.user!.username);
    if (!(await latestVersionOf(templateId))) throw new HttpError(409, 'Template has no published version yet.');
    await mainPool.execute('UPDATE Templates SET draft = NULL, updatedAt = ? WHERE id = ?', [Date.now(), templateId]);
    res.json(await detail(await getTemplateRow(templateId), req.user!.username));
});

r.post('/:templateId/publish', {
    summary: 'Entwurf als neue Version veröffentlichen',
    description: 'Nur der Ersteller. 400, wenn die Prüfung Fehler findet (Warnungen sind erlaubt). Kampagnen bleiben auf ihrer Version und sehen einen Update-Hinweis.',
    response: { status: 201, schema: schemas.TemplateDetail },
    errors: [403, 409],
}, async (req, res) => {
    const { templateId } = req.params as { templateId: string };
    const row = await getTemplateRow(templateId);
    assertCanEditTemplate(row, req.user!.username);
    if (!row.draft) throw new HttpError(409, 'Nothing to publish.');
    const template = parseTemplate(parseJson(row.draft, null));
    const errors = validateTemplate(template).filter(i => i.level === 'error');
    if (errors.length) throw badRequest(`Template has ${errors.length} error(s): ${errors.slice(0, 3).map(e => `${e.path}: ${e.message}`).join('; ')}`);
    const version = ((await latestVersionOf(templateId)) ?? 0) + 1;
    await mainPool.execute('INSERT INTO TemplateVersions (templateId, version, json, publishedAt) VALUES (?, ?, ?, ?)',
        [templateId, version, JSON.stringify(template), Date.now()]);
    await mainPool.execute('UPDATE Templates SET draft = NULL, updatedAt = ? WHERE id = ?', [Date.now(), templateId]);
    logger.info('Template published', { templateId, version, username: req.user!.username });
    res.status(201).json(await detail(await getTemplateRow(templateId), req.user!.username));
});

r.get('/:templateId/versions/:version', {
    summary: 'Veröffentlichte Version (Export als JSON)',
    response: { schema: schemas.TemplateVersion },
}, async (req, res) => {
    const { templateId, version } = req.params as { templateId: string; version: string };
    const row = await getTemplateRow(templateId);
    assertCanReadTemplate(row, req.user!.username);
    const v = Number(version);
    if (!Number.isInteger(v) || v < 1) throw badRequest('Invalid version.');
    const loaded = await loadTemplateVersion(templateId, v);
    res.json({ templateId, version: loaded.version, template: loaded.template });
});

r.delete('/:templateId', {
    summary: 'Vorlage löschen',
    description: 'Nur der Ersteller. 409, solange eine eigene Kampagne die Vorlage nutzt. Mitgelieferte Vorlagen lassen sich nicht löschen.',
    response: { status: 204 },
    errors: [403, 409],
}, async (req, res) => {
    const { templateId } = req.params as { templateId: string };
    const username = req.user!.username;
    const row = await getTemplateRow(templateId);
    assertCanEditTemplate(row, username);
    if (BUILTIN_FILES[templateId]) throw new HttpError(403, 'Built-in templates cannot be deleted.');

    // Nutzung prüfen: Kampagnen des Erstellers (nur er kann die Vorlage einer Kampagne zuweisen) – DM-Regel
    const [campaigns]: any = await mainPool.execute('SELECT id, grimoireId FROM Campaigns WHERE creatorUsername = ? AND grimoireId IS NOT NULL', [username]);
    const byGrimoire = new Map<string, string[]>();
    for (const c of campaigns) byGrimoire.set(c.grimoireId, [...(byGrimoire.get(c.grimoireId) ?? []), c.id]);
    for (const [grimoireId, ids] of byGrimoire) {
        try {
            const pool = await getGrimoirePoolUnchecked(grimoireId);
            const [used]: any = await pool.execute(`SELECT COUNT(*) AS n FROM Campaigns WHERE templateId = ? AND id IN (${placeholders(ids)})`, [templateId, ...ids]);
            if (Number(used[0]?.n) > 0) throw new HttpError(409, 'Template is used by a campaign.');
        } catch (error) {
            if (error instanceof HttpError) throw error;
            logger.warn('Could not check template usage in grimoire', { grimoireId, error, requestId: req.requestId });
        }
    }
    await mainPool.execute('DELETE FROM Templates WHERE id = ?', [templateId]);
    logger.info('Template deleted', { templateId, username });
    res.status(204).end();
});

export default r.router;
