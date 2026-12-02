# 3D-Würfel: was Tavern Keeper von `@robinkirch/dice-box` braucht

> **Stand 2026-12-02 (später am Tag):** Vorgegebene Ergebnisse laufen jetzt **ohne Paketänderung** in der App:
> Symmetrie-Drehung in `onRollRecorded` (`dnd-app-shared/src/diceSymmetry.ts`, `dnd-app-frontend/src/components/dice/dice-3d.ts`),
> Aufzeichnung über den Server an alle. Das Folgende bleibt als Wunschliste für eine saubere Paket-API (dann entfällt der Umweg
> über das Verändern der Aufzeichnung): `values` + `seed`, `DiceBox.features`, Abdunkeln weggelassener Würfel.
> Abhängigkeit vom Paket-Verhalten: `onRollRecorded` muss weiterhin **vor** der Wiedergabe mit **demselben** Aufzeichnungs-Objekt laufen.

Stand 2026-12-02 · Paketversion 2.0.0 · Entscheidung des Users: **der Server würfelt**, das Paket zeigt nur.

## Ausgangslage

- Tavern Keeper würfelt auf dem Server (fälschungssicher, Bonus/Probe aus dem Charakter, verdeckte DM-Würfe, Protokoll).
- Jeder Wurf kommt mit `faces` (Einzelwürfel in Wurfreihenfolge: `{ sides, value, dropped }`), `seed` (Zufallszahl 0 … 2³¹−1) und einer laufenden Nummer `seq` (Reihenfolge der Warteschlange) zu **allen** Clients (`GET /campaigns/:id/rolls/feed`).
- Bis das Paket vorgegebene Ergebnisse kann, zeigt die App eine 2D-Animation (`dnd-app-frontend/src/components/dice/dice-overlay.tsx`). Die 3D-Würfel ersetzen nur diese Darstellung; Warteschlange, Abfrage und Ergebnisanzeige bleiben.
- In 2.0.0 ergibt sich das Ergebnis aus der Physik im würfelnden Browser. Das passt nicht: Die Augen müssen dem Server-Ergebnis entsprechen.

## Benötigt

### 1. Vorgegebene Ergebnisse

```ts
box.roll(notation, { values: number[], seed: number })
// oder je Gruppe: { sides: 20, qty: 2, values: [7, 15] }
```

- `values`: eine Augenzahl je Würfel in Reihenfolge der Notation (bei `qty: 2` zwei Werte). Der Wurf läuft physikalisch normal; am Ende zeigt jeder Würfel oben den vorgegebenen Wert (Vorschlag aus der Planung: das **sichtbare Modell** um eine Symmetrie des Würfels drehen, sodass die gewünschte Fläche dort liegt, wo die Physik eine Fläche oben hat – die Kollisionsform bleibt gleich, die Bewegung ändert sich nicht).
- Ergebnis-Callbacks (`onRollComplete`, `DieResult.value`) liefern die vorgegebenen Werte.
- d100: Wert 1–100 → Zehner- und Einerwürfel passend (`00` + `0` = 100).
- Ungültige Werte (außerhalb 1 … Seiten, falsche Anzahl) → Fehler, Board unverändert.

### 2. Fester Startwert → alle sehen denselben Wurf

- `seed` legt Startposition, Wurfkraft und Drehung fest. Gleicher `seed` + gleiche `arenaAspect` + gleiche Notation + **leeres Board** → auf allen Clients dieselbe Bahn.
- Die App leert das Board vor jedem Wurf (`clear()`) – liegende Würfel aus früheren Würfen spielen keine Rolle. Damit braucht es keine Aufzeichnungen über das Netz: Jeder Client simuliert selbst mit `seed` + `values`.
- Falls die Physik zwischen Browsern doch abweicht (andere Ammo-Builds): Die vorgegebenen `values` garantieren trotzdem dieselben Augen; nur die Bahn kann leicht anders aussehen. Das ist akzeptabel.

### 3. Durchsichtige Ebene über der Seite

- Canvas mit transparentem Hintergrund und **ohne Kasten** (keine sichtbaren Wände/Boden; Schatten optional), Würfel rollen „über den Bildschirm“.
- Die Ebene muss Klicks durchlassen (`pointer-events: none` am Canvas genügt, falls das Paket keine Eingaben braucht).
- Wände an den Rändern des sichtbaren Bereichs (Arena = Viewport), damit keine Würfel aus dem Bild fallen.
- Mobil: kleine Bildschirme, Ausrichtungswechsel (bestehende automatische Größenanpassung).

### 4. Erkennung im Code

- Eine statische Kennung, z. B. `DiceBox.features = { forcedValues: true, seed: true, transparent: true }`, damit die App bei älteren Paketversionen bei der 2D-Darstellung bleibt.

## Erwünscht

- Farbe je Wurf (`themeColor`, gibt es schon) – die App nutzt die Spielerfarbe aus `playerColor(username)`.
- Stil „Glatt“, Größe 8, Darstellung „Original“ (Wunsch des Users aus den Demos).
- Weggelassene Würfel (kh/kl, z. B. Vorteil) nach dem Liegen abdunkeln: `box.dim(dieIds)` oder `values` mit `{ value, dropped: true }`.
- `idle()`/`clear()` mit Ausblenden (Fade) statt hartem Verschwinden.

## Einbindung in die App (wenn das Paket so weit ist)

1. `npm install @robinkirch/dice-box@<version>` im Frontend (eigenes Paket des Users: 2-Wochen-Regel gilt nicht), `npx dice-box-assets public/assets/dice-box`.
2. In `dice-overlay.tsx` eine zweite Darstellung neben `DiceThrow`: per `import()` nachladen (Babylon nur bei Bedarf), Feature-Prüfung über `DiceBox.features`, je Wurf `clear()` → `roll(faces, { seed, values })` → warten → ausblenden → nächster.
3. Fallback auf die 2D-Darstellung bei fehlendem WebGL, `prefers-reduced-motion` oder alter Paketversion.
4. CSP: `worker-src blob:` und `script-src 'wasm-unsafe-eval'` (siehe README des Pakets), falls eine CSP gesetzt wird.
