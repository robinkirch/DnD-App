'use client';

import { useEffect, useState } from 'react';
import { Flame, Trash2, X } from 'lucide-react';
import type { MapLight } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

/** Höchstwert der Regler je Einheit; größere Werte gehen über das Zahlenfeld. */
const SLIDER_MAX: Record<string, { max: number; step: number }> = { m: { max: 30, step: 0.5 }, ft: { max: 100, step: 5 } };

/**
 * Radius als Regler + Zahl. Beim Ziehen nur lokal (`onLive`, Ringe auf der Karte folgen sofort), gespeichert wird beim Loslassen.
 * Die Zahl gilt erst beim Verlassen des Feldes (oder Enter), sonst ginge jeder Tastendruck an den Server.
 */
function RadiusField({ id, label, value, unit, onLive, onChange, testId }: {
    id: string; label: string; value: number; unit: string; onLive: (value: number) => void; onChange: (value: number) => void; testId: string;
}) {
    const [text, setText] = useState(String(value));
    const [draft, setDraft] = useState<number | null>(null);
    useEffect(() => { setText(String(value)); }, [value]);
    const { max, step } = SLIDER_MAX[unit] ?? SLIDER_MAX.m;
    const commitText = () => {
        const n = Number(text.replace(',', '.'));
        if (Number.isFinite(n) && n >= 0 && n !== value) onChange(Math.round(n * 10) / 10);
        else setText(String(value));
    };
    // Die Vorschau hat `value` beim Ziehen schon geändert, deshalb immer speichern, wenn gezogen wurde
    const commitSlider = () => { if (draft !== null) onChange(draft); setDraft(null); };
    const shown = draft ?? value;
    return (
        <div className="space-y-1">
            <Label htmlFor={id}>{label}</Label>
            <div className="flex items-center gap-2">
                <input type="range" min={0} max={Math.max(max, value)} step={step} value={shown} aria-label={label}
                    onChange={e => { const v = Number(e.target.value); setDraft(v); setText(String(v)); onLive(v); }}
                    onPointerUp={commitSlider} onKeyUp={commitSlider} onBlur={commitSlider}
                    className="min-w-0 flex-1 accent-primary" data-testid={`${testId}-slider`} />
                <Input id={id} inputMode="decimal" className="h-8 w-16 px-2" value={text} onChange={e => setText(e.target.value)} onBlur={commitText}
                    onKeyDown={e => { if (e.key === 'Enter') commitText(); }} data-testid={testId} />
            </div>
        </div>
    );
}

/**
 * Ausgewählte Lichtquelle (nur DM): an/aus, Radien für hell und dämmrig (Einheit der Karte), entfernen.
 * Dämmrig ist der Übergang vom Grau der Dunkelsicht zum warmen Gold; ein dämmriger Radius kleiner als der helle wird angehoben.
 */
export function LightPanel({ light, unit, onLive, onChange, onDelete, onClose }: {
    light: MapLight;
    unit: string;
    /** Nur anzeigen (Regler wird gezogen), nicht speichern. */
    onLive: (light: MapLight) => void;
    onChange: (light: MapLight) => void;
    onDelete: () => void;
    onClose: () => void;
}) {
    const { t } = useI18n();
    return (
        <div className="space-y-3 rounded-lg border bg-card p-3 text-sm shadow-sm" data-testid="light-panel" data-light={light.id}>
            <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-2 font-semibold"><Flame className="h-4 w-4" />{t('Light source')}</p>
                <button type="button" onClick={onClose} aria-label={t('Close')} className="rounded p-1 hover:bg-muted"><X className="h-4 w-4" /></button>
            </div>
            <label className="flex items-center gap-2">
                <Switch checked={light.on} onCheckedChange={on => onChange({ ...light, on })} data-testid="light-on" />
                {light.on ? t('On') : t('Off')}
            </label>
            <div className="space-y-2">
                <RadiusField id="light-bright" label={`${t('Bright')} (${unit})`} value={light.bright} unit={unit} testId="light-bright"
                    onLive={bright => onLive({ ...light, bright, dim: Math.max(bright, light.dim) })}
                    onChange={bright => onChange({ ...light, bright, dim: Math.max(bright, light.dim) })} />
                <RadiusField id="light-dim" label={`${t('Dim light')} (${unit})`} value={light.dim} unit={unit} testId="light-dim"
                    onLive={dim => onLive({ ...light, dim: Math.max(dim, light.bright) })}
                    onChange={dim => onChange({ ...light, dim: Math.max(dim, light.bright) })} />
            </div>
            <p className="text-xs text-muted-foreground">{t('Players do not see light sources. Light only helps tokens that look at it within their sight range.')}</p>
            <Button size="sm" variant="outline" className="w-full text-destructive" onClick={onDelete} data-testid="light-delete"><Trash2 className="mr-2 h-4 w-4" />{t('Remove light source')}</Button>
        </div>
    );
}
