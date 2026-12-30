'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { computeSheet, trackLevelKey, trackValueKey } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { useCampaignTemplate, useCharacters } from '@/lib/queries';
import { thumbnailUrl } from '@/lib/image-url';
import { handleImageError } from '@/lib/image-expiry';
import { cn } from '@/lib/utils';
import { L, sheetEmblem, valueText, type Lang } from './sheet-utils';
import { TemplateIconView } from '@/components/templates/template-icon';

export interface PreviewValue { label: string; value: string }
export interface SheetPreview { values: PreviewValue[]; emblem: ReturnType<typeof sheetEmblem> }

/**
 * Ein, zwei Werte für die Miniatur, unabhängig vom System: die erste Fortschritts-Spur (Stufe bzw. ihr Wert, z. B. Ruhm)
 * und die erste Ressource (aktuell/Maximum, z. B. Trefferpunkte).
 */
export function useSheetPreview(campaignId: string, username: string | undefined): SheetPreview {
    const { language } = useI18n();
    const lang = language as Lang;
    const template = useCampaignTemplate(campaignId, !!username).data?.template;
    const record = (useCharacters(campaignId, !!username).data ?? []).find(c => c.username === username);
    return useMemo(() => {
        if (!template || !record) return { values: [], emblem: null };
        try {
            const sheet = computeSheet(template, record.data, record.equipped ?? [], lang);
            const out: PreviewValue[] = [];
            const track = template.progression?.find(p => trackLevelKey(p) || trackValueKey(p));
            const key = track ? trackLevelKey(track) ?? trackValueKey(track) : undefined;
            if (track && key) {
                const def = template.values?.find(v => v.key === key);
                out.push({ label: L(def?.label ?? track.label, lang), value: valueText(def, sheet.values[key]?.value, lang, template) });
            }
            const resource = template.resources?.[0];
            const state = resource ? sheet.resources[resource.key] : undefined;
            if (resource && state && !state.error) out.push({ label: L(resource.label, lang), value: `${state.current}/${state.max}` });
            return { values: out, emblem: sheetEmblem(template, record.data, lang) };
        } catch { return { values: [], emblem: null }; }
    }, [template, record, lang]);
}

/** Dauer, bis das Siegel aufgebrochen ist und das Fenster aufgeht (ms). */
const BREAK_MS = 520;

/**
 * Charakterbogen als Blatt auf dem Kartentisch: Pergament-Miniatur mit Bild, Name und ein, zwei Werten, versiegelt mit
 * rotem Wachs. Klick bricht das Siegel (Animation) und öffnet danach das Fenster; ist es zu, wird neu gesiegelt.
 * Maße in Tischeinheiten (füllt den Rahmen, den `MapCanvas` an der Stelle des Blatts setzt).
 */
export function TableSheetCard({ name, image, preview, open, onOpen }: {
    name: string;
    image?: string | null;
    preview: SheetPreview;
    open: boolean;
    onOpen: () => void;
}) {
    const { t } = useI18n();
    const [phase, setPhase] = useState<'sealed' | 'breaking' | 'open' | 'sealing'>(open ? 'open' : 'sealed');
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
    // Fenster zu → Siegel neu aufdrücken
    useEffect(() => {
        if (open) { setPhase('open'); return; }
        setPhase(p => (p === 'open' ? 'sealing' : p));
    }, [open]);
    useEffect(() => {
        if (phase !== 'sealing') return;
        timer.current = setTimeout(() => setPhase('sealed'), 420);
    }, [phase]);

    const click = () => {
        if (phase === 'breaking') return;
        if (open || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { onOpen(); return; }
        setPhase('breaking');
        timer.current = setTimeout(() => { onOpen(); }, BREAK_MS);
    };
    const shown = preview.values.slice(0, 2);
    const emblem = preview.emblem;
    const broken = phase === 'breaking' || phase === 'open';

    return (
        <button type="button" onClick={click} title={t('Open character sheet')} aria-label={t('Open character sheet')} aria-expanded={open}
            data-testid="map-table-sheet" data-phase={phase}
            className={cn('tk-sheet group relative block h-full w-full text-left outline-none', broken && 'tk-sheet-lifted')}>
            <span className="tk-sheet-paper absolute inset-0 flex flex-col gap-[8px] overflow-hidden rounded-[3px] px-[12px] py-[11px] text-[#3b2414]">
                {/* Bild statt des gezeichneten Kopfes, daneben der Name */}
                <span className="flex items-center gap-[9px] pr-[26px]">
                    <span className="relative shrink-0">
                        {image
                            // eslint-disable-next-line @next/next/no-img-element
                            ? <img src={thumbnailUrl(image)} alt="" draggable={false} className="h-[48px] w-[48px] rounded-full border-[3px] border-[#8d5a34] object-cover shadow-[0_2px_3px_rgb(60_30_10/.35)]" onError={handleImageError} />
                            : <span className="flex h-[48px] w-[48px] items-center justify-center rounded-full border-[3px] border-[#8d5a34] bg-[#ead3a4] font-headline text-[24px] font-bold">{(name || '?').slice(0, 1).toUpperCase()}</span>}
                        {/* Klassen-Medaillon als kleines Abzeichen am Bild, kein Ersatz dafür */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {emblem && (
                            <span className="absolute bottom-[-6px] left-[-8px] grid h-[24px] w-[24px] place-items-center overflow-hidden rounded-full bg-[#3a2414] text-[#f3c674] drop-shadow-[0_1px_2px_rgb(40_20_5/.5)]" title={emblem.label} data-testid="table-sheet-emblem">
                                <TemplateIconView icon={emblem.icon} title={emblem.label} className="h-full w-full [&:is(svg)]:h-[15px] [&:is(svg)]:w-[15px]" />
                            </span>
                        )}
                    </span>
                    <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 font-headline text-[16px] font-bold leading-[1.1]" data-testid="table-sheet-name">{name}</span>
                        <span className="mt-[4px] block h-[2px] w-full rounded bg-[#8a1c2b]/60" />
                    </span>
                </span>
                {/* Ein, zwei Werte statt leerer Zeilen */}
                <span className="grid flex-1 grid-cols-2 gap-[6px]">
                    {shown.map(v => (
                        <span key={v.label} className="flex min-w-0 flex-col items-center justify-center rounded-[3px] border border-[#8d5a34]/40 bg-[#fff8e6]/50 px-[3px]" data-testid="table-sheet-value">
                            <span className="max-w-full truncate text-[12px] leading-[1.2] text-[#6b4a2c]">{v.label}</span>
                            <b className="text-[20px] leading-[1.15] tabular-nums">{v.value}</b>
                        </span>
                    ))}
                    {shown.length === 0 && [0, 1].map(i => (
                        <span key={i} className="flex flex-col items-center justify-center gap-[5px] rounded-[3px] border border-[#8d5a34]/30">
                            <span className="h-[5px] w-[60%] rounded-full bg-[#3b2414]/15" /><span className="h-[9px] w-[40%] rounded-full bg-[#3b2414]/25" />
                        </span>
                    ))}
                </span>
            </span>
            {/* Wachssiegel: zwei Hälften, die beim Öffnen auseinanderbrechen */}
            <span className={cn('tk-seal absolute right-[-12px] top-[-12px] h-[44px] w-[44px]', `tk-seal-${phase}`)} aria-hidden="true">
                <span className="tk-seal-half tk-seal-l" />
                <span className="tk-seal-half tk-seal-r" />
                <span className="tk-seal-mark">{(name || '?').slice(0, 1).toUpperCase()}</span>
            </span>
        </button>
    );
}
