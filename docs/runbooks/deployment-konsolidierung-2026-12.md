# Deployment-Konsolidierung — Bestandsaufnahme (SYNC-INFRA-CICD-001, AP-01)

Stand: 2026-12-03 · Basis-Commit `0678d42` · Status: **TEILWEISE** (siehe „Nicht geprüft“)

Gemessen, nicht vermutet: Jede Aussage unten nennt ihren Prüfpfad. Keine
Infrastruktur wurde geändert, kein Workflow ausgelöst.

## 1. Ergebnis vorweg

| Ziel | Tatsächlicher Produktionsweg | Herkunftsnachweis |
|------|------------------------------|-------------------|
| Frontend `realsyncdynamicsai.de` | **Cloudflare-Git-Integration**, Pages-Projekt `realsyncdynamics-ai` | Check-Run `Cloudflare Pages: realsyncdynamics-ai` = success auf `0678d42` und `9ac1322`; Live-Seite und `realsyncdynamics-ai.pages.dev` liefern dasselbe Bundle `/assets/index-BpiJpS0X.js` |
| Supabase (DB + Edge Functions) | `deploy.yml`, Environment `production` | GitHub-Deployments `env=production` (`9ac1322`, 03.12.); Lauf vom 29.11. (`6fbe4d8`) mit „The deployment was rejected or didn't satisfy other protection rules“ abgelehnt → Gate R1 greift |
| Agent-Runtime (VPS) | **keiner aktiv** | `deploy-agent-runtime-vps.yml` scheitert seit 06.10. an „Fail closed when required secrets are missing“ |
| VPS-Frontend / Docker | **keiner aktiv** | letzte Läufe 03.08.2026, alle failure |
| Vercel | **deployt nichts** | siehe `DEPLOYMENT.md` → „Vercel ist nicht in Benutzung“ |

**Kein zweiter aktiver Frontend-Produktionsweg:** Der `deploy`-Job in
`deploy-cloudflare-pages.yml` wird auf `main` übersprungen (Lauf `47093069367`:
`Build SPA` success, `Deploy to Cloudflare Pages` skipped, `Smoke test live routes`
skipped), weil `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID` fehlen. Folge:
Der Workflow ist reine Build-Prüfung, und **der Live-Smoke-Test läuft nach
Produktionsdeploys nicht**.

## 2. Workflow-Inventar (deploy-relevant)

Klassen: **aktiv** = wirkt nachweislich auf Produktion · **Prüfung** = baut/prüft
nur · **blockiert** = Lauf scheitert an fehlender Voraussetzung · **veraltet** =
Ziel existiert nicht mehr bzw. seit Monaten kein erfolgreicher Lauf.

| Workflow | Trigger | Environment | Ziel | Letzter Lauf | Klasse |
|----------|---------|-------------|------|--------------|--------|
| `deploy.yml` | push `main` (supabase/**), dispatch | `production` | Supabase DB + Functions | 03.12. dispatch success | **aktiv** |
| `deploy-cloudflare-pages.yml` | push/PR `main`, dispatch | `production` (Deploy-Jobs; ab #2528 auch Canary) | Pages `realsyncdynamics-ai` | 03.12. success, deploy skipped | **Prüfung** |
| `deploy-backend-cloudflare.yml` | push `main`, dispatch | `production` | Workers | 29.11. failure (abgelehnt), zuvor 28.09. success | aktiv (gated) |
| `deploy-govard-gateway.yml` | push `main`, dispatch | `production` | Worker Govard | 29.11. failure (abgelehnt) | aktiv (gated) |
| `deploy-siteos-preview.yml` | push `main`, dispatch | `production` | Pages SiteOS-Preview | 29.11. failure (abgelehnt) | aktiv (gated) |
| `deploy-agent-runtime-vps.yml` | push `main`, dispatch | `production` | VPS | 29.11. failure | **blockiert** (Secrets fehlen) |
| `deploy-playwright-scanner.yml` | push `main`, dispatch | `production` | VPS (SSH/rsync) | 09.11. failure | **blockiert**, aber nicht gesperrt — offener VPS-Weg (DEPUTY) |
| `deploy-frontend-production.yml` | dispatch | `production` | VPS/Cloudflare | 03.08. failure | **veraltet** |
| `deploy-frontend-vps.yml` | dispatch | `production` | VPS | 03.08. failure | **veraltet** |
| `deploy-frontend-vps-production.yml` | dispatch | `production` | VPS | nie gelaufen | **veraltet** |
| `docker-deploy.yml` | dispatch | `production` | VPS Docker/Traefik | 03.08. failure | **veraltet** |
| `cloudflare-domain-cutover.yml` | dispatch | `production` | DNS/Domain | 25.06. failure | veraltet |
| `provision-govard-gateway.yml` | dispatch | `production` | Worker | — | einmalig |
| `migration-reconciliation.yml` | dispatch | `production` | Supabase | — | einmalig |
| `vps-backup.yml` | schedule | — | VPS | täglich success | **pausiert** (Job „VPS backup paused“, eigentliches Backup skipped) |
| `migration-drift.yml` | schedule, PR | — | Supabase (lesend) | täglich failure | **blockiert** (s. Befund B2) |
| `auto-merge.yml` | PR | — | — | — | Steuerung |

Secrets-Namen (nur Namen, keine Werte): Cloudflare `CLOUDFLARE_API_TOKEN`,
`CLOUDFLARE_ACCOUNT_ID` · Supabase `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`,
`SUPABASE_PROJECT_ID` · VPS `VPS_SSH_HOST`, `VPS_SSH_USER`, `VPS_SSH_KEY`,
`VPS_SSH_KNOWN_HOST`, `VPS_SSH_PORT`, `VPS_FRONTEND_PATH` bzw. `VPS_HOST`,
`VPS_USER`, `DEPLOY_PATH` (`docker-deploy.yml`) · Auto-Merge
`AUTOMERGE_APP_PRIVATE_KEY`.

## 3. Befunde

**B1 — Pages-Projekt `realsync-landing` ist nicht live und veraltet.**
`realsync-landing.pages.dev` liefert ein anderes Produkt („Real-Time Deepfake
Detection for Meetings“, Bundle `index-VaBhvynG.js`). Die Domain zeigt auf
`realsyncdynamics-ai`. Die Absicht, die Hauptdomain über `realsync-landing`
auszuliefern, ist nicht umgesetzt. Empfehlung: Projekt als veraltet markieren,
nicht löschen, bis entschieden.

**B2 — Drift-Prüfung prüft nicht.** `migration-drift.yml` scheitert täglich mit
„IPv6 is not supported on your current network“ beim `supabase migration list
--linked`. Das Ergebnis „failure“ ist ein Verbindungsfehler, kein Drift-Befund.
Gegenprobe ohne Workflow: Die jüngste Remote-Migration (Supabase MCP
`list_migrations`) ist `20261123210000_rsd013_stagger_cron_jobs`, identisch mit der
jüngsten Datei in `supabase/migrations/`. Vollständiger Mengenabgleich: offen.
Behebung (05.12., Draft-PR): `scripts/check-migration-drift.mjs` liest die
Remote-History jetzt über die Management API (`POST …/database/query`, HTTPS,
kein IPv6 nötig) — derselbe Weg, auf dem `function-acl-drift.yml` täglich grün
läuft. Die CLI bleibt Rückfall; liefern beide nichts, bleibt der Lauf rot.
Wirksam belegt erst durch den ersten grünen `schedule`-Lauf nach dem Merge.

**B3 — Kein Smoke-Test nach Produktionsdeploys des Frontends** (Folge von §1).

**B4 — Drei Frontend-VPS-Workflows und `docker-deploy.yml` tragen
Environment `production`**, obwohl der VPS-Frontendweg seit August tot ist. Sie
sind ein latenter zweiter Produktionsweg, sobald jemand VPS-Secrets setzt.

**B5 — Supabase-Security-Advisor (lesend, 03.12.)**: 16 `SECURITY DEFINER`-
Funktionen per `anon` aufrufbar (u. a. `is_tenant_admin`, `platform_stats`,
`update_onboarding_progress`), 51 per `authenticated`, 5 Funktionen ohne festen
`search_path`, Leaked-Password-Protection aus, `pg_net` im Schema `public`,
39 Tabellen mit RLS ohne Policy (= für Clients gesperrt; meist beabsichtigt).
Bewertung pro Funktion steht aus und gehört in ein eigenes Security-Paket.

**B6 — Kommentar in `auto-merge.yml`** behauptete automatische Prod-Migrationen
beim Merge. Seit R1 (18.11.2026) braucht `deploy.yml` die Freigabe in
`production`. In diesem PR korrigiert.

## 4. Entscheidung für Dominik (AP-02): ein verbindlicher Frontend-Weg

| | Option A — Git-Integration bleibt | Option B — Umstellung auf Actions |
|-|-----------------------------------|-----------------------------------|
| Heute | so läuft es | Runbook `cloudflare-actions-deploy-cutover.md` (Juli) nie ausgeführt |
| Freigabe vor Live | nur Merge-Regeln auf `main` | zusätzlich Environment `production` |
| Smoke-Test nach Deploy | keiner (B3) | `Smoke test live routes` läuft |
| Voraussetzung | keine | Cloudflare-API-Token (Pages: Edit) als Repo-Secret, danach Git-Integration abschalten — **in dieser Reihenfolge** |
| Aufräumen | `deploy`-/`smoke-test`-Job entfernen oder Smoke-Test separat nach Pages-Deploy | Git-Integration im Dashboard trennen |

**Entschieden 2026-12-04: Option B** (Dominik). Option A gilt nur noch als
Übergang bis zur Umschaltung. Vorbereitung im Workflow und Runbook:
#2528 (`cloudflare-actions-deploy-cutover.md`). Die Git-Integration wird für
Produktion erst nach grünem Canary und grüner Rollback-Probe abgeschaltet;
Previews bleiben.

VPS-Frontend-Workflows (B4): fail-closed gesperrt in #2527.

## 5. Rollback (Entwurf, **ungetestet**)

| Fall | Verfahren |
|------|-----------|
| Frontend (Option A) | Cloudflare-Dashboard → Pages `realsyncdynamics-ai` → Deployments → vorheriges Production-Deployment → „Rollback“. Danach Revert-PR auf `main`, sonst überschreibt der nächste Merge den Rollback. |
| Frontend (Option B) | Revert-PR auf `main` → Pages-Workflow nach Freigabe. Notfall: Dashboard-Rollback wie A. |
| Edge Function | Revert-PR, danach `deploy.yml` per Dispatch mit `deploy_functions=true` und genau den betroffenen Namen (max. 12). |
| Migration | **Nur vorwärts**: neue append-only-Migration, die den Effekt neutralisiert. Keine destruktiven Rückwärtsmigrationen. Datenverlust → `database-restore.md` (PITR/Backup, Plan im Dashboard bestätigen). |
| Agent-Runtime | entfällt, bis ein Ziel-VPS existiert (AP-05). |
| Sicherheitsvorfall | Kill-Switch/Zugänge zuerst, dann Rollback des Artefakts; Secrets rotieren. |

Test in nichtproduktiver Umgebung: ausstehend (AP-06).

## 6. Nicht geprüft (Blocker)

- GitHub-Environment-Regeln (`production`: Reviewer, Branch-Policy): API über
  diese Sitzung gesperrt (HTTP 403). Wirksamkeit nur indirekt belegt (Ablehnung
  29.11.).
- Cloudflare-Dashboard (Pages-Einstellungen, Preview-Branches, DNS): kein Zugriff.
- Vercel-Projekte: Team `realsynchost-c3f4cfdf` verlangt erneute Autorisierung.
- Hostinger-VPS: Betriebsstatus nicht erreichbar/prüfbar; Repo-Belege zeigen nur,
  dass Backup pausiert ist und keine Deploy-Secrets mehr gesetzt sind.
- Vollständiger Migrationsabgleich Remote ↔ Repo (nur jüngste Version verglichen).
