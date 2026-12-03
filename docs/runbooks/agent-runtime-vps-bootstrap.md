# Runbook: Neuen EU-VPS für `apps/agent-runtime` anschließen

**Stand 2026-12-03** (M1 Release Readiness, Punkt 6). Provider-neutral. Ergänzt
`deploy/agent-runtime-vps/README.md` und den Befund
`docs/runbooks/agent-runtime-vps-deploy-befund.md`.

Diese Datei liegt bewusst außerhalb von `deploy/agent-runtime-vps/**`; ihr Merge
allein löst den Deploy-Workflow nicht aus.

Status: **vorbereitet**, nicht bereitgestellt. Es existiert kein Host, kein Lauf
wurde freigegeben.

---

## 1. Anforderungsprofil Server

Abgeleitet aus `apps/agent-runtime/Dockerfile` (zweistufig, `node:20-alpine`,
`npm install` + `tsc` beim Build), `package.json` (Laufzeit-Abhängigkeiten nur
`express`, `ws`, `zod`) und dem Workflow (Image-Build auf dem Host, ein Container).

| Merkmal | Minimum | Empfehlung | Begründung |
|---|---|---|---|
| vCPU | 1 | 2 | Laufzeit leichtgewichtig (ein Node-Prozess); Build mit `tsc` profitiert von 2 Kernen |
| RAM | 2 GB (+ 2 GB Swap, legt `bootstrap-host.sh` an) | 4 GB | `npm install` + `tsc` im Build sind der Spitzenwert, nicht der Betrieb |
| Disk | 20 GB SSD | 40 GB SSD/NVMe | OS, Docker-Build-Cache, mehrere Image-Stände (`latest`, `previous`, `rollback-*`) |
| Architektur | x86_64 oder arm64 | x86_64 | `node:20-alpine` ist für beide verfügbar |
| OS | Ubuntu 22.04 LTS | Ubuntu 24.04 LTS | vom Bootstrap-Skript geprüft |
| Netz | öffentliche IPv4, ausgehend HTTPS | zusätzlich IPv6 | ausgehend zu Supabase EU und xAI; eingehend nur 22 und 443 |
| Standort | EU | Deutschland | DSGVO; Supabase-Projekt liegt in der EU |
| Vertrag | AV-Vertrag (Art. 28 DSGVO) mit dem Anbieter | plus Snapshots/Backups | Runtime verarbeitet über Supabase personenbezogene Voice-Daten |

Die Werte sind **grobe Ableitungen ohne Lastmessung** (kein Lasttest im Repo).
Anbieter, Tarif und Preis: **von ATLAS zu verifizieren**; dieses Runbook nennt
bewusst keine Preise.

## 2. Ablauf (einmalig)

Freigabepflichtige Schritte sind markiert.

1. **Server bestellen** *(Dominik, kostenpflichtig)*: Profil aus Abschnitt 1, Ubuntu LTS,
   Zugang zunächst per Root-SSH-Key des Anbieters.
2. **Zwei Schlüsselpaare lokal erzeugen** (privat bleiben sie beim Erzeuger):
   ```bash
   ssh-keygen -t ed25519 -f ./agent_runtime_deploy -C "github-actions-agent-runtime" -N ""
   ssh-keygen -t ed25519 -f ./agent_runtime_admin  -C "admin-notfall"
   ```
   `agent_runtime_deploy` (privat) wird später nur als GitHub-Secret `VPS_SSH_KEY` gesetzt.
3. **Bootstrap** (als root auf dem Host; Skript aus dem Repo kopieren):
   ```bash
   scp deploy/agent-runtime-vps/bootstrap-host.sh agent_runtime_deploy.pub agent_runtime_admin.pub root@<HOST>:/root/
   ssh root@<HOST> 'bash /root/bootstrap-host.sh \
       --deploy-user deploy \
       --deploy-pubkey-file /root/agent_runtime_deploy.pub \
       --admin-pubkey-file /root/agent_runtime_admin.pub'
   ```
   Optional `--runtime-domain <subdomain>` (Caddy auf 443, Zertifikat per TLS-ALPN-01,
   Port 80 bleibt zu) — nur, wenn ein öffentlicher Endpunkt gewollt ist und der
   DNS-Eintrag (Cloudflare, „DNS only“ oder Proxy mit Full-Strict) vorher gesetzt wurde.
   `--disable-root-login` erst, nachdem der Deploy-Login getestet ist.
4. **Zugang prüfen, bevor die Root-Sitzung endet:**
   ```bash
   ssh -i ./agent_runtime_deploy deploy@<HOST> 'docker compose version && ls -ld /var/www/realsyncdynamicsai-frontend'
   ssh -o PasswordAuthentication=yes -o PubkeyAuthentication=no deploy@<HOST>   # muss abgelehnt werden
   ```
5. **Host-Key festhalten:** `ssh-keyscan -t ed25519 <HOST>` → Wert für `VPS_SSH_KNOWN_HOST`.
   Fingerprint gegen die Ausgabe am Ende von `bootstrap-host.sh` (bzw. die Konsole des
   Anbieters) abgleichen, nicht blind übernehmen.
6. **GitHub-Secrets setzen** *(Dominik)*: Abschnitt 3.
7. **Einmaliger Lauf** *(Einzel-Freigabe Dominik)*: `workflow_dispatch` von
   `deploy-agent-runtime-vps.yml` auf `main`, am Gate `production` freigeben.
8. **Nachprüfung auf dem Host:**
   ```bash
   ssh -i ./agent_runtime_deploy deploy@<HOST> \
     'bash /var/www/realsyncdynamicsai-frontend/deploy/agent-runtime-vps/healthcheck.sh'
   ```
   Von außen zusätzlich: `nc -vz <HOST> 8787` muss scheitern.
9. **Status nachziehen:** `src/product/implementation-status.ts` erst nach belegtem
   grünem Lauf ändern (eigener PR, Claims-Freigabe).

## 3. GitHub-Secrets (nur Namen und Zweck)

Ort: Environment `production` (empfohlen, wird erst nach Freigabe lesbar) oder
Repository-Secrets. Die alten `VPS_SSH_*`-Werte zeigen vermutlich noch auf den
ausgelaufenen Host und sind **zu ersetzen**.

| Secret | Pflicht | Zweck |
|---|---|---|
| `VPS_SSH_HOST` | ja | IP oder Hostname des neuen VPS |
| `VPS_SSH_USER` | ja | Deploy-User aus dem Bootstrap (Standard `deploy`) |
| `VPS_SSH_KEY` | ja | privater Deploy-Schlüssel (ed25519), nur für diesen Host |
| `VPS_SSH_KNOWN_HOST` | ja | Zeile aus `ssh-keyscan`, nach Fingerprint-Abgleich |
| `VPS_SSH_PORT` | nein | nur bei abweichendem SSH-Port (Standard 22; Bootstrap öffnet nur 22) |
| `AGENT_RUNTIME_API_TOKEN` | ja | Bearer-Token für die Runtime-API; zufällig, z. B. `openssl rand -hex 32`; gleicher Wert nur bei berechtigten serverseitigen Aufrufern |
| `XAI_API_KEY` | ja | Voice-Modell-Provider (Grok) — siehe Warnung unten |
| `SUPABASE_URL` | ja | URL des EU-Supabase-Projekts |
| `SUPABASE_SERVICE_ROLE_KEY` | ja | serverseitiger Zugriff des Voice-Stores; nie in Frontend/Bundle |

> **P0-Risiko xAI im Voice-Pfad:** `XAI_API_KEY` ist im Compose-File Pflicht
> (`${XAI_API_KEY:?}`) und im Workflow fail-closed geprüft. Der Voice-Pfad sendet
> damit Gesprächsinhalte an xAI. Die Anbieterentscheidung für Voice ist **offen**
> (DSGVO: Datenübermittlung, AV-Vertrag, Drittlandtransfer). Bis zur Entscheidung
> keinen produktiven Voice-Verkehr über diesen Pfad schalten; ein Secret nur zu
> setzen, um den Workflow grün zu bekommen, ist keine Anbieterfreigabe.

## 4. Rollback

- **Automatisch** im Workflow: Vor jedem Deploy wird das laufende Image als
  `realsync-agent-runtime:previous` getaggt; scheitert Health- oder Auth-Prüfung,
  läuft wieder `:previous`.
- **Manuell** (Deploy war grün, Fehler zeigt sich später):
  ```bash
  cd /var/www/realsyncdynamicsai-frontend/deploy/agent-runtime-vps
  bash rollback.sh --list
  bash rollback.sh            # auf :previous
  bash rollback.sh <tag>      # z. B. rollback-20261203T101500Z
  ```
  Das Skript sichert das aktuelle `:latest` vorher als `:rollback-<UTC-Zeit>` und
  führt danach `healthcheck.sh` aus.
- Achtung: Der Workflow hält nur **einen** Vorgänger (`:previous`). Zwei Deploys
  hintereinander überschreiben ihn.

## 5. Sicherheitsnotizen

- Mitgliedschaft in der Gruppe `docker` ist root-äquivalent. Der Deploy-Schlüssel ist
  deshalb so zu behandeln wie ein Root-Schlüssel (nur als GitHub-Secret, nirgends sonst).
- Docker-veröffentlichte Ports umgehen `ufw`. Schutz des Runtime-Ports kommt aus dem
  Bind `127.0.0.1` (Compose + vom Workflow fest geschriebene `.env`), nicht aus der Firewall.
- `bootstrap-host.sh` setzt `ufw` bei jedem Lauf zurück (Zielzustand 22 + 443).
  Eigene Regeln danach erneut setzen.

## 6. Offene Punkte

- Workflow-Name lautet noch „Deploy Agent Runtime to Hostinger VPS“; Logik ist
  provider-neutral. Umbenennung wäre eine Workflow-Änderung (Einzel-Freigabe).
- Weitere Dokumente nennen noch die alte Host-IP (u. a. `deploy/VPS_DEPLOYMENT_GUIDE.md`,
  `deploy/DEPLOYMENT_RUNBOOK.md`, `docs/runtime/*`); nicht Teil dieses Pakets.
- Wer die Runtime öffentlich aufruft (Supabase Edge Function / Telefonie-Webhook) und
  unter welcher Subdomain, ist nicht entschieden; bis dahin bleibt die Runtime host-lokal.
