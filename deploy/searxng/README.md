# SearXNG für SYNC Research (VPS, am bestehenden Traefik)

Private Metasuche für `op: research` im ai-gateway. Startet **keinen** eigenen
Traefik, sondern hängt sich an den laufenden Host-Traefik (externes Netz),
wie `deploy/ollama-traefik`. Der laufende Stack wird nicht verändert.

- Host: `search.realsyncdynamicsai.de` (A → VPS, DNS-only; HTTP-01 über Port 80
  des vorhandenen Traefik)
- Zugriff nur mit BasicAuth, Limiter (20/min je IP) **vor** der BasicAuth
- Suchmaschinen: nur qwant, startpage, mojeek (E-V1 Option A, `settings.yml`)

## Kurzweg ohne git (srv1622293)

`install.sh` legt alle Dateien per Heredoc unter `/opt/sync-searxng` an,
erzeugt `.env` samt Passwort und prüft die Konfiguration, **ohne zu starten**.
Danach: `cd /opt/sync-searxng && docker compose up -d`.

## Schritte auf dem VPS

Alles in einem SSH-Terminal als root. Der Checkout von RealSyncDynamics.AI
bleibt unangetastet; die Dateien kommen nach `/opt/sync-searxng`.

```bash
# 0) Ist-Stand: läuft schon ein Traefik (Ports 80/443)? Welche Projekte?
docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Ports}}'
docker compose ls
# Erwartet: genau ein Traefik. Läuft er im Host-Netz (wie auf srv1622293), zeigt
# docker ps keine Ports; dann prüfen: ss -ltnp | grep -E ":(80|443) ". Kein Traefik → STOPP.

# Repo auf dem VPS finden (Pfad merken)
REPO=$(dirname "$(find / -maxdepth 4 -type d -name .git -ipath '*realsyncdynamics*' 2>/dev/null | head -1)"); echo "$REPO"

# 1) Nur deploy/searxng aus GitHub holen, Arbeitskopie bleibt wie sie ist
BRANCH=main   # vor dem Merge: claude/searxng-vps-1797164886
git -C "$REPO" fetch origin "$BRANCH"
mkdir -p /opt/sync-searxng
git -C "$REPO" archive FETCH_HEAD deploy/searxng | tar -x -C /opt/sync-searxng --strip-components=2
cd /opt/sync-searxng && ls -la

# 2) Resolver und Entrypoint von einem FUNKTIONIERENDEN Router abschreiben
#    (Traefik läuft auf srv1622293 separat unter /docker/traefik im Host-Netz;
#     gemeinsames Netz: ollama-traefik_internal)
grep -nE 'certificatesresolvers|entrypoints|network_mode' /docker/traefik/docker-compose.y*ml /docker/traefik/*.y*ml 2>/dev/null
for c in $(docker ps -q); do docker inspect "$c" --format '{{.Name}}{{range $k,$v := .Config.Labels}}{{"\n  "}}{{$k}}={{$v}}{{end}}' | grep -E '^/|certresolver|entrypoints|traefik.docker.network'; done
# Erwartet: Werte wie certresolver=<NAME> und entrypoints=<NAME> bei realsync.
# Genau diese beiden Namen in Schritt 3 verwenden.

# 3) .env anlegen (Werte aus Schritt 2 eintragen)
cp .env.example .env && chmod 600 .env
NET=ollama-traefik_internal
RESOLVER=<resolver-name-aus-schritt-2>      # z. B. letsencrypt
ENTRY=<entrypoint-aus-schritt-2>           # der HTTPS-Entrypoint von realsync
PASS=$(openssl rand -base64 32 | tr -d '/+=')
HASH=$(docker run --rm httpd:2.4-alpine htpasswd -nbB sync-gateway "$PASS" | sed 's/\$/\$\$/g')
sed -i "s|^SEARXNG_SECRET=.*|SEARXNG_SECRET=$(openssl rand -hex 32)|" .env
sed -i "s|^SEARXNG_BASIC_AUTH=.*|SEARXNG_BASIC_AUTH=$HASH|" .env
sed -i "s|^TRAEFIK_NETWORK=.*|TRAEFIK_NETWORK=$NET|" .env
sed -i "s|^TRAEFIK_CERT_RESOLVER=.*|TRAEFIK_CERT_RESOLVER=$RESOLVER|" .env
sed -i "s|^TRAEFIK_ENTRYPOINT=.*|TRAEFIK_ENTRYPOINT=$ENTRY|" .env
echo "Für Supabase-Secret AI_RESEARCH_SEARCH_AUTH sicher notieren: sync-gateway:$PASS"

# 4) Prüfen und starten (nur dieser Container)
docker compose config -q && docker compose up -d
docker compose ps
# Hash im Label prüfen: erwartet EINFACHE $ (sync-gateway:$2y$05$...).
# Hinweis: `docker compose config` zeigt $ zur Anzeige verdoppelt, das ist normal;
# maßgeblich ist docker inspect. In .env müssen die $ verdoppelt stehen (Schritt 3),
# sonst ersetzt Compose Teile des Hashes ($abc… gilt als Variable).
docker inspect sync-searxng --format '{{ index .Config.Labels "traefik.http.middlewares.sync-searxng-auth.basicauth.users" }}'
docker logs "$TRAEFIK" 2>&1 | grep -iE 'sync-searxng|acme|search\.' | tail -20
```

## Prüfen (vom eigenen Rechner)

```bash
# ohne Zugangsdaten: 401 erwartet
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://search.realsyncdynamicsai.de/search
# mit Zugangsdaten: 200 und JSON erwartet
curl -s -u "sync-gateway:<PASS>" -X POST -d 'q=test&format=json' https://search.realsyncdynamicsai.de/search | head -c 300
```

## Zurücknehmen

```bash
cd /opt/sync-searxng && docker compose down
```
Der Host-Traefik bleibt dabei unverändert.

## Danach (nicht Teil dieses Schritts)

Supabase-Secrets `AI_RESEARCH_SEARCH_URL=https://search.realsyncdynamicsai.de`,
`AI_RESEARCH_SEARCH_AUTH=sync-gateway:<PASS>`; `AI_RESEARCH_ENABLED` bleibt aus
bis zur Deploy-Freigabe von PR #2672.
