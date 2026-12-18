import type { FogStyle } from '@tavern/shared';

/** Längste Kante der Zeichenfläche. Die Karte vergrößert sie beim Zoomen, Nebel darf weich sein. */
const EDGE = 1040;
/** Rand um die Maske, damit die weiche Kante nicht am Kartenrand durchscheint (größer als `SHRINK` + Weichzeichnen). */
const PAD = 96;
/** Wie weit der Nebel vor dem Weichzeichnen zurückweicht (Viertel-Bildpunkte je Stufe der Weichheit). */
const SHRINK = 5;
const TILE = 512;

type Puff = [x: number, y: number, r: number, light: number];
const makeCanvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };

// Fester Startwert: alle sehen dieselben Wolken
let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const puffs = (n: number): Puff[] => Array.from({ length: n }, () => [random() * TILE, random() * TILE, 45 + random() * 95, random()]);
const FAR = puffs(70);
const NEAR = puffs(46);

/** So lange braucht der Nebel bis zur neuen Form (neue kommen beim Ziehen etwa alle 100–150 ms). */
export const FOG_FADE_MS = 220;

/** Überblenden zwischen Formen (Deckkraft). Kommt währenddessen eine neue, geht es von der gerade gezeigten weiter. */
export function createFade() {
    let from: HTMLCanvasElement | null = null;
    let to: HTMLCanvasElement | null = null;
    let start = 0;
    const progress = () => Math.min(1, (performance.now() - start) / FOG_FADE_MS);
    const now = (): HTMLCanvasElement | null => {
        if (!from || !to) return to;
        const t = progress();
        if (t >= 1) { from = null; return to; }
        const canvas = makeCanvas(to.width, to.height);
        const ctx = canvas.getContext('2d')!;
        ctx.globalAlpha = 1 - t;
        ctx.drawImage(from, 0, 0, canvas.width, canvas.height);
        // Addieren statt überlagern: was vorher und nachher dicht ist, bleibt dazwischen dicht
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = t;
        ctx.drawImage(to, 0, 0);
        return canvas;
    };
    return {
        now,
        get running() { return !!from; },
        to(next: HTMLCanvasElement, animate: boolean) {
            from = animate ? now() : null;
            to = next;
            start = performance.now();
        },
    };
}

/** Nahtlose Wolkenkachel im Farbton des Nebels. */
function cloudTile(style: FogStyle, list: Puff[], lightness: (v: number) => number) {
    const canvas = makeCanvas(TILE, TILE);
    const ctx = canvas.getContext('2d')!;
    for (const [px, py, r, v] of list) {
        const color = (alpha: number) => `hsla(${style.hue}, ${style.saturation}%, ${lightness(v)}%, ${alpha})`;
        for (const x of [px - TILE, px, px + TILE]) for (const y of [py - TILE, py, py + TILE]) {
            if (x + r < 0 || x - r > TILE || y + r < 0 || y - r > TILE) continue;
            const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
            gradient.addColorStop(0, color(0.34));
            gradient.addColorStop(1, color(0));
            ctx.fillStyle = gradient;
            ctx.fillRect(x - r, y - r, r * 2, r * 2);
        }
    }
    return canvas;
}

/** Weichzeichnen als Mittel aus 17 versetzten Kopien (255/17 geht glatt auf, Dichtes bleibt ganz dicht; `ctx.filter` fehlt in Safari). */
function smear(source: HTMLCanvasElement, strength: number) {
    const canvas = makeCanvas(source.width, source.height);
    const ctx = canvas.getContext('2d')!;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 1 / 17;
    ctx.drawImage(source, 0, 0);
    for (let i = 0; i < 16; i++) {
        const r = (1 + i * 0.25) * strength;
        ctx.drawImage(source, Math.cos(i * 2.4) * r, Math.sin(i * 2.4) * r);
    }
    return canvas;
}

/**
 * Ziehender Nebel für Spieler. Die weiche Kante liegt über dem Verdeckten: Die Maske weicht erst zurück, dann wird sie
 * weichgezeichnet. So bleibt Aufgedecktes ganz klar, auch schmale Gänge; am Rand scheint höchstens das Grau durch, das der
 * Server ins Kartenbild der Spieler einrechnet (Verdecktes kommt nie an). `draw` ist billig (Maske und Wolken sind
 * vorberechnet), alles andere passiert bei neuen Werten. `setMask` blendet von der bisherigen Form in die neue über.
 */
export function createFogPainter(canvas: HTMLCanvasElement, aspect: number, style: FogStyle) {
    const w = canvas.width = Math.round(aspect >= 1 ? EDGE : EDGE * aspect);
    const h = canvas.height = Math.round(aspect >= 1 ? EDGE / aspect : EDGE);
    const ctx = canvas.getContext('2d')!;
    const L = style.lightness;
    const far = cloudTile(style, FAR, v => L * (0.56 + v * 0.5));
    const near = cloudTile(style, NEAR, v => L + (100 - L) * (0.08 + v * 0.46));

    const soften = (mask: CanvasImageSource) => {
        // Maske mit Rand: außerhalb der Karte ist Nebel (sonst würde das Zurückweichen dort Lücken reißen)
        const padded = makeCanvas(w + PAD * 2, h + PAD * 2);
        const p = padded.getContext('2d')!;
        p.fillRect(0, 0, padded.width, padded.height);
        p.clearRect(PAD, PAD, w, h);
        p.drawImage(mask, PAD, PAD, w, h);
        // Zurückweichen = Schnittmenge versetzter Kopien (Nebel bleibt nur, wo ringsum überall Nebel ist)
        const shrunk = makeCanvas(padded.width / 4, padded.height / 4);
        const g = shrunk.getContext('2d')!;
        g.drawImage(padded, 0, 0, shrunk.width, shrunk.height);
        g.globalCompositeOperation = 'destination-in';
        const reach = SHRINK * style.softness;
        for (const ring of [1 / 3, 2 / 3, 1]) {
            for (let i = 0; i < 16; i++) {
                g.drawImage(padded, Math.cos(i * Math.PI / 8) * reach * ring, Math.sin(i * Math.PI / 8) * reach * ring, shrunk.width, shrunk.height);
            }
        }
        return smear(shrunk, style.softness);
    };
    const shape = createFade();

    const angle = style.direction * Math.PI / 180;
    const tile = (image: HTMLCanvasElement, distance: number, size: number) => {
        const start = (d: number) => { const offset = ((d % size) + size) % size; return offset - size; };
        for (let x = start(Math.cos(angle) * distance); x < w; x += size) for (let y = start(Math.sin(angle) * distance); y < h; y += size) ctx.drawImage(image, x, y, size, size);
    };
    const setMask = (mask: CanvasImageSource, animate: boolean) => shape.to(soften(mask), animate);
    const draw = (seconds: number) => {
        const soft = shape.now();
        if (!soft) return;
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.fillStyle = `hsl(${style.hue}, ${style.saturation}%, ${L}%)`;
        ctx.fillRect(0, 0, w, h);
        tile(far, seconds * 9, TILE * 1.3);
        ctx.globalAlpha = 0.75;
        tile(near, seconds * 16, TILE);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'destination-in';
        ctx.drawImage(soft, -PAD, -PAD, w + PAD * 2, h + PAD * 2);
    };
    return { setMask, draw };
}
