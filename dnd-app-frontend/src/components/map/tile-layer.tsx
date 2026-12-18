'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import { TILE_CLOSED, TILE_OPEN, fogTileState, tileGrid, tileLevelFor, tileLevelScale, type FogMask } from '@tavern/shared';
import type { MapInfo } from '@tavern/shared/schemas';
import { reportImageError } from '@/lib/image-expiry';

export type MapTiles = NonNullable<MapInfo['tiles']>;

/** Gleichzeitige Abrufe; mehr bremst nur die wichtigen Kacheln in der Mitte. */
const PARALLEL = 8;
/** Nach einem Fehlschlag erst nach dieser Zeit erneut versuchen. */
const RETRY_MS = 4_000;
const FOG_FILL = 'rgb(107,110,116)';

interface Loaded { state: string; bitmap: ImageBitmap; used: number }
interface Wanted { id: string; level: number; x: number; y: number; state: string; priority: number }

/**
 * Geladene Kacheln einer Karte (außerhalb von React). Je Stelle bleibt die zuletzt geladene Fassung stehen, bis die neue da ist –
 * so flackert beim Erkunden nichts. Entpackt wird im Hintergrund (`createImageBitmap`).
 */
class TileStore {
    private tiles = new Map<string, Loaded>();
    private loading = new Map<string, string>();
    private failed = new Map<string, number>();
    private wanted: Wanted[] = [];
    private clock = 0;
    private closed = false;
    /** Handys haben wenig Grafikspeicher: rund 1 MB je Kachel. */
    private readonly limit = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches ? 110 : 320;

    constructor(private readonly url: string, private readonly onChange: () => void) {}

    get(id: string): Loaded | undefined {
        const tile = this.tiles.get(id);
        if (tile) tile.used = ++this.clock;
        return tile;
    }

    /** Was gerade gebraucht wird, Wichtigstes zuerst. Ersetzt die vorige Liste, Überholtes wird gar nicht erst geladen. */
    request(wanted: Wanted[]) {
        this.wanted = wanted.sort((a, b) => a.priority - b.priority);
        this.pump();
    }

    get idle() { return this.loading.size === 0 && this.wanted.length === 0; }

    private pump() {
        while (!this.closed && this.loading.size < PARALLEL && this.wanted.length > 0) {
            const next = this.wanted.shift()!;
            if (this.loading.get(next.id) === next.state || this.tiles.get(next.id)?.state === next.state) continue;
            if (Date.now() - (this.failed.get(`${next.id}:${next.state}`) ?? 0) < RETRY_MS) continue;
            void this.load(next);
        }
    }

    private async load({ id, level, x, y, state }: Wanted) {
        this.loading.set(id, state);
        const url = this.url.replace('{z}', String(level)).replace('{x}', String(x)).replace('{y}', String(y)).replace('{v}', state);
        try {
            const response = await fetch(url);
            if (response.status === 403) reportImageError(url); // Adresse abgelaufen → Daten neu laden
            if (!response.ok) throw new Error(String(response.status));
            const bitmap = await createImageBitmap(await response.blob());
            // Inzwischen ist für diese Stelle schon ein neuerer Nebel unterwegs
            if (this.closed || this.loading.get(id) !== state) { bitmap.close(); return; }
            this.tiles.get(id)?.bitmap.close();
            this.tiles.set(id, { state, bitmap, used: ++this.clock });
            this.trim();
        } catch {
            this.failed.set(`${id}:${state}`, Date.now());
        } finally {
            if (this.loading.get(id) === state) this.loading.delete(id);
            if (!this.closed) { this.onChange(); this.pump(); }
        }
    }

    private trim() {
        if (this.tiles.size <= this.limit) return;
        // Die gröbste Stufe bleibt immer: sie ist der Ersatz, solange Feineres lädt
        const old = [...this.tiles].filter(([id]) => !id.startsWith('0/')).sort((a, b) => a[1].used - b[1].used);
        for (const [id, tile] of old.slice(0, this.tiles.size - this.limit)) { tile.bitmap.close(); this.tiles.delete(id); }
    }

    destroy() {
        this.closed = true;
        for (const tile of this.tiles.values()) tile.bitmap.close();
        this.tiles.clear();
    }
}

/**
 * Kartenbild aus Kacheln auf einer Zeichenfläche in Fenstergröße: gezeichnet wird nur der sichtbare Ausschnitt in der passenden
 * Schärfe, egal wie groß das Original ist. Liegt in der Fläche der Karte (die verschoben und gezoomt wird) und hebt deren
 * Transformation wieder auf, damit jedes Gerätepixel genau getroffen wird.
 * `fog` (Spieler): verdeckte Kacheln werden nicht angefragt, am Rand rechnet der Server den Nebel ein.
 * `onSettled`: alle sichtbaren Kacheln zum übergebenen `fog` sind da (dann darf der Nebel darüber weichen).
 */
export function TileLayer({ tiles, fog, view, world, size, onSettled, onReady }: {
    tiles: MapTiles;
    fog: FogMask | null;
    view: { x: number; y: number; z: number };
    world: { w: number; h: number };
    size: { w: number; h: number };
    onSettled?: () => void;
    /** Erstes Bild ist zu sehen. */
    onReady?: () => void;
}) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const store = useRef<TileStore | null>(null);
    const frame = useRef(0);
    const draw = useRef<() => void>(() => undefined);
    const callbacks = useRef({ onSettled, onReady });
    callbacks.current = { onSettled, onReady };
    const ready = useRef(false);

    useLayoutEffect(() => {
        const created = new TileStore(tiles.url, () => {
            // Mehrere Kacheln je Bild zusammenfassen
            if (!frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; draw.current(); });
        });
        store.current = created;
        ready.current = false;
        return () => { created.destroy(); cancelAnimationFrame(frame.current); frame.current = 0; };
    }, [tiles.url]);

    // Zustand je Kachel nur einmal je Nebelstand rechnen
    const states = useRef(new Map<string, string>());
    const statesFor = useRef<FogMask | null>(null);

    draw.current = () => {
        const el = canvas.current;
        const tileStore = store.current;
        if (!el || !tileStore || !world.w || !size.w) return;
        if (tiles.fogged && !fog) return; // ohne Nebelform nichts zeigen
        if (statesFor.current !== fog) { states.current.clear(); statesFor.current = fog; }
        const stateOf = (level: number, x: number, y: number) => {
            if (!tiles.fogged || !fog) return TILE_OPEN;
            const id = `${level}/${x}_${y}`;
            let state = states.current.get(id);
            if (!state) { state = fogTileState(fog, tiles, level, x, y); states.current.set(id, state); }
            return state;
        };
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const [cw, ch] = [Math.round(size.w * dpr), Math.round(size.h * dpr)];
        if (el.width !== cw || el.height !== ch) { el.width = cw; el.height = ch; }
        const ctx = el.getContext('2d');
        if (!ctx) return;
        // Lage der ganzen Karte auf der Zeichenfläche (Gerätepixel)
        const mapX = view.x * dpr;
        const mapY = view.y * dpr;
        const mapW = world.w * view.z * dpr;
        const mapH = world.h * view.z * dpr;
        ctx.clearRect(0, 0, cw, ch);
        ctx.imageSmoothingQuality = 'high';
        if (tiles.fogged) { ctx.fillStyle = FOG_FILL; ctx.fillRect(mapX, mapY, mapW, mapH); }

        const level = tileLevelFor(tiles, mapW);
        const wanted: Wanted[] = [];
        const want = (l: number, x: number, y: number, state: string, priority: number) => wanted.push({ id: `${l}/${x}_${y}`, level: l, x, y, state, priority });
        // Die gröbste Stufe immer mitladen: sofort etwas zu sehen und Ersatz beim Verschieben
        const base = stateOf(0, 0, 0);
        if (base !== TILE_CLOSED) want(0, 0, 0, base, -1);

        const span = tiles.size * tileLevelScale(tiles, level) / tiles.width * mapW;
        const { cols, rows } = tileGrid(tiles, level);
        const x0 = Math.max(0, Math.floor(-mapX / span));
        const x1 = Math.min(cols - 1, Math.floor((cw - mapX) / span));
        const y0 = Math.max(0, Math.floor(-mapY / span));
        const y1 = Math.min(rows - 1, Math.floor((ch - mapY) / span));
        let missing = 0;
        for (let y = y0 - 1; y <= y1 + 1; y++) {
            for (let x = x0 - 1; x <= x1 + 1; x++) {
                if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
                const state = stateOf(level, x, y);
                if (state === TILE_CLOSED) continue;
                const visible = x >= x0 && x <= x1 && y >= y0 && y <= y1;
                const distance = Math.hypot(mapX + (x + 0.5) * span - cw / 2, mapY + (y + 0.5) * span - ch / 2);
                const own = visible ? tileStore.get(`${level}/${x}_${y}`) : undefined;
                // Ein Rand außerhalb kommt zuletzt, damit beim Verschieben schon etwas da ist
                want(level, x, y, state, visible ? distance : distance + 1e6);
                if (!visible) continue;
                if (own?.state !== state) missing++;
                // Auf ganze Pixel legen, sonst blitzen zwischen den Kacheln Linien durch
                const left = Math.round(mapX + x * span);
                const top = Math.round(mapY + y * span);
                const right = Math.round(Math.min(mapX + mapW, mapX + (x + 1) * span));
                const bottom = Math.round(Math.min(mapY + mapH, mapY + (y + 1) * span));
                if (own) { ctx.drawImage(own.bitmap, left, top, right - left, bottom - top); continue; }
                // Noch nicht da: passender Ausschnitt aus der nächstgröberen geladenen Stufe
                for (let up = 1; up <= level; up++) {
                    const parent = tileStore.get(`${level - up}/${x >> up}_${y >> up}`);
                    if (!parent) continue;
                    const part = tiles.size / 2 ** up;
                    const sx = (x - ((x >> up) << up)) * part;
                    const sy = (y - ((y >> up) << up)) * part;
                    const sw = Math.min(part, parent.bitmap.width - sx);
                    const sh = Math.min(part, parent.bitmap.height - sy);
                    if (sw > 0 && sh > 0) ctx.drawImage(parent.bitmap, sx, sy, sw, sh, left, top, right - left, bottom - top);
                    break;
                }
            }
        }
        tileStore.request(wanted);
        if (!ready.current && (tileStore.get('0/0_0') || base === TILE_CLOSED || missing === 0)) { ready.current = true; callbacks.current.onReady?.(); }
        if (missing === 0) callbacks.current.onSettled?.();
    };

    useLayoutEffect(() => draw.current());
    useEffect(() => {
        // Fehlgeschlagene Kacheln (kurzer Netzausfall) ohne Zutun nachholen
        const timer = setInterval(() => { if (store.current && !store.current.idle) return; draw.current(); }, RETRY_MS + 500);
        return () => clearInterval(timer);
    }, []);

    return (
        <canvas ref={canvas} aria-hidden data-testid="map-tiles" className="pointer-events-none absolute left-0 top-0 max-w-none origin-top-left"
            style={{ width: size.w, height: size.h, transform: `scale(${1 / view.z}) translate(${-view.x}px, ${-view.y}px)` }} />
    );
}
