import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applySymmetry, buildDieGeometry, multiplyQuat, splitPercentile, symmetryRotation, topValue, type DieGeometry, type Quat, type Vec3 } from '@tavern/shared';

/**
 * Vorgegebene Würfelergebnisse (`@tavern/shared` → diceSymmetry.ts) gegen die echten Kollisionsformen des Themes
 * aus `@robinkirch/dice-box` (im Frontend installiert). Fehlt das Paket, werden die Tests übersprungen.
 */
const THEME = path.resolve(__dirname, '../../dnd-app-frontend/node_modules/@robinkirch/dice-box/dist/assets/themes/default/default.json');
const theme = fs.existsSync(THEME) ? JSON.parse(fs.readFileSync(THEME, 'utf8')) : null;
const DICE = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'];

const geometryOf = (die: string) => {
    const mesh = theme.meshes.find((m: any) => m.name === `${die}_collider`);
    return buildDieGeometry({ positions: mesh.positions, indices: mesh.indices }, theme.colliderFaceMap[die], die === 'd4');
};

/** Kürzeste Drehung, die Richtung a auf b abbildet. */
function arc(a: Vec3, b: Vec3): Quat {
    const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const c: Vec3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const q: Quat = d < -0.9999 ? [1, 0, 0, 0] : [c[0], c[1], c[2], 1 + d];
    const l = Math.hypot(...q);
    return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

/** Realistische Liegelage: eine Fläche zeigt nach oben (W4: unten), höchstens 10° geneigt, beliebig gedreht. */
function restingQuat(geometry: DieGeometry, seed: number): Quat {
    let s = seed >>> 0 || 1;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
    const normals = [...geometry.normals.values()];
    const n = normals[Math.floor(rnd() * normals.length)];
    const tilt = rnd() * 10 * Math.PI / 180;
    const az = rnd() * 2 * Math.PI;
    const up: Vec3 = geometry.faceDown ? [0, -1, 0] : [0, 1, 0];
    const target: Vec3 = [Math.sin(tilt) * Math.cos(az), up[1] * Math.cos(tilt), Math.sin(tilt) * Math.sin(az)];
    const spinAngle = rnd() * 2 * Math.PI;
    const spin: Quat = [target[0] * Math.sin(spinAngle / 2), target[1] * Math.sin(spinAngle / 2), target[2] * Math.sin(spinAngle / 2), Math.cos(spinAngle / 2)];
    return multiplyQuat(spin, arc(n, target));
}

describe.skipIf(!theme)('Vorgegebene Würfelergebnisse (Symmetrie-Drehung)', () => {
    it.each(DICE)('%s: jede Zahl lässt sich aus jeder liegenden Zahl erzeugen', die => {
        const geometry = geometryOf(die);
        const values = [...geometry.normals.keys()].sort((a, b) => a - b);
        expect(values.length).toBe(die === 'd100' ? 10 : Number(die.slice(1)));
        for (let i = 0; i < 40; i++) {
            const q = restingQuat(geometry, i * 7919 + die.length);
            const current = topValue(geometry, q);
            expect(current).not.toBeNull();
            for (const wanted of values) {
                const r = symmetryRotation(geometry, wanted, current!, (i % 5) / 5);
                expect(r, `${die}: ${current} → ${wanted}`).not.toBeNull();
                expect(topValue(geometry, multiplyQuat(q, r!))).toBe(wanted);
            }
        }
    });

    it('applySymmetry dreht alle Bilder und die Endlage', () => {
        const geometry = geometryOf('d20');
        const q = restingQuat(geometry, 4711);
        const frames = new Float32Array([0, 1, 0, ...q, 0.5, 0.2, 0.1, ...q]);
        const final = [0.5, 0.2, 0.1, ...q];
        const r = symmetryRotation(geometry, 20, topValue(geometry, q)!)!;
        applySymmetry(frames, final, r);
        expect(topValue(geometry, final.slice(3, 7) as Quat)).toBe(20);
        expect(topValue(geometry, [...frames.slice(10, 14)] as Quat)).toBe(20);
        expect([...frames.slice(0, 3)]).toEqual([0, 1, 0]); // Positionen unverändert
    });

    it('Prozentwurf: Zehner und Einer wie im Paket (00 + 0 = 100)', () => {
        expect(splitPercentile(100)).toEqual({ tens: 0, units: 10 });
        expect(splitPercentile(10)).toEqual({ tens: 10, units: 10 });
        expect(splitPercentile(57)).toEqual({ tens: 50, units: 7 });
        expect(splitPercentile(5)).toEqual({ tens: 0, units: 5 });
    });
});
