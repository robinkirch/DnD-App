#!/usr/bin/env bash
# =====================================================================
# tavern-build.sh – installiert und baut Backend oder Frontend auf dem Server.
#
# Schritte: Umgebungsdatei prüfen → npm ci (inkl. Dev-Abhängigkeiten) in
# "dnd-app-shared" und in der App → npm run build → Ergebnis prüfen.
# Startet NICHTS neu. Danach die App in Plesk neu starten
# (Button "Restart App" oder: mkdir -p tmp && touch tmp/restart.txt im App-Ordner).
#
# Aufruf:
#   bash tavern-build.sh backend             # Pfad aus ~/.tavern-deploy.conf (Eintrag backend=…)
#   bash tavern-build.sh frontend
#   bash tavern-build.sh backend=<pfad>      # Pfad direkt angeben (Ordner des Klons)
#   Optionen: --no-install   npm ci überspringen (nur bauen)
#             --force        trotz fehlender Pflichtwerte in der Umgebungsdatei bauen
#
# Hinweis: Während des Builds werden node_modules/dist bzw. .next ersetzt.
# Eine laufende App kann bis zum Neustart Fehler zeigen – also direkt danach neu starten.
# =====================================================================
set -euo pipefail

CONFIG="${TAVERN_DEPLOY_CONFIG:-$HOME/.tavern-deploy.conf}"
TAVERN_TARGETS=()
# shellcheck source=/dev/null
[[ -f "$CONFIG" ]] && source "$CONFIG"

INSTALL=1
FORCE=0
SPEC=""
for arg in "$@"; do
    case "$arg" in
        --no-install) INSTALL=0 ;;
        --force) FORCE=1 ;;
        -h|--help) sed -n '2,20p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
        *) [[ -z "$SPEC" ]] && SPEC="$arg" || { echo "Nur ein Ziel pro Aufruf." >&2; exit 1; } ;;
    esac
done
[[ -n "$SPEC" ]] || { echo "Aufruf: bash tavern-build.sh backend|frontend [--no-install] [--force]" >&2; exit 1; }

ROLE="${SPEC%%=*}"
DIR=""
if [[ "$SPEC" == *=* ]]; then
    DIR="${SPEC#*=}"
else
    for target in "${TAVERN_TARGETS[@]}"; do
        [[ "$target" == "$ROLE="* ]] && DIR="${target#*=}"
    done
fi
case "$ROLE" in
    backend)  APP="dnd-app-backend";  ENV_FILE=".env";            OUTPUT="dist/index.js" ;;
    frontend) APP="dnd-app-frontend"; ENV_FILE=".env.production"; OUTPUT=".next/BUILD_ID" ;;
    *) echo "Unbekannte Rolle '$ROLE' (erlaubt: backend, frontend)." >&2; exit 1 ;;
esac
[[ -n "$DIR" ]] || { echo "Kein Pfad für '$ROLE' – in $CONFIG als $ROLE=<pfad> eintragen oder direkt angeben." >&2; exit 1; }
[[ -d "$DIR/$APP" && -d "$DIR/dnd-app-shared" ]] || { echo "In $DIR fehlt '$APP' oder 'dnd-app-shared'." >&2; exit 1; }

command -v node >/dev/null && command -v npm >/dev/null || { echo "node/npm nicht im PATH." >&2; exit 1; }
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
(( NODE_MAJOR >= 22 )) || { echo "Node $(node -v) ist zu alt (mindestens 22)." >&2; exit 1; }

echo "=== $ROLE: $DIR/$APP  (Node $(node -v), npm $(npm -v))"

# --- Umgebungsdatei prüfen (nur ob Werte gesetzt sind, nie die Werte ausgeben) ---
env_path="$DIR/$APP/$ENV_FILE"
missing=()
has_value() { grep -Eq "^$1=.+" "$env_path"; }
if [[ ! -f "$env_path" ]]; then
    missing+=("$ENV_FILE fehlt")
elif [[ "$ROLE" == "backend" ]]; then
    for key in JWT_SECRET DB_HOST DB_USER DB_PASSWORD DB_DATABASE CORS_ORIGINS; do
        has_value "$key" || missing+=("$key")
    done
    for key in FRONTEND_URL PUBLIC_URL UPLOAD_DIR; do
        has_value "$key" || echo "  Hinweis: $key ist leer (empfohlen für Produktion)."
    done
    if has_value UPLOAD_DIR; then
        upload_dir="$(grep -E '^UPLOAD_DIR=' "$env_path" | tail -1 | cut -d= -f2-)"
        [[ "$upload_dir" == /* && ! -d "$upload_dir" ]] && echo "  Hinweis: UPLOAD_DIR-Ordner existiert noch nicht."
    fi
    [[ "$(stat -c %a "$env_path" 2>/dev/null || echo 600)" =~ ^[67]00$ ]] || echo "  Hinweis: $ENV_FILE ist für andere lesbar – chmod 600 empfohlen."
else
    has_value NEXT_PUBLIC_API_URL || missing+=("NEXT_PUBLIC_API_URL")
    grep -Eq '^NEXT_PUBLIC_API_URL=https://' "$env_path" || echo "  Hinweis: NEXT_PUBLIC_API_URL beginnt nicht mit https://"
fi
if (( ${#missing[@]} > 0 )); then
    if [[ "$ROLE" == "backend" ]]; then
        echo "  Fehlende Pflichtwerte (für den Build egal, für den Start nötig): ${missing[*]}"
    else
        echo "  Fehlende Pflichtwerte (werden beim Build eingebaut!): ${missing[*]}" >&2
        (( FORCE )) || { echo "  Abbruch. Erst $ENV_FILE befüllen oder --force verwenden." >&2; exit 1; }
    fi
fi

# --- Installieren ---
if (( INSTALL )); then
    echo "--- npm ci: dnd-app-shared"
    (cd "$DIR/dnd-app-shared" && npm ci --include=dev --no-audit --no-fund)
    echo "--- npm ci: $APP"
    (cd "$DIR/$APP" && npm ci --include=dev --no-audit --no-fund)
fi

# --- Bauen (baut "dnd-app-shared" über prebuild mit) ---
echo "--- npm run build: $APP"
(cd "$DIR/$APP" && npm run build)

[[ -f "$DIR/$APP/$OUTPUT" ]] || { echo "Build-Ergebnis fehlt: $OUTPUT" >&2; exit 1; }
echo
echo "Fertig: $ROLE gebaut ($OUTPUT vorhanden, Version $(node -p "require('$DIR/$APP/package.json').version"))."
echo "Nicht neu gestartet. Neustart: in Plesk \"Restart App\" oder: mkdir -p \"$DIR/$APP/tmp\" && touch \"$DIR/$APP/tmp/restart.txt\""
