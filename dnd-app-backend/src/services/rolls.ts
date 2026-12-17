import { randomInt } from 'node:crypto';
import { DiceError, FormulaError, computeSheet, resolveRollSource, rollCheck, rollDice, scopeFromSheet, type RollSource } from '@tavern/shared';
import type { CampaignContext } from '../campaignAccess';
import { badRequest } from '../httpError';
import { customLogger, userRef } from '../logService';
import { generateId, type User } from '../util';
import { characterDataOf, loadCampaignTemplate, loadEquipped, loadSpell, serverRng } from './templates';

/** Werte der Spalte `Rolls.hidden`. `SECRET` = „?“-Wurf: alle sehen ihn, das Ergebnis nur der DM. */
export const HIDDEN = 1;
export const SECRET = 2;

/** Engine-Fehler (Formel/Würfel) → 400 mit verständlicher Meldung. */
export function engine<T>(fn: () => T): T {
    try {
        return fn();
    } catch (error) {
        if (error instanceof FormulaError || error instanceof DiceError) throw badRequest(error.message);
        throw error;
    }
}

export interface RollOptions { source: RollSource; variant?: string | null; target?: number | null; hidden?: boolean; secret?: boolean }

/**
 * Für einen Charakter würfeln (Server rechnet Bonus und Probe aus dem Bogen) und den Wurf speichern.
 * Offene Würfe stehen im Protokoll. Den Live-Hinweis `rolls` (mit `id`) sendet die Route.
 */
export async function performRoll(ctx: CampaignContext, character: User, input: RollOptions): Promise<{ id: string; total: number; bonus: number | null }> {
    const t = await loadCampaignTemplate(ctx);
    const language = t.template.meta.locale ?? 'de';
    const { data } = await characterDataOf(ctx.pool, character.id, t.template);
    const equipped = await loadEquipped(ctx.pool, ctx.campaignId, character.id, t.templateId);
    const sheet = computeSheet(t.template, data, equipped, language);
    const spell = input.source.type === 'spell' ? await loadSpell(ctx.pool, t.templateId, input.source.spell) : null;
    const resolved = engine(() => resolveRollSource(t.template, sheet, input.source, equipped, language, spell));

    let dice: string;
    let total: number;
    let outcome: { label: string; tone: string } | null = null;
    let detail: unknown;
    if (resolved.check) {
        const result = engine(() => rollCheck(t.template, resolved.check!, { value: resolved.value ?? 0, bonus: resolved.bonus ?? 0, target: input.target ?? null },
            serverRng, input.variant ?? resolved.variant ?? null, language, scopeFromSheet(t.template, sheet)));
        dice = result.dice;
        total = result.total;
        outcome = result.outcome;
        detail = { check: result.check, variant: result.variant, bonus: resolved.bonus ?? 0, value: resolved.value ?? 0, target: input.target ?? null, roll: result.roll };
    } else {
        const roll = engine(() => rollDice(resolved.dice!, serverRng));
        dice = roll.expression;
        total = roll.total;
        detail = { roll };
    }

    const id = await generateId();
    await ctx.pool.execute(
        `INSERT INTO Rolls (id, campaignId, userId, characterUserId, label, dice, total, outcome, tone, detail, hidden, createdAt, seed)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, ctx.campaignId, ctx.user.id, character.id, resolved.label.slice(0, 255), dice.slice(0, 255), Math.round(total),
            outcome?.label.slice(0, 255) ?? null, outcome?.tone ?? null, JSON.stringify(detail), input.secret ? SECRET : input.hidden ? HIDDEN : 0, Date.now(), randomInt(0, 2 ** 31)]);
    if (!input.hidden && !input.secret) {
        const forOther = character.id !== ctx.user.id ? ` (${userRef(character.id)})` : '';
        await customLogger({
            level: 'info',
            message: `${userRef(ctx.user.id)}${forOther} rolled ${resolved.label}: ${dice} = ${Math.round(total)}${outcome ? ` – ${outcome.label}` : ''}`,
            user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId,
        });
    }
    return { id, total, bonus: resolved.check ? resolved.bonus ?? 0 : null };
}
