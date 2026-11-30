# Spielvorlagen – Datenmodell (Vorschlag)

> Stand: 2026-11-30 · Status: **umgesetzt** in Shared 0.18.0, Backend 2.20.0, Frontend 1.10.0 (Abweichungen unten in Abschnitt 10) · Mockups: Artifact „Vorlagen & Charakterbogen“

## 1. Grundsatz

**Ein neues System bedeutet nur eine neue Vorlage (Daten), keine Code-Änderung.**

- Die App kennt **keine Systeme**, nur allgemeine **Bausteine** (Abschnitt 3).
- Die Builder-Schritte heißen in jeder Vorlage gleich. Was ein System nicht braucht, steht auf „nicht genutzt“.
- Systembegriffe (Wesenszüge, Winterphase, Übungsbonus, Ruhm …) sind **Bezeichnungen und Werte in der Vorlage**.
- Code wird nur geändert, wenn ein System einen **neuen Baustein-Typ** braucht. Der neue Baustein steht dann allen Vorlagen zur Verfügung.
- Eine Vorlage ist JSON. Export/Import ist damit dasselbe Format, das auch gespeichert wird.

## 2. Schlüssel statt Namen

Alles in einer Vorlage hat einen festen **`key`** (`a-z`, `0-9`, `_`) und eine änderbare **`label`**.

- Formeln, Modifikatoren, Charakterdaten und Item-Werte verweisen nur auf `key`.
- Umbenennen („Geschick“ → „Gewandtheit“) bricht nichts. Ein `key` ist nach der ersten Veröffentlichung fest.
- Listeneinträge werden mit `liste.eintrag` angesprochen, z. B. `fertigkeiten.wahrnehmung`.
- Bezeichnungen können mehrsprachig sein: `"label": "Stärke"` oder `"label": { "de": "Stärke", "en": "Strength" }`.

## 3. Bausteine

Die Abschnitte entsprechen den Builder-Schritten.

| # | Builder-Schritt | JSON-Feld | Bausteine |
|---|---|---|---|
| 1 | Grunddaten | `meta` | Name, Beschreibung, Sprache, Lizenzhinweis |
| 2 | Grundwerte | `values` (`kind: "input"`) | Zahl, Text, Auswahl, Ja/Nein |
| 3 | Abgeleitete Werte | `values` (`kind: "derived"`), `functions`, `tables` | Formel, eigene Funktion, Tabelle |
| 4 | Proben & Würfe | `checks` | Würfelausdruck, Gesamtformel, Ergebnisstufen, Varianten |
| 5 | Listen | `lists`, `spells` | `entries`, `pairs`, `table`, `chips`; Zauber-Felder + Einträge (3.11) |
| 6 | Ressourcen | `resources`, `events` | Balken, Zähler, Pool, Rast-Ereignisse |
| 7 | Ausrüstungsplätze | `slots`, `itemFields` | Platz, Anzahl, belegt mehrere Plätze |
| 8 | Munition | `ammo` | Name, Plätze je Spieler (Standard) |
| 9 | Fortschritt | `progression` | Spuren: EP, Meilenstein, Häkchen mit Prüfphase, Schwellen, keins |
| 10 | Aufstieg | `advancement` | Schritt-Typen (würfeln/Durchschnitt, Punkte, Auswahl …) |
| 11 | Bogen-Layout | `layout` | Spalten mit Blöcken |
| 12 | Prüfen & veröffentlichen | – | Prüfungen, Version |

### 3.1 Werte (`values`)

```json
{ "key": "ges", "label": "Geschick", "short": "GES", "kind": "input", "type": "number",
  "min": 1, "max": 30, "default": 10, "editableBy": "player", "check": "w20_mod" }
{ "key": "rk", "label": "Rüstungsklasse", "kind": "derived", "formula": "rk_basis + rk_bonus" }
{ "key": "klasse", "label": "Klasse", "kind": "input", "type": "choice", "options": ["kaempfer", "waldlaeufer", "magier"] }
```

- `type`: `number` · `text` · `choice` (`options`, mit eigenen Labels möglich) · `flag`.
- `kind: "derived"` braucht eine `formula`. Spieler können den Wert nicht direkt ändern. Ändern geht nur über einen Modifikator oder den „sonstigen Bonus“.
- `editableBy`: `player` (Standard) oder `dm`.
- `check`: Mit welcher Probe ein Klick auf den Wert würfelt (optional).
- `group`: frei wählbare Gruppe für den Builder („Attribute“, „Kampf“).

### 3.2 Formeln

Formeln sind eine kleine, eigene Sprache. Sie wird geparst und nie per `eval` ausgeführt. Die Engine liegt in `@tavern/shared`, damit Frontend und Backend gleich rechnen.

- Rechenzeichen: `+ - * / ( )`, Vergleiche `== != < <= > >=`, `and`, `or`, `not`
- Variablen: jeder `key` aus `values`, `resources` (`tp.max`, `tp.current`), Listeneinträge (`fertigkeiten.wahrnehmung`)
- Feste Funktionen:
  - `floor`, `ceil`, `round`, `min`, `max`, `clamp(x, lo, hi)`
  - `if(bedingung, dann, sonst)`
  - `lookup(tabelle, schlüssel)`, z. B. für Übungsbonus nach Stufe und Trefferwürfel nach Klasse
  - `has(chipliste, "wert")`, `count(liste)`
- Eigene Funktionen der Vorlage (`functions`):

```json
{ "key": "mod", "params": ["x"], "formula": "floor((x - 10) / 2)" }
```

- Tabellen der Vorlage (`tables`): Schlüssel → Wert, oder Bereiche (`"1-4": 2, "5-8": 3`).
- **Abgeleitete Werte enthalten nie Würfel.** Gewürfelt wird nur in Proben und Aufstiegsschritten.
- Beim Prüfen meldet die Engine unbekannte Schlüssel, Zirkelbezüge und Typfehler mit Pfad, z. B. „`values.rk.formula`: unbekannt `rk_bonsu`“.

### 3.3 Proben (`checks`)

Eine Probe besteht aus drei Teilen:
1. dem **Würfelausdruck**,
2. einer **Gesamtformel**,
3. **Ergebnisstufen**, die der Reihe nach geprüft werden.

Gewürfelt wird **auf dem Server** (Roadmap 3).

```json
{ "key": "w20_mod", "label": "W20 + Modifikator",
  "dice": "1d20", "total": "roll + bonus", "target": "sg",
  "outcomes": [
    { "if": "natural == 20", "label": "Kritischer Erfolg", "tone": "great" },
    { "if": "natural == 1",  "label": "Patzer", "tone": "bad" },
    { "if": "target == null", "label": "" },
    { "if": "total >= target", "label": "Erfolg", "tone": "good" },
    { "label": "Misserfolg", "tone": "bad" } ],
  "variants": [ { "key": "vorteil", "label": "Vorteil", "dice": "2d20kh1" },
                { "key": "nachteil", "label": "Nachteil", "dice": "2d20kl1" } ] }

{ "key": "w20_unter", "label": "W20 ≤ Wert",
  "dice": "1d20", "total": "roll + max(value - 20, 0)",
  "outcomes": [
    { "if": "natural == min(value, 20)", "label": "Kritisch", "tone": "great" },
    { "if": "natural == 20", "label": "Patzer", "tone": "bad" },
    { "if": "natural <= value", "label": "Erfolg", "tone": "good" },
    { "label": "Misserfolg", "tone": "bad" } ] }
```

- Würfelnotation:
  - `NdX`, Summen, Konstanten
  - `khN`/`klN` (höchste/niedrigste N behalten)
  - `cs>=N` (Erfolge zählen, für Würfelpools)
  - `!` (explodieren)
  - Platzhalter `{value}`, z. B. `{value}d6cs>=5`
- In den Formeln verfügbar: `roll` (Summe), `natural` (erster Würfel), `dice` (alle Würfel), `successes`, `value` (der gewürfelte Wert), `bonus` (Wert bzw. Modifikator), `target` (SG oder `null`).
- Werte, Listeneinträge und Item-Aktionen geben an, mit welcher Probe sie würfeln. Den `bonus` bzw. `value` liefern sie selbst.
- **Verdeckt würfeln** (nur DM sieht das Ergebnis) ist eine Option beim Würfeln, keine Eigenschaft der Probe.

### 3.4 Listen (`lists`)

Für alles, was aus mehreren gleichartigen Einträgen besteht, gibt es vier Listentypen.

**`entries`**: Einträge mit Feldern und optionaler Formel je Eintrag. Damit lassen sich D&D-Fertigkeiten und Pendragon-Fertigkeiten mit demselben Typ abbilden:

```json
{ "key": "fertigkeiten", "label": "Fertigkeiten", "type": "entries", "check": "w20_mod",
  "fields": [ { "key": "attr", "type": "valueRef", "fixed": true },
              { "key": "uebung", "type": "choice", "options": [0, 1, 2], "labels": ["", "geübt", "Expertise"],
                "display": "dots" } ],
  "entryFormula": "mod(attr) + ueb * uebung",
  "entries": [ { "key": "akrobatik", "label": "Akrobatik", "attr": "ges" },
               { "key": "wahrnehmung", "label": "Wahrnehmung", "attr": "wei" } ] }

{ "key": "fertigkeiten", "label": "Fertigkeiten", "type": "entries", "check": "w20_unter",
  "fields": [ { "key": "wert", "type": "number", "min": 0, "max": 40 } ],
  "entryFormula": "wert", "checkmarks": true, "allowCustom": false,
  "entries": [ { "key": "schwert", "label": "Schwert", "wert": 10 } ] }
```

**`pairs`**: Gegensatzpaare mit fester Summe. Gespeichert wird nur die linke Seite, die rechte ist `sum - links`.

```json
{ "key": "wesenszuege", "label": "Wesenszüge", "type": "pairs", "sum": 20, "check": "w20_unter",
  "checkmarks": true, "highlightFrom": 16,
  "entries": [ { "key": "keusch", "left": "Keusch", "right": "Wollüstig", "default": 10 } ] }
```

**`table`**: Zeilen mit frei definierten Spalten, z. B. Pferde oder Gefolge.

```json
{ "key": "pferde", "label": "Pferde", "type": "table",
  "columns": [ { "key": "name", "type": "text" }, { "key": "art", "type": "text" },
               { "key": "tp", "type": "number" }, { "key": "schaden", "type": "dice" } ] }
```

**`chips`**: Texteinträge mit Quelle, z. B. Resistenzen, Zustände, Sprachen. Modifikatoren können Einträge anhängen.

Optionen für alle Listentypen:
- `allowCustom`: Spieler dürfen eigene Einträge anlegen (Leidenschaften)
- `checkmarks`: Erfahrungshäkchen
- `highlightFrom`
- `editableBy`

### 3.5 Ressourcen (`resources`) und Ereignisse (`events`)

```json
{ "key": "tp", "label": "Trefferpunkte", "type": "bar", "max": "tp_max", "temp": true,
  "markers": [ { "at": "0", "label": "Bewusstlos" } ],
  "on": { "lange_rast": "max" } }
{ "key": "zauber_1", "label": "Zauberplätze Grad 1", "type": "counter", "max": "lookup(zauberplaetze_1, stufe)",
  "on": { "lange_rast": "max" } }
{ "key": "tw", "label": "Trefferwürfel", "type": "pool", "dice": "lookup(trefferwuerfel, klasse)", "max": "stufe",
  "on": { "lange_rast": "current + max(floor(max / 2), 1)" } }
```

- `type`: `bar` (aktuell/max, optional temporär), `counter` (●●○), `pool` (Würfel zum Ausgeben).
- `events` sind Ereignisse der Vorlage („Kurze Rast“, „Lange Rast“, „Neuer Tag“). Jede Ressource legt fest, was das Ereignis mit ihr macht: `"max"`, `"0"` oder eine Formel mit `current`/`max`. Ereignisse erscheinen als Knöpfe im Bogen und werden protokolliert.

### 3.6 Ausrüstungsplätze (`slots`) und Item-Werte

```json
"slots": [ { "key": "ruestung", "label": "Rüstung" },
           { "key": "haupthand", "label": "Haupthand" }, { "key": "nebenhand", "label": "Nebenhand" },
           { "key": "ring", "label": "Ring", "count": 2 } ]
```

**Item-Werte je Vorlage** liegen im Grimoire (Entscheidung 2026-11-30), z. B. für eine Lederrüstung:

```json
{ "slot": "ruestung",
  "modifiers": [ { "target": "rk_basis", "op": "set", "value": "11 + mod(ges)" } ],
  "fields": { "gewicht": 10 } }
```

Ein Langbogen belegt zwei Plätze und bringt eine Aktion mit:

```json
{ "slot": "haupthand", "occupies": ["haupthand", "nebenhand"],
  "actions": [ { "label": "Angriff", "check": "w20_mod", "bonus": "mod(ges) + ueb",
                 "damage": "1d8 + mod(ges)", "damageType": "Stich" } ] }
```

- `itemFields`: zusätzliche Felder, die der Grimoire-Editor für diese Vorlage anzeigt (Gewicht, Eigenschaften …), gleiche Feldtypen wie bei Listen.
- **Pro Kampagne** gibt es nur Ausnahmen (gleiche Struktur, überschreibt die Item-Werte).

### 3.7 Modifikatoren

```json
{ "target": "rk_bonus", "op": "add", "value": "2", "when": "equipped" }
{ "target": "resistenzen", "op": "append", "value": "Feuer", "when": "equipped" }
{ "target": "fertigkeiten.heimlichkeit", "op": "variant", "value": "nachteil", "when": "equipped" }
```

- `op`:
  - `add`: Summe aller `add`
  - `set`: der höchste `set` gewinnt und ersetzt die Formel
  - `min`: Untergrenze
  - `max`: Obergrenze
  - `append`: hängt an Chips an
  - `variant`: Probe würfelt standardmäßig mit dieser Variante
- `when`: `equipped` (Standard für Items), `always`, `carried`.
- **Feste Rechenreihenfolge:** Formel → `set` → `add` → `min` → `max`. Der Bogen zeigt die Herleitung (Tooltip „so setzt sich das zusammen“).
- **Quellen von Modifikatoren:** Items, „sonstiger Bonus“ (Wert, Bonus, Grund, gilt bis; vom Spieler oder DM) und Chips mit Modifikatoren (Zustände, z. B. „Vergiftet“).

### 3.8 Munition (`ammo`)

```json
"ammo": { "label": "Köcher", "defaultSlots": 1 }
```

Die Vorlage gibt nur Name und Standard-Plätze vor. Welche Grimoire-Kategorien erlaubt sind, bleibt Kampagnen-Einstellung (`inventorySettings.ammo`, besteht seit Backend 2.19.0), weil die Kategorien vom Grimoire abhängen.

### 3.9 Fortschritt (`progression`)

Eine Vorlage hat beliebig viele **Spuren**. Jede Spur nutzt eine der festen Arten:

```json
"progression": [
  { "key": "stufe", "label": "Stufe", "mode": "xp", "value": "ep", "level": "stufe",
    "table": "ep_schwellen", "awardedBy": "dm" },
  { "key": "ruhm", "label": "Ruhm", "mode": "thresholds", "value": "ruhm", "table": "ruhm_schwellen" },
  { "key": "erfahrung", "label": "Winterphase", "mode": "checkmarks",
    "lists": ["fertigkeiten", "wesenszuege", "leidenschaften"],
    "dice": "1d20", "success": "natural > value or natural == 20", "gain": "1" } ]
```

| `mode` | Ablauf |
|---|---|
| `xp` | DM vergibt Punkte an Gruppe/Einzelne, Balken bis zur Schwelle, beim Erreichen wird ein Aufstieg angeboten |
| `milestone` | DM gibt einen Aufstieg frei (Gruppe/Einzelne) |
| `checkmarks` | Häkchen an Einträgen; DM startet die Prüfphase (Name aus `label`), Server würfelt, DM bestätigt; bei `pairs` passt sich die Gegenseite an |
| `thresholds` | Wert mit Schwellen (Ruhm), beim Erreichen optional Aufstieg |
| `none` | Werte frei bearbeiten |

Ob der DM einen Aufstieg freigeben muss, ist eine **Kampagnen-Einstellung**, nicht Teil der Vorlage.

### 3.10 Aufstieg (`advancement`)

Aufstiegsschritte hängen an einer Spur. `when` legt fest, auf welchen Stufen ein Schritt kommt.

```json
"advancement": [
  { "track": "stufe", "when": "always", "type": "rollOrAverage", "target": "tp_max",
    "dice": "lookup(trefferwuerfel, klasse)", "add": "mod(kon)", "min": 1 },
  { "track": "stufe", "when": "level in [4, 8, 12, 16, 19]", "type": "points",
    "targets": ["str", "ges", "kon", "int", "wei", "cha"], "amount": 2, "maxPer": 2, "cap": 20,
    "alternative": "note" },
  { "track": "stufe", "when": "always", "type": "note", "label": "Klassenmerkmale" } ]
```

Schritt-Typen:
- `rollOrAverage`: würfeln oder Durchschnitt; was erlaubt ist, regelt die Kampagne
- `points`: Punkte verteilen
- `choose`: N Einträge einer Liste wählen bzw. ein Feld setzen (z. B. neue Übung)
- `addEntry`: Eintrag zu einer Liste hinzufügen
- `set`: Wert per Formel setzen
- `note`: Freitext mit Hinweis

Jeder Schritt wird protokolliert.

### 3.11 Zauber (`spells`) – eigene Tabelle (Entscheidung 2026-11-30)

Zauber sind **keine** Grimoire-Rezepte. Sie bekommen eine eigene Tabelle, weil später eigene Zauber dazukommen (vorerst nicht umgesetzt).

- Die Vorlage legt fest, **welche Felder** ein Zauber hat (unterscheidet sich je System) und bringt einen **JSON-Block mit Einträgen** mit:

```json
"spells": {
  "fields": [ { "key": "grad", "type": "number", "min": 0, "max": 9 },
              { "key": "schule", "type": "choice", "options": ["bannmagie", "beschwoerung", "…"] },
              { "key": "zeitaufwand", "type": "text" }, { "key": "reichweite", "type": "text" },
              { "key": "komponenten", "type": "text" }, { "key": "dauer", "type": "text" },
              { "key": "konzentration", "type": "flag" }, { "key": "ritual", "type": "flag" },
              { "key": "klassen", "type": "multiChoice", "options": ["barde", "kleriker", "…"] },
              { "key": "beschreibung", "type": "longText" } ],
  "entries": [ { "key": "magisches_geschoss", "label": "Magisches Geschoss", "grad": 1, "schule": "hervorrufung", "…": "…" } ] }
```

- **Importer:** Wählt eine Kampagne eine Vorlage (bzw. eine neue Vorlagenversion), liest der Importer den Block und füllt die Tabelle. Abgleich über `key`: neue Einträge anlegen, geänderte aktualisieren, entfernte als „nicht mehr in der Vorlage“ markieren (nicht löschen, falls ein Charakter sie nutzt). Eigene Zauber (später, `source: "custom"`) fasst der Importer nie an.
- So lassen sich mehrere Systeme pflegen: Zauberliste in der Vorlage ändern → neue Version → Kampagne übernimmt per Knopfdruck.
- **Im Charakterbogen:** `entries`-Liste mit dem Feldtyp `spellRef` (Spieler wählt aus der Tabelle, gefiltert z. B. nach `klassen`), Felder je Charakter wie `vorbereitet`. Der Block `list` zeigt sie an, Klick öffnet die Details.
- Der Importer wird so gebaut, dass er später auch andere Inhaltstabellen der Vorlage füllen kann (z. B. Talente), aber vorerst gibt es nur `spells`.

### 3.12 Bogen-Layout (`layout`)

```json
"layout": { "columns": [
  [ { "block": "grid", "title": "Attribute", "source": ["str", "ges", "kon", "int", "wei", "cha"], "show": "mod" },
    { "block": "bar", "source": "tp" } ],
  [ { "block": "list", "source": "fertigkeiten", "columns": 2 } ],
  [ { "block": "valueList", "source": ["rk", "ini", "bewegung", "ueb"], "style": "tiles" },
    { "block": "counters", "source": ["zauber_1", "zauber_2", "tw"], "events": ["kurze_rast", "lange_rast"] },
    { "block": "chips", "source": ["resistenzen", "zustaende"] },
    { "block": "equipment" } ] ] }
```

- Block-Typen: `grid`, `valueList`, `list` (für `entries`), `pairs`, `table`, `counters`, `bar`, `progress`, `chips`, `equipment`, `text`.
- Jeder Block hat `title`, `source` und blockeigene Optionen. Auf dem Handy stehen die Spalten untereinander.
- Fehlt `layout`, erzeugt der Builder einen Standardbogen aus allen Werten und Listen.

## 4. Charakterdaten

Pro Charakter (Kampagne + Spieler) ein JSON-Dokument, gespeichert nach `key`:

```json
{ "template": { "id": "…", "version": 3 },
  "values":    { "str": 12, "ges": 16, "klasse": "waldlaeufer", "ep": 14150, "stufe": 5 },
  "lists":     { "fertigkeiten": { "wahrnehmung": { "uebung": 2 } },
                 "wesenszuege": { "keusch": { "left": 13, "check": true } },
                 "pferde": [ { "name": "Donnerhuf", "art": "Streitross", "tp": 38, "schaden": "6d6" } ] },
  "resources": { "tp": { "current": 38, "temp": 5 }, "zauber_1": { "current": 2 } },
  "bonuses":   [ { "target": "rk_bonus", "op": "add", "value": "2", "reason": "Schild des Glaubens", "by": "dm", "until": "Szenenende" } ],
  "notes":     { "klassenmerkmale": "…" } }
```

- Gespeichert werden nur **Eingaben**. Abgeleitete Werte rechnet die Engine immer neu.
- Ausrüstung liegt weiter im Inventar. Der Bogen liest die ausgerüsteten Items von dort.
- Der Server prüft jede Änderung gegen die Vorlagenversion des Charakters (Typen, Grenzen, `editableBy`).
- **Wechsel auf eine neue Vorlagenversion:** Zuordnung über `key`. Neue Schlüssel bekommen ihren Standardwert, entfernte werden gemeldet und nach Bestätigung verworfen. Der Hinweis vor dem Update zeigt genau diese Liste.

## 5. Speicherort

| Was | Wo | Begründung |
|---|---|---|
| Vorlagen + Versionen | **Main-DB**: `Templates` (id, creatorUsername, name), `TemplateVersions` (templateId, version, status entwurf/veröffentlicht, json, publishedAt) | Wird wie Grimoires auf der Startseite angelegt und von mehreren Kampagnen/Grimoires genutzt |
| Mitgelieferte Vorlagen | Dateien im Backend (`templates/*.json`), beim Start als schreibgeschützte Vorlagen eingespielt | Gleiche Versionierung, kein Sonderweg |
| Item-Werte je Vorlage | **Grimoire-DB**: `RecipeTemplateData` (recipeId, templateId, json) | Entscheidung 2026-11-30 |
| Vorlage einer Kampagne | Grimoire-DB `Campaigns`: `templateId`, `templateVersion` | Feste Version je Kampagne |
| Ausnahmen je Kampagne | Grimoire-DB `CampaignItemOverrides` (campaignId, recipeId, json) | Nur Abweichungen |
| Charaktere | Grimoire-DB `Characters` (campaignId, userId, templateVersion, json, updatedAt) | Neben Inventar und Protokoll |
| Zauber | Grimoire-DB `Spells` (id, templateId, key, source `template`/`custom`, removedFromTemplate, json) | Vom Importer aus der Vorlage gefüllt; mehrere Kampagnen mit derselben Vorlage teilen sich die Einträge |

Schemas als zod in `@tavern/shared` (Vorlage, Charakter, Item-Werte). Die Formel- und Würfel-Engine liegt ebenfalls dort. Neue Tabellen nur über Migrationen.

## 6. Abdeckung: D&D 5.2 (SRD) und Pendragon

| Bereich | D&D 5.2 | Pendragon | Baustein |
|---|---|---|---|
| Attribute | 6 Werte + `mod()` | GRÖ, GES, STÄ, KON, ERS | `values`, `functions` |
| Abgeleitet | RK, Initiative, Übungsbonus, passive Wahrnehmung | Schaden, Heilrate, Bewegung, TP, schwere Wunde | `values` derived, `tables` |
| Proben | W20 + Mod gegen SG, Vorteil/Nachteil | W20 ≤ Wert, Kritisch = Wert, Werte > 20 | `checks` |
| Fertigkeiten | Attribut + Übung/Expertise | Zahlenwert | `lists` `entries` |
| Wesenszüge | – | 13 Paare, Summe 20 | `lists` `pairs` |
| Leidenschaften | – | eigene Einträge | `entries` + `allowCustom` |
| Rettungswürfe | je Attribut geübt/nicht | – | `entries` |
| Ressourcen | TP, Zauberplätze, Trefferwürfel, Rasten | TP | `resources`, `events` |
| Ausrüstung | Rüstung, Schild, Waffen, Ringe | Rüstung, Schild, Waffe | `slots`, Modifikatoren |
| Fortschritt | EP-Schwellen oder Meilensteine | Häkchen + Winterphase, Ruhm | `progression` |
| Aufstieg | TP, Attributspunkte (4/8/12/16/19), Merkmale | Ruhmespunkte | `advancement` |
| Tabellen | – | Pferde, Gefolge | `lists` `table` |

**Entschieden (2026-11-30):**
- **D&D-Klassen:** Die Klasse ist ein Auswahlwert mit Tabellen (Trefferwürfel, Zauberplätze). **Multiclassing vorerst nicht** (siehe Abschnitt 9).
- **Zauber:** eigene Tabelle, gefüllt aus der Vorlage (Abschnitt 3.11).
- **Pendragon-Alterung und Jahresereignisse in der Winterphase:** `note`-Schritt, keine Automatik.

**Noch offen:**
- **Waffenmeisterschaften (5.2):** als Item-Feld + Chip, ohne Automatik.
- **Vergleichende Proben** (Ritter gegen Ritter): kommen mit dem Würfeln (Roadmap 3), nicht mit der Vorlage.

## 7. Lizenzen der mitgelieferten Vorlagen

- **SRD 5.2** steht unter **CC BY 4.0**. Wir müssen sie namentlich nennen (Hinweis in `meta.license`, sichtbar in der Vorlage und im README).
- **Pendragon** ist ein kommerzielles System (Chaosium). Mechaniken sind frei, Texte und der Name sind es nicht. **Vorerst heißt die Vorlage „Pendragon“** (Entscheidung 2026-11-30); keine Regeltexte übernehmen. Vor dem Deployment entscheidet der User, ob er die Lizenz anfragt oder die Vorlage neutral umbenennt (offener Punkt in CLAUDE.md).

## 8. Umsetzungsreihenfolge (Vorschlag)

1. **Shared:** zod-Schema der Vorlage, Formel-Engine, Würfelnotation (nur Parser), Prüfung mit Fehlerpfaden; viele Unit-Tests.
2. **Backend:**
   - Main-Migration `Templates`/`TemplateVersions`
   - CRUD, Versionen veröffentlichen
   - JSON-Import/-Export
   - mitgelieferte Vorlagen
3. **Frontend:** Reiter „Spielvorlagen“ und Builder (Schritte 1–12, Testcharakter).
4. **Charakterbogen:** Grimoire-Migration `Characters`, Bogen aus `layout`, Eingaben, Herleitung.
5. **Items je Vorlage:** `RecipeTemplateData`, Grimoire-Editor, Ausrüsten, Modifikatoren.
6. **Würfeln** (Roadmap 3) mit Proben aus der Vorlage.
7. **Fortschritt und Aufstieg.**
8. **Zauber:** Grimoire-Migration `Spells`, Importer, Liste im Bogen.
9. **Mitgelieferte Vorlagen** fertigstellen: D&D 5.2 SRD mit Item-Paket und Zauberliste, Pendragon, leer.

## 9. Für später (bewusst zurückgestellt)

- **Multiclassing (D&D):** mehrere Klassen mit eigener Stufe je Klasse. Braucht vermutlich einen Listentyp „Klassen“ (Eintrag = Klasse + Stufe), Gesamtstufe als Summe, Trefferwürfel-Pools je Klasse und Aufstieg mit Wahl der Klasse. Bis dahin: eine Klasse, Sonderfälle über „sonstiger Bonus“ und Notizen.
- **Eigene Zauber** (`source: "custom"`): anlegen durch DM/Spieler, Rechte wie bei Rezepten.
- **Weitere Inhaltstabellen** über denselben Importer (Talente, Hintergründe …).
- **Tabellenwurf** als Baustein (z. B. Pendragon-Jahresereignisse automatisch würfeln).

## 10. Stand der Umsetzung (2026-11-30)

- **Engine** in `dnd-app-shared/src/templates/` (`formula.ts`, `dice.ts`, `engine.ts`, `schema.ts`, `types.ts`); Tests in `dnd-app-backend/tests/templateEngine.test.ts`.
- **Mitgelieferte Vorlagen** als Dateien in `dnd-app-backend/templates/` (feste IDs `builtin-dnd5e`, `builtin-pendragon`, `builtin-empty`).
- **Zusätzlich zum Vorschlag:** Wert-Option `hidden` (Hilfswert, z. B. RK-Basis), Wert-Option `checkBonus` (Bonus für die Probe, z. B. `mod(value)`), Ereignisse (`events`) als eigener Baustein für Rasten, Spieler-Anfrage für Freigaben (`requested`).
- **Würfe** liegen zusätzlich in der Tabelle `Rolls` (verdeckte Würfe, Liste „Letzte Würfe“); Live-Updates kommen mit Roadmap 3 (bis dahin lädt der Bogen die Würfe alle 10 s neu).
- **Munition:** Name und Standard-Plätze aus `ammo` der Vorlage; die Kampagne pflegt nur die erlaubten Kategorien und Abweichungen je Spieler (`inventorySettings.ammo.slots`, leer = Standard, 0 = keine Plätze). `ammo.name` in der Kampagne ist nur noch Altwert.
- **Inventar-Regel:** `inventory: { mode: 'slots' | 'weight', weightField, unit }`. Gewicht: Stückgewicht aus dem Item-Feld `weightField` × Menge; Tragegewicht setzt die Kampagne (Standard + je Spieler); überladene Items gelten als temporär (beim Lesen berechnet). Gruppeninventare behalten Plätze.
- **Mitgelieferte Vorlagen:** jede Datei `dnd-app-backend/templates/<name>.json` wird zu `builtin-<name>` (neue Vorlage = neue Datei). Zusätzlich zu D&D, Pendragon und leer gibt es „Pendragon (dt. Ausgabe 1988)“ im Aufbau des deutschen Bogens; Ritterwürde = Formel über die markierten Merkmale (`wesenszuege.tapfer + …`), Wappen vorerst als Text (kein Bild-Block).
- **D&D-Zauberliste:** alle 339 Zauber aus dem SRD 5.2.1, vollständig ins Deutsche übersetzt (Maße in Metern: 1,5 m je 5 Fuß, 1,5 km je Meile), Felder Grad, Schule, Zeitaufwand, Reichweite, Komponenten, Wirkungsdauer, Konzentration, Ritual, Klassen (Schlüssel), Beschreibung; englischer Name in `label.en`. Weitere Zauber über den JSON-Import im Builder (Schritt „Listen“ → Zauber).
- **Builder:** Ergebnisstufen und Varianten von Proben, Markierungen von Ressourcen und Modifikatoren von Chips werden als JSON-Felder bearbeitet.
