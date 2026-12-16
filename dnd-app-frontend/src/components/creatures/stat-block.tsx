'use client';

import { Fragment, type ReactNode } from 'react';
import { checkDice, statTextParts, type CreatureValues } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { thumbnailUrl } from '@/lib/image-url';
import { handleImageError } from '@/lib/image-expiry';

/** Würfeln aus dem Wertekasten: Notation und wofür. Ohne `onRoll` ist alles nur Text. */
export type StatRoll = (dice: string, what: string) => void;

const signed = (value: number) => (value < 0 ? `−${Math.abs(value)}` : `+${value}`);
/** Kopfwerte, in denen „Heimlichkeit +6“ ein Wurf ist. */
const CHECK_FACTS = /^(skills|fertigkeiten|saving throws|rettungswürfe)$/i;
const ROLL = 'rounded-sm font-semibold text-primary underline decoration-dotted underline-offset-2 hover:bg-primary/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary';

/** Würfelbare Stelle im Text. */
function Roll({ dice, what, onRoll, children }: { dice: string; what: string; onRoll?: StatRoll; children: ReactNode }) {
    const { t } = useI18n();
    if (!onRoll) return <>{children}</>;
    return (
        <button type="button" className={ROLL} onClick={() => onRoll(dice, what)} title={`${what} · ${t('Roll {{dice}}', { dice })}`} data-testid="stat-roll" data-dice={dice}>{children}</button>
    );
}

const RollText = ({ text, what, checks, onRoll }: { text: string; what: string; checks?: boolean; onRoll?: StatRoll }) => (
    <>{statTextParts(text, { checks }).map((part, i) => ('dice' in part
        ? <Roll key={i} dice={part.dice} what={what} onRoll={onRoll}>{part.text}</Roll>
        : <Fragment key={i}>{part.text}</Fragment>))}</>
);

const Check = ({ value, what, onRoll }: { value: number; what: string; onRoll?: StatRoll }) => <Roll dice={checkDice(value)} what={what} onRoll={onRoll}>{signed(value)}</Roll>;
const Fact = ({ label, children }: { label: string; children: ReactNode }) => <div><dt className="inline font-bold">{label}</dt> <dd className="inline">{children}</dd></div>;

/** Wertekasten eines Monsters (nur für den DM). */
export function StatBlock({ creature, onRoll }: { creature: CreatureValues & { image?: string | null }; onRoll?: StatRoll }) {
    const { t } = useI18n();
    const ruled = 'border-t border-primary/40 pt-2';
    const heading = 'mb-1 font-headline text-base font-bold text-primary';
    const speedInFacts = creature.facts.some(f => /^(speed|bewegung|bewegungsrate)$/i.test(f.label));
    return (
        <article className="space-y-2 text-sm leading-snug" data-testid="stat-block" data-name={creature.name}>
            <header className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                    <h3 className="font-headline text-xl font-bold leading-tight text-primary">{creature.name}</h3>
                    {creature.kind && <p className="italic">{creature.kind}</p>}
                    {creature.alias && <p className="text-xs text-muted-foreground">{t('Players see: {{name}}', { name: creature.alias })}</p>}
                </div>
                {creature.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={thumbnailUrl(creature.image)} alt="" className="h-16 w-16 shrink-0 rounded-md border object-cover" onError={handleImageError} />
                )}
            </header>
            <dl className={ruled}>
                {(creature.hitPoints !== null || creature.hitDice) && (
                    <Fact label={t('Hit points')}>{creature.hitPoints} {creature.hitDice && <>(<Roll dice={creature.hitDice} what={t('Hit points')} onRoll={onRoll}>{creature.hitDice}</Roll>)</>}</Fact>
                )}
                {creature.initiativeBonus !== null && <Fact label={t('Initiative')}><Check value={creature.initiativeBonus} what={t('Initiative')} onRoll={onRoll} /></Fact>}
                {creature.speed && !speedInFacts && <Fact label={t('Speed per turn')}>{creature.speed.distance} {creature.speed.unit}</Fact>}
                {creature.facts.map((f, i) => <Fact key={i} label={f.label}><RollText text={f.value} what={f.label} checks={CHECK_FACTS.test(f.label)} onRoll={onRoll} /></Fact>)}
            </dl>
            {creature.abilities.length > 0 && (
                <div className={`${ruled} grid grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))] gap-1`} data-testid="stat-abilities">
                    {creature.abilities.map((a, i) => (
                        <div key={i} className="rounded border bg-muted/40 px-1 py-0.5 text-center">
                            <p className="text-xs font-bold uppercase">{a.label} {a.score !== null && <span className="text-base">{a.score}</span>}</p>
                            {(a.mod !== null || a.save !== null) && (
                                <p className="flex justify-center gap-2 text-xs">
                                    {a.mod !== null && <Check value={a.mod} what={t('{{name}}: check', { name: a.label })} onRoll={onRoll} />}
                                    {a.save !== null && <span>{t('stat_save_short')} <Check value={a.save} what={t('{{name}}: saving throw', { name: a.label })} onRoll={onRoll} /></span>}
                                </p>
                            )}
                        </div>
                    ))}
                </div>
            )}
            {creature.sections.map((section, i) => (
                <section key={i} className={ruled}>
                    {section.title && <h4 className={heading}>{section.title}</h4>}
                    <div className="space-y-1.5">
                        {section.entries.map((entry, n) => (
                            <p key={n} className="whitespace-pre-line">
                                {entry.name && <b className="italic">{entry.name}. </b>}<RollText text={entry.text} what={entry.name || section.title} onRoll={onRoll} />
                            </p>
                        ))}
                    </div>
                </section>
            ))}
            {creature.notes && <section className={ruled}><h4 className={heading}>{t('Notes')}</h4><p className="whitespace-pre-line">{creature.notes}</p></section>}
        </article>
    );
}
