'use client';

import { useId, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n, type TranslationKey } from '@/context/i18n-context';
import { FREE_STORAGE_GB, HOSTED_GRIMOIRE_PRICE, MAX_HOSTED, OWN_DATABASE_DISCOUNT, STORAGE_TIERS, normalizePlan, pricePlan, type PlanSelection } from '@/lib/pricing';
import { cn } from '@/lib/utils';

type Choice = Omit<PlanSelection, 'yearly'>;

const PRESETS: { label: TranslationKey; value: Choice }[] = [
    { label: 'Free plan', value: { paid: false, hosted: 1, ownDatabase: false, storageGb: 10 } },
    { label: 'Own database', value: { paid: true, hosted: 0, ownDatabase: true, storageGb: 10 } },
    { label: 'Three worlds', value: { paid: true, hosted: 3, ownDatabase: false, storageGb: 10 } },
    { label: 'Many maps', value: { paid: true, hosted: 3, ownDatabase: false, storageGb: 50 } },
];

/** Eurobetrag in der gewählten Sprache, ohne Nachkommastellen. */
export function useEuro() {
    const { language } = useI18n();
    return (value: number) => new Intl.NumberFormat(language, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(value);
}

function Option({ active, className, ...props }: { active: boolean } & React.ComponentProps<typeof Button>) {
    return <Button type="button" variant="outline" aria-pressed={active} className={cn('h-11 border-2 font-bold', active && 'border-primary bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground', className)} {...props} />;
}

function Question({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
    const id = useId();
    return (
        <div role="group" aria-labelledby={id} className="space-y-2.5">
            <p id={id} className="font-bold">{title}</p>
            <div className="flex flex-wrap items-center gap-2">{children}</div>
            <p className="text-sm text-muted-foreground">{hint}</p>
        </div>
    );
}

const Line = ({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) => (
    <div className={cn('flex justify-between gap-4', highlight && 'font-bold text-green-700 dark:text-green-400')}><dt>{label}</dt><dd className="whitespace-nowrap">{value}</dd></div>
);

/** Preisbaukasten: rechnet nur im Browser, gebucht wird nichts. */
export function PlanBuilder() {
    const { t } = useI18n();
    const euro = useEuro();
    const [plan, setPlan] = useState<PlanSelection>({ ...PRESETS[2].value, yearly: false });
    const change = (patch: Partial<PlanSelection>) => setPlan(p => normalizePlan({ ...p, ...patch }));
    const price = pricePlan(plan);
    // Mit mehreren Grimoires oder eigener Datenbank gilt immer der Spielleiter-Tarif
    const freePossible = plan.hosted === 1 && !plan.ownDatabase;
    const goFree = () => change({ paid: false, storageGb: 10 });

    return (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <section className="tv-sheet"><div className="space-y-7">
                <Question title={t('Quick start')} hint={t('You can change everything afterwards.')}>
                    {PRESETS.map(({ label, value }) => (
                        <Option key={label} active={(Object.keys(value) as (keyof Choice)[]).every(k => plan[k] === value[k])} onClick={() => change(value)}>{t(label)}</Option>
                    ))}
                </Question>
                <Question title={t('How many campaigns run at the same time?')} hint={t('As soon as you book anything, campaigns are unlimited.')}>
                    <Option active={!plan.paid} disabled={!freePossible} onClick={goFree}>{t('One campaign')}</Option>
                    <Option active={plan.paid} onClick={() => change({ paid: true })}>{t('As many as you like')}</Option>
                </Question>
                <Question title={t('How many grimoires should we host?')} hint={t('One is included. Each additional one costs {{price}} per month.', { price: euro(HOSTED_GRIMOIRE_PRICE) })}>
                    <Button type="button" variant="outline" size="icon" className="h-11 w-11" aria-label={t('One grimoire less')} disabled={plan.hosted <= (plan.ownDatabase ? 0 : 1)} onClick={() => change({ hosted: plan.hosted - 1 })}><Minus /></Button>
                    <output className="min-w-12 text-center text-2xl font-bold" data-testid="plan-hosted">{plan.hosted}</output>
                    <Button type="button" variant="outline" size="icon" className="h-11 w-11" aria-label={t('One grimoire more')} disabled={plan.hosted >= MAX_HOSTED} onClick={() => change({ hosted: plan.hosted + 1 })}><Plus /></Button>
                </Question>
                <Question
                    title={t('Do you want to use your own databases?')}
                    hint={plan.ownDatabase && plan.hosted > 0
                        ? t('Set the grimoires hosted by us to 0 to get the discount of {{price}} per month.', { price: euro(OWN_DATABASE_DISCOUNT) })
                        : t('Any number of grimoires on your own server. If all of them are there, you get a discount of {{price}} per month.', { price: euro(OWN_DATABASE_DISCOUNT) })}
                >
                    <Option active={!plan.ownDatabase} onClick={() => change({ ownDatabase: false })}>{t('No')}</Option>
                    <Option active={plan.ownDatabase} onClick={() => change({ ownDatabase: true })}>{t('Yes')}</Option>
                </Question>
                <Question title={t('How much space do you need for images?')} hint={t('One shared pool for all campaigns and grimoires. 10 GB is enough for at least 2,500 maps.')}>
                    <Option active={!plan.paid} disabled={!freePossible} onClick={goFree}>{FREE_STORAGE_GB} GB</Option>
                    {STORAGE_TIERS.map(({ gb }) => <Option key={gb} active={plan.paid && plan.storageGb === gb} onClick={() => change({ paid: true, storageGb: gb })}>{gb} GB</Option>)}
                </Question>
            </div></section>

            <div className="lg:sticky lg:top-24"><section className="tv-sheet">
                <span className="tv-pin" aria-hidden="true" />
                <h2 className="font-headline text-2xl font-bold">{plan.paid ? t('Game Master') : t('Adventurer')}</h2>
                <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                        <Option active={!plan.yearly} onClick={() => change({ yearly: false })}>{t('Monthly')}</Option>
                        <Option active={plan.yearly} onClick={() => change({ yearly: true })}>{t('Yearly')}</Option>
                    </div>
                    <p className="text-sm text-muted-foreground">{t('With yearly payment you only pay for 10 months.')}</p>
                </div>
                <p aria-live="polite" className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-headline text-5xl font-bold lining-nums" data-testid="plan-total">{euro(price.total)}</span>
                    <span className="text-muted-foreground">{plan.yearly ? t('per year, incl. VAT') : t('per month, incl. VAT')}</span>
                </p>
                <dl className="space-y-2.5 border-t pt-4 text-sm">
                    <Line label={t('Base price')} value={euro(price.base)} />
                    <Line label={t('Unlimited players')} value={euro(0)} />
                    {plan.hosted > 0 && <Line label={t('1 grimoire hosted by us')} value={euro(0)} />}
                    {price.extraGrimoires > 0 && <Line label={t('Additional grimoires: {{count}}', { count: price.extraGrimoires })} value={euro(price.grimoires)} />}
                    {plan.ownDatabase && <Line label={t('Grimoires on your own database')} value={euro(0)} />}
                    <Line label={t('{{gb}} GB for images', { gb: price.storageGb })} value={euro(price.storage)} />
                    {price.discount > 0 && <Line highlight label={t('Own database discount')} value={euro(-price.discount)} />}
                </dl>
                <Button type="button" className="w-full" disabled>{t('Booking coming soon')}</Button>
            </section></div>
        </div>
    );
}
