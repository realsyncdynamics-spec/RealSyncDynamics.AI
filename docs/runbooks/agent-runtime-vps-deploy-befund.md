# Agent-Runtime-VPS-Deploy: Warum `deploy-agent-runtime-vps.yml` rot ist

**Befund vom 2026-12-03**, `main` @ `3f0f50b`. Anlass: Der Workflow
`.github/workflows/deploy-agent-runtime-vps.yml` ist in allen bisherigen Läufen
fehlgeschlagen. Ergebnis: Die Ursache liegt **nicht im Repo** (Code, Build,
Workflow-Logik), sondern bei fehlender Infrastruktur und fehlenden Secrets sowie
einer bewussten Ablehnung am Environment-Gate.

Ergänzt `deploy/agent-runtime-vps/README.md` (manueller Pfad auf dem Host). Diese
Datei liegt bewusst außerhalb von `deploy/agent-runtime-vps/**`, damit ihr Merge den
Deploy-Workflow nicht auslöst.

---

## 1. Auslöser und Gates

| Punkt | Stand im Workflow |
|---|---|
| Auslöser | `workflow_dispatch`; Push auf `main` mit Änderungen unter `apps/agent-runtime/**`, `deploy/agent-runtime-vps/**` oder an der Workflow-Datei |
| Nicht ausgelöst durch | Pull Requests, Pushes auf andere Branches |
| Environment-Gate | `environment: production` (seit #2336, Phase 0 R1): Job wartet auf manuelle Freigabe |
| Fail-closed | Abbruch, wenn eines der Pflicht-Secrets fehlt; danach TCP-Preflight auf den SSH-Port |

Pflicht-Secrets (nur Namen): `VPS_SSH_HOST`, `VPS_SSH_USER`, `VPS_SSH_KEY`,
`VPS_SSH_KNOWN_HOST`, `AGENT_RUNTIME_API_TOKEN`, `XAI_API_KEY`, `SUPABASE_URL`,
`SUPABASE_SERVICE_ROLE_KEY`. Optional `VPS_SSH_PORT` (Standard 22).

## 2. Läufe und Ursache (Beleg: GitHub-Actions-REST-API)

| Lauf | Datum | Commit | Abbruch in | Meldung / Ursache |
|---|---|---|---|---|
| `37510876749` | 2026-10-06 | `64e68aa` | „Fail closed when required secrets are missing“ | `required secret AGENT_RUNTIME_API_TOKEN is not configured` |
| `40685856965` | 2026-10-28 | `a06206e` | gleicher Schritt | gleiche Meldung |
| `46308555438` | 2026-11-29 | `6fbe4d8` | Environment-Gate `production`, kein Schritt gestartet | Freigabe abgelehnt: „Gate-Test nach Merge von #2336, kein Deploy gewollt.“ |

Lesart:

- Die Prüfschleife bricht beim **ersten** fehlenden Secret ab. Im Oktober waren die
  vier `VPS_SSH_*`-Secrets also gesetzt, `AGENT_RUNTIME_API_TOKEN` nicht. Ob die
  Secrets danach `XAI_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` fehlen,
  ist aus den Logs nicht ablesbar.
- Der Lauf vom 29.11. war ein gewollter Gate-Test: Das Gate hat funktioniert.
- Kein Lauf ist bis zu SSH, Build oder Health-Check gekommen. Ein Fehler in
  `apps/agent-runtime` oder in der Workflow-Logik ist damit **nicht belegt**.
- Gegenprobe Code: `backend-services-ci.yml`, Job `apps/agent-runtime`
  (`npm run typecheck && npm test`), Lauf `40685856972` auf `a06206e`: `success`.
  Ein Docker-Build des Images ist damit nicht belegt (`TEILWEISE`).

## 3. Blocker außerhalb des Repos

1. **Kein Ziel-Host.** Der Hostinger-VPS (in älteren Runbooks `187.77.89.1`) ist
   seit 2026-10-04 ausgelaufen. Die gesetzten `VPS_SSH_*`-Secrets zeigen
   vermutlich noch auf diesen Host; ein Lauf würde spätestens im Preflight
   „VPS is not reachable“ abbrechen. (Abgeleitet, nicht aus Log belegt.)
2. **Fehlende Runtime-Secrets.** Mindestens `AGENT_RUNTIME_API_TOKEN` war bei den
   letzten auswertbaren Läufen nicht gesetzt.

## 4. Was vor einem echten Deploy bereitgestellt werden muss

1. Entscheidung, ob und wo die Runtime laufen soll (neuer Host mit Docker und
   Docker Compose, Port 8787 nur auf `127.0.0.1`).
2. `VPS_SSH_HOST`, `VPS_SSH_USER`, `VPS_SSH_KEY`, `VPS_SSH_KNOWN_HOST` (ggf.
   `VPS_SSH_PORT`) für diesen Host neu setzen; `VPS_SSH_KNOWN_HOST` aus dem echten
   Host-Key, Fingerprint getrennt abgleichen.
3. `AGENT_RUNTIME_API_TOKEN`, `XAI_API_KEY`, `SUPABASE_URL`,
   `SUPABASE_SERVICE_ROLE_KEY` als Secrets der Environment `production` (oder des
   Repos) setzen.
4. Erst dann eine einzelne, freigegebene Ausführung (Einzel-Freigabe), Ablauf und
   Rollback wie im Workflow-Schritt „Deploy and verify locally on VPS“.

Bis dahin ist ein roter Lauf das erwartete, gewollte Verhalten (fail-closed).
Bei jedem Merge, der `apps/agent-runtime/**` oder `deploy/agent-runtime-vps/**`
ändert, wartet ein neuer Lauf am Gate `production`: **ablehnen**, solange die
Punkte 1–3 offen sind.

## 5. Nebenbefunde (keine Ursache, nicht behoben)

- `actions/checkout@34e1148…` läuft auf Node 20 und wird von GitHub auf Node 24
  gezwungen (Annotation). Wirkt nicht auf das Ergebnis.
- `src/product/implementation-status.ts` nennt nur den Lauf vom 06.10.2026 als
  letzten Fehlschlag; die Aussage „kein funktionierender Deploy-Pfad“ bleibt richtig.
