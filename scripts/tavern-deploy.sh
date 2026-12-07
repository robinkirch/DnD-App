#!/usr/bin/env bash
# =====================================================================
# tavern-deploy.sh – klont bzw. aktualisiert das Repository auf dem Server.
#
# Macht NUR Git: klonen (falls der Ordner fehlt) oder auf den Stand von
# origin/<branch> bringen (nur Fast-Forward). Kein npm install, kein Build,
# kein Neustart. Am Ende steht, was sich geändert hat und was zu tun ist.
#
# Jedes Ziel hat eine Rolle. Per Git-Sparse-Checkout enthält der Klon nur,
# was die Rolle braucht (der Klon bleibt sauber und aktualisierbar):
#   backend=<pfad>   → dnd-app-backend + dnd-app-shared + scripts
#   frontend=<pfad>  → dnd-app-frontend + dnd-app-shared + scripts
# Zusätzlich wird im App-Ordner ein leerer Ordner "dnd-public" angelegt
# (Document Root für Plesk). Beim Übergang von den alten Ordnernamen
# ("DnD App …") werden .env-Dateien und Logs in die neuen Ordner übernommen.
#   full=<pfad>      → alles (ebenso ein Pfad ohne Rolle)
#
# Aufruf:
#   bash tavern-deploy.sh                    # Ziele aus ~/.tavern-deploy.conf
#   bash tavern-deploy.sh <rolle>=<pfad> …   # Ziele direkt angeben
#   bash tavern-deploy.sh --check            # nur anzeigen, nichts ändern
#
# Konfiguration (~/.tavern-deploy.conf, liegt nur auf dem Server):
#   TAVERN_REMOTE="github-tavern:robinkirch/DnD-App.git"
#   TAVERN_BRANCH="main"
#   TAVERN_TARGETS=("backend=/pfad/zur/api-subdomain/tavern" "frontend=/pfad/zur/app-subdomain/tavern")
#
# Lokale Änderungen an versionierten Dateien im Ziel führen zum Abbruch.
# Nicht versionierte Dateien (.env, node_modules, dist, .next …) bleiben unberührt.
# =====================================================================
set -euo pipefail

# Git kann dieses Skript während des Laufs ersetzen (wenn es im Ziel liegt).
# Bash liest Skripte stückweise – darum aus einer temporären Kopie weiterlaufen.
if [[ -z "${TAVERN_DEPLOY_COPY:-}" ]]; then
    copy="$(mktemp "${TMPDIR:-/tmp}/tavern-deploy.XXXXXX")"
    cp "${BASH_SOURCE[0]}" "$copy"
    TAVERN_DEPLOY_COPY="$copy" exec bash "$copy" "$@"
fi
trap 'rm -f "$TAVERN_DEPLOY_COPY"' EXIT

CONFIG="${TAVERN_DEPLOY_CONFIG:-$HOME/.tavern-deploy.conf}"
TAVERN_REMOTE="github-tavern:robinkirch/DnD-App.git"
TAVERN_BRANCH="main"
TAVERN_TARGETS=()
# shellcheck source=/dev/null
[[ -f "$CONFIG" ]] && source "$CONFIG"

CHECK_ONLY=0
ARGS=()
for arg in "$@"; do
    case "$arg" in
        --check) CHECK_ONLY=1 ;;
        -h|--help) sed -n '2,30p' "$TAVERN_DEPLOY_COPY" | sed 's/^# \{0,1\}//'; exit 0 ;;
        *) ARGS+=("$arg") ;;
    esac
done
(( ${#ARGS[@]} > 0 )) && TAVERN_TARGETS=("${ARGS[@]}")

if (( ${#TAVERN_TARGETS[@]} == 0 )); then
    echo "Kein Ziel angegeben. Ziele als Argument übergeben oder TAVERN_TARGETS in $CONFIG setzen." >&2
    exit 1
fi

command -v git >/dev/null || { echo "git ist nicht installiert bzw. nicht im PATH." >&2; exit 1; }

# Pfade mit Leerzeichen und Umlauten unverändert ausgeben
GIT=(git -c core.quotepath=false)

# Ordner je Rolle (Wurzel-Dateien wie README/LICENSE sind im Cone-Modus immer dabei)
folders_for() {
    case "$1" in
        backend)  printf '%s\n' "dnd-app-backend" "dnd-app-shared" "scripts" ;;
        frontend) printf '%s\n' "dnd-app-frontend" "dnd-app-shared" "scripts" ;;
        full)     ;;
    esac
}

# Rollenbezogene Projektordner (für die Zusammenfassung)
projects_for() {
    case "$1" in
        backend)  printf '%s\n' "dnd-app-shared" "dnd-app-backend" ;;
        frontend) printf '%s\n' "dnd-app-shared" "dnd-app-frontend" ;;
        *)        printf '%s\n' "dnd-app-shared" "dnd-app-backend" "dnd-app-frontend" ;;
    esac
}

# Sparse Checkout passend zur Rolle setzen (idempotent)
apply_layout() {
    local dir="$1" role="$2"
    if [[ "$role" == "full" ]]; then
        if [[ "$("${GIT[@]}" -C "$dir" config --bool core.sparseCheckout || true)" == "true" ]]; then
            "${GIT[@]}" -C "$dir" sparse-checkout disable
            echo "  Sparse Checkout aufgehoben (Rolle full)."
        fi
        return 0
    fi
    local folders=()
    mapfile -t folders < <(folders_for "$role")
    # "set --cone" gibt es erst ab Git 2.35; ältere Versionen (Ubuntu 22.04) lesen --cone als Muster
    # und blenden dann jeden Ordner namens "scripts" ein. "init --cone" funktioniert überall.
    "${GIT[@]}" -C "$dir" sparse-checkout init --cone
    "${GIT[@]}" -C "$dir" sparse-checkout set "${folders[@]}"

    # Ausgeblendeter App-Ordner der anderen Rolle: Git entfernt nur versionierte Dateien.
    # Reste (node_modules, Build-Ausgaben) räumen wir weg – außer es liegen .env-Dateien darin
    # (dann ist vermutlich die Rolle in der Konfiguration vertauscht → nichts löschen).
    local other envs
    for other in "dnd-app-backend" "dnd-app-frontend"; do
        [[ -d "$dir/$other" ]] || continue
        printf '%s\n' "${folders[@]}" | grep -qx "$other" && continue
        envs="$(find "$dir/$other" -maxdepth 1 -name '.env*' -print 2>/dev/null)"
        if [[ -n "$envs" ]]; then
            echo "  ACHTUNG: '$other' gehört nicht zur Rolle $role, enthält aber Umgebungsdateien:" >&2
            sed 's/^/           /' <<<"$envs" >&2
            echo "           Ist die Rolle in der Konfiguration richtig? Nicht gelöscht. Prüfen und ggf. manuell: rm -rf \"$dir/$other\"" >&2
            continue
        fi
        rm -rf "$dir/$other"
        echo "  Entfernt: $other (gehört nicht zur Rolle $role; nur nicht versionierte Reste wie node_modules)"
    done

    migrate_legacy_folders "$dir" "$role"
    ensure_public_dir "$dir" "$role"
}

# App-Ordner je Rolle
app_folder_for() {
    case "$1" in
        backend)  echo "dnd-app-backend" ;;
        frontend) echo "dnd-app-frontend" ;;
    esac
}

# Übergang von den alten Ordnernamen ("DnD App Backend" usw., bis 2026-11-29):
# .env-Dateien und Logs aus dem alten Ordner in den neuen übernehmen, nichts löschen.
migrate_legacy_folders() {
    local dir="$1" role="$2" legacy app item moved=0
    app="$(app_folder_for "$role")"
    case "$role" in
        backend)  legacy="DnD App Backend" ;;
        frontend) legacy="DnD App Frontend" ;;
        *) return 0 ;;
    esac
    [[ -d "$dir/$legacy" && -d "$dir/$app" ]] || return 0

    for item in .env .env.production .env.local logs; do
        if [[ -e "$dir/$legacy/$item" && ! -e "$dir/$app/$item" ]]; then
            mv "$dir/$legacy/$item" "$dir/$app/$item"
            echo "  Übernommen aus altem Ordner: $item → $app/"
            moved=1
        fi
    done
    echo "  Hinweis: Alter Ordner '$legacy' existiert noch (node_modules, Build-Ausgaben)."
    (( moved )) || echo "           Nichts mehr darin, was übernommen werden muss."
    echo "           Nach erfolgreichem Build im neuen Ordner löschen: rm -rf \"$dir/$legacy\""
    local legacy_shared="$dir/DnD App Shared"
    [[ -d "$legacy_shared" ]] && echo "           Ebenso: rm -rf \"$legacy_shared\""
    return 0
}

# Leerer Ordner als Document Root für Plesk (innerhalb des App-Ordners, ohne Leerzeichen).
# Der Webserver liefert nur Dateien innerhalb dieses Ordners aus – er bleibt absichtlich leer.
ensure_public_dir() {
    local dir="$1" role="$2" app
    app="$(app_folder_for "$role")"
    [[ -n "$app" && -d "$dir/$app" ]] || return 0
    if [[ ! -d "$dir/$app/dnd-public" ]]; then
        mkdir -p "$dir/$app/dnd-public"
        echo "  Angelegt: $app/dnd-public (Document Root für Plesk, bleibt leer)"
    else
        echo "  Vorhanden: $app/dnd-public (Document Root für Plesk)"
    fi
    if [[ -n "$(ls -A "$dir/$app/dnd-public" 2>/dev/null)" ]]; then
        echo "  WARNUNG: $app/dnd-public ist nicht leer – alles darin ist öffentlich abrufbar!" >&2
    fi
}

summary() {
    # $1 = Zielordner, $2 = Rolle, $3 = alter Commit, $4 = neuer Commit
    local dir="$1" role="$2" old="$3" new="$4"
    local changed
    changed="$("${GIT[@]}" -C "$dir" diff --name-only "$old" "$new")"

    echo "  Commits:"
    "${GIT[@]}" -C "$dir" log --oneline --no-decorate "$old..$new" | sed 's/^/    /'

    local project version any=0
    while IFS= read -r project; do
        if grep -q "^$project/" <<<"$changed"; then
            any=1
            version="$( { grep -o '"version": *"[^"]*"' "$dir/$project/package.json" 2>/dev/null || true; } | head -1 | sed 's/.*"\([^"]*\)"$/\1/')"
            echo "  Geändert: $project${version:+ (jetzt $version)}"
        fi
    done < <(projects_for "$role")
    (( any )) || echo "  Keine Änderungen an den Projekten dieser Rolle."

    if [[ "$role" != "frontend" ]]; then
        local migrations
        migrations="$(grep '^dnd-app-backend/migrations/.*\.sql$' <<<"$changed" || true)"
        if [[ -n "$migrations" ]]; then
            echo "  !!! NEUE/GEÄNDERTE MIGRATIONEN – vor dem Neustart des Backends die Datenbanken sichern:"
            sed 's/^/      /' <<<"$migrations"
        fi
    fi

    local locks="" lock
    while IFS= read -r project; do
        lock="$(grep -x "$project/package-lock.json" <<<"$changed" || true)"
        [[ -n "$lock" ]] && locks+="$lock"$'\n'
    done < <(projects_for "$role")
    if [[ -n "$locks" ]]; then
        echo "  Abhängigkeiten geändert (npm ci nötig):"
        sed '/^$/d; s/^/      /' <<<"$locks"
    fi
}

deploy_target() {
    local spec="$1" role dir
    if [[ "$spec" == *=* ]]; then
        role="${spec%%=*}"
        dir="${spec#*=}"
    else
        role="full"
        dir="$spec"
    fi
    case "$role" in
        backend|frontend|full) ;;
        *) echo "  ABBRUCH: Unbekannte Rolle '$role' (erlaubt: backend, frontend, full)." >&2; return 1 ;;
    esac

    echo
    echo "=== $dir  [$role]"

    if [[ ! -e "$dir" ]]; then
        if (( CHECK_ONLY )); then
            echo "  Ordner fehlt – würde $TAVERN_REMOTE ($TAVERN_BRANCH) klonen (Rolle $role)."
            return 0
        fi
        mkdir -p "$(dirname "$dir")"
        "${GIT[@]}" clone --quiet --branch "$TAVERN_BRANCH" "$TAVERN_REMOTE" "$dir"
        apply_layout "$dir" "$role"
        echo "  Geklont: $("${GIT[@]}" -C "$dir" log -1 --format='%h %s')"
        echo "  Nächste Schritte: .env anlegen, npm ci --include=dev und npm run build (Shared + App), App starten."
        return 0
    fi

    if [[ ! -d "$dir/.git" ]]; then
        echo "  ABBRUCH: Ordner existiert, ist aber kein Git-Repository. Nichts verändert." >&2
        return 1
    fi

    local remote
    remote="$("${GIT[@]}" -C "$dir" remote get-url origin 2>/dev/null || true)"
    if [[ "$remote" != "$TAVERN_REMOTE" ]]; then
        echo "  Hinweis: origin ist '$remote' (erwartet: '$TAVERN_REMOTE')."
    fi

    local dirty
    dirty="$("${GIT[@]}" -C "$dir" status --porcelain --untracked-files=no)"
    if [[ -n "$dirty" ]]; then
        echo "  ABBRUCH: Lokale Änderungen an versionierten Dateien – bitte prüfen, nichts verändert:" >&2
        sed 's/^/    /' <<<"$dirty" >&2
        return 1
    fi

    "${GIT[@]}" -C "$dir" fetch --quiet --prune origin "$TAVERN_BRANCH"

    local current old new
    current="$("${GIT[@]}" -C "$dir" rev-parse --abbrev-ref HEAD)"
    if [[ "$current" != "$TAVERN_BRANCH" ]]; then
        echo "  ABBRUCH: Ausgecheckt ist '$current', erwartet '$TAVERN_BRANCH'. Nichts verändert." >&2
        return 1
    fi
    old="$("${GIT[@]}" -C "$dir" rev-parse HEAD)"
    new="$("${GIT[@]}" -C "$dir" rev-parse "origin/$TAVERN_BRANCH")"

    if (( CHECK_ONLY )); then
        if [[ "$old" == "$new" ]]; then
            echo "  Bereits aktuell: $("${GIT[@]}" -C "$dir" log -1 --format='%h %s')"
        elif "${GIT[@]}" -C "$dir" merge-base --is-ancestor "$old" "$new"; then
            echo "  Update verfügbar: ${old:0:7} → ${new:0:7}"
            summary "$dir" "$role" "$old" "$new"
        else
            echo "  Kein Fast-Forward möglich (Historie auf GitHub umgeschrieben?)."
        fi
        return 0
    fi

    if [[ "$old" == "$new" ]]; then
        apply_layout "$dir" "$role"
        echo "  Bereits aktuell: $("${GIT[@]}" -C "$dir" log -1 --format='%h %s')"
        return 0
    fi

    if ! "${GIT[@]}" -C "$dir" merge-base --is-ancestor "$old" "$new"; then
        echo "  ABBRUCH: Kein Fast-Forward möglich (Historie auf GitHub umgeschrieben?). Nichts verändert." >&2
        return 1
    fi

    "${GIT[@]}" -C "$dir" merge --ff-only --quiet "origin/$TAVERN_BRANCH"
    apply_layout "$dir" "$role"
    echo "  Aktualisiert: ${old:0:7} → ${new:0:7}"
    summary "$dir" "$role" "$old" "$new"
    local touched=0 project
    while IFS= read -r project; do
        "${GIT[@]}" -C "$dir" diff --quiet "$old" "$new" -- "$project" || touched=1
    done < <(projects_for "$role")
    if (( touched )); then
        echo "  Nächste Schritte: bash tavern-build.sh $role (installiert und baut), dann App neu starten."
    else
        echo "  Kein Build und kein Neustart nötig."
    fi
}

status=0
for target in "${TAVERN_TARGETS[@]}"; do
    deploy_target "$target" || status=1
done
echo
(( status == 0 )) && echo "Fertig." || echo "Mindestens ein Ziel wurde NICHT aktualisiert (siehe oben)." >&2
exit "$status"
