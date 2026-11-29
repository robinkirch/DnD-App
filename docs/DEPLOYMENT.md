# Deployment-Checkliste (Plesk)

Umstellung vom alten System auf **dnd-app-backend** und **dnd-app-frontend**. Frontend und Backend laufen weiterhin auf **zwei Subdomains** als je eine Node.js-Anwendung.

Platzhalter: `<api-subdomain>` (Backend), `<app-subdomain>` (Frontend), `<repo>` (Git-URL), `<main-db>` / `<grimoire-db>` (Produktions-Datenbanken).

---

## 0. Ordnerstruktur auf dem Server

Frontend und Backend binden das Shared-Package über einen relativen Pfad ein (`file:../dnd-app-shared`). Deshalb muss neben dem jeweiligen App-Ordner immer auch `dnd-app-shared` liegen. **Die Domains ändern sich dadurch nicht.**

Empfohlen: **je Subdomain ein eigener Klon des Repositorys.** Jede Subdomain hat dann alle drei Ordner, nutzt aber nur ihren eigenen.

```
<Ordner der api-subdomain>/
└── tavern/                    ← Klon des Repositorys
    ├── dnd-app-backend/       ← Application Root der Backend-App
    ├── dnd-app-frontend/      (ungenutzt)
    └── dnd-app-shared/

<Ordner der app-subdomain>/
└── tavern/                    ← zweiter Klon
    ├── dnd-app-backend/       (ungenutzt)
    ├── dnd-app-frontend/      ← Application Root der Frontend-App
    └── dnd-app-shared/
```

Alternative: ein einziger Klon im Home-Verzeichnis des Abonnements, beide Apps zeigen auf ihren Unterordner. Das geht nur, wenn beide Subdomains zum selben Abonnement gehören.

Bilder (`UPLOAD_DIR`) liegen **außerhalb** des Klons und außerhalb aller Web-Verzeichnisse, z. B. `<Home des Abonnements>/tavern-uploads` (neben den Subdomain-Ordnern). So löscht sie weder ein neuer Klon noch `git clean`, und der Webserver liefert sie nicht direkt aus (sonst wären sie an den signierten URLs vorbei abrufbar).

### Klonen und Aktualisieren: `scripts/tavern-deploy.sh`

Das Skript macht **nur Git**: Es klont das Repository, wenn der Zielordner fehlt, oder bringt ihn per Fast-Forward auf den Stand von `main`. Danach zeigt es, was sich geändert hat (Projekte und Versionen, **neue Migrationen**, geänderte `package-lock.json`). Installation, Build und Neustart bleiben manuelle Schritte. Lokale Änderungen an versionierten Dateien führen zum Abbruch; `.env`, `node_modules`, `dist`, `.next` bleiben unberührt. Jedes Ziel hat eine **Rolle** (`backend=`, `frontend=`, `full=`): Per Git-Sparse-Checkout enthält der Backend-Klon nur Backend, Shared und `scripts`, der Frontend-Klon nur Frontend, Shared und `scripts`. Der jeweils andere Ordner wird ausgeblendet, der Klon bleibt sauber und aktualisierbar (Git ≥ 2.25).

Einmalig auf dem Server (als Systembenutzer des Abonnements):

1. **Deploy Key** (Lesezugriff nur auf dieses Repository):
   ```bash
   ssh-keygen -t ed25519 -C "tavern-deploy" -f ~/.ssh/tavern_deploy -N ""
   cat ~/.ssh/tavern_deploy.pub     # auf GitHub: Settings → Deploy keys → Add (ohne Schreibzugriff)
   ```
   `~/.ssh/config`:
   ```
   Host github-tavern
       HostName github.com
       User git
       IdentityFile ~/.ssh/tavern_deploy
       IdentitiesOnly yes
   ```
   `chmod 700 ~/.ssh && chmod 600 ~/.ssh/config ~/.ssh/tavern_deploy`, dann `ssh -T github-tavern` (Fingerprint mit den von GitHub veröffentlichten Werten vergleichen).
2. **Skript holen** (außerhalb der Klone ablegen, z. B. `~/bin`):
   ```bash
   mkdir -p ~/bin
   curl -fsSL https://raw.githubusercontent.com/<github-user>/<repo>/main/scripts/tavern-deploy.sh -o ~/bin/tavern-deploy.sh
   ```
   Alternativ später direkt aus einem Klon starten (`bash tavern/scripts/tavern-deploy.sh`) – das Skript läuft aus einer temporären Kopie und verträgt es, sich selbst zu aktualisieren.
3. **Konfiguration** `~/.tavern-deploy.conf` (liegt nur auf dem Server):
   ```bash
   TAVERN_REMOTE="github-tavern:<github-user>/<repo>.git"
   TAVERN_BRANCH="main"
   TAVERN_TARGETS=("backend=<Ordner der api-subdomain>/tavern" "frontend=<Ordner der app-subdomain>/tavern")
   ```

Benutzung:
```bash
bash ~/bin/tavern-deploy.sh --check   # nur anzeigen, was sich ändern würde
bash ~/bin/tavern-deploy.sh           # klonen bzw. aktualisieren (alle Ziele)
bash ~/bin/tavern-deploy.sh backend=<pfad>   # nur ein Ziel
```
Meldet das Skript **neue Migrationen**, vor dem Neustart des Backends die Datenbanken sichern.

### Installieren und Bauen: `scripts/tavern-build.sh`

Nutzt dieselbe `~/.tavern-deploy.conf`. Prüft die Umgebungsdatei (nur ob Pflichtwerte gesetzt sind, ohne sie auszugeben), führt `npm ci --include=dev` in `dnd-app-shared` und der App aus, baut und prüft das Ergebnis (`dist/index.js` bzw. `.next/BUILD_ID`). **Startet nichts neu.**
```bash
bash ~/bin/tavern-build.sh backend    # bzw. frontend
bash ~/bin/tavern-build.sh frontend --no-install   # nur bauen
```
Das Frontend wird nur mit vollständiger `.env.production` gebaut (die Werte werden eingebaut). Während des Builds werden `node_modules` und `dist`/`.next` ersetzt – eine laufende App danach sofort neu starten.

Update-Ablauf später: `tavern-deploy.sh` → (bei neuen Migrationen: DBs sichern) → `tavern-build.sh backend` / `frontend` → Apps neu starten.

---

## 1. Vorbereitung (Tage vorher)

- [ ] **Probelauf** mit frischen Dumps der Produktion (Abschnitt 7). Erst weitermachen, wenn der Bericht sauber ist oder alle Funde geklärt sind.
- [ ] **E-Mail:** `npm run mail:test -- <eigene Adresse>` mit den Produktions-Mailwerten funktioniert. Prüfen, ob Microsoft-Adressen (outlook/hotmail/live) zugestellt werden. Falls nicht: Versanddienst (z. B. Brevo, Mailjet, SES) über die `SMTP_*`-Werte eintragen.
- [ ] **DM-Accounts informieren:** Accounts mit der Rolle DM müssen nach dem Umstieg eine E-Mail-Adresse eintragen und bestätigen, vorher sehen sie eine Sperrseite. Der Probelauf zeigt, wie viele das betrifft.
- [ ] **Neues DB-Passwort** für den Produktions-DB-User festlegen (wird beim Umstieg gesetzt).
- [ ] Optional: eigener DB-User für Tests, der nur die Test-DBs sieht.
- [ ] Neuen `JWT_SECRET` erzeugen: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. Alle Nutzer müssen sich danach einmal neu anmelden.
- [ ] Node.js ≥ 22 ist in Plesk verfügbar.

---

## 2. Backend einrichten (`<api-subdomain>`)

- [ ] Klonen mit `bash ~/bin/tavern-deploy.sh` (Abschnitt 0). Die alten App-Ordner bleiben bis zur Umstellung unverändert.
- [ ] Node.js-App anlegen:
  - Node-Version: ≥ 22
  - Application Root: `tavern/dnd-app-backend`
  - Application Startup File: `dist/index.js`
  - Application Mode: `production`
- [ ] Ordner für Bilder anlegen: `<Home des Abonnements>/tavern-uploads` (nicht in einem Subdomain- oder Web-Ordner), ins Backup aufnehmen.
- [ ] `.env` im Application Root anlegen (oder die Werte als Umgebungsvariablen in Plesk eintragen):

| Variable | Wert |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | wie von Plesk vorgegeben (meist nicht nötig) |
| `JWT_SECRET` | neu erzeugt (Abschnitt 1) |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_DATABASE` | Produktions-Main-DB `<main-db>` |
| `CORS_ORIGINS` | `https://<app-subdomain>` |
| `FRONTEND_URL` | `https://<app-subdomain>` (Links in Mails) |
| `PUBLIC_URL` | `https://<api-subdomain>` (Bild-URLs) |
| `UPLOAD_DIR` | absoluter Pfad zum Bildordner |
| `GRIMOIRE_DB_HOSTS` | erlaubte Hosts für Grimoire-DBs (empfohlen) |
| `API_DOCS` | `false`, wenn die Swagger-Doku nicht öffentlich sein soll |
| `DB_MIGRATE_ON_START` | `true` |
| `MAIL_*`, `SMTP_*` | Produktions-Mailwerte (`MAIL_FROM` nur als Adresse, Name über `MAIL_FROM_NAME`) |

- [ ] Installieren und bauen: `bash ~/bin/tavern-build.sh backend` (Abschnitt 0).
- [ ] `node_modules` **nie** vom Windows-Rechner kopieren (`sharp` braucht die Linux-Version).
- [ ] App **noch nicht starten**: Der Start führt sofort die Migrationen auf der Produktions-DB aus.

## 2a. Node.js-Apps in Plesk – wichtig vorab

- **Pro Domain gibt es genau eine Node.js-App.** Ändern von Application Root oder Startdatei schaltet die **laufende** App sofort um (Passenger startet neu). Die Umstellung der App-Einstellungen gehört deshalb ins Wartungsfenster (Abschnitt 4).
- **Vorher die aktuellen Einstellungen notieren** (Screenshot): Node-Version, Document Root, Application Root, Startdatei, Modus und vor allem die **benutzerdefinierten Umgebungsvariablen**. Das ist der Rückweg.
- **Alte Umgebungsvariablen in Plesk** haben Vorrang vor der `.env` (das Backend überschreibt keine bereits gesetzten Variablen). Stehen dort z. B. `DB_DATABASE`, `JWT_SECRET` oder `PORT`, müssen sie beim Umstellen entfernt oder angepasst werden.
- **Plesk erlaubt keine Leerzeichen** in Application Root/Document Root. Deshalb je Subdomain ein Symlink ohne Leerzeichen auf den App-Ordner (als Benutzer des Abonnements, relatives Ziel):
  ```bash
  cd <api-Subdomain-Ordner> && ln -s "tavern/dnd-app-backend" app && mkdir -p app/public
  cd <app-Subdomain-Ordner> && ln -s "tavern/dnd-app-frontend" app
  ```
  Deploy- und Build-Skript arbeiten weiter mit den echten Pfaden im Klon; die Symlinks liegen außerhalb und werden von Git nicht berührt. Bei einem neuen Server wiederholen. Zeigt der Webserver danach 403, blockiert er Symlinks → Ausweg: Ordner im Repository ohne Leerzeichen benennen.
- **Document Root** muss in Plesk **innerhalb** des Application Root liegen, darf aber nicht der App-Ordner selbst sein (sonst wären `.env` und Quellcode per Browser abrufbar). Der Webserver liefert nur Dateien innerhalb des Document Root aus. Frontend: `public` (enthält nur die öffentlichen Changelogs). Backend: leeren Ordner `public` anlegen (`mkdir -p "…/dnd-app-backend/public"`, nicht im Repository). Nach dem Start prüfen: `curl -s -o /dev/null -w "%{http_code}" https://<api-subdomain>/.env` → 404.

Einstellungen der neuen Apps (im Wartungsfenster eintragen):

| Feld | Backend | Frontend |
|---|---|---|
| Node.js-Version | ≥ 22, möglichst wie beim Build | ≥ 22, möglichst wie beim Build |
| Paketmanager | npm | npm |
| Document Root | `/<api-subdomain>/app/public` (leer, selbst anlegen) | `/<app-subdomain>/app/public` |
| Application Mode | production | production |
| Application Root | `/<api-subdomain>/app` | `/<app-subdomain>/app` |
| Application Startup File | `dist/index.js` | `server.js` |
| Umgebungsvariablen | keine (alles in `.env`) | keine (alles in `.env.production`) |

Nicht „NPM install“ in Plesk benutzen – das übernimmt `tavern-build.sh` (inkl. Dev-Abhängigkeiten und Shared-Package).

## 3. Frontend einrichten (`<app-subdomain>`)

- [ ] Geklont durch denselben Skript-Aufruf wie das Backend (zweites Ziel in `~/.tavern-deploy.conf`).
- [ ] Node.js-App anlegen:
  - Node-Version: ≥ 22
  - Application Root: `tavern/dnd-app-frontend`
  - Application Startup File: `server.js`
  - Application Mode: `production`
- [ ] `.env.production` im Application Root:

| Variable | Wert |
|---|---|
| `NEXT_PUBLIC_API_URL` | `https://<api-subdomain>/api` (**https!**) |
| `NEXT_PUBLIC_APP_NAME` | gewünschter App-Name |
| `NEXT_PUBLIC_LOG_LEVEL` | leer (= `warn`) |

- [ ] Bauen (die Werte werden dabei eingebaut, nach jeder Änderung neu bauen): `bash ~/bin/tavern-build.sh frontend`.

---

## 4. Umstellung (Wartungsfenster)

- [ ] Nutzer vorher informieren (Zeitpunkt, kurze Ausfallzeit, einmal neu anmelden, DMs: E-Mail eintragen).
- [ ] **Altes Backend und altes Frontend stoppen.** Ab jetzt schreibt niemand mehr in die Datenbanken.
- [ ] **Sicherungen:**
  - [ ] Main-DB `<main-db>` (Export über phpMyAdmin/Plesk oder `mysqldump`)
  - [ ] **jede** Grimoire-DB (alle Datenbanken aus `Grimoires.connection_string`)
  - [ ] Ordner der alten Apps
- [ ] Neues DB-Passwort setzen und in die Backend-`.env` eintragen.
- [ ] Backend-App in Plesk umstellen (Tabelle in 2a), alte Umgebungsvariablen entfernen.
- [ ] **Backend starten.** Im Log (`logs/app-<datum>.log`) prüfen:
  - [ ] `Main DB migrated: …` bzw. `Main DB schema is up to date`
  - [ ] `backend listening on port …`
  - [ ] keine `error`-Zeilen
- [ ] `https://<api-subdomain>/api/health` liefert `{"status":"ok", …}`.
- [ ] Frontend-App in Plesk umstellen (Tabelle in 2a), alte Umgebungsvariablen entfernen.
- [ ] **Frontend starten**, `https://<app-subdomain>` öffnen.
- [ ] Mit einem DM-Account anmelden (E-Mail eintragen und bestätigen, falls verlangt). **Jede Kampagne einmal öffnen:** Beim ersten Zugriff werden die Grimoire-DBs migriert (Bilder, Rechte). Danach im Log nach `Image migration failed` und `error` suchen.
- [ ] Stichproben: Rezepte mit Bildern, Inventar (Verschieben, Rucksack, Geld), Questbrett, Notizen, Kampagnenprotokoll, Profil.
- [ ] Mit einem Spieler-Account anmelden: Rechte (nicht freigegebene Rezepte fehlen), eigenes Inventar.

## 5. Nachkontrolle (erste Tage)

- [ ] **Client-IP:** Im Backend-Log enthalten die Request-Zeilen ein Feld `ip`. Es muss die IP des Nutzers sein, nicht `127.0.0.1` oder die des Proxys. Sonst greifen die Login-Sperren für alle gemeinsam.
- [ ] Passwort-vergessen-Ablauf einmal per E-Mail und einmal über den DM testen.
- [ ] Bildordner wächst und ist im Backup.
- [ ] Logs regelmäßig auf `error` prüfen.

## 6. Rückweg (falls etwas schiefgeht)

- Neue Apps stoppen, alte Apps wieder starten.
- Die Migrationen löschen keine alten Spalten. Das alte System kann mit den Daten weiterarbeiten. Bilder, die nach dem Umstieg neu hochgeladen wurden, und Änderungen an Rechten fehlen im alten System dann.
- Im Zweifel die Sicherungen aus Abschnitt 4 zurückspielen. Alles seit dem Umstieg geht dabei verloren.

---

## 7. Probelauf (lokal, vor der Umstellung)

Spielt Dumps der Produktion in die **Test-Datenbanken** aus `dnd-app-backend/.env.test` ein, führt alle Migrationen aus und startet die App gegen die Kopie. Mails werden nur als Dateien abgelegt, nichts geht nach außen.

**Achtung:** Während des Probelaufs keine E2E-Tests starten. Sie nutzen dieselben Datenbanken und leeren sie.

1. Frische Dumps der Produktion erstellen (phpMyAdmin-Export oder `mysqldump`): Main-DB und Grimoire-DB, jeweils als `.sql`. Im Kopf muss die Quell-Datenbank stehen (`-- Datenbank: …` bzw. `Database: …`), das machen beide Werkzeuge standardmäßig. Dateien im Ordner `dnd-app-backend` ablegen und auf `_bak.sql` enden lassen (dann sind sie von Git ausgeschlossen).
2. Einspielen:
   ```bash
   cd "dnd-app-backend"
   npm run probe:import -- --main <main>_bak.sql --grimoire <grimoire>_bak.sql --confirm
   ```
   Das Skript bricht ab, wenn ein Dump aus der Ziel-Datenbank stammt oder eine Produktions-Grimoire-DB zugleich die Test-Grimoire-DB ist. Die Grimoire-Zugänge im Dump werden sofort auf die Test-Grimoire-DB umgestellt.
3. Migrieren und Bericht ansehen:
   ```bash
   npm run probe:migrate
   ```
   Erwartet: alle Migrationen ausgeführt, „Noch nicht umgezogene Bilder“ überall 0, keine Fehler. Jede Abweichung klären.
4. Zugang zum Durchklicken (nur in der Test-DB):
   ```bash
   npm run probe:login -- <username> --email
   ```
5. Starten und durchklicken: `npm run probe:start`, dann `http://localhost:9202` öffnen. Beenden mit Strg+C.
