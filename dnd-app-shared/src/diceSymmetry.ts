/**
 * Vorgegebene Würfelergebnisse für 3D-Würfel (`@robinkirch/dice-box`): Der Browser simuliert den Wurf mit echter Physik,
 * danach wird jedes **sichtbare** Würfelmodell um eine Symmetrie seiner Form gedreht, sodass die vom Server gewürfelte
 * Zahl oben liegt. Die Form (und damit Bahn, Abpraller, Liegeposition) bleibt identisch, nur die Beschriftung ändert sich.
 *
 * Rechnet mit den Kollisionsformen des Themes (`colliderFaceMap` + Dreiecke) im selben Koordinatensystem wie die Physik:
 * Quaternionen [x, y, z, w] (Hamilton, Welt = q · lokal); die oben liegende Fläche bestimmt – wie im Paket – ein Strahl
 * von der Würfelmitte nach oben (W4: nach unten).
 * Reine Funktionen ohne Abhängigkeiten (Tests im Backend: `tests/diceSymmetry.test.ts`).
 */

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

export interface ColliderShape {
    positions: number[];
    indices: number[];
}

export interface DieGeometry {
    shape: ColliderShape;
    /** Dreieck-Index → Augenzahl */
    faceMap: Record<string, number>;
    /** Normale (lokal, normiert) je Augenzahl */
    normals: Map<number, Vec3>;
    /** W4: Wert liegt unten */
    faceDown: boolean;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec3): Vec3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Vektor mit q drehen (Welt = q · lokal). */
export function rotateVec(v: Vec3, q: Quat): Vec3 {
    const [x, y, z, w] = q;
    const tx = 2 * (y * v[2] - z * v[1]);
    const ty = 2 * (z * v[0] - x * v[2]);
    const tz = 2 * (x * v[1] - y * v[0]);
    return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}

export const conjugateQuat = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];

/** Hamilton-Produkt a ⊗ b (erst b, dann a). */
export function multiplyQuat(a: Quat, b: Quat): Quat {
    const [ax, ay, az, aw] = a;
    const [bx, by, bz, bw] = b;
    return [
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    ];
}

/** Rotationsmatrix (Spalten = Bilder der Einheitsvektoren) → Quaternion. */
function matrixToQuat(m: number[][]): Quat {
    const trace = m[0][0] + m[1][1] + m[2][2];
    let q: Quat;
    if (trace > 0) {
        const s = Math.sqrt(trace + 1) * 2;
        q = [(m[2][1] - m[1][2]) / s, (m[0][2] - m[2][0]) / s, (m[1][0] - m[0][1]) / s, s / 4];
    } else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) {
        const s = Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]) * 2;
        q = [s / 4, (m[0][1] + m[1][0]) / s, (m[0][2] + m[2][0]) / s, (m[2][1] - m[1][2]) / s];
    } else if (m[1][1] > m[2][2]) {
        const s = Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]) * 2;
        q = [(m[0][1] + m[1][0]) / s, s / 4, (m[1][2] + m[2][1]) / s, (m[0][2] - m[2][0]) / s];
    } else {
        const s = Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]) * 2;
        q = [(m[0][2] + m[2][0]) / s, (m[1][2] + m[2][1]) / s, s / 4, (m[1][0] - m[0][1]) / s];
    }
    const l = Math.hypot(...q) || 1;
    return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

/** Orthonormalbasis aus zwei nicht parallelen Richtungen (rechtshändig). */
function frame(a: Vec3, b: Vec3): [Vec3, Vec3, Vec3] {
    const e1 = norm(a);
    const e3 = norm(cross(e1, b));
    const e2 = cross(e3, e1);
    return [e1, e2, e3];
}

/** Geometrie einer Würfelart aus der Kollisionsform des Themes. */
export function buildDieGeometry(shape: ColliderShape, faceMap: Record<string, number>, faceDown = false): DieGeometry {
    const p = shape.positions;
    const center: Vec3 = [0, 0, 0];
    const count = p.length / 3;
    for (let i = 0; i < p.length; i += 3) { center[0] += p[i] / count; center[1] += p[i + 1] / count; center[2] += p[i + 2] / count; }
    const sums = new Map<number, Vec3>();
    for (let t = 0; t * 3 + 2 < shape.indices.length; t++) {
        const value = faceMap[String(t)];
        if (value === undefined) continue;
        const [i0, i1, i2] = [shape.indices[t * 3] * 3, shape.indices[t * 3 + 1] * 3, shape.indices[t * 3 + 2] * 3];
        const a: Vec3 = [p[i0], p[i0 + 1], p[i0 + 2]];
        const b: Vec3 = [p[i1], p[i1 + 1], p[i1 + 2]];
        const c: Vec3 = [p[i2], p[i2 + 1], p[i2 + 2]];
        let n = norm(cross(sub(b, a), sub(c, a)));
        const centroid: Vec3 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
        if (dot(n, sub(centroid, center)) < 0) n = [-n[0], -n[1], -n[2]]; // nach außen
        const sum = sums.get(value) ?? [0, 0, 0];
        sums.set(value, [sum[0] + n[0], sum[1] + n[1], sum[2] + n[2]]);
    }
    const normals = new Map<number, Vec3>();
    for (const [value, sum] of sums) normals.set(value, norm(sum));
    return { shape, faceMap, normals, faceDown };
}

/** Strahl–Dreieck (wie im Paket): Abstand entlang `dir` vom Ursprung, -1 = kein Treffer. */
function rayTriangle(dir: Vec3, p: number[], i0: number, i1: number, i2: number): number {
    const a: Vec3 = [p[i0], p[i0 + 1], p[i0 + 2]];
    const e1 = sub([p[i1], p[i1 + 1], p[i1 + 2]], a);
    const e2 = sub([p[i2], p[i2 + 1], p[i2 + 2]], a);
    const h = cross(dir, e2);
    const det = dot(e1, h);
    if (det === 0) return -1;
    const inv = 1 / det;
    const s: Vec3 = [-a[0], -a[1], -a[2]];
    const u = dot(s, h) * inv;
    if (u < 0 || u > 1) return -1;
    const qv = cross(s, e1);
    const v = dot(dir, qv) * inv;
    if (v < 0 || u + v > 1) return -1;
    return dot(e2, qv) * inv;
}

/** Augenzahl, die bei Ausrichtung q oben liegt (W4: unten) – wie die Physik des Pakets. `null` = keine Fläche getroffen. */
export function topValue(geometry: DieGeometry, q: Quat): number | null {
    const dir = rotateVec([0, geometry.faceDown ? -1 : 1, 0], conjugateQuat(q));
    const { positions, indices } = geometry.shape;
    let best = Infinity;
    let face = -1;
    for (let t = 0; t * 3 + 2 < indices.length; t++) {
        const d = rayTriangle(dir, positions, indices[t * 3] * 3, indices[t * 3 + 1] * 3, indices[t * 3 + 2] * 3);
        if (d >= 0 && d < best) { best = d; face = t; }
    }
    if (face >= 0) {
        const value = geometry.faceMap[String(face)];
        if (value !== undefined) return value;
    }
    // Rückfall: Fläche mit der passendsten Normale
    let bestDot = -Infinity;
    let bestValue: number | null = null;
    for (const [value, n] of geometry.normals) {
        const d = dot(n, dir);
        if (d > bestDot) { bestDot = d; bestValue = value; }
    }
    return bestValue;
}

/**
 * Symmetrie-Drehung R (lokal) der Würfelform mit R · n(from) = n(to), die alle Flächen auf Flächen abbildet.
 * Mehrere passen (z. B. Drehungen um die Achse); `pick` wählt eine davon (0 … 1, z. B. aus dem Startwert).
 * `null`, wenn die Form keine solche Symmetrie hat.
 */
export function symmetryRotation(geometry: DieGeometry, from: number, to: number, pick = 0, tolerance = 0.06): Quat | null {
    const a = geometry.normals.get(from);
    const target = geometry.normals.get(to);
    if (!a || !target) return null;
    const all = [...geometry.normals.values()];
    // Bezugsfläche: nächster Nachbar von `from` (nicht parallel)
    const b = all.filter(n => Math.abs(dot(n, a)) < 0.995).sort((x, y) => dot(y, a) - dot(x, a))[0];
    if (!b) return null;
    const angle = dot(a, b);
    const source = frame(a, b);
    const found: Quat[] = [];
    for (const c of all) {
        if (Math.abs(dot(c, target) - angle) > tolerance || Math.abs(dot(c, target)) >= 0.995) continue;
        const dest = frame(target, c);
        // R = dest · sourceᵀ
        const m = [0, 1, 2].map(r => [0, 1, 2].map(col => source.reduce((sum, e, k) => sum + dest[k][r] * e[col], 0)));
        const q = matrixToQuat(m);
        const ok = all.every(n => { const rn = rotateVec(n, q); return all.some(o => dot(o, rn) > 1 - tolerance / 4); });
        if (ok) found.push(q);
    }
    if (found.length === 0) return null;
    return found[Math.min(found.length - 1, Math.floor(Math.max(0, Math.min(0.999999, pick)) * found.length))];
}

/** Alle Ausrichtungen eines aufgezeichneten Würfels (7 Werte je Bild: px, py, pz, qx, qy, qz, qw) um R ergänzen (q' = q ⊗ R). */
export function applySymmetry(frames: Float32Array | number[], final: number[] | null, r: Quat): void {
    const turn = (arr: Float32Array | number[], offset: number) => {
        const q = multiplyQuat([arr[offset], arr[offset + 1], arr[offset + 2], arr[offset + 3]], r);
        arr[offset] = q[0]; arr[offset + 1] = q[1]; arr[offset + 2] = q[2]; arr[offset + 3] = q[3];
    };
    for (let i = 0; i + 6 < frames.length; i += 7) turn(frames, i + 3);
    if (final && final.length >= 7) turn(final, 3);
}

/**
 * Server-Wert eines Prozentwurfs (1–100) auf Zehner- und Einerwürfel aufteilen, wie das Paket sie liest:
 * Zehner 0/10/…/90, Einer 1–10 (10 zählt als 0); 00 + 0 = 100.
 */
export function splitPercentile(value: number): { tens: number; units: number } {
    const v = Math.min(100, Math.max(1, Math.round(value))) % 100;
    const units = v % 10 === 0 ? 10 : v % 10;
    return { tens: v - (v % 10), units };
}
