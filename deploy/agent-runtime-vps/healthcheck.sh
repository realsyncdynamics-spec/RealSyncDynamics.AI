#!/usr/bin/env bash
# Host-lokaler Prüfpfad für apps/agent-runtime (gleiche Kriterien wie der
# Deploy-Workflow, ergänzt um Netz-Exposition). Liest keine Secrets aus und
# gibt keine aus. Ausführung als Deploy-User auf dem VPS:
#
#   bash /var/www/realsyncdynamicsai-frontend/deploy/agent-runtime-vps/healthcheck.sh
#
# Exit 0 = alle Prüfungen bestanden, sonst Nummer der ersten fehlgeschlagenen Prüfung.

set -Euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${ENV_FILE:-$SCRIPT_DIR/.env}"
CONTAINER="realsync-agent-runtime"
PORT="${AGENT_RUNTIME_HOST_PORT:-8787}"
RUNTIME_DOMAIN="${RUNTIME_DOMAIN:-}"

ok() { echo "OK    $*"; }
fail() { echo "FEHLER $2" >&2; exit "$1"; }

# 1) Container läuft und ist healthy
STATUS="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}no-health{{end}}' "$CONTAINER" 2>/dev/null || echo missing)"
[[ "$STATUS" == "healthy" ]] || fail 1 "Container $CONTAINER ist nicht healthy (Status: $STATUS)"
ok "Container $CONTAINER healthy"

# 2) /health antwortet lokal
curl -fsS --max-time 5 "http://127.0.0.1:${PORT}/health" >/dev/null \
  || fail 2 "GET /health auf 127.0.0.1:${PORT} fehlgeschlagen"
ok "GET /health 200"

# 3) Auth ist aktiv (ohne Token 401)
CODE="$(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PORT}/agents" || echo 000)"
[[ "$CODE" == "401" ]] || fail 3 "GET /agents ohne Token lieferte $CODE statt 401"
ok "GET /agents ohne Token 401"

# 4) Authentifizierter Aufruf (Token bleibt im Container)
if [[ -f "$ENV_FILE" ]]; then
  docker compose --env-file "$ENV_FILE" -f "$SCRIPT_DIR/docker-compose.yml" exec -T agent-runtime sh -c \
    'wget -qO- --header="Authorization: Bearer $AGENT_RUNTIME_API_TOKEN" http://127.0.0.1:8787/agents >/dev/null' \
    || fail 4 "authentifizierter GET /agents fehlgeschlagen"
  ok "GET /agents mit Token"
else
  echo "SKIP  authentifizierter Aufruf: $ENV_FILE fehlt"
fi

# 5) Runtime-Port nur auf Loopback gebunden
PUBLIC_BINDS="$(ss -ltnH "sport = :${PORT}" | awk '{print $4}' | grep -vE '^(127\.0\.0\.1|\[::1\]):' || true)"
[[ -z "$PUBLIC_BINDS" ]] || fail 5 "Port ${PORT} ist nicht nur auf Loopback gebunden: ${PUBLIC_BINDS//$'\n'/ }"
ok "Port ${PORT} nur auf 127.0.0.1"

# 6) Firewall aktiv (nur prüfbar mit sudo; sonst Hinweis)
if sudo -n true 2>/dev/null; then
  sudo -n ufw status | grep -q '^Status: active' || fail 6 "ufw ist nicht aktiv"
  ok "ufw aktiv"
else
  echo "SKIP  ufw-Status (kein sudo); als root prüfen: ufw status verbose"
fi

# 7) Optional: öffentlicher Pfad über den Reverse Proxy
if [[ -n "$RUNTIME_DOMAIN" ]]; then
  curl -fsS --max-time 10 "https://${RUNTIME_DOMAIN}/health" >/dev/null \
    || fail 7 "https://${RUNTIME_DOMAIN}/health nicht erreichbar"
  ok "https://${RUNTIME_DOMAIN}/health 200"
fi

docker image ls realsync-agent-runtime --format '{{.Repository}}:{{.Tag}} {{.ID}} {{.CreatedSince}}'
echo "Prüfpfad bestanden"
