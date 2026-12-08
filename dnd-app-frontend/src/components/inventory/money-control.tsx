'use client';

import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { updatePlayerMoney } from '@/lib/data-service';
import { queryKeys } from '@/lib/queries';
import { errorText } from '@/lib/api-error';
import { useToast } from '@/hooks/use-toast';
import { useI18n } from '@/context/i18n-context';
import { formatCoins, type Coins } from './inventory-utils';

/** Wartezeit nach der letzten Änderung, bevor gespeichert wird. */
const SAVE_DELAY_MS = 1600;

/** Geldanzeige (Gold/Silber/Kupfer) mit +/- und Eingabe; speichert verzögert. */
export function MoneyControl({ campaignId, coins }: { campaignId: string; coins: Coins | null }) {
    const { t } = useI18n();
    const { toast } = useToast();
    const queryClient = useQueryClient();

    const [local, setLocal] = useState<Coins>(coins ?? { gold: 0, silver: 0, copper: 0 });
    const dirty = useRef(false);

    // Serverstand übernehmen, solange der User nichts Ungespeichertes eingegeben hat
    useEffect(() => {
        if (coins && !dirty.current) setLocal(coins);
    }, [coins?.gold, coins?.silver, coins?.copper]);

    useEffect(() => {
        if (!dirty.current) return;
        const timer = setTimeout(async () => {
            const value = formatCoins(local);
            try {
                await updatePlayerMoney(campaignId, value);
                queryClient.setQueryData(queryKeys.money(campaignId), (prev: { id: string; value: string } | undefined) =>
                    prev ? { ...prev, value } : prev);
                toast({ title: t('Money Added') });
            } catch (error) {
                toast({ title: t('Error'), description: errorText(error), variant: 'destructive' });
            } finally {
                dirty.current = false;
            }
        }, SAVE_DELAY_MS);
        return () => clearTimeout(timer);
    }, [local]);

    const change = (key: keyof Coins, value: number) => {
        dirty.current = true;
        setLocal(prev => ({ ...prev, [key]: Math.max(0, value) }));
    };

    const COINS: { key: keyof Coins; label: string; color: string }[] = [
        { key: 'gold', label: t('GoldLabel'), color: '#8a5a00' },
        { key: 'silver', label: t('SilverLabel'), color: '#55606b' },
        { key: 'copper', label: t('CopperLabel'), color: '#8c4a1c' },
    ];

    return (
        <div className="flex flex-col items-center justify-center border-r border-input px-2" data-tour="inventory-money">
            <p className="text-xs uppercase tracking-wider text-muted-foreground mt-1">{t('Money')}</p>
            <div className="flex items-center gap-1 mb-1">
                {COINS.map(({ key, label, color }) => (
                    <div key={key} className="flex flex-col items-center rounded border border-input overflow-hidden" style={{ borderColor: `${color}33` }}>
                        <button className="w-full text-xs text-muted-foreground hover:text-foreground transition-colors" onClick={() => change(key, local[key] + 1)}> + </button>
                        <div className="flex items-center px-1.5 gap-0.5">
                            <input
                                type="number"
                                aria-label={label}
                                className="w-7 bg-transparent text-right text-sm font-mono font-bold outline-none text-foreground [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                style={{ color }}
                                value={String(local[key])}
                                onChange={(e) => {
                                    // Leeres Feld = 0, damit man frei tippen kann
                                    const parsed = e.target.value === '' ? 0 : parseInt(e.target.value, 10);
                                    if (!isNaN(parsed)) change(key, parsed);
                                }}
                            />
                            <span className="inline-block text-xs font-black opacity-70" style={{ color }}>{label[0]}</span>
                        </div>
                        <button className="w-full text-xs text-muted-foreground hover:text-foreground transition-colors" onClick={() => change(key, local[key] - 1)}> − </button>
                    </div>
                ))}
            </div>
        </div>
    );
}
