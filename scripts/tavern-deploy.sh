#!/usr/bin/env bash
# =====================================================================
# tavern-deploy.sh – klont bzw. aktualisiert das Repository auf dem Server.
#
# Macht NUR Git: klonen (falls der Ordner fehlt) oder auf den Stand von
# origin/<branch> bringen (nur Fast-Forward). Kein npm install, kein Build,
# kein Neustart. Am Ende steht, was sich geändert hat und was zu tun ist.
#
# Aufruf:
#   bash tavern-deploy.sh                    # Ziele aus ~/.tavern-deploy.conf
#   bash tavern-deploy.sh <ziel> [<ziel> …]  # Ziele direkt angeben
#   bash tavern-deploy.sh --check            # nur anzeigen, nichts ändern
#
# Konfiguration (~/.tavern-deploy.conf, liegt nur auf dem Server):
#   TAVERN_REMOTE="github-tavern:robinkirch/DnD-App.git"
#   TAVERN_BRANCH="main"
#   TAVERN_TARGETS=("/pfad/zur/ersten/subdomain/tavern" "/pfad/zur/zweiten/subdomain/tavern")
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
        -h|--help) sed -n '2,24p' "$TAVERN_DEPLOY_COPY" | sed 's/^# \{0,1\}//'; exit 0 ;;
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

summary() {
    # $1 = Zielordner, $2 = alter Commit, $3 = neuer Commit
    local dir="$1" old="$2" new="$3"
    local changed
    changed="$("${GIT[@]}" -C "$dir" diff --name-only "$old" "$new")"

    echo "  Commits:"
    "${GIT[@]}" -C "$dir" log --oneline --no-decorate "$old..$new" | sed 's/^/    /'

    local project
    for project in "DnD App Shared" "DnD App Backend" "DnD App Frontend"; do
        if grep -q "^$project/" <<<"$changed"; then
            local version
            version="$(grep -o '"version": *"[^"]*"' "$dir/$project/package.json" | head -1 | sed 's/.*"\([^"]*\)"$/\1/')"
            echo "  Geändert: $project (jetzt $version)"
        fi
    done

    local migrations
    migrations="$(grep '^DnD App Backend/migrations/.*\.sql$' <<<"$changed" || true)"
    if [[ -n "$migrations" ]]; then
        echo "  !!! NEUE/GEÄNDERTE MIGRATIONEN – vor dem Neustart des Backends die Datenbanken sichern:"
        sed 's/^/      /' <<<"$migrations"
    fi

    local locks
    locks="$(grep 'package-lock\.json$' <<<"$changed" || true)"
    if [[ -n "$locks" ]]; then
        echo "  Abhängigkeiten geändert (npm ci nötig):"
        sed 's/^/      /' <<<"$locks"
    fi
}

deploy_target() {
    local dir="$1"
    echo
    echo "=== $dir"

    if [[ ! -e "$dir" ]]; then
        if (( CHECK_ONLY )); then
            echo "  Ordner fehlt – würde $TAVERN_REMOTE ($TAVERN_BRANCH) klonen."
            return 0
        fi
        mkdir -p "$(dirname "$dir")"
        "${GIT[@]}" clone --branch "$TAVERN_BRANCH" "$TAVERN_REMOTE" "$dir"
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

    if [[ "$old" == "$new" ]]; then
        echo "  Bereits aktuell: $("${GIT[@]}" -C "$dir" log -1 --format='%h %s')"
        return 0
    fi

    if ! "${GIT[@]}" -C "$dir" merge-base --is-ancestor "$old" "$new"; then
        echo "  ABBRUCH: Kein Fast-Forward möglich (Historie auf GitHub umgeschrieben?). Nichts verändert." >&2
        return 1
    fi

    if (( CHECK_ONLY )); then
        echo "  Update verfügbar: ${old:0:7} → ${new:0:7}"
        summary "$dir" "$old" "$new"
        return 0
    fi

    "${GIT[@]}" -C "$dir" merge --ff-only --quiet "origin/$TAVERN_BRANCH"
    echo "  Aktualisiert: ${old:0:7} → ${new:0:7}"
    summary "$dir" "$old" "$new"
    echo "  Nächste Schritte: bei geänderten Abhängigkeiten npm ci --include=dev, dann npm run build, dann App neu starten."
}

status=0
for target in "${TAVERN_TARGETS[@]}"; do
    deploy_target "$target" || status=1
done
echo
(( status == 0 )) && echo "Fertig." || echo "Mindestens ein Ziel wurde NICHT aktualisiert (siehe oben)." >&2
exit "$status"
