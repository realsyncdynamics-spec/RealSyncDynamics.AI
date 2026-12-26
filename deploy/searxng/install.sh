#!/usr/bin/env bash
# SearXNG für SYNC Research auf srv1622293 – ohne git, nur kopieren.
# Teil A legt Dateien und .env an (startet NICHTS). Teil B startet.
# Werte vom VPS (13.12.2026): Netz ollama-traefik_internal, Entrypoint websecure,
# Resolver letsencrypt (HTTP-01 über web). Quelle: PR #2675 deploy/searxng.
set -euo pipefail
DIR=${DIR:-/opt/sync-searxng}
mkdir -p "$DIR" && cd "$DIR"

cat > docker-compose.yml <<'EOF_COMPOSE'
# ==============================================================
# SearXNG – private Metasuche für SYNC Research (AP-GS-05a)
# Hängt sich an den BESTEHENDEN Host-Traefik (externes Netz),
# startet KEINEN eigenen Traefik. Gleiches Muster wie deploy/ollama-traefik.
# Nur das ai-gateway (op 'research') ruft das auf, per POST + BasicAuth.
# Quelle der Einstellungen: realsync-infra config/searxng/settings.yml.
# ==============================================================
services:
  searxng:
    image: searxng/searxng:2026.12.12-24d2ed53d
    container_name: sync-searxng
    restart: unless-stopped
    environment:
      SEARXNG_BASE_URL: https://${SEARXNG_HOST}/
      SEARXNG_SECRET: ${SEARXNG_SECRET:?SEARXNG_SECRET fehlt}
    volumes:
      - ./settings.yml:/etc/searxng/settings.yml:ro
    networks:
      - traefik_proxy
    cap_drop:
      - ALL
    cap_add:
      - CHOWN
      - SETGID
      - SETUID
    deploy:
      resources:
        limits:
          memory: 512M
    labels:
      - "traefik.enable=true"
      - "traefik.docker.network=${TRAEFIK_NETWORK}"
      - "traefik.http.routers.sync-searxng.rule=Host(`${SEARXNG_HOST}`)"
      - "traefik.http.routers.sync-searxng.entrypoints=${TRAEFIK_ENTRYPOINT:-websecure}"
      - "traefik.http.routers.sync-searxng.tls=true"
      - "traefik.http.routers.sync-searxng.tls.certresolver=${TRAEFIK_CERT_RESOLVER}"
      - "traefik.http.routers.sync-searxng.service=sync-searxng"
      # Reihenfolge zählt: Limiter VOR BasicAuth, sonst bremst er keine Fehlversuche.
      - "traefik.http.routers.sync-searxng.middlewares=sync-searxng-ratelimit,sync-searxng-auth"
      - "traefik.http.middlewares.sync-searxng-ratelimit.ratelimit.average=20"
      - "traefik.http.middlewares.sync-searxng-ratelimit.ratelimit.period=1m"
      - "traefik.http.middlewares.sync-searxng-ratelimit.ratelimit.burst=10"
      - "traefik.http.middlewares.sync-searxng-auth.basicauth.users=${SEARXNG_BASIC_AUTH:?SEARXNG_BASIC_AUTH fehlt}"
      - "traefik.http.middlewares.sync-searxng-auth.basicauth.removeheader=true"
      - "traefik.http.services.sync-searxng.loadbalancer.server.port=8080"

networks:
  traefik_proxy:
    external: true
    name: ${TRAEFIK_NETWORK:?TRAEFIK_NETWORK fehlt}
EOF_COMPOSE

cat > settings.yml <<'EOF_SETTINGS'
# SearXNG-Einstellungen für SYNC Research (AP-GS-05a).
# Geheimnis kommt aus SEARXNG_SECRET (Umgebung), nicht aus dieser Datei.
# E-V1 Option A (Vorschlag VIO 13.12.2026): nur Suchmaschinen aus der EU bzw.
# mit Angemessenheitsbeschluss. Option B = diesen Block durch
# "use_default_settings: true" ersetzen.
use_default_settings:
  engines:
    keep_only:
      - qwant
      - startpage
      - mojeek

general:
  instance_name: "SYNC Research"
  enable_metrics: false

server:
  # wird durch SEARXNG_SECRET überschrieben
  secret_key: "ersetzt-durch-umgebung"
  limiter: false
  public_instance: false
  image_proxy: false
  method: "POST"

search:
  safe_search: 1
  default_lang: "de"
  autocomplete: ""
  formats:
    - html
    - json

ui:
  query_in_title: false

outgoing:
  request_timeout: 4.0
  max_request_timeout: 6.0
EOF_SETTINGS

if [ -e .env ]; then echo ".env existiert schon – nicht überschrieben."; exit 1; fi
umask 077
PASS=$(openssl rand -base64 32 | tr -d '/+=\n')
HASH=$(openssl passwd -apr1 "$PASS" | sed 's/\$/\$\$/g')
cat > .env <<EOF_ENV
SEARXNG_HOST=search.realsyncdynamicsai.de
SEARXNG_SECRET=$(openssl rand -hex 32)
SEARXNG_BASIC_AUTH=sync-gateway:$HASH
TRAEFIK_NETWORK=ollama-traefik_internal
TRAEFIK_CERT_RESOLVER=letsencrypt
TRAEFIK_ENTRYPOINT=websecure
EOF_ENV
chmod 600 .env
docker compose config -q && echo "Konfiguration ok. Nichts gestartet."
echo
echo "Für Supabase-Secret AI_RESEARCH_SEARCH_AUTH sicher notieren (wird nicht gespeichert):"
echo "  sync-gateway:$PASS"
