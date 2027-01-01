# Tavern Keeper

<p align="center"><img src="dnd-app-frontend/public/brand/logo.webp" alt="Tavern Keeper" width="320"></p>

[English](#english) · [Deutsch](#deutsch)

## English

A companion web app for pen & paper campaigns. A game master (DM) creates campaigns, links them to a *grimoire* (a recipe and item book stored in its own database) and invites players with a link. Players see what the DM allows them to see and manage their inventories, quests and notes together.

> The app name is configurable via environment variables (`APP_NAME` / `NEXT_PUBLIC_APP_NAME`); the default is "Tavern Keeper".

### Features

- **Tavern home page** – campaigns as tables with a fixed figure per player, grimoires as books on a shelf (colour and symbol of your choice), game templates in a workshop; light and dark mode (follows the device by default)
- **Campaigns** – one DM (the creator) and any number of players, copy and delete, per-player permissions
- **Grimoires** – reusable recipe books in a separate database each; categories, rarities, ingredient trees, secret DM descriptions; per-category and per-recipe access levels (full / partial / none), filtered on the server
- **Inventory** – slots (free or limited), backpacks, shared group inventories, stacking / splitting / moving via drag & drop (touch supported), bags in every player's main inventory (set up by the DM: what goes in, own limits, shared or flat limits, deviations per player; players name them), money, items for sale, quest items
- **Workbench** – crafting from recipe ingredients
- **Game templates & character sheets** – a template describes a system as data (values, formulas, checks, lists, resources, equipment slots, progression, advancement, sheet layout); step-by-step builder with test character, JSON import/export, fixed version per campaign with update hint; dice are rolled on the server; catalogs for choices such as class, subclass, species, background or culture (description, symbol, modifiers, features by level, starting equipment taken into the inventory with one click, body size from tiny to gargantuan for the map, fly/swim switches when the character can; selection lists for feats, fighting styles, invocations, metamagic and weapon masteries – all SRD 5.2 feats included, effects are calculated automatically and marked as "calculated", "partly calculated" or "apply yourself"; the last advancement can be undone; spell lists limited to what class, subclass, species or feats grant; game masters can import a character from a D&D Beyond PDF export and assign it to a player (a check lists what does not fit the template before anything is replaced; with or without the inventory); game masters add their own spells by form, from a JSON file or from character PDFs of D&D Beyond (values only, no descriptions); catalogs can be switched off, e.g. no species in Pendragon); symbols from Lucide, painted class medallions or your own small image, also for sheet blocks; built-in templates: D&D 5e (SRD 5.2, all 339 spells translated to German; plus the artificer, more subclasses and feats as our own short summaries), D&D 5e (2014) (classes per SRD 5.1, all subclasses from the 2014 Player's Handbook, Xanathar and Tasha as our own short summaries, races with subraces, 2014 backgrounds; spells as in the 2024 template), Pendragon, Pendragon (German edition 1988), Basic Roleplaying (BRP), empty
- **Carrying capacity** – the game template decides whether inventories are limited by slots or weight; in weight mode the campaign sets a default carrying capacity and one per player, items beyond it are marked as too heavy; without a carrying capacity the slot limit applies
- **Maps** – the DM uploads any number of maps per campaign (picker with search and one folder per questboard) in their original size (shown as tiles, so even very large maps stay sharp and fast), can hide or lock a map, take all players who have a map open along to another one, and open a live player view in its own tab; the DM paints areas dark or bright and places light sources (tokens see in gray with darkvision, lit spots in warm gold); with automatic sight, darkvision, wall heights and peeking through windows or over low walls count; markers as stamps (flag, city, danger, treasure …) or one of about 190 custom fantasy symbols (search, categories, colour) with text, color and links to questboards, quests, items, creatures, documents or players, placed by drag & drop; player pictures as tokens the DM moves around; stamp size adjustable per map (e.g. to the grid); a map editor for the DM, right after uploading: scale (measure a known distance, meters or feet), optional grid shown to everyone, walls, low walls, doors and windows as polylines, curves or rooms with magnet and angle snapping (the basis for battle maps); a soundboard for the DM (upload your own sounds, play them for everyone once or looped) and sound sources on the map that players see with spreading sound waves and hear louder the closer their token is; combat on the map: the DM picks figures, assigns sides, everyone rolls initiative, then order, rounds and turns are shown to all (players see no numbers of others), with damage, conditions and monster tokens in adjustable sizes (a matching symbol if there is no picture); one tool bar with fly-outs for figures, drawing, areas, fog, light and sound, also during combat; a monster collection per grimoire that only DMs see (pasted D&D 5e stat blocks are sorted in automatically, rolls by click, alias for the players, quick figures with just name and hit points); fog of war the DM paints and wipes away, drifting in an adjustable colour and direction for players (covered areas never reach them); maps open in their own browser tab, lying on a drawn tavern table (light/dark) with the character sheet as a sealed miniature (picture, two values) that opens a movable window, and two side tables with books for notes & books and NPCs & monsters (list, search, entry in their own window); freehand drawing with pen and eraser for everyone; shows who is looking at which map; maps can be linked to questboards (mark their quests on the map, jump from board or notice to the map); questboards and maps share the tab "Quests & Maps"
- **Dice for everyone** – the server rolls, the 3D dice roll for everyone in the campaign, in a movable, resizable window or across the whole screen (everyone chooses for themselves, separately for campaign and map table); several rolls tumble at the same time (up to 8, each in its own physics world, so dice of different rolls never collide); everyone picks their own dice color per campaign in the profile (otherwise derived from the username); dice button for free rolls (d4–d100 or notation like `4d6kh3`), hidden rolls that only the roller and the DM see, "?" rolls whose result only the DM sees; 3D dice with real physics (`@robinkirch/dice-box`), the server's result always ends up on top and everyone sees the same roll
- **Sections for players** – the DM chooses which tabs and sub-tabs of the campaign page each player sees (for everyone or per player)
- **Item packages** – import prepared items with system values into a grimoire (preview with counts per category, choose items by checkbox, rarity mapping, existing items are skipped) or upload your own JSON; map categories and rarities; built-in: weapons, armor & shields, adventuring gear, tools and all magic items for D&D 5e (magic weapons and armor as their own item per base form, e.g. Longsword +1 to +3) (SRD 5.2, German, weight in kg); system values are stored once per item and apply in every game template, the equipment slot follows the item's category (mapping in the template, adjustable per campaign)
- **Quest board** – one tab per city, quests with type, reward, status and assignee
- **Monster collection** (game master only, shared by all campaigns of a grimoire) – paste D&D 5e stat blocks as text, roll attacks and damage with a click, drag monsters onto the map; built-in packages: all 330 monsters from SRD 5.2 (German, metres, with pictures) and everyday NPCs and animals (innkeeper, merchant, soldier, dog, livestock …), filter by type and challenge rating
- **Bestiary**, **notes and books**, **campaign log** with sessions, automatic action log and session notes; all texts with a formatting editor and references (Markdown)
- **Chronicle** with shared player documents (everyone writes at the same time with visible cursors, share with or hide from the DM, versions of the last three days) and a private note per player, also at the map table
- **Live updates** – changes by others appear immediately (Server-Sent Events, one stream per open campaign; the server only signals *what* changed, the browser reloads it with its own permissions; reconnects and catches up on its own, slow polling only as a fallback); shows who is online and on which map, markers glide along while someone drags them, and simultaneous edits of a character sheet are merged (a dialog asks when both changed the same field)
- **Dice log** for everyone at the right edge, can be hidden (players see public rolls and their own)
- **Campaign tracker** – in-game calendar, time of day, weather by region; also shown at the map table
- **Accounts** – avatar, character name and picture per campaign, password recovery via the DM (one-time password, the DM can also lift a sign-in lock) or by e-mail
- **Onboarding tours** (including map and map editor, optional steps marked) and a "What's new?" changelog, **German and English** UI

### Repository layout

```
dnd-app-frontend/   Web UI (Next.js)
dnd-app-backend/    REST API (Express)
dnd-app-shared/     @tavern/shared – shared types, constants and zod schemas
```

Frontend and backend are built and deployed separately (two hosts). Both reference the shared package via `file:../dnd-app-shared`, so **the three folders must stay side by side**, locally and on the server.

### Versions

| Package | Version | Main technologies |
|---|---|---|
| Frontend (`tavern-frontend`) | 1.113.0 | Next.js 16.4, React 19.3, TypeScript 6.0, Tailwind CSS 3.4, shadcn/ui (Radix), TanStack Query 5, react-hook-form + zod 4.6, dnd-kit 6, MDXEditor 4, Lexical 0.48 + Yjs 13.6, driver.js 1.10, Playwright 1.65 |
| Backend (`tavern-backend`) | 3.80.0 | Express 5.3, TypeScript 6.0, mysql2 3.24, Yjs 13.6, zod 4.6 + zod-to-openapi 9, sharp 0.35, winston 3, helmet 8, express-rate-limit 8, nodemailer 10, Vitest 4 + Supertest 7 |
| Shared (`@tavern/shared`) | 0.96.0 | TypeScript 6.0, zod 4.6 |

Runtime: **Node.js ≥ 22**, database: **MariaDB** (one main database plus one database per grimoire).

Each package is versioned independently (semantic versioning). User-facing changes are listed in `dnd-app-frontend/public/changelog/`, API changes relevant for the frontend in `dnd-app-backend/CHANGELOG.md`.

### Getting started

#### 1. Install

```bash
cd "dnd-app-shared"   && npm install   # builds dist/ automatically
cd "../dnd-app-backend"  && npm install
cd "../dnd-app-frontend" && npm install
```

#### 2. Configure

Environment files are **not** part of the repository. Create a `.env` in each project.

**Backend** (`dnd-app-backend/.env`) – required:

| Variable | Purpose |
|---|---|
| `JWT_SECRET` | long random string for signing tokens |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_DATABASE` | main database (MariaDB) |
| `CORS_ORIGINS` | allowed frontend origins, comma-separated |

Optional (with defaults): `APP_NAME`, `PORT` (5001), `NODE_ENV`, `JWT_EXPIRES_IN`, `PUBLIC_URL`, `FRONTEND_URL`, `UPLOAD_DIR` (keep outside the deploy folder in production and back it up), `LOG_LEVEL`, `LOG_DIR`, `BODY_LIMIT`, `BODY_LIMIT_DEFAULT`, `MAP_UPLOAD_MB` (100), `DB_POOL_SIZE`, `GRIMOIRE_POOL_SIZE`, `GRIMOIRE_DB_HOSTS`, `DB_MIGRATE_ON_START`, `API_DOCS`, rate limits (`AUTH_RATE_*`, `LOGIN_RATE_*`, `RECOVERY_RATE_LIMIT_PER_HOUR`), recovery (`RESET_TOKEN_MINUTES`, `VERIFY_TOKEN_HOURS`, `TEMP_PASSWORD_HOURS`) and mail (`MAIL_TRANSPORT`, `MAIL_FROM`, `MAIL_FROM_NAME`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_OUTBOX_DIR`).

Without `JWT_SECRET` and the `DB_*` values the backend refuses to start.

**Frontend** (`dnd-app-frontend/.env`):

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_API_URL` | backend base URL including `/api` (use `https://` in production) |
| `NEXT_PUBLIC_APP_NAME` | displayed app name |
| `NEXT_PUBLIC_LOG_LEVEL` | browser console logging: `debug`, `info`, `warn`, `error`, `silent` |
| `NEXT_PUBLIC_SHOW_PRICING` | `true`/`false`: show the "Plan & prices" preview to DMs (default: development only) |
| `NEXT_PUBLIC_LEGAL_NAME`, `_STREET`, `_CITY`, `_COUNTRY`, `_EMAIL`, `_PHONE`, `_HOSTER` | details for the legal notice, privacy policy and contact pages (`/legal/*`); without name, street, city and email the pages show placeholders and are not indexed |

`NEXT_PUBLIC_*` values are embedded at build time; rebuild after changing them.

#### 3. Run

```bash
# Terminal 1
cd "dnd-app-backend"  && npm run dev   # http://localhost:5001/api
# Terminal 2
cd "dnd-app-frontend" && npm run dev   # http://localhost:9002
```

Database migrations for the main database run on backend start (`DB_MIGRATE_ON_START`), grimoire databases are migrated on first access. API documentation (Swagger UI) is available at `/api/docs` when `API_DOCS=true`; the OpenAPI file is `dnd-app-backend/docs/openapi.json`.

### Scripts

| Project | Script | Purpose |
|---|---|---|
| Backend | `npm run dev` / `build` / `start` | development (tsx watch) / compile to `dist/` / production |
| Backend | `npm test` | unit and API tests (Vitest, no database needed) |
| Backend | `npm run typecheck` | TypeScript check |
| Backend | `npm run docs:export` | regenerate `docs/openapi.json` |
| Backend | `npm run dev:seed` | local test data (backend must be running): a DM and a player account, a grimoire with item packages and a campaign with map and questboard – needed again after every E2E run |
| Backend | `npm run probe:import` / `probe:migrate` / `probe:login` / `probe:start` | dry run of a deployment: import production dumps into the test databases, run all migrations, start the app against the copy (`--help` on each script) |
| Frontend | `npm run dev` / `build` / `start` | development (port 9002) / production build / production server (`server.js`) |
| Frontend | `npm run typecheck` | TypeScript check |
| Frontend | `npm run test:e2e` | end-to-end tests against a production build (Playwright; Chromium by default, `-- all` adds Firefox and WebKit) |
| Shared | `npm run build` / `watch` | build `dist/` |

`dev`, `build` and `typecheck` in frontend and backend rebuild the shared package automatically.

#### End-to-end tests

The E2E tests start their own backend (port 5101) and frontend (port 9102) against a **dedicated test database**, configured in `dnd-app-backend/.env.test`. That database is wiped on every run, so never point it at real data.

```bash
cd "dnd-app-frontend"
npx playwright install chromium firefox webkit   # once
npm run test:e2e                                 # Chromium
npm run test:e2e -- all                          # all browsers
```

### Deployment

- Build the backend (`npm run build`) and start `dist/index.js` (e.g. as a Node.js app); build the frontend (`npm run build`) and start `server.js`.
- Keep the three folders side by side on the server. `scripts/tavern-deploy.sh` clones or fast-forwards the repository on the server (Git only), `scripts/tavern-build.sh backend|frontend` installs and builds (no restart). Run each script with `--help` for details.
- Set production values in the backend `.env` (`NODE_ENV=production`, `CORS_ORIGINS`, `FRONTEND_URL`, `PUBLIC_URL`, mail settings) and in the frontend `.env.production` (`NEXT_PUBLIC_API_URL` with `https://`).
- Store `UPLOAD_DIR` outside the deploy folder and include it in backups. Maps are kept in their original size plus tiles, so plan enough space, and let the web server pass uploads of `MAP_UPLOAD_MB` (nginx `client_max_body_size`).
- Behind a reverse proxy the backend must see the real client IP (rate limits).

### License

GNU General Public License v3.0 – see [LICENSE](LICENSE).

The built-in D&D template and the D&D item and monster packages contain material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/legalcode). The template "D&D 5e (2014)" also contains material from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC, under the same license. Changes: translated into German, units converted to metric, prepared as template data. Content that is not part of the SRD (for example the artificer, further subclasses and feats) consists of our own short summaries, is marked in the template and is not covered by CC BY 4.0. The monster package "Everyday NPCs & Animals" is our own. Further monster packages based on other books are not part of this repository; the server operator adds them to `monster-packages/` themselves. "Pendragon" is a game by Chaosium Inc. (German edition 1988 by Fantasy Productions); the built-in Pendragon templates contain structure and terms only, no rules text. "Basic Roleplaying" is a game and trademark of Chaosium Inc.; the built-in BRP template follows the mechanics of "Basic Roleplaying: Universal Game Engine" (published under the ORC License) and contains structure, numbers and our own short texts only.

The custom map symbols (`dnd-app-frontend/public/map-icons`, `public/combat/conditions`) come from [game-icons.net](https://game-icons.net) by Lorc, Delapouite and other contributors (author per symbol in `src/components/map/game-icons.ts`), licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Changes: background removed, recoloured in the app.

---

## Deutsch

Eine Begleit-Web-App für Pen-&-Paper-Kampagnen. Eine Spielleitung (DM) legt Kampagnen an, verknüpft sie mit einem *Grimoire* (einem Rezept- und Gegenstandsbuch in einer eigenen Datenbank) und lädt Spieler per Link ein. Spieler sehen, was die Spielleitung freigibt, und verwalten gemeinsam Inventare, Quests und Notizen.

> Der Name der App ist über Umgebungsvariablen einstellbar (`APP_NAME` / `NEXT_PUBLIC_APP_NAME`), Standard ist „Tavern Keeper“.

### Funktionen

- **Startseite als Taverne** – Kampagnen als Tische mit fester Figur je Spieler, Grimoires als Bücher im Regal (Farbe und Symbol wählbar), Spielvorlagen in einer Werkstatt; heller und dunkler Modus (Standard: wie das Gerät)
- **Kampagnen** – eine Spielleitung (der Ersteller) und beliebig viele Spieler, Kopieren und Löschen, Rechte je Spieler
- **Grimoires** – wiederverwendbare Rezeptbücher, jedes in einer eigenen Datenbank; Kategorien, Seltenheiten, Zutatenbäume, geheime Beschreibungen für die Spielleitung; Zugriffsstufen je Kategorie und Rezept (voll / teilweise / keine), serverseitig gefiltert
- **Inventar** – Slots (frei oder begrenzt), Rucksäcke, gemeinsame Gruppeninventare, Stapeln / Teilen / Verschieben per Drag & Drop (auch per Touch), Beutel im Hauptinventar jedes Spielers (stellt der Spielleiter ein: was hinein darf, eigene Grenzen, gemeinsame oder pauschale Grenze, Abweichungen je Spieler; Spieler benennen sie), Geld, Waren zum Verkauf, Quest-Gegenstände
- **Werkbank** – Herstellen aus Rezeptzutaten
- **Spielvorlagen & Charakterbögen** – eine Vorlage beschreibt ein System als Daten (Werte, Formeln, Proben, Listen, Ressourcen, Ausrüstungsplätze, Fortschritt, Aufstieg, Bogen-Layout); Builder Schritt für Schritt mit Testcharakter, JSON-Import/-Export, feste Version je Kampagne mit Update-Hinweis; gewürfelt wird auf dem Server; Kataloge für Auswahlen wie Klasse, Unterklasse, Spezies, Hintergrund oder Kultur (Beschreibung, Symbol, Modifikatoren, Merkmale je Stufe, Startausrüstung per Klick ins Inventar, Körpergröße von winzig bis gigantisch für die Karte, Schalter für Fliegen/Schwimmen, wenn der Charakter es kann; Auswahllisten für Talente, Kampfstile, Anrufungen, Metamagie und Waffenmeisterschaften – alle Talente aus SRD 5.2 enthalten, Wirkungen werden automatisch berechnet und als „wird berechnet“, „teilweise berechnet“ oder „selbst anwenden“ markiert; letzter Aufstieg rückgängig machbar; Zauberauswahl begrenzt auf das, was Klasse, Unterklasse, Spezies oder Talente erlauben; Spielleiter importieren einen Charakter aus dem PDF-Export von D&D Beyond und weisen ihn einem Spieler zu (ein Abgleich zeigt vorher, was nicht zur Vorlage passt; wahlweise mit oder ohne Inventar); eigene Zauber legt der Spielleiter per Formular an oder übernimmt sie aus einer JSON-Datei oder aus Charakter-PDFs von D&D Beyond (nur Werte, keine Beschreibungen); Kataloge abschaltbar, z. B. keine Spezies bei Pendragon); Symbole aus Lucide, gemalte Klassen-Medaillons oder ein eigenes kleines Bild, auch für Bogen-Blöcke; mitgeliefert: D&D 5e (SRD 5.2, alle 339 Zauber auf Deutsch; dazu Magieschmied, weitere Unterklassen und Talente als eigene Kurzfassungen), D&D 5e (2014) (Klassen nach SRD 5.1, alle Unterklassen aus Spielerhandbuch 2014, Xanathar und Tasha als eigene Kurzfassungen, Völker mit Untervölkern, Hintergründe von 2014; Zauber wie in der Vorlage von 2024), Pendragon, Pendragon (dt. Ausgabe 1988), Basic Roleplaying (BRP), leer
- **Tragegewicht** – die Spielvorlage bestimmt, ob Inventare über Plätze oder Gewicht begrenzt werden; im Gewichtsmodus legt die Kampagne ein Standard-Tragegewicht und eines je Spieler fest, was darüber liegt, ist als zu schwer markiert; ohne Tragegewicht gilt die Platzgrenze
- **Karten** – der DM lädt beliebig viele Karten je Kampagne hoch (Auswahl mit Suche und einem Ordner je Questbrett), kann Karten verbergen oder sperren, alle Spieler mit offener Karte auf eine andere mitnehmen und in einem eigenen Tab live die Spielersicht öffnen; der DM malt Bereiche dunkel oder hell und setzt Lichtquellen (Figuren sehen mit Dunkelsicht grau, Beleuchtetes warm golden); bei automatischer Sicht zählen Dunkelsicht, Wandhöhen und Spähen durch Fenster oder über Halbwände; Markierungen als Stempel (Fahne, Stadt, Gefahr, Schatz …) oder eines von rund 190 eigenen Fantasy-Symbolen (Suche, Kategorien, Farbe) mit Text, Farbe und Verweis auf Questbretter, Quests, Items, Kreaturen, Dokumente oder Spieler, gesetzt per Drag & Drop; Spielerbilder als Figuren, die der DM versetzt; Stempelgröße je Karte einstellbar (z. B. passend zum Raster); Karteneditor für den DM direkt nach dem Hochladen: Maßstab (bekannte Strecke messen, Meter oder Fuß), optionales Raster für alle, Wände, Halbwände, Türen und Fenster als Linienzug, Kurve oder Raum mit Magnet und Winkelraster (Grundlage für Kampfkarten); Soundboard für den DM (eigene Sounds hochladen, für alle einmal oder in Schleife abspielen) und Geräuschquellen auf der Karte, die Spieler mit sich ausbreitenden Schallwellen sehen und umso lauter hören, je näher ihre Figur ist; Kämpfe auf der Karte: der DM wählt Figuren, ordnet Seiten zu, alle würfeln Initiative, danach sehen alle Reihenfolge, Runden und Züge (Spieler ohne Zahlen der anderen), im Bogen und an der Kampfleiste eine Liste der eigenen Angriffe, Merkmale und Zauber nach Aktion, Bonusaktion und Reaktion, dazu Schaden, Zustände und Monsterfiguren in einstellbarer Größe (ohne Bild mit passendem Symbol); eine Werkzeugleiste mit aufklappenden Fächern für Figuren, Zeichnen, Flächen, Nebel, Licht und Sound, auch im Kampf; eine Monstersammlung je Grimoire, die nur DMs sehen (eingefügte D&D-5e-Wertekästen werden automatisch einsortiert, Würfe per Klick, Deckname für die Spieler, schnelle Figuren nur mit Name und Trefferpunkten); Kriegsnebel, den der DM malt und wegwischt, für Spieler animiert mit einstellbarer Farbe und Richtung (Verdecktes erreicht sie nicht); Karte im eigenen Browser-Tab auf einem gezeichneten Stammtisch (hell/dunkel), der Charakterbogen liegt als versiegelte Miniatur (Bild, zwei Werte) darauf und öffnet ein verschiebbares Fenster, dazu zwei Beistelltische mit Büchern für Notizen & Bücher und NPCs & Monster (Liste, Suche, Eintrag im eigenen Fenster); Freihand-Zeichnen mit Stift und Radierer für alle; zeigt, wer welche Karte ansieht; Karten lassen sich mit Questbrettern verknüpfen (Aufträge auf der Karte markieren, vom Brett oder Aushang zur Karte springen); Questbretter und Karten teilen sich den Reiter „Quests & Karten“
- **Würfeln für alle** – der Server würfelt, die 3D-Würfel rollen bei allen in der Kampagne, in einem verschiebbaren, skalierbaren Fenster oder über den ganzen Bildschirm (stellt jeder für sich ein, Kampagne und Kartentisch getrennt); mehrere Würfe rollen gleichzeitig (bis zu 8, jeder in eigener Physikwelt, Würfel verschiedener Würfe stoßen nicht zusammen); jeder wählt seine Würfelfarbe je Kampagne im Profil (sonst aus dem Username abgeleitet); Würfel-Knopf für freie Würfe (W4–W100 oder Notation wie `4d6kh3`), verdeckte Würfe, die nur der Würfelnde und der DM sehen, „?“-Würfe, deren Ergebnis nur der DM sieht; 3D-Würfel mit echter Physik (`@robinkirch/dice-box`), oben liegt immer das Server-Ergebnis, alle sehen denselben Wurf
- **Reiter für Spieler** – der DM legt fest, welche Reiter und Unterreiter der Kampagnenseite jeder Spieler sieht (für alle oder je Spieler)
- **Item-Pakete** – vorgefertigte Items mit Systemwerten in ein Grimoire importieren (Vorschau mit Anzahl je Kategorie, Items per Haken auswählen, Zuordnung der Seltenheiten, vorhandene Items werden übersprungen) oder eigenes JSON hochladen; Kategorien und Seltenheiten zuordnen; mitgeliefert: Waffen, Rüstungen & Schilde, Ausrüstung, Werkzeuge und alle magischen Gegenstände für D&D 5e (magische Waffen und Rüstungen als eigenes Item je Grundform, z. B. Langschwert +1 bis +3) (SRD 5.2, Deutsch, Gewicht in kg); Systemwerte liegen einmal am Item und gelten in jeder Spielvorlage, der Ausrüstungsplatz folgt der Kategorie (Zuordnung in der Vorlage, je Kampagne änderbar)
- **Questbrett** – ein Reiter je Stadt, Quests mit Typ, Belohnung, Status und Annehmer
- **Monstersammlung** (nur Spielleiter, gilt in allen Kampagnen eines Grimoires) – D&D-5e-Wertekästen als Text einfügen, Angriffe und Schaden per Klick würfeln, Monster auf die Karte ziehen; mitgelieferte Pakete: alle 330 Monster aus SRD 5.2 (Deutsch, Meter, mit Bildern) sowie NPCs und Tiere für den Alltag (Wirt, Händler, Soldat, Hund, Nutztiere …), filterbar nach Art und Herausforderungsgrad
- **Bestiarium**, **Notizen und Bücher**, **Kampagnenprotokoll** mit Sessions, automatischem Aktionsprotokoll und Session-Notizen; alle Texte mit Editor für Formatierung und Verweise (Markdown)
- **Chronik** mit gemeinsamen Dokumenten der Spieler (alle schreiben gleichzeitig mit sichtbarem Cursor, für den DM freigeben oder verbergen, Versionen der letzten drei Tage) und einer privaten Notiz je Spieler, auch am Kartentisch
- **Live-Updates** – Änderungen der anderen erscheinen sofort (Server-Sent Events, ein Stream je offener Kampagne; der Server meldet nur, *was* sich geändert hat, der Browser lädt es mit seinen eigenen Rechten nach; verbindet sich selbst neu und holt Verpasstes nach, langsames Polling nur als Rückfall); zeigt, wer online ist und auf welcher Karte, Markierungen gleiten beim Ziehen mit, gleichzeitige Änderungen am Charakterbogen werden zusammengeführt (bei demselben Feld fragt ein Dialog)
- **Würfelprotokoll** für alle am rechten Rand, ausblendbar (Spieler sehen öffentliche und eigene Würfe)
- **Kampagnen-Tracker** – Ingame-Kalender, Tageszeit, Wetter je Region; auch am Kartentisch
- **Konten** – Avatar, Charaktername und -bild je Kampagne, Passwort-Wiederherstellung über die Spielleitung (Einmal-Passwort, Anmeldesperre aufheben) oder per E-Mail, Konto selbst löschen
- **Einführungs-Touren** (auch für Karte und Karteneditor, optionale Schritte markiert) und „Was ist neu?“, Oberfläche auf **Deutsch und Englisch**

### Aufbau des Repositorys

```
dnd-app-frontend/   Web-Oberfläche (Next.js)
dnd-app-backend/    REST-API (Express)
dnd-app-shared/     @tavern/shared – gemeinsame Typen, Konstanten und zod-Schemas
```

Frontend und Backend werden getrennt gebaut und deployt (zwei Hosts). Beide binden das Shared-Package über `file:../dnd-app-shared` ein. **Die drei Ordner müssen deshalb nebeneinander liegen**, lokal wie auf dem Server.

### Versionen

| Paket | Version | Wichtigste Technologien |
|---|---|---|
| Frontend (`tavern-frontend`) | 1.113.0 | Next.js 16.4, React 19.3, TypeScript 6.0, Tailwind CSS 3.4, shadcn/ui (Radix), TanStack Query 5, react-hook-form + zod 4.6, dnd-kit 6, MDXEditor 4, Lexical 0.48 + Yjs 13.6, driver.js 1.10, Playwright 1.65 |
| Backend (`tavern-backend`) | 3.80.0 | Express 5.3, TypeScript 6.0, mysql2 3.24, Yjs 13.6, zod 4.6 + zod-to-openapi 9, sharp 0.35, winston 3, helmet 8, express-rate-limit 8, nodemailer 10, Vitest 4 + Supertest 7 |
| Shared (`@tavern/shared`) | 0.96.0 | TypeScript 6.0, zod 4.6 |

Laufzeit: **Node.js ≥ 22**, Datenbank: **MariaDB** (eine Haupt-Datenbank plus eine Datenbank je Grimoire).

Jedes Paket hat eine eigene Versionsnummer (Semantic Versioning). Änderungen für Nutzer stehen in `dnd-app-frontend/public/changelog/`, API-Änderungen für das Frontend in `dnd-app-backend/CHANGELOG.md`.

### Einrichtung

#### 1. Installieren

```bash
cd "dnd-app-shared"   && npm install   # baut dist/ automatisch
cd "../dnd-app-backend"  && npm install
cd "../dnd-app-frontend" && npm install
```

#### 2. Konfigurieren

Umgebungsdateien sind **nicht** im Repository. Lege in jedem Projekt eine `.env` an.

**Backend** (`dnd-app-backend/.env`) – Pflicht:

| Variable | Zweck |
|---|---|
| `JWT_SECRET` | langer Zufallswert zum Signieren der Tokens |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_DATABASE` | Haupt-Datenbank (MariaDB) |
| `CORS_ORIGINS` | erlaubte Frontend-Adressen, kommagetrennt |

Optional (mit Standardwerten): `APP_NAME`, `PORT` (5001), `NODE_ENV`, `JWT_EXPIRES_IN`, `PUBLIC_URL`, `FRONTEND_URL`, `UPLOAD_DIR` (in Produktion außerhalb des Deploy-Ordners ablegen und sichern), `LOG_LEVEL`, `LOG_DIR`, `BODY_LIMIT`, `BODY_LIMIT_DEFAULT`, `MAP_UPLOAD_MB` (100), `DB_POOL_SIZE`, `GRIMOIRE_POOL_SIZE`, `GRIMOIRE_DB_HOSTS`, `DB_MIGRATE_ON_START`, `API_DOCS`, Rate-Limits (`AUTH_RATE_*`, `LOGIN_RATE_*`, `RECOVERY_RATE_LIMIT_PER_HOUR`), Wiederherstellung (`RESET_TOKEN_MINUTES`, `VERIFY_TOKEN_HOURS`, `TEMP_PASSWORD_HOURS`) und Mail (`MAIL_TRANSPORT`, `MAIL_FROM`, `MAIL_FROM_NAME`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_OUTBOX_DIR`).

Ohne `JWT_SECRET` und die `DB_*`-Werte startet das Backend nicht.

**Frontend** (`dnd-app-frontend/.env`):

| Variable | Zweck |
|---|---|
| `NEXT_PUBLIC_API_URL` | Basis-URL des Backends inkl. `/api` (in Produktion `https://`) |
| `NEXT_PUBLIC_APP_NAME` | angezeigter Name der App |
| `NEXT_PUBLIC_LOG_LEVEL` | Logging in der Browser-Konsole: `debug`, `info`, `warn`, `error`, `silent` |
| `NEXT_PUBLIC_SHOW_PRICING` | `true`/`false`: Vorschau „Tarif & Preise“ für DMs anzeigen (Standard: nur in der Entwicklung) |
| `NEXT_PUBLIC_LEGAL_NAME`, `_STREET`, `_CITY`, `_COUNTRY`, `_EMAIL`, `_PHONE`, `_HOSTER` | Angaben für Impressum, Datenschutz und Kontakt (`/legal/*`); ohne Name, Straße, Ort und E-Mail zeigen die Seiten Platzhalter und stehen auf noindex |

`NEXT_PUBLIC_*`-Werte werden beim Build eingebaut; nach einer Änderung neu bauen.

#### 3. Starten

```bash
# Terminal 1
cd "dnd-app-backend"  && npm run dev   # http://localhost:5001/api
# Terminal 2
cd "dnd-app-frontend" && npm run dev   # http://localhost:9002
```

Migrationen der Haupt-Datenbank laufen beim Start des Backends (`DB_MIGRATE_ON_START`), Grimoire-Datenbanken werden beim ersten Zugriff migriert. Die API-Doku (Swagger UI) liegt unter `/api/docs`, wenn `API_DOCS=true` gesetzt ist; die OpenAPI-Datei ist `dnd-app-backend/docs/openapi.json`.

### Skripte

| Projekt | Skript | Zweck |
|---|---|---|
| Backend | `npm run dev` / `build` / `start` | Entwicklung (tsx watch) / Build nach `dist/` / Produktion |
| Backend | `npm test` | Unit- und API-Tests (Vitest, ohne Datenbank) |
| Backend | `npm run typecheck` | TypeScript-Prüfung |
| Backend | `npm run docs:export` | `docs/openapi.json` neu erzeugen |
| Backend | `npm run dev:seed` | lokale Testdaten (Backend muss laufen): ein DM- und ein Spieler-Account, ein Grimoire mit Item-Paketen und eine Kampagne mit Karte und Questbrett – nach jedem E2E-Lauf erneut nötig |
| Backend | `npm run probe:import` / `probe:migrate` / `probe:login` / `probe:start` | Probelauf fürs Deployment: Produktions-Dumps in die Test-DBs einspielen, alle Migrationen ausführen, App gegen die Kopie starten (`--help` beim jeweiligen Skript) |
| Frontend | `npm run dev` / `build` / `start` | Entwicklung (Port 9002) / Produktions-Build / Produktionsserver (`server.js`) |
| Frontend | `npm run typecheck` | TypeScript-Prüfung |
| Frontend | `npm run test:e2e` | End-to-End-Tests gegen den fertigen Build (Playwright; Standard Chromium, mit `-- all` auch Firefox und WebKit) |
| Shared | `npm run build` / `watch` | `dist/` bauen |

`dev`, `build` und `typecheck` in Frontend und Backend bauen das Shared-Package automatisch neu.

#### End-to-End-Tests

Die E2E-Tests starten ein eigenes Backend (Port 5101) und Frontend (Port 9102) gegen eine **eigene Test-Datenbank**, eingetragen in `dnd-app-backend/.env.test`. Diese Datenbank wird bei jedem Lauf geleert, also nie auf echte Daten zeigen lassen.

```bash
cd "dnd-app-frontend"
npx playwright install chromium firefox webkit   # einmalig
npm run test:e2e                                 # Chromium
npm run test:e2e -- all                          # alle Browser
```

### Deployment

- Backend bauen (`npm run build`) und `dist/index.js` starten (z. B. als Node.js-App); Frontend bauen (`npm run build`) und `server.js` starten.
- Die drei Ordner auf dem Server nebeneinander ablegen. `scripts/tavern-deploy.sh` klont bzw. aktualisiert das Repository auf dem Server (nur Git), `scripts/tavern-build.sh backend|frontend` installiert und baut (ohne Neustart). Details: jeweils mit `--help` aufrufen.
- Produktionswerte in der Backend-`.env` setzen (`NODE_ENV=production`, `CORS_ORIGINS`, `FRONTEND_URL`, `PUBLIC_URL`, Mail-Einstellungen) und in der Frontend-`.env.production` (`NEXT_PUBLIC_API_URL` mit `https://`).
- `UPLOAD_DIR` außerhalb des Deploy-Ordners ablegen und mitsichern. Karten liegen dort in Originalgröße und zusätzlich als Kacheln, also genug Platz einplanen; der Webserver muss Uploads bis `MAP_UPLOAD_MB` durchlassen (nginx `client_max_body_size`).
- Hinter einem Reverse-Proxy muss das Backend die echte Client-IP sehen (Rate-Limits).

### Lizenz

GNU General Public License v3.0 – siehe [LICENSE](LICENSE).

Die mitgelieferte D&D-Vorlage sowie die D&D-Item- und Monster-Pakete enthalten Inhalte aus dem System Reference Document 5.2.1 („SRD 5.2.1“) von Wizards of the Coast LLC, verfügbar unter https://www.dndbeyond.com/srd, lizenziert unter [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/legalcode). Die Vorlage „D&D 5e (2014)“ enthält zusätzlich Inhalte aus dem System Reference Document 5.1 („SRD 5.1“) von Wizards of the Coast LLC unter derselben Lizenz. Änderungen: ins Deutsche übersetzt, Maße in metrische Einheiten umgerechnet, als Vorlagendaten aufbereitet. Inhalte außerhalb des SRD (zum Beispiel Magieschmied, weitere Unterklassen und Talente) sind eigene Kurzfassungen, in der Vorlage gekennzeichnet und nicht Teil der CC-BY-Lizenz. Das Monster-Paket „NPCs & Tiere für den Alltag“ ist selbst erstellt. Weitere Monster-Pakete nach anderen Büchern gehören nicht zum Repository; der Betreiber legt sie selbst in `monster-packages/` ab. „Pendragon“ ist ein Spiel von Chaosium Inc. (deutsche Ausgabe 1988 bei Fantasy Productions); die mitgelieferten Pendragon-Vorlagen enthalten nur Struktur und Begriffe, keine Regeltexte. „Basic Roleplaying“ ist ein Spiel und eine Marke von Chaosium Inc.; die mitgelieferte BRP-Vorlage folgt der Spielmechanik von „Basic Roleplaying: Universal Game Engine“ (veröffentlicht unter der ORC-Lizenz) und enthält nur Struktur, Zahlenwerte und eigene Kurztexte.

Die eigenen Kartensymbole (`dnd-app-frontend/public/map-icons`, `public/combat/conditions`) stammen von [game-icons.net](https://game-icons.net) von Lorc, Delapouite und weiteren Beitragenden (Autor je Symbol in `src/components/map/game-icons.ts`), lizenziert unter [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Änderungen: Hintergrund entfernt, in der App eingefärbt.
