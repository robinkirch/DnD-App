# dnd-app-frontend

Web-Oberfläche (Next.js 16, React 19, Tailwind 3, shadcn/ui) für die Pen-&-Paper-Kampagnen-App.

## Voraussetzungen

- Node.js ≥ 22
- Laufendes Backend (`../dnd-app-backend`)
- Ordner `../dnd-app-shared` (gemeinsame Typen)

## Einrichtung

```bash
cd "../dnd-app-shared" && npm install
cd "../dnd-app-frontend" && npm install
cp .env.example .env
```

| Variable | Zweck |
|---|---|
| `NEXT_PUBLIC_APP_NAME` | Name der Anwendung (Titel, Header, Login) |
| `NEXT_PUBLIC_API_URL` | Basis-URL der API inkl. `/api` |
| `NEXT_PUBLIC_LOG_LEVEL` | Logging in der Browser-Konsole: `debug`, `info`, `warn`, `error`, `silent` (leer = Entwicklung `debug`, Produktion `warn`) |

`NEXT_PUBLIC_*`-Werte werden **beim Build** eingebaut. Für die Produktion eine `.env.production` mit der Produktions-API-URL anlegen und neu bauen.

| Script | Zweck |
|---|---|
| `npm run dev` | Entwicklung auf Port 9002 |
| `npm run build` | Produktions-Build (inkl. TypeScript-Prüfung) |
| `npm start` | Startet `server.js` (Port aus `PORT`, Standard 3000), z. B. als Plesk-Startdatei |
| `npm run typecheck` | TypeScript-Prüfung |

## Aufbau

```
src/
├── app/            # Routen: / (Dashboard), /login, /campaigns/[id]
├── components/     # Feature-Komponenten, dialogs/, ui/ (shadcn)
├── context/        # Auth (Token, 401 → Login) und i18n (DE/EN)
├── lib/            # api.ts (axios), authService.ts, data-service.ts, config.ts, types.ts (→ @tavern/shared)
└── locales/        # de.json, en.json
```

## E2E-Tests

```bash
npx playwright install chromium firefox webkit   # einmalig
npm run test:e2e                  # alle Browser nacheinander (je: Test-DBs leeren, Backend + Frontend starten, testen)
npm run test:e2e -- chromium      # nur ein Browser
npm run test:e2e:report           # HTML-Bericht (Chromium)
```

Benötigt `../dnd-app-backend/.env.test` mit einer **eigenen Test-Datenbank** (wird bei jedem Lauf geleert). Ports: Backend 5101, Frontend 9102. Log-Auswertung: `e2e/logs/log-summary-<browser>.md`, Berichte: `e2e/report/<browser>`.

