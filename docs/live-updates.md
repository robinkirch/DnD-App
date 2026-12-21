# Live-Updates – Plan für Frontend, Backend und Shared

> Stand: 2026-12-12. **Umgesetzt: B1 + B2** (Frontend 1.49.0, Backend 3.19.0, Shared 0.46.0), **B3, C (Bogen), D (Markierungen)** (Frontend 1.50.0, Backend 3.20.0, Shared 0.47.0). Offen: C für Notizen/Monster/Quests und Inventar-Drag-Schutz, D für den Stift, E (zurückgestellt), E2.
> Ziel: Was ein Mitglied einer Kampagne ändert, sehen alle anderen sofort (< 1 s), ohne Neuladen und ohne das heutige Dauer-Polling.

## 1. Ausgangslage

### 1.1 Servertest (Produktion, 2026-12-12, Endpunkt `GET /api/health/stream`)

| Prüfung | Ergebnis | Folge |
|---|---|---|
| Pufferung (nginx → Apache → Passenger) | keine, Zeilen kommen sofort | Server-Sent Events (SSE) funktionieren |
| Prozesse | **ein** Node-Prozess je App | Verteilen im Arbeitsspeicher reicht (kein Redis, keine DB-Tabelle) |
| Leerlauf | Verbindung wird nach **60 s ohne Daten** getrennt | Lebenszeichen alle 25 s |
| Lange Verbindung mit Daten | 92 s ohne Abbruch | Grenze gilt nur für Stille |
| HTTP/2 | beide Domains | viele parallele Streams je Browser kein Problem |

### 1.2 Heute: Polling

| Stelle (Frontend) | Intervall | Was |
|---|---|---|
| `components/dice/dice-overlay.tsx` (`FEED_INTERVAL_MS`) | 1,5 s | Würfel-Feed `GET /rolls/feed?after=` |
| `useMaps(…, live)` | 4 s | Karten, Hervorhebung |
| `useMapMarkers` | 6 s | Markierungen |
| `useMapStrokes` | 5 s | Zeichnungen |
| `useMapPresence` | 10 s | wer auf welcher Karte ist |
| `map-tab.tsx` Lebenszeichen | 25 s | `PUT /maps/presence` |
| `useRolls` | 10 s | Würfelprotokoll |
| `useCampaign(…, live)` | 30 s | Tracker am Kartentisch |
| `useProgression` | 30 s | EP/Prüfphase |
| alles andere | nur bei Fokus/Invalidate | Notizen, Bestiarium, Questbretter, Inventar, Charakterbogen, Grimoire, Sessions … |

Alles ohne Intervall (Inventar, Notizen, Bogen …) ist heute **gar nicht live**. Ein anderer Spieler sieht die Änderung erst beim Reiterwechsel oder beim Fokus auf das Fenster.

## 2. Grundsatz: Signale statt Daten

Der Server schickt über **eine SSE-Verbindung je geöffneter Kampagne** nur kurze Signale wie „Bereich X hat sich geändert“, etwa `{ topic: 'notes', id: '…' }`. Der Browser lädt dann über die **bestehende API** nach, also mit den Rechten des Betrachters.

Warum so:
- **Rechte bleiben an einer Stelle:** Rezept-Rechte, Kriegsnebel, verdeckte und „?“-Würfe, „nur DM“-Markierungen und verborgene Karten filtert weiterhin die normale API. Ein Signal verrät keine Inhalte.
- **Wenig neuer Code je Funktion:** Eine neue Funktion braucht nur ein Signal und den passenden Query-Schlüssel.
- **Robust:** Wurde ein Signal verpasst, weil die Verbindung kurz weg war, holt der Browser beim Wiederverbinden einfach alles neu.

Ausnahmen mit Nutzdaten im Signal, weil sie flüchtig sind und nicht in der DB stehen:
- **Präsenz:** wer gerade wo ist.
- **Flüssige Bewegungen** (Paket D): eine Markierung, die gerade gezogen wird.
- **Tipp-/Bearbeitungshinweise:** „X bearbeitet gerade …“.
- **Änderungen am gemeinsamen Dokument** (Abschnitt 6.10).

### Ablauf

```
Browser A                        Backend                                  Browser B
PUT /notes/42  ───────────────▶  Route speichert (Commit)
                                 Antwort 2xx ─▶ liveBus.publish(campaign, {topic:'notes', id:42})
                                                         │
                                 SSE /campaigns/:id/live ◀┘ (alle Verbindungen der Kampagne,
                                                             je Empfänger gefiltert)
                                 ──────────── event: change ──────────────▶  invalidateQueries(['campaign',id,'notes'])
                                                                         ◀── GET /notes  (normale API, eigene Rechte)
```

## 3. Shared (`dnd-app-shared`)

**Neu: `src/live.ts`** (Export über `index.ts`, Schemas in `schemas`):

- `LIVE_TOPICS`: feste Liste der Bereiche (Vorschlag in Abschnitt 5, Spalte „Topic“). Ein Topic entspricht etwa einem Query-Schlüssel im Frontend.
- `LiveSignal`: Typ `{ seq: number; topic: LiveTopic; id?: string; scope?: string; by?: string; at: number }`.
  - `id`: betroffener Datensatz, z. B. Karte oder Notiz.
  - `scope`: Unterbereich, z. B. Inventar-Container `player:<username>` oder `group:<name>`, oder `mapId` bei Markierungen.
  - `by`: Username des Auslösers. Damit ignoriert der Browser eigene Signale, die er schon selbst aktualisiert hat.
- `LivePresence`: Typ `{ username; where: { tab?: CampaignTab; section?: TabSection; mapId?: string; sheetOf?: string; book?: 'notes'|'bestiary' }; since }`.
- Eventtypen des Streams:

  | Event | Inhalt |
  |---|---|
  | `hello` | `seq`, Server-Start, eigene Verbindungs-ID, Sitzungs-ID der Kampagne (gleich für alle Verbundenen) |
  | `change` | `LiveSignal` |
  | `presence` | Liste |
  | `transient` | Paket D, Tipp-Hinweise |
  | `resync` | „alles neu laden“ |
  | `bye` | Zugriff entzogen |

  Dazu Kommentarzeilen als Lebenszeichen.
- Konstanten:
  - `LIVE_HEARTBEAT_SECONDS = 25`
  - `LIVE_RETRY_MS = 3000`
  - `LIVE_BUFFER_SIZE` (Ringpuffer je Kampagne, z. B. 500 Signale)
  - `LIVE_FALLBACK_POLL_SECONDS = 60` (langsames Polling, solange die Verbindung steht)
- zod-Schemas: `presenceUpdateSchema` (Body von `PUT /live/presence`), `transientSchema` (Paket D).
- Version: Minor.

Bestehende Teile, die betroffen sind: `maps.ts` (`MAP_PRESENCE_*` → durch `LIVE_*` ersetzen, sobald die alte Präsenz entfällt) und `tabs.ts` (`CampaignTab`/`TabSection` werden in `LivePresence.where` wiederverwendet).

## 4. Backend (`dnd-app-backend`)

### 4.1 Neue Dateien

**`src/services/liveBus.ts`:** der Signalbus im Arbeitsspeicher.
- Je Kampagne:
  - Verbindungsliste: `res`, Username, `isDm`, Verbindungs-ID, letzte Präsenz;
  - laufende `seq`;
  - Ringpuffer der letzten Signale für Wiederaufnahme per `Last-Event-ID`.
- `publish(campaignId, signal, filter?)`: verschickt an alle Verbindungen der Kampagne, wobei `filter(conn)` einzelne Empfänger ausschließen kann. Beispiel: Signale zu verborgenen Karten nur an den DM.
- `publishGrimoire(grimoireId, signal)`: sucht alle Kampagnen des Grimoires (Main-DB, kurz gecacht) und ruft `publish` je Kampagne auf.
- `kick(campaignId, username)` schickt `bye` und schließt die Verbindung. Gebraucht bei Spieler entfernen, Kampagne löschen, Konto löschen und Passwortwechsel.
- Grenzen: höchstens z. B. 8 Verbindungen je Nutzer und 1000 insgesamt, sonst 429.
- Lebenszeichen alle 25 s über einen gemeinsamen Timer für alle Verbindungen.
- Hinweis im Code: Gilt nur bei **einem** Prozess. Startet Passenger je wieder mehrere, braucht es einen gemeinsamen Kanal (DB-Tabelle mit `seq` oder Redis). Der Test-Endpunkt zeigt das an der `pid`.

**`src/routes/campaign/live.ts`:**
- `GET /campaigns/:campaignId/live`: SSE, hinter `campaignContext()`.
  - Header wie `healthStream.ts` (`X-Accel-Buffering: no`, `Cache-Control: no-cache, no-transform`).
  - Erst `retry`, dann `hello`. Bei `Last-Event-ID` die verpassten Signale aus dem Ringpuffer; ist der Puffer zu kurz oder der Server neu gestartet, `resync`.
  - Dann die aktuelle Präsenz.
- `PUT /campaigns/:campaignId/live/presence`: Wo bin ich gerade? Body `presenceUpdateSchema`. Wird bei jedem Wechsel gesendet, nicht im Takt. Online ist man, solange die Verbindung steht.
- Doku über `documentedRouter` (die Stream-Route als `text/event-stream` beschreiben wie bei `/health/stream`), danach `npm run docs:export`.

**Auth für den Stream:** Der Browser liest ihn per `fetch` mit `Authorization`-Header, nicht per `EventSource`, denn das kann keine Header senden. Damit gelten `authenticateToken` und `campaignContext()` unverändert. Ein Token im Query-String landet im Request-Log und kommt deshalb nicht in Frage.

### 4.2 Zentraler Haken: Signale deklarativ an der Route

`src/http/documentedRouter.ts` bekommt in `RouteSpec` das neue Feld:

```ts
/** Signal(e) nach erfolgreicher Antwort (Status < 400), z. B. 'notes' oder (req, res) => [{ topic: 'maps.markers', scope: req.params.mapId }] */
live?: LiveTopic | LiveTopic[] | ((req, res) => LiveSignalInput[] | null);
```

- Ausgelöst wird im `res.on('finish')` bei Status < 400, also erst nach dem Commit. Fehlgeschlagene Requests senden nichts.
- `by` = `req.user.username`.
- Grimoire-Routen (`/grimoires/:grimoireId/…`) rufen `publishGrimoire` auf, Kampagnen-Routen `publish`.
- Sonderfälle mit Filter (verborgene Karte, „nur DM“-Markierung, verdeckter Wurf) liefern über die Funktionsform zusätzlich `dmOnly: true`.
- Ein Test prüft, dass **jede** schreibende Route (POST/PUT/PATCH/DELETE unter `/campaigns/:id` und `/grimoires/:id`) entweder `live` gesetzt hat oder ausdrücklich `live: null` (bewusst ohne Signal). So kann keine neue Route das Signal vergessen.

### 4.3 Änderungen je Route

Die Signale je Route stehen in Abschnitt 5. Zusätzlich zum `live`-Feld:

| Datei | Änderung |
|---|---|
| `routes/campaigns.ts` | `DELETE /:id` → `kick` aller; `DELETE /:id/players/:username` → `kick(username)` + `members`; `PUT /:id` → `campaign` (Einstellungen, Reiter, Rechte) |
| `routes/invites.ts` | `POST /accept` → `members` |
| `routes/me.ts` | `PATCH /` (Username/Charaktername/Bild) → `members` in allen Kampagnen des Nutzers; Präsenz-Einträge umschlüsseln. `POST /password` und `POST /delete` → `kick` in allen Kampagnen |
| `routes/campaign/maps.ts` | `PUT /maps/presence` bleibt vorerst für alte Clients, entfällt nach der Umstellung. Signale zu verborgenen Karten und „nur DM“-Markierungen nur an den DM, Aufdecken → an alle. Nebel: `maps.fog` |
| `routes/campaign/characters.ts` | `POST /rolls` → `rolls` mit `seq`; `PUT /rolls/:id/animation` → `rolls.animation` mit `id`. Charakter-PUT: Konfliktschutz (Abschnitt 6.6) |
| `routes/templates.ts` | `POST /:id/publish` → `template` in allen Kampagnen mit dieser Vorlage (Hinweis „Update verfügbar“ beim DM) |
| `routes/healthStream.ts` | bleibt als Diagnose, `STREAM_LIMITS` unverändert |

### 4.4 Tests (Vitest/Supertest)

- `tests/liveBus.test.ts`:
  - `publish` mit Filter;
  - Ringpuffer und `Last-Event-ID`;
  - `resync` bei Lücke;
  - `kick`;
  - Grenzen;
  - Lebenszeichen per Fake-Timer.
- `tests/live.test.ts` (Supertest):
  - Stream nur für Mitglieder (401 ohne Token, 404 ohne Mitgliedschaft);
  - Notiz anlegen → Signal kommt;
  - fehlgeschlagener Request → kein Signal;
  - Spieler bekommt kein Signal zu einer „nur DM“-Markierung.
- Abdeckungstest über alle registrierten Routen (siehe 4.2).

## 5. Signale je Bereich

„Empfänger“ = alle verbundenen Mitglieder der Kampagne, außer wo anders angegeben. Der Frontend-Schlüssel ist das, was bei Eingang invalidiert wird (`queryKeys` in `src/lib/queries.ts`).

| Topic | Ausgelöst durch | Frontend-Schlüssel |
|---|---|---|
| `campaign` | `PUT /campaigns/:id`, `PATCH /tracking`, `PATCH /template`, `PUT /design` (nur eigener Nutzer) | `campaign(id)` |
| `members` | Beitritt, Entfernen, `PATCH /me` | `campaign(id)`, `characters(id)` |
| `grimoire` | Rezepte, Kategorien, Seltenheiten, Item-Import, Systemwerte (`/grimoires/:id/…`) | `campaignGrimoire(id)`, `itemData(id)` |
| `itemOverrides` | `PUT/DELETE /item-overrides/:recipeId` | `itemOverrides(id)` |
| `inventory` (`scope` = Container) | alle `/inventory/*`, Crafting, Ausrüsten, Startausrüstung | gezielt `ownInventory` / `groupInventory` / `playerInventory` / `money`, sonst `inventory(id)` |
| `characters` (`id` = Username) | `PUT /characters/:u`, `events`, `advance`, `request`, `approve`, `start-items` | `character(id, u)`, `characters(id)` |
| `progression` | `/progression/*` | `progression(id)`, `characters(id)` |
| `rolls` (`id` = Wurf, `seq`) | `POST /rolls` | Würfel-Feed abrufen, `rolls(id)` |
| `rolls.animation` (`id`) | `PUT /rolls/:id/animation` | Würfel-Ebene wartet nicht mehr 3 s, sondern lädt sofort |
| `notes` | `/notes*` | `notes(id)` |
| `monsters` | `/monsters*` | `monsters(id)` |
| `questboards` | `/questboards*` | `questboards(id)`, `maps(id)` (Quest-Markierungen) |
| `sessions` | `/sessions*`, Session-Notiz | `sessions(id)` (+ Protokoll) |
| `log` | jeder Eintrag über `customLogger` (zentral in `logService`) | Protokoll-Query der Kampagne |
| `maps` | Karte anlegen/ändern/löschen, `PATCH /maps/settings` (Hervorhebung, Stempel), Questbrett-Verknüpfung | `maps(id)` |
| `maps.markers` (`scope` = mapId) | Markierungen | `mapMarkers(id, mapId)` |
| `maps.strokes` (`scope` = mapId) | Striche, Radieren, Alles löschen | `mapStrokes(id, mapId)` |
| `maps.fog` (`scope` = mapId) | `POST /maps/:id/fog` | `maps(id)` (Bild-Schlüssel wechselt), Nebel-Maske |
| `combat` | `/combat*` (Kampf); Markierungen, Nebel und Bögen laden ihn zusätzlich mit | `combat(id)` |
| `creatures` | `/creatures*` (Monstersammlung, nur DM); Figuren und Kampf laden mit | `creatures(id)`, `maps(id)` (Markierungen), `combat(id)` |
| `template` | Vorlage veröffentlicht (nur DM) | `campaignTemplate(id)` |
| `spells` | Zauber-Import | `spells(id)` |
| `document` (Abschnitt 6.10) | gemeinsames Dokument | eigener Mechanismus |

Topics ohne Rechte-Auswirkung gehen an alle. **Nur an den DM** gehen:
- Signale zu verborgenen Karten;
- Signale zu „nur DM“-Markierungen;
- `template`;
- Signale aus DM-Werkzeugen (Einladungslink, Wiederherstellung).

## 6. Bereiche im Einzelnen

### 6.1 Frontend-Grundgerüst (für alle Bereiche)

Neu in `src/lib/live/`:

- **`live-client.ts`:** Stream per `fetch` + `ReadableStream` lesen, SSE-Zeilen parsen, `Last-Event-ID` merken.
  - Wiederverbinden mit Wartezeit 3 s → 6 s → 15 s, Höchstwert 30 s.
  - Wächter: Kommt 60 s lang nichts, auch kein Lebenszeichen, gilt die Verbindung als tot und wird neu aufgebaut.
  - Bei 401 die bestehende Abmelde-Logik, bei 403/404 kein Wiederverbinden.
- **`live-provider.tsx`:** `LiveProvider campaignId`, auf der Kampagnenseite und auf `/campaigns/[id]/map`.
  - Wird beim Wechsel zwischen den beiden Seiten nicht doppelt geöffnet; zwei Browser-Tabs dürfen zwei Verbindungen haben.
  - Kontext: `status` (`connecting | live | offline`), `presence`, `sendPresence(where)`, `onTransient`.
- **`topic-map.ts`:** Tabelle Topic → Query-Schlüssel (Abschnitt 5) und `applySignal(signal, queryClient)`.
  - Signale gleicher Art innerhalb von ~150 ms werden zusammengefasst, damit z. B. beim Radieren nicht 20 Abfragen loslaufen.
  - Eigene Signale (`by` = ich) werden ignoriert, wenn der Bereich schon lokal aktualisiert ist (z. B. die `pending`-Logik der Markierungen).
- **Bei `hello` nach einem Abbruch und bei `resync`:** einmal `invalidateQueries(['campaign', id])`.
- **Polling umstellen:** Alle `refetchInterval` aus 1.2 hängen künftig am Status. Bei `live` gilt `LIVE_FALLBACK_POLL_SECONDS` (60 s, Sicherheitsnetz), bei `offline` die heutigen Werte. Zentral als Helfer `useLiveInterval(ms)`.
- **Anzeige des Verbindungsstatus:** kleiner Punkt in der Kopfzeile (grün live, grau verbinde, rot offline mit Tooltip), Hook `live-status[data-status]`.

### 6.2 Karten

- `useMaps`, `useMapMarkers`, `useMapStrokes`: Polling über `useLiveInterval`, Signale `maps*`.
- **Hervorhebung durch den DM:** Heute springen Spieler nach bis zu 4 s, künftig sofort über das Signal `maps` und die bestehende Logik in `map-tab.tsx`.
- **Kriegsnebel:** Signal `maps.fog`. `usePlayerFog` lädt Bild und Maske neu wie heute nach dem Polling. Der DM sieht Änderungen eines zweiten DM-Fensters.
- **Eigene Änderungen:** Die `pending`-/`localStrokes`-/`hiddenStrokes`-Logik bleibt. Sie verhindert das Zurückspringen und ist unabhängig vom Transport.
- **Paket D, flüssiges Ziehen (optional):** Beim Ziehen einer Markierung schickt der Browser höchstens 10×/s `POST /live/transient` mit `{ kind: 'marker-drag', mapId, markerId, x, y }`. Der Server leitet das ohne DB als `transient` weiter, gefiltert wie die Markierung. Andere sehen die Markierung wandern, das Loslassen speichert wie bisher. Gleiches ginge für „Stift zeichnet gerade“.

### 6.3 Würfeln

- `dice-overlay.tsx`: Die 1,5-s-Schleife entfällt bei `live`. Signal `rolls` (mit `seq`) → `getRollFeed(after=cursor)` sofort, Ablauf und Reihenfolge wie heute (Warteschlange nach `seq`). Bei `offline` gilt die alte Schleife.
- `rolls.animation` → `getRollAnimation` sofort statt bis zu 3 s abzufragen. Die Zeitgrenze bleibt als Rückfall.
- Würfelprotokoll (`useRolls`, `dice-log.tsx`) über dasselbe Signal.
- **Verdeckte und „?“-Würfe:** Das Signal enthält nur `seq`, kein Ergebnis. Was jemand sieht, entscheidet weiterhin `rollsFor`.

### 6.4 Einträge: Notizen, Bestiarium, Questbretter, Grimoire

- Signale `notes`, `monsters`, `questboards`, `grimoire` → Listen invalidieren. Offene Detailansichten (`list-view.tsx`, Ref-Detail-Fenster, Bücher am Kartentisch `table-books.tsx`) laden mit, weil sie an denselben Queries hängen.
- **Eintrag gelöscht, während er offen ist:** Die Detailansicht zeigt „Wurde gelöscht“ statt eines leeren Fensters. Das betrifft `list-view.tsx`, `ref-detail-dialog.tsx` und `table-books.tsx`.
- **Eintrag geändert, während er im Dialog bearbeitet wird:** Hinweis im Dialog „Inzwischen von X geändert – neu laden / trotzdem speichern“. Dazu schickt das Backend beim Speichern optional `updatedAt` mit und meldet 409 bei Abweichung (wie 6.6, für Notizen/Monster/Quests).
- **Grimoire:** Ein Grimoire kann in mehreren Kampagnen stecken, daher `publishGrimoire`. Die Grimoire-Verwaltung auf der Startseite ist keine Kampagnenseite und bleibt ohne Live (bewusst, nur der DM arbeitet dort).

### 6.5 Inventar & Werkbank

- Signal `inventory` mit `scope`:
  - `player:<username>` → eigene Ansicht bzw. die des DM für diesen Spieler;
  - `group:<name>` → Gruppeninventar.
  - Verschieben zwischen zwei Containern = zwei Signale.
- Das Backend kennt die Container in `services/inventory.ts` (`transfer`, `saveItem`). Für die Signale reicht dort, die Funktionsform von `live` aus Request und Antwort zu bilden, also aus Ziel und Quelle.
- **Drag & Drop:** Kommt während eines Zugs ein Signal für dasselbe Inventar, wird das Neuladen bis zum Loslassen verschoben (`InventoryGrid` meldet „zieht gerade“). Sonst springt das Raster unter dem Finger.
- Werkbank: hängt an denselben Inventar-Queries (Zutaten aus Gruppeninventaren sind damit sofort aktuell).

### 6.6 Charakterbogen

Heute speichern Bogen-Reiter und Bogen-Fenster am Kartentisch automatisch nach 700 ms (`use-character-editor.ts`). Bearbeiten DM und Spieler denselben Bogen gleichzeitig, gewinnt der Letzte, ohne Hinweis.

- **Backend:** `PUT /characters/:username` nimmt `baseUpdatedAt` an. Weicht es ab, kommt **409** mit dem aktuellen Stand. Die Antwort enthält das neue `updatedAt`, das gibt es schon.
- **Frontend `use-character-editor.ts`:**
  - Signal `characters` mit `id` = dieser Charakter und kein ungespeicherter Entwurf → still neu laden.
  - Mit Entwurf: Bei 409 die **geänderten Felder des Entwurfs** auf den neuen Stand legen. Der Entwurf speichert ohnehin nur Eingaben (`CharacterData`), Feld für Feld zusammenführbar.
  - Bei echtem Konflikt im selben Feld gewinnt der eigene Wert, mit Toast „X hat gleichzeitig … geändert“.
- Aufstieg, EP und Prüfphase laufen über eigene Routen und sind nicht betroffen, nur Signale.
- Optional: Bearbeitungshinweis per `transient` („Der DM bearbeitet gerade diesen Bogen“) als Chip im Bogen-Kopf.

### 6.7 Präsenz: Wer ist wo

Ersetzt `MapPresence` (DB-Tabelle, Lebenszeichen 25 s, Polling 10 s) durch die Präsenz im Bus:

- **Online** = mindestens eine offene Stream-Verbindung. Endet die Verbindung, ist man sofort weg, statt erst nach 75 s.
- **Wo:** Die Seite meldet über `sendPresence(where)` den Ort bei jedem Wechsel, ohne Takt:
  - Reiter und Unterreiter;
  - geöffnete Karte;
  - offener Charakterbogen (`sheetOf`);
  - offenes Buch am Kartentisch.
- **Mehrere Tabs desselben Nutzers:** Der Server führt je Verbindung einen Ort und meldet je Nutzer den zuletzt geänderten.
- **Anzeige:**
  - Kopf der Kampagnenseite: Avatare der Anwesenden, im Tooltip der Ort (neu, `components/live/presence-bar.tsx`).
  - Kleine Avatare an Reitern und Unterreitern, wer gerade dort ist.
  - Karten: wie heute die Avatare an der Kartenauswahl (`map-presence-avatar`), nur aus dem neuen Kontext.
  - Kartentisch: Avatare am Charakterbogen, wenn jemand den Bogen eines anderen offen hat (vor allem DM).
- **Datenschutz:** Präsenz sehen nur Mitglieder derselben Kampagne. Nichts davon wird gespeichert oder protokolliert. In der Datenschutzerklärung (`legal-texts.ts`) einen Satz ergänzen: „Online-Status und aktueller Bereich werden nur während der Sitzung im Arbeitsspeicher gehalten.“
- **Alte Präsenz entfernen:** Nach der Umstellung entfallen `PUT/GET /maps/presence` (Breaking für alte Clients, daher erst eine Version später) sowie die Tabelle `MapPresence` per Grimoire-Migration (`DROP TABLE IF EXISTS`). Vorher die Grimoire-DB sichern.

### 6.8 Kampagne, Einstellungen, Mitglieder, Tracker

- `campaign` lädt die Kampagne neu: Einstellungen, Reiter-Sichtbarkeit, Rechte, Tracker. Damit gilt eine im Einstellungsdialog ausgeblendete Spieler-Ansicht sofort.
- **Tracker** (Tageszeit, Wetter): sofort statt alle 30 s, auch am Kartentisch (`TrackerNow`).
- **Rechte geändert:** `campaign` + `grimoire`, weil sich die Rezeptliste des Spielers ändert.
- **Spieler entfernt:** `bye` → der Browser des Spielers zeigt „Du bist nicht mehr in dieser Kampagne“ und geht zur Startseite.
- **Einstellungsdialog offen, während ein anderer DM-Tab speichert:** Der Dialog setzt sein Formular nur beim Öffnen zurück, also nicht überschreiben. Er zeigt nur den Hinweis „Einstellungen wurden geändert“.

### 6.9 Protokoll & Sessions

- `log` (zentral aus `customLogger`, also ohne Änderung jeder einzelnen Route) → Kampagnenprotokoll lädt neu. In der Chronik-Ansicht erscheint der neue Eintrag oben, ohne Scroll-Sprung (neue Einträge oberhalb merken).
- **Session-Notizen** (bisher nur der DM): Signal `sessions`. Ein Leser sieht die Notiz nach dem Speichern des DM.

### 6.10 Neu: gemeinsames Dokument für Spieler-Notizen

Wunsch: Spieler und DM schreiben **gleichzeitig** in ein gemeinsames Dokument. Das ist mehr als ein Signal, nämlich echtes gemeinsames Bearbeiten. Zwei Stufen:

**Stufe 1, Abschnitte mit Sperre (schnell, ohne neue Pakete):**
- Dokument = Liste von Abschnitten. Jeder Abschnitt ist ein Markdown-Text mit Autor, `updatedAt` und Reihenfolge.
- Wer einen Abschnitt bearbeitet, hält eine Sperre im Bus. Die Sperre ist flüchtig, endet mit der Verbindung oder nach 2 min ohne Tippen. Andere sehen „X schreibt …“.
- Speichern wie Einträge (409 bei Abweichung), Signal `document`.
- Editor: der vorhandene `RefEditor` je Abschnitt, Verweise funktionieren sofort.
- Neue Teile:
  - Grimoire-Migration (`Documents`, `DocumentSections`);
  - Routen `routes/campaign/documents.ts`;
  - Schemas in Shared;
  - Reiter oder Unterreiter unter „Notizen“;
  - Reiter-Sichtbarkeit (`TAB_SECTIONS`);
  - Rechte: wer schreiben darf (alle, nur DM, je Spieler).

**Stufe 2, echtes gleichzeitiges Schreiben im selben Text (später, eigenes Paket):**
- Technik: CRDT (Yjs). Änderungen gehen per `POST /documents/:id/updates` zum Server, der sie speichert (Tabelle `DocumentUpdates`, regelmäßig zu einem Stand verdichtet) und als `document`-Event **mit Inhalt** an alle mit offenem Dokument verteilt. Cursor der anderen per `transient`.
- **Knackpunkt Editor:** Der heutige MDXEditor (Lexical) arbeitet mit Markdown als Wahrheit. Lexical hat eine Yjs-Anbindung (`@lexical/yjs`), aber MDXEditor bietet sie nicht direkt an. Vorher eine kleine Machbarkeitsprobe: Lexical-Collab-Plugin über `addComposerChild` in MDXEditor oder für dieses Dokument ein eigener Lexical-Editor.
- Neue Pakete (`yjs`, `@lexical/yjs`) nach der 2-Wochen-Regel.
- Rechte und Verweise wie in Stufe 1.
- Empfehlung: Stufe 1 bauen, Stufe 2 nur, wenn die Sperre im Spiel stört.

## 7. Robustheit

| Fall | Verhalten |
|---|---|
| Leerlauf | Lebenszeichen alle 25 s (Grenze 60 s gemessen) |
| Kurzer Abbruch (WLAN, Handy-Standby) | Wiederverbinden mit `Last-Event-ID`, verpasste Signale aus dem Ringpuffer |
| Langer Abbruch / Puffer übergelaufen | `resync` → alles der Kampagne neu laden |
| Server-Neustart (Deployment) | `seq` beginnt neu, der `hello` enthält den Server-Start → Client erkennt den Wechsel → `resync` |
| Tab im Hintergrund | Verbindung bleibt; Browser drosseln Timer, nicht den Stream. Beim Fokus zusätzlich der bisherige `refetchOnWindowFocus` |
| Stream geht gar nicht (Firmen-Proxy) | Status `offline` → heutiges Polling |
| Token abgelaufen | 401 → Abmelden wie überall |
| Mehrere Prozesse (künftig) | Bus müsste über DB/Redis laufen; der Test-Endpunkt zeigt es an der `pid` |

**Last:** ein offener Stream je Tab, ein Timer für alle Lebenszeichen. Gegenüber heute (am Kartentisch ~1 Abfrage/s je Spieler) sinkt die Last deutlich.

## 8. Tests

- **Backend:** siehe 4.4.
- **Frontend-E2E** (neu `e2e/live.spec.ts`, Chromium). Zwei Browser-Kontexte (DM + Spielerin); in E2E ist das Rückfall-Polling abgeschaltet (`NEXT_PUBLIC_LIVE_FALLBACK=off` im Test-Build), damit der Test wirklich das Signal prüft.
  - DM legt eine Notiz an → Spielerin sieht sie ohne Neuladen in < 3 s;
  - DM hebt eine Karte hervor → Spielerin springt dorthin;
  - DM setzt eine „nur DM“-Markierung → bei der Spielerin kommt nichts an (auch kein Netzwerk-Abruf der Markierungen);
  - Spielerin würfelt → DM sieht den Wurf sofort;
  - Item in ein Gruppeninventar → beide sehen es;
  - Präsenz: Spielerin öffnet „Quests & Karten“ → DM sieht ihren Avatar dort; Tab schließen → Avatar weg;
  - Spieler entfernen → Spielerin landet auf der Startseite;
  - gleichzeitiges Bearbeiten eines Bogens → kein Verlust (409-Zusammenführung).
- Bestehende Specs (`map.spec.ts`, Würfel) müssen ohne längere Wartezeiten weiterlaufen.

## 9. Reihenfolge (Vorschlag)

| Paket | Inhalt | Versionen |
|---|---|---|
| **B1 Grundgerüst** ✅ | Shared `live.ts`; Backend `liveBus`, Stream-Route, `live` in `documentedRouter`, Abdeckungstest; Frontend `live-client`, `LiveProvider`, `topic-map`, Statuspunkt, `useLiveInterval` | Minor in allen drei |
| **B2 Alle Bereiche** ✅ | `live` an allen Routen (Abschnitt 5), Würfel-Ebene ohne 1,5-s-Schleife, Inventar-Scope, Kampagne/Mitglieder/`bye`, Protokoll | Minor |
| **B3 Präsenz** ✅ | Präsenz im Bus, Anzeige Kopf/Reiter/Karten/Kartentisch, Datenschutztext; danach alte `MapPresence` entfernen (Migration, eine Version später) | Minor (Entfernen: vorher fragen, Breaking für alte Clients) |
| **C Gleichzeitiges Bearbeiten** (Bogen ✅) | 409-Schutz für Bogen, Notizen, Monster, Quests; Hinweise im Dialog; Drag-Schutz im Inventar | Minor |
| **E Gemeinsames Dokument, Stufe 1** | Abschnitte mit Sperre (6.10), Migration, Reiter | Minor, Grimoire-Migration |
| **D Flüssige Bewegungen** ✅ (Markierungen) | `transient` für Markierungen/Stift | Minor |
| **E2 Echtzeit-Text** (später) | Yjs nach Machbarkeitsprobe | eigenes Paket |

Nach jedem Paket: Typecheck, `npm test`, E2E Chromium, `dev:seed`, Changelogs, README-Versionen, `graphify update .`.

### Abweichungen bei der Umsetzung (B1/B2)
- Inventar meldet vorerst nur `inventory` ohne `scope`; der Browser lädt alle **offenen** Inventar-Abfragen neu (genügt, `scope` später bei Bedarf).
- `rollAnimation` wird gesendet, die Würfel-Ebene nutzt es noch nicht (wartet weiter bis zu 3 s auf die Aufzeichnung).
- Vorlage veröffentlicht → noch kein Signal `template` an die Kampagnen (bräuchte die Suche über alle Grimoire-DBs).
- Präsenz: vorerst nur Signal `mapPresence` beim Lebenszeichen der Karte (bisherige Tabelle `MapPresence`), Umbau in B3.
- Die Grimoire-Verteilung erreicht nur Kampagnen, mit denen seit dem Serverstart schon jemand verbunden war (alle anderen laden beim Öffnen ohnehin frisch).

### Umsetzung B3, C, D (Backend 3.20.0, Frontend 1.50.0, Shared 0.47.0)
- **Präsenz:** `PUT/GET /campaigns/:id/live/presence` (Ort je Verbindung, `connectionId` aus `hello`), Bereich `presence`; alte `PUT/GET /maps/presence` und Tabelle `MapPresence` entfernt (Grimoire-Migration 023). Frontend: `useLivePresence(part, where)` (Teile: `page`, `section`, `sheet`, `map`, `book:*`, `sheet-window:*`, zusammengeführt im `LiveProvider`, 250 ms verzögert), Anzeige `components/live/presence-bar.tsx` (Kopfzeile + Kartentisch) und weiter die Avatare an den Karten. Keine Avatare an den Reitern (Spieler sehen nur Karten; DM über den Tooltip).
- **Ziehen:** `POST /maps/:mapId/markers/:markerId/drag` → Ereignis `transient` (nicht gepuffert); Frontend `MapCanvas onDragging/movingIds`, `map-tab.tsx` drosselt auf `LIVE_TRANSIENT_INTERVAL_MS` und legt Zwischenstände anderer über den Serverstand (`data-remote-drag`). Stift noch nicht.
- **Bogen:** `baseUpdatedAt` + 409 mit `current`; `use-character-editor.ts` speichert nacheinander (`inflight`), führt per `threeWayMerge` zusammen, fragt nur bei gleichem Feld (`CharacterConflictDialog`, Entscheidung des Users: Auswahl-Dialog).
- **Noch offen aus C:** Notizen/Monster/Quests haben kein `updatedAt` (bräuchte Migration oder Inhalts-Hash), Drag-Schutz im Inventar.

## 10. Entscheidungen (User, 2026-12-12)

1. **Gemeinsames Dokument:** vorerst zurückgestellt (Paket E ruht).
2. **Präsenz-Detailgrad:** Spieler sehen vorerst **nur, wer auf welcher Karte ist** (und wer online ist). Reiter, Bögen und Bücher sieht nur der DM. Mehr kann später folgen.
3. **Flüssiges Ziehen:** gewünscht – Spieler sehen Markierungen beim Ziehen wandern (Paket D).
4. **Konflikt beim Bearbeiten:** **Auswahl-Dialog** „Seit dem letzten Laden gab es Änderungen“ statt still den eigenen Wert zu nehmen.
5. **Alte Präsenz-API:** entfernen, sobald sie nicht mehr gebraucht wird.

## Ausnahme: Nebel wird mitgeschickt (2026-12-18, Backend 3.54.0)

Beim Ziehen einer Figur ist ein Abruf je Schritt zu langsam. Deshalb enthält `transient` mit `kind: map-fog` den fertig gerechneten Nebel, je Empfänger nach seiner Sicht, und nur für Verbindungen, die die Karte offen haben. Das folgende Signal `mapFog` nennt in `id` den Stand (`<Version>:<sightKey>`); wer ihn nicht hat, holt ihn über die API. Alles andere bleibt bei Signalen ohne Inhalte.

## Mitnehmen und Beobachter (2026-12-20, Backend 3.56.0)

- `transient` mit `kind: map-bring` (`mapId`) geht nur an Spieler-Verbindungen, deren Präsenz eine Karte nennt (`playerViewers`). Wer keine Karte offen hat, bekommt nichts und wird beim Öffnen gefragt.
- Verbindungen mit `X-View-As: player` (Spielersicht des DM) sind Beobachter: Sie bekommen die Daten eines Spielers, zählen aber nicht als anwesend.
