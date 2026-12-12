'use client';

import type DiceBoxType from '@robinkirch/dice-box';
import type { Recording, RollObject } from '@robinkirch/dice-box';
import {
    MAX_SHOWN_DICE, applySymmetry, buildDieGeometry, splitPercentile, symmetryRotation, topValue,
    type DieGeometry, type Quat, type RolledFace,
} from '@tavern/shared';
import { logger } from '@/lib/logger';
import type { DiceView } from './dice-view';

const log = logger.scope('dice3d');

export const DICE_ASSET_PATH = '/assets/dice-box/';
/** Seitenverhältnis des (unsichtbaren) Würfelbereichs – auf allen Clients gleich, sonst passen Aufzeichnungen nicht. */
const ARENA_ASPECT = 16 / 9;
/** Größe der Würfel: im Fenster größer, sonst sind die Zahlen nicht lesbar. */
const SCALE: Record<DiceView, number> = { screen: 8, window: 11 };
const DIE_TYPES = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'];

/** Eigenes Würfel-Theme mit „?“ auf allen Seiten (`public/dice-themes/question`). */
const QUESTION_THEME = 'question';

type Geometries = Record<string, DieGeometry>;

/** Einzelwürfel eines Server-Wurfs als Notation des Pakets (aufeinanderfolgende gleiche Würfel als Gruppe). */
function toNotation(faces: RolledFace[], color: string, theme?: string): RollObject[] {
    const groups: RollObject[] = [];
    for (const face of faces) {
        const last = groups[groups.length - 1];
        if (last && last.sides === face.sides) last.qty = (last.qty ?? 1) + 1;
        else groups.push({ sides: face.sides, qty: 1, themeColor: color, ...(theme ? { theme } : {}) });
    }
    return groups;
}

const orientation = (frames: Float32Array, final: number[] | null): Quat | null => {
    if (final && final.length >= 7) return [final[3], final[4], final[5], final[6]];
    if (frames.length >= 7) { const i = frames.length - 7; return [frames[i + 3], frames[i + 4], frames[i + 5], frames[i + 6]]; }
    return null;
};

/**
 * 3D-Würfel über `@robinkirch/dice-box`. Der Server würfelt; hier wird die Physik normal simuliert und vor dem Abspielen
 * jedes sichtbare Würfelmodell per Symmetrie-Drehung so gedreht, dass die Server-Zahl oben liegt (`onRollRecorded` läuft im
 * Paket vor der Wiedergabe). Die fertige Aufzeichnung geht an die anderen Clients, die sie abspielen.
 */
export class Dice3D {
    /** „?“-Wurf: nichts vorgeben, nur die Aufzeichnung weitergeben. */
    private secretRecording: ((recording: string) => void) | null = null;
    private forcing: { faces: RolledFace[]; seed: number; ok: boolean; onRecording?: (recording: string) => void } | null = null;
    private encoded: string | null = null;
    /** Aufrufe nacheinander: ein Wurf darf nie während eines anderen starten (sonst greift die Vorgabe beim falschen). */
    private chain: Promise<unknown> = Promise.resolve();

    private serial<T>(task: () => Promise<T>): Promise<T> {
        const run = this.chain.then(task, task);
        this.chain = run.catch(() => undefined);
        return run;
    }

    private constructor(private box: DiceBoxType, private geometries: Geometries, private DiceBox: typeof DiceBoxType) {}

    static async create(containerSelector: string, view: DiceView): Promise<Dice3D> {
        const { default: DiceBox } = await import('@robinkirch/dice-box');
        const themeRes = await fetch(`${DICE_ASSET_PATH}themes/default/default.json`);
        if (!themeRes.ok) throw new Error(`Würfel-Theme nicht gefunden (${themeRes.status})`);
        const theme = await themeRes.json() as { meshes: { name: string; positions: number[]; indices: number[] }[]; colliderFaceMap: Record<string, Record<string, number>> };
        const geometries: Geometries = {};
        for (const type of DIE_TYPES) {
            const mesh = theme.meshes.find(m => m.name === `${type}_collider`);
            const map = theme.colliderFaceMap[type];
            if (mesh && map) geometries[type] = buildDieGeometry({ positions: mesh.positions, indices: mesh.indices }, map, type === 'd4');
        }
        let engine: Dice3D | null = null;
        const box = new DiceBox({
            container: containerSelector,
            assetPath: DICE_ASSET_PATH,
            arenaAspect: ARENA_ASPECT,
            scale: SCALE[view],
            theme: 'default',
            externalThemes: { [QUESTION_THEME]: `${window.location.origin}/dice-themes/${QUESTION_THEME}` },
            onRollRecorded: recording => engine?.onRecorded(recording),
        });
        await box.init();
        engine = new Dice3D(box, geometries, DiceBox);
        return engine;
    }

    /** Würfelgröße mitschicken: Mit einer anderen Größe abgespielt lägen die Würfel ineinander oder schwebten. */
    private encode(recording: Recording): string { return this.DiceBox.encodeRecording({ ...recording, scale: this.box.config.scale } as Recording); }

    private fits(recording: Recording): boolean { return (recording as Recording & { scale?: number }).scale === this.box.config.scale; }

    /** Läuft synchron im Paket, bevor die Aufzeichnung abgespielt wird: Server-Werte einsetzen. */
    private onRecorded(recording: Recording) {
        if (this.secretRecording) {
            try { this.secretRecording(this.encode(recording)); } catch (error) { log.warn('Aufzeichnung nicht kodierbar', { error }); }
            return;
        }
        const forcing = this.forcing;
        if (!forcing) return;
        let ok = true;
        const trace: string[] = [];
        const byId = new Map(recording.dice.map(d => [d.dieId, d]));
        const force = (dieId: string | undefined, type: string, value: number, pick: number) => {
            const die = dieId ? byId.get(dieId) : undefined;
            const geometry = this.geometries[type];
            const q = die ? orientation(die.frames, die.final) : null;
            if (!die || !geometry || !q) { ok = false; return; }
            const current = topValue(geometry, q);
            if (current === null) { ok = false; return; }
            if (current !== value) {
                const r = symmetryRotation(geometry, value, current, pick);
                if (!r) { ok = false; trace.push(`${type} ${current}→${value} keine Symmetrie`); return; }
                applySymmetry(die.frames, die.final, r);
            }
            trace.push(`${type} physik=${die.value} strahl=${current} soll=${value} danach=${topValue(geometry, orientation(die.frames, die.final)!)}`);
            die.value = value;
        };
        recording.rolls.forEach((roll, index) => {
            const face = forcing.faces[index];
            if (!face) return;
            const pick = ((forcing.seed >>> (index % 24)) % 997) / 997;
            if (roll.partnerDieId) {
                const { tens, units } = splitPercentile(face.value);
                force(roll.dieId, 'd100', tens, pick);
                force(roll.partnerDieId, 'd10', units, pick);
            } else {
                force(roll.dieId, `d${face.sides}`, face.value, pick);
            }
            roll.value = face.value;
        });
        forcing.ok = ok;
        log.debug('Würfelwerte vorgegeben', { trace, rolls: recording.rolls.map(r => `${r.dieType}:${r.dieId}`) });
        if (!ok) log.warn('Würfelwerte konnten nicht vollständig vorgegeben werden', { faces: forcing.faces.length });
        try { this.encoded = this.encode(recording); } catch (error) { log.warn('Aufzeichnung nicht kodierbar', { error }); this.encoded = null; }
        // Sofort weitergeben (vor der Wiedergabe), damit die anderen nicht auf das Ende der Animation warten
        if (ok && this.encoded) forcing.onRecording?.(this.encoded);
    }

    /** Wurf mit vorgegebenen Werten selbst simulieren und abspielen; liefert die kodierte Aufzeichnung für die anderen. */
    /** `onRecording` kommt, sobald die Aufzeichnung mit den Server-Werten fertig ist – noch vor der Wiedergabe. */
    rollForced(faces: RolledFace[], seed: number, color: string, onRecording?: (recording: string) => void): Promise<{ recording: string | null; ok: boolean }> {
        return this.serial(() => this.rollForcedNow(faces, seed, color, onRecording));
    }

    private async rollForcedNow(faces: RolledFace[], seed: number, color: string, onRecording?: (recording: string) => void): Promise<{ recording: string | null; ok: boolean }> {
        const shown = faces.slice(0, MAX_SHOWN_DICE);
        this.box.clear();
        if (shown.length === 0) return { recording: null, ok: true };
        this.forcing = { faces: shown, seed, ok: false, onRecording };
        this.encoded = null;
        try {
            await this.box.roll(toNotation(shown, color));
            return { recording: this.encoded, ok: this.forcing?.ok ?? false };
        } finally {
            this.forcing = null;
        }
    }

    /** „?“-Wurf: Würfel mit Fragezeichen auf allen Seiten, die Augenzahl der Physik ist bedeutungslos. */
    rollSecret(faces: RolledFace[], color: string, onRecording: (recording: string) => void = () => undefined): Promise<void> {
        return this.serial(async () => {
            this.box.clear();
            this.secretRecording = onRecording;
            try { await this.box.roll(toNotation(faces.slice(0, MAX_SHOWN_DICE), color, QUESTION_THEME)); } finally { this.secretRecording = null; }
        });
    }

    /** Aufzeichnung eines „?“-Wurfs abspielen (nur, wenn wirklich alle Würfel Fragezeichen tragen). */
    playSecret(encoded: string): Promise<boolean> {
        return this.serial(async () => {
            let recording: Recording;
            try { recording = this.DiceBox.decodeRecording(encoded); } catch { return false; }
            if (!this.fits(recording) || recording.dice.some(die => !die.virtual && die.theme !== QUESTION_THEME)) return false;
            this.box.clear();
            await this.box.playRecording(recording);
            return true;
        });
    }

    /**
     * Aufzeichnung eines anderen abspielen – nur wenn sie zu den Server-Werten passt (die Aufzeichnung ist nicht
     * vertrauenswürdig: oben liegende Zahlen werden geprüft). Sonst `false` (dann selbst mit `rollForced` würfeln).
     */
    playRecording(encoded: string, faces: RolledFace[]): Promise<boolean> {
        return this.serial(() => this.playRecordingNow(encoded, faces));
    }

    private async playRecordingNow(encoded: string, faces: RolledFace[]): Promise<boolean> {
        let recording: Recording;
        try { recording = this.DiceBox.decodeRecording(encoded); } catch { return false; }
        const shown = faces.slice(0, MAX_SHOWN_DICE);
        if (!this.fits(recording) || recording.rolls.length !== shown.length) return false;
        const byId = new Map(recording.dice.map(d => [d.dieId, d]));
        const top = (dieId: string | undefined, type: string) => {
            const die = dieId ? byId.get(dieId) : undefined;
            const q = die ? orientation(die.frames, die.final) : null;
            return die && q && this.geometries[type] ? topValue(this.geometries[type], q) : null;
        };
        const matches = recording.rolls.every((roll, index) => {
            const face = shown[index];
            if (!face) return false;
            if (roll.partnerDieId) {
                const { tens, units } = splitPercentile(face.value);
                return top(roll.dieId, 'd100') === tens && top(roll.partnerDieId, 'd10') === units;
            }
            return top(roll.dieId, `d${face.sides}`) === face.value;
        });
        if (!matches) { log.warn('Fremde Würfel-Aufzeichnung passt nicht zum Server-Ergebnis – würfle selbst'); return false; }
        this.box.clear();
        await this.box.playRecording(recording);
        return true;
    }

    setView(view: DiceView): Promise<void> {
        return this.serial(async () => { if (this.box.config.scale !== SCALE[view]) { this.box.clear(); await this.box.updateConfig({ scale: SCALE[view] }); } });
    }

    clear(): Promise<void> { return this.serial(async () => { this.box.clear(); }); }

    async destroy() { await this.box.destroy(); }
}

/** Höchstens so viele Würfe rollen gleichzeitig (je Wurf eine eigene Würfelfläche mit eigener Physik, jede braucht einen WebGL-Kontext). */
export const MAX_DICE_LANES = 8;

/**
 * Mehrere Würfelflächen übereinander: Jeder gleichzeitige Wurf rollt in seiner eigenen Fläche (eigene Physikwelt),
 * dadurch stoßen Würfel verschiedener Würfe nie zusammen und alle rollen gleichzeitig. Weitere Flächen entstehen erst bei Bedarf.
 */
export class DicePool {
    private lanes: Array<Promise<Dice3D | null> | undefined>;
    private destroyed = false;

    private constructor(first: Dice3D, private selector: (lane: number) => string, private view: () => DiceView) {
        this.lanes = [Promise.resolve(first)];
    }

    static async create(selector: (lane: number) => string, view: () => DiceView): Promise<DicePool> {
        return new DicePool(await Dice3D.create(selector(0), view()), selector, view);
    }

    /** Fläche `index` (wird beim ersten Mal angelegt); `null`, wenn sie sich nicht anlegen ließ – dann nur das Ergebnis zeigen. */
    lane(index: number): Promise<Dice3D | null> {
        this.lanes[index] ??= Dice3D.create(this.selector(index), this.view())
            .then(dice => { if (this.destroyed) { void dice.destroy(); return null; } return dice; })
            .catch(error => { log.warn('Weitere Würfelfläche nicht verfügbar', { lane: index, error }); return null; });
        return this.lanes[index]!;
    }

    private each(task: (dice: Dice3D) => Promise<unknown>): Promise<void> {
        return Promise.all(this.lanes.map(lane => lane?.then(dice => (dice ? task(dice) : undefined)))).then(() => undefined);
    }

    setView(view: DiceView): Promise<void> { return this.each(dice => dice.setView(view)); }

    async destroy() { this.destroyed = true; await this.each(dice => dice.destroy()); }
}
