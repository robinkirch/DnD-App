'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { MAP_STAMPS, type MapStamp } from '@tavern/shared';
import type { MapInfo } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { errorText } from '@/lib/api-error';
import { useQuestboards } from '@/lib/queries';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { STAMP_LABELS, StampIcon } from './stamps';

/** Bild im Browser verkleinern (längste Kante 4096 px) und als WebP schicken – große Karten passen so ins Upload-Limit. */
export function mapImageToDataUri(file: File, maxEdge = 4096): Promise<string> {
    return new Promise((resolve, reject) => {
        const img = document.createElement('img');
        const url = URL.createObjectURL(file);
        img.onload = () => {
            const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(img.naturalWidth * scale);
            canvas.height = Math.round(img.naturalHeight * scale);
            const ctx = canvas.getContext('2d');
            if (!ctx) { URL.revokeObjectURL(url); reject(new Error('Canvas not available')); return; }
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            URL.revokeObjectURL(url);
            const webp = canvas.toDataURL('image/webp', 0.9);
            resolve(webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.9));
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image could not be read')); };
        img.src = url;
    });
}

/** Karte anlegen (Name + Bild + verborgen) oder ändern (Name, optional neues Bild); jeweils mit verknüpften Questbrettern. */
export function MapFormDialog({ campaignId, open, onOpenChange, map, onSubmit }: {
    campaignId: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Vorhandene Karte = bearbeiten. */
    map: MapInfo | null;
    onSubmit: (input: { name: string; image?: string; hidden?: boolean; questBoardIds: string[] }) => Promise<void>;
}) {
    const { t } = useI18n();
    const [name, setName] = useState('');
    const [file, setFile] = useState<File | null>(null);
    const [hidden, setHidden] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [boardIds, setBoardIds] = useState<string[]>([]);
    const boards = useQuestboards(campaignId, open);

    useEffect(() => {
        if (!open) return;
        setName(map?.name ?? ''); setFile(null); setHidden(false); setError(null); setBusy(false); setBoardIds(map?.questBoardIds ?? []);
    }, [open, map]);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!name.trim()) { setError(t('Please enter a name.')); return; }
        if (!map && !file) { setError(t('Please choose an image.')); return; }
        setBusy(true); setError(null);
        try {
            const image = file ? await mapImageToDataUri(file) : undefined;
            const known = new Set((boards.data ?? []).map(b => b.id));
            await onSubmit({ name: name.trim(), image, questBoardIds: boardIds.filter(id => known.has(id)), ...(map ? {} : { hidden }) });
            onOpenChange(false);
        } catch (err) {
            setError(errorText(err) ?? t('Error'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-[460px]" data-testid="map-form-dialog">
                <form onSubmit={submit} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle className="font-headline">{map ? t('Edit map') : t('Add map')}</DialogTitle>
                        <DialogDescription>{t('Upload an image of your map (e.g. world map, city map). Large images are reduced to 4096 px.')}</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-1">
                        <Label htmlFor="map-name">{t('Name')}</Label>
                        <Input id="map-name" value={name} maxLength={100} onChange={e => setName(e.target.value)} data-testid="map-name" />
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor="map-file">{map ? t('Replace image (optional)') : t('Image')}</Label>
                        <Input id="map-file" type="file" accept="image/*" onChange={e => setFile(e.target.files?.[0] ?? null)} data-testid="map-file" />
                    </div>
                    {!map && (
                        <label className="flex items-center gap-2 text-sm">
                            <Checkbox checked={hidden} onCheckedChange={v => setHidden(v === true)} data-testid="map-hidden" />
                            {t('Hidden from players for now')}
                        </label>
                    )}
                    {(boards.data ?? []).length > 0 && (
                        <fieldset className="space-y-1">
                            <legend className="text-sm font-medium">{t('Questboards on this map')}</legend>
                            <p className="text-xs text-muted-foreground">{t('Their quests can be marked on the map, and the boards link to the map.')}</p>
                            <div className="grid max-h-40 grid-cols-2 gap-1.5 overflow-y-auto pt-1">
                                {(boards.data ?? []).map(b => (
                                    <label key={b.id} className="flex items-center gap-2 text-sm">
                                        <Checkbox checked={boardIds.includes(b.id)} data-testid="map-board-option"
                                            onCheckedChange={v => setBoardIds(prev => (v === true ? [...prev, b.id] : prev.filter(id => id !== b.id)))} />
                                        {b.cityName}
                                    </label>
                                ))}
                            </div>
                        </fieldset>
                    )}
                    {error && <p className="text-sm font-medium text-destructive" role="alert" data-testid="map-form-error">{error}</p>}
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t('Cancel')}</Button>
                        <Button type="submit" disabled={busy} data-testid="map-form-submit">{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t('Save')}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

/** DM: welche Stempel Spieler setzen dürfen (keiner = Spieler setzen keine Markierungen). */
export function PlayerStampsDialog({ open, onOpenChange, value, onSave }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    value: MapStamp[];
    onSave: (stamps: MapStamp[]) => Promise<void>;
}) {
    const { t } = useI18n();
    const [selected, setSelected] = useState<MapStamp[]>(value);
    const [busy, setBusy] = useState(false);
    useEffect(() => { if (open) setSelected(value); }, [open, value]);
    const toggle = (stamp: MapStamp, on: boolean) => setSelected(prev => (on ? [...prev, stamp] : prev.filter(s => s !== stamp)));

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-[460px]" data-testid="map-stamps-dialog">
                <DialogHeader>
                    <DialogTitle className="font-headline">{t('Stamps for players')}</DialogTitle>
                    <DialogDescription>{t('Players may place these stamps and change their own markers. Without a stamp they can only look.')}</DialogDescription>
                </DialogHeader>
                <div className="grid grid-cols-2 gap-2">
                    {MAP_STAMPS.map(stamp => (
                        <label key={stamp} className="flex items-center gap-2 rounded-md border p-2 text-sm">
                            <Checkbox checked={selected.includes(stamp)} onCheckedChange={v => toggle(stamp, v === true)} data-testid={`map-stamp-${stamp}`} />
                            <StampIcon stamp={stamp} size={24} />
                            {t(STAMP_LABELS[stamp])}
                        </label>
                    ))}
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>{t('Cancel')}</Button>
                    <Button disabled={busy} data-testid="map-stamps-save" onClick={async () => {
                        setBusy(true);
                        try { await onSave(selected); onOpenChange(false); } finally { setBusy(false); }
                    }}>{t('Save')}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
