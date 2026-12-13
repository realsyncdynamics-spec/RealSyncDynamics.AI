#!/usr/bin/env bash
# Manueller Rollback von apps/agent-runtime auf ein vorheriges Image-Tag.
#
# Der Deploy-Workflow taggt vor jedem Deploy das laufende Image als
# realsync-agent-runtime:previous und rollt bei fehlgeschlagenem Health-Check
# selbst zurück. Dieses Skript ist der Weg für den Fall, dass ein Deploy grün war,
# sich aber später als fehlerhaft zeigt.
#
#   bash rollback.sh                 # auf :previous zurück
#   bash rollback.sh <tag>           # auf ein beliebiges vorhandenes Tag zurück
#   bash rollback.sh --list          # vorhandene Tags anzeigen
#
# Vor dem Umschalten wird das aktuelle :latest als :rollback-<UTC-Zeit> gesichert,
# damit der Rollback selbst rückgängig gemacht werden kann. Kein Rebuild, kein Pull.

set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${ENV_FILE:-$SCRIPT_DIR/.env}"
REPO="realsync-agent-runtime"
TARGET_TAG="${1:-previous}"

if [[ "$TARGET_TAG" == "--list" ]]; then
  docker image ls "$REPO" --format '{{.Tag}}\t{{.ID}}\t{{.CreatedSince}}'
  exit 0
fi

[[ "$TARGET_TAG" =~ ^[A-Za-z0-9_.-]{1,128}$ ]] || { echo "FEHLER: ungültiges Tag" >&2; exit 1; }
[[ "$TARGET_TAG" != "latest" ]] || { echo "FEHLER: Ziel darf nicht latest sein" >&2; exit 1; }
[[ -f "$ENV_FILE" ]] || { echo "FEHLER: $ENV_FILE fehlt" >&2; exit 1; }
docker image inspect "$REPO:$TARGET_TAG" >/dev/null 2>&1 \
  || { echo "FEHLER: Image $REPO:$TARGET_TAG existiert nicht (bash rollback.sh --list)" >&2; exit 1; }

# Die .env des Workflows setzt AGENT_RUNTIME_IMAGE_TAG=latest; der Rollback
# arbeitet deshalb über das Umtaggen von :latest.
if docker image inspect "$REPO:latest" >/dev/null 2>&1; then
  BACKUP_TAG="rollback-$(date -u +%Y%m%dT%H%M%SZ)"
  docker image tag "$REPO:latest" "$REPO:$BACKUP_TAG"
  echo "Aktuelles :latest gesichert als :$BACKUP_TAG"
fi

docker image tag "$REPO:$TARGET_TAG" "$REPO:latest"
cd "$SCRIPT_DIR"
docker compose --env-file "$ENV_FILE" up -d --no-build --force-recreate agent-runtime

for _ in {1..30}; do
  STATUS="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}no-health{{end}}' realsync-agent-runtime 2>/dev/null || echo missing)"
  [[ "$STATUS" == "healthy" ]] && break
  sleep 2
done

bash "$SCRIPT_DIR/healthcheck.sh"
echo "Rollback auf $REPO:$TARGET_TAG abgeschlossen"
