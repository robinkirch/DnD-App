'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { DEFAULT_MAP_STAMP_SIZE, MAP_STAMPS, MAP_STAMP_SIZE_MAX, MAP_STAMP_SIZE_MIN, type MapStamp } from '@tavern/shared';
import type { MapInfo } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { errorText } from '@/lib/api-error';
import { uploadMapImage } from '@/lib/data-service';
import { useQuestboards } from '@/lib/queries';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MapCanvas, type SamplePlayer, type StampSample } from './map-canvas';
import { STAMP_LABELS, StampIcon } from './stamps';

/** Diese Formate gehen unverändert an den Server (Original bleibt erhalten). */
const ORIGINAL_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/tiff', 'image/gif']);

/** Andere Formate (z. B. SVG) im Browser in WebP umrechnen, längste Kante höchstens 4096 px. */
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
export function MapFormDialog({ campaignId, open, onOpenChange, map, samplePlayer, onSubmit }: {
    campaignId: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Vorhandene Karte = bearbeiten. */
    map: MapInfo | null;
    /** Figur für die Vorschau der Stempelgröße. */
    samplePlayer?: SamplePlayer;
    onSubmit: (input: { name: string; image?: string; uploadId?: string; hidden?: boolean; fog?: boolean; stampSize: number | null; questBoardIds: string[]; openEditor: boolean }) => Promise<void>;
}) {
    const { t } = useI18n();
    const [name, setName] = useState('');
    const [file, setFile] = useState<File | null>(null);
    const [hidden, setHidden] = useState(false);
    const [fog, setFog] = useState(false);
    // Neue Karte: danach gleich im Karteneditor öffnen (Maßstab, Raster, Wände)
    const [openEditor, setOpenEditor] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    /** Hochladen in Prozent; danach rechnet der Server noch die Vorschau. */
    const [progress, setProgress] = useState<number | null>(null);
    const [boardIds, setBoardIds] = useState<string[]>([]);
    const boards = useQuestboards(campaignId, open);
    // Stempelgröße: Muster-Figur auf der Vorschau (neue Karte: an, vorhandene ohne Größe: aus)
    const [scaled, setScaled] = useState(true);
    const [sample, setSample] = useState<StampSample>({ x: 0.4, y: 0.4, size: DEFAULT_MAP_STAMP_SIZE });
    const [fileUrl, setFileUrl] = useState<string | null>(null);
    useEffect(() => {
        if (!file) { setFileUrl(null); return; }
        const url = URL.createObjectURL(file);
        setFileUrl(url);
        return () => URL.revokeObjectURL(url);
    }, [file]);
    const preview = fileUrl ?? map?.image ?? null;

    useEffect(() => {
        if (!open) return;
        setName(map?.name ?? ''); setFile(null); setHidden(false); setFog(false); setOpenEditor(!map); setError(null); setBusy(false); setBoardIds(map?.questBoardIds ?? []);
        setScaled(!map || map.stampSize !== null);
        setSample({ x: 0.4, y: 0.4, size: map?.stampSize ?? DEFAULT_MAP_STAMP_SIZE });
        // Nur beim Öffnen bzw. für eine andere Karte: die regelmäßige Abfrage darf Eingaben nicht zurücksetzen
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, map?.id]);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!name.trim()) { setError(t('Please enter a name.')); return; }
        if (!map && !file) { setError(t('Please choose an image.')); return; }
        setBusy(true); setError(null);
        try {
            const original = !!file && ORIGINAL_TYPES.has(file.type);
            setProgress(original ? 0 : null);
            const uploadId = original ? (await uploadMapImage(campaignId, file, setProgress)).uploadId : undefined;
            const image = file && !original ? await mapImageToDataUri(file) : undefined;
            const known = new Set((boards.data ?? []).map(b => b.id));
            await onSubmit({ name: name.trim(), image, uploadId, stampSize: scaled ? sample.size : null, questBoardIds: boardIds.filter(id => known.has(id)), openEditor, ...(map ? {} : { hidden, fog }) });
            onOpenChange(false);
        } catch (err) {
            setError(errorText(err) ?? t('Error'));
        } finally {
            setBusy(false);
            setProgress(null);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-[720px]" data-testid="map-form-dialog">
                <form onSubmit={submit} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle className="font-headline">{map ? t('Edit map') : t('Add map')}</DialogTitle>
                        <DialogDescription>{t('Upload an image of your map (e.g. world map, city map). It is kept in its original size, so you can zoom in as far as it has detail.')}</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-1">
                        <Label htmlFor="map-name">{t('Name')}</Label>
                        <Input id="map-name" value={name} maxLength={100} onChange={e => setName(e.target.value)} data-testid="map-name" />
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor="map-file">{map ? t('Replace image (optional)') : t('Image')}</Label>
                        <Input id="map-file" type="file" accept="image/*" onChange={e => setFile(e.target.files?.[0] ?? null)} data-testid="map-file" />
                    </div>
                    {preview && (
                        <div className="space-y-2">
                            <label className="flex items-center gap-2 text-sm font-medium">
                                <Checkbox checked={scaled} onCheckedChange={v => setScaled(v === true)} data-testid="map-stamps-scaled" />
                                {t('Fit the stamp size to the map')}
                            </label>
                            {scaled ? (
                                <>
                                    <p className="text-xs text-muted-foreground">{t('Drag the token to a suitable spot and pull the red dot until it fits, e.g. one square of the grid. Zoom with the mouse wheel or the buttons.')}</p>
                                    <MapCanvas key={fileUrl ?? map?.id} imageUrl={preview} tiles={fileUrl ? null : map?.tiles} markers={[]} onSelect={() => {}} onMove={() => {}} sample={sample} samplePlayer={samplePlayer} onSample={setSample} className="h-[min(44dvh,400px)]" />
                                    <StampsAcross size={sample.size} onChange={size => setSample(prev => ({ ...prev, size }))} />
                                </>
                            ) : <p className="text-xs text-muted-foreground">{t('Stamps keep the same size on the screen, no matter how far you zoom.')}</p>}
                        </div>
                    )}
                    {!map && (
                        <div className="space-y-2">
                            <label className="flex items-center gap-2 text-sm">
                                <Checkbox checked={hidden} onCheckedChange={v => setHidden(v === true)} data-testid="map-hidden" />
                                {t('Hidden from players for now')}
                            </label>
                            <label className="flex items-center gap-2 text-sm">
                                <Checkbox checked={fog} onCheckedChange={v => setFog(v === true)} data-testid="map-fog-start" />
                                {t('Start with fog of war (everything covered)')}
                            </label>
                            <label className="flex items-center gap-2 text-sm">
                                <Checkbox checked={openEditor} onCheckedChange={v => setOpenEditor(v === true)} data-testid="map-open-editor" />
                                {t('Then open the map editor (scale, grid, walls)')}
                            </label>
                        </div>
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
                    {progress !== null && (
                        <div className="space-y-1" data-testid="map-upload-progress" data-percent={progress}>
                            <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary transition-[width]" style={{ width: `${progress}%` }} /></div>
                            <p className="text-xs text-muted-foreground" role="status">{progress < 100 ? t('Uploading: {{percent}} %', { percent: String(progress) }) : t('The server is preparing the map …')}</p>
                        </div>
                    )}
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t('Cancel')}</Button>
                        <Button type="submit" disabled={busy} data-testid="map-form-submit">{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t('Save')}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

/** Stempelgröße als Zahl: so viele Stempel passen nebeneinander auf die Karte (bei Kampfkarten = Felder in der Breite). */
function StampsAcross({ size, onChange }: { size: number; onChange: (size: number) => void }) {
    const { t } = useI18n();
    const [draft, setDraft] = useState<string | null>(null);
    return (
        <div className="flex items-center gap-2 text-sm">
            <Label htmlFor="map-stamps-across" className="font-normal">{t('Stamps side by side across the map (grid squares)')}</Label>
            <Input id="map-stamps-across" type="number" step="any" min={1 / MAP_STAMP_SIZE_MAX} max={1 / MAP_STAMP_SIZE_MIN} className="h-8 w-24" data-testid="map-stamps-across"
                value={draft ?? String(Math.round(10 / size) / 10)} onBlur={() => setDraft(null)}
                onChange={e => {
                    setDraft(e.target.value);
                    const next = 1 / Number(e.target.value);
                    if (next >= MAP_STAMP_SIZE_MIN && next <= MAP_STAMP_SIZE_MAX) onChange(next);
                }} />
        </div>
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
