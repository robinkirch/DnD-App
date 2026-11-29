# dnd-app-backend

REST-API (Node.js, Express 5, TypeScript, mysql2) für die Pen-&-Paper-Kampagnen-App.

## Voraussetzungen

- Node.js ≥ 22
- MariaDB ≥ 10.6 (Main-DB) und je Grimoire eine eigene DB (Zugang per Connection-String in der Tabelle `Grimoires`)
- Ordner `../dnd-app-shared` (gemeinsame Typen und zod-Schemas)

## Einrichtung

```bash
cd "../dnd-app-shared" && npm install
cd "../dnd-app-backend" && npm install
cp .env.example .env    # Werte eintragen, v. a. JWT_SECRET und DB_*
```

| Script | Zweck |
|---|---|
| `npm run dev` | Entwicklung mit Auto-Reload (tsx), Port aus `PORT` (Standard 5001) |
| `npm run build` | Kompiliert nach `dist/` |
| `npm start` | Startet `dist/index.js` (Produktion, z. B. Plesk-Startdatei) |
| `npm run typecheck` | TypeScript-Prüfung |
| `npm test` | Unit- und API-Tests (Vitest + Supertest, ohne Datenbank) |
| `npm run docs:export` | OpenAPI-Spezifikation nach `docs/openapi.json` schreiben |

Alle Konfigurationswerte stehen in `.env.example`. Ohne `JWT_SECRET` und `DB_*` startet der Server bewusst nicht.

## API-Dokumentation

- **Swagger UI:** `GET /api/docs` (abschaltbar mit `API_DOCS=false`)
- **OpenAPI 3.1 (JSON):** `GET /api/docs/openapi.json` bzw. die Datei `docs/openapi.json` im Repo
- Erzeugt aus den zod-Schemas in `@tavern/shared/schemas`. Jede Route wird über `documentedRouter()` definiert, das validiert und dokumentiert zugleich.
- Änderungen für das Frontend: `CHANGELOG.md`

Struktur: `/api/auth/*` · `/api/me` · `/api/campaigns[/:campaignId/…]` (Grimoire-Sicht, Monster, Notizen, Questboards, Sessions, Inventar) · `/api/grimoires[/:grimoireId/…]` (Rezepte, Kategorien, Seltenheiten) · `/api/images/*` · `/api/health`

## Migrationen

- `migrations/main/` (Main-DB) und `migrations/grimoire/` (jede Grimoire-DB), Dateien `NNN_beschreibung.sql`, Protokoll in `_migrations`.
- **Main-DB:** läuft automatisch beim Start (`DB_MIGRATE_ON_START=true`). Scheitert eine Migration, startet der Server nicht.
- **Grimoire-DBs:** laufen beim ersten Zugriff auf ein Grimoire bzw. beim Anlegen.
- `000_baseline.sql` = Basis-Schema (Stand Live-DB). Auf bestehenden DBs ein No-Op; auf neuen DBs legt sie das Schema an, ältere Migrationen bis `@covers-up-to` werden nur markiert.
- DDL committet in MariaDB implizit → **jede Migration muss wiederholbar sein** (`IF EXISTS`/`IF NOT EXISTS`, idempotente Updates). Vor dem Deployment ein Backup ziehen.

## Aufbau

```
src/
├── index.ts               # Start: Main-DB migrieren, Server starten, Shutdown
├── app.ts                 # Express-App: Middleware-Kette, Routen, Swagger UI
├── config.ts              # .env laden und prüfen
├── MigrationManager.ts    # Migrationen für Main- und Grimoire-DBs
├── grimoirePoolManager.ts # Main-Pool + Pools je Grimoire-DB
├── campaignAccess.ts      # Rechte: Kampagnen-Kontext, DM-Prüfung, Grimoire-Editor
├── db.ts                  # withTransaction(), SQL-Helfer
├── docs/openapi.ts        # OpenAPI-Registry und Dokument
├── http/documentedRouter.ts # Router-Helfer: Route = Validierung + Doku
├── middleware/            # requestLogger, auth (JWT), validate (zod), rateLimit, errorHandler
├── services/              # inventory (Kapazität/Slots), recipes (Rechte-Filter), images (signierte URLs)
├── routes/                # auth, me, campaigns (+ campaign/*), grimoires (+ grimoire/*), images
└── scripts/exportOpenApi.ts
```

## Logging

- `logs/app-YYYY-MM-DD.log` (JSON, 30 Tage, gezippt) und `logs/error.log`
- Pro Request eine Zeile: Methode, Pfad, Status, Dauer, User, Request-ID. **Keine** Header und Bodies.
- Passwörter, Tokens, Connection-Strings werden geschwärzt, Data-URIs und lange Strings gekürzt.
- Die Request-ID steht in jeder Fehlerantwort und im Header `X-Request-Id`.

`GET /api/health` prüft die Erreichbarkeit der Main-DB (ohne Auth).
