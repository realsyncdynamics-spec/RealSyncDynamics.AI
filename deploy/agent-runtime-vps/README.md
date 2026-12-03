# Agent Runtime — VPS-Deploy-Pfad

Kleinster produktiver Pfad für `apps/agent-runtime` auf einem eigenen Linux-Host
mit Docker. Cloudflare (Frontend) und Supabase (Datenbank, Edge Functions) bleiben
unverändert; der VPS betreibt nur diesen einen Container.

> **Stand 2026-12-03:** Es gibt **keinen** aktiven Ziel-Host. Der frühere VPS ist
> ausgelaufen. Befund: `docs/runbooks/agent-runtime-vps-deploy-befund.md`.
> Einrichtung eines neuen Hosts: `docs/runbooks/agent-runtime-vps-bootstrap.md`.

## Wie deployt wird

Der Deploy läuft **automatisch per SSH** über
`.github/workflows/deploy-agent-runtime-vps.yml`:

| Punkt | Verhalten |
|---|---|
| Auslöser | `workflow_dispatch` sowie Push auf `main` mit Änderungen unter `apps/agent-runtime/**`, `deploy/agent-runtime-vps/**` oder an der Workflow-Datei |
| Kein Auslöser | Pull Requests, Pushes auf andere Branches (z. B. `claude/**`) |
| Gate | GitHub-Environment `production`: jeder Lauf wartet auf manuelle Freigabe |
| Fail-closed | Abbruch, wenn ein Pflicht-Secret fehlt oder der SSH-Port nicht erreichbar ist |
| Ziel auf dem Host | `/var/www/realsyncdynamicsai-frontend/{apps/agent-runtime,deploy/agent-runtime-vps}` per `rsync` |
| `.env` | wird vom Workflow aus Secrets erzeugt (Modus `600`), nie committet |
| Start | `docker compose --env-file .env up -d --build` (Image-Build auf dem Host) |
| Prüfung | Container `healthy`, `GET /health`, `GET /agents` ohne Token = `401`, mit Token = ok |
| Rollback | automatisch auf `realsync-agent-runtime:previous`, wenn eine Prüfung scheitert |

**Achtung:** Jeder Merge nach `main`, der Dateien in diesem Verzeichnis oder unter
`apps/agent-runtime/**` ändert, startet einen Lauf, der am Gate `production` wartet.
Solange kein Host und keine Secrets bereitstehen: **Freigabe ablehnen.**

## Dateien

| Datei | Zweck |
|---|---|
| `docker-compose.yml` | Ein Dienst `agent-runtime`, Bind `127.0.0.1:8787`, Healthcheck `GET /health` |
| `.env.example` | Variablennamen (ohne Werte) für den manuellen Pfad |
| `bootstrap-host.sh` | Einmaliges Host-Setup (Ubuntu LTS, Docker, Deploy-User, SSH nur Key, ufw 22+443, optional Caddy) |
| `healthcheck.sh` | Prüfpfad auf dem Host (Health, Auth, Loopback-Bind, ufw, optional öffentliche Domain) |
| `rollback.sh` | Manueller Rollback auf `:previous` oder ein anderes vorhandenes Image-Tag |

## Grenzen

Dieser Pfad liefert **nur**:

- Docker-Build von `apps/agent-runtime/Dockerfile`
- Bind auf `127.0.0.1:8787` (Port nie öffentlich; Docker-Ports umgehen `ufw`)
- Healthcheck `GET /health`
- genau die vier Runtime-Werte `AGENT_RUNTIME_API_TOKEN`, `XAI_API_KEY`,
  `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`

Er richtet **keine** Telefonie (Telnyx/Twilio/SIP), keinen Worker, keine DNS-Einträge,
keine Migration und keine Zeilen in `voice_bot_configs` / `voice_number_bindings` ein.
Ein öffentlicher HTTPS-Endpunkt entsteht nur, wenn `bootstrap-host.sh` mit
`--runtime-domain` läuft (Caddy auf 443 → `127.0.0.1:8787`) und der DNS-Eintrag
separat gesetzt wurde.

## Manueller Pfad (Notfall, ohne Workflow)

Nur auf einem Host, der nach dem Bootstrap-Runbook eingerichtet und geprüft wurde.
Als Deploy-User im Verzeichnis `/var/www/realsyncdynamicsai-frontend`:

```bash
cd deploy/agent-runtime-vps
cp .env.example .env
chmod 600 .env
$EDITOR .env                       # vier Pflichtwerte eintragen
docker compose --env-file .env config >/dev/null   # fehlender Wert → Fehler
docker image tag realsync-agent-runtime:latest realsync-agent-runtime:previous 2>/dev/null || true
docker compose --env-file .env up -d --build
bash healthcheck.sh
```

Bei Fehler: `bash rollback.sh`. Vorhandene Tags: `bash rollback.sh --list`.
Ein fremder Container namens `realsync-agent-runtime` (anderes Compose-Projekt) wird
vom Workflow nicht übernommen; vorher prüfen:

```bash
docker ps -a --filter "name=^/realsync-agent-runtime$" --format '{{.Names}} {{.Status}} {{.Ports}}'
ss -ltnp | grep ':8787' || true
```

## Voice-Daten-Gate

Ein echter Voice-Start braucht zusätzlich in Produktion:

1. eine aktive Zeile in `voice_bot_configs` für einen echten Voice-Bot;
2. eine aktive Zeile in `voice_number_bindings` für die echte E.164-Nummer/den Provider.

Keinen deaktivierten Chat-/Testbot wiederverwenden, keine Rufnummer oder
Provider-Referenz erfinden. Bis beide Zeilen existieren, bleibt `POST /voice-sessions`
fail-closed.
