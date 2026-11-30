# Runbook: Deploy-Pfad-Umstellung — Cloudflare-Git-Integration → GitHub-Actions

Stand: 2026-11-30 · Ziel: Frontend-Deploy von `realsyncdynamicsai.de` läuft
**ausschließlich** über den GitHub-Actions-`wrangler`-Deploy hinter der
Freigabe in der Environment `production` (R1, „Merge ≠ Deploy“) statt über
Cloudflares native Git-Integration.

## Warum

Heute deployt Cloudflare Pages direkt aus dem Repo über die **Git-Integration**.
Belegt am 2026-11-29: Auf `main@6fbe4d8` meldet der Check-Run
`Cloudflare Pages: realsyncdynamics-ai` (App „Cloudflare Workers and Pages“)
Erfolg, während alle Actions-Deploys noch auf Freigabe warteten. Die
Git-Integration umgeht damit das Production-Gate.

Der Workflow `deploy-cloudflare-pages.yml` enthält einen `deploy`-Job
(`wrangler pages deploy`) in `environment: production`. Er läuft nur, wenn die
Repo-Variable `CLOUDFLARE_ACTIONS_DEPLOY` auf `true` steht. Die Zugangsdaten
prüft erst dieser Job (fail-closed). Der Build-Job liest keine
Cloudflare-Secrets, deshalb dürfen sie als **Environment-Secrets** nur in
`production` liegen.

## Reihenfolge ist kritisch

Wird die Git-Integration getrennt, bevor der Actions-Deploy nachweislich
grün ist, deployt **nichts** mehr. Darum genau diese Reihenfolge:

### Schritt 1 — Zugangsdaten als Environment-Secrets

Repo → **Settings → Environments → `production` → Environment secrets**:

| Secret | Wert | Rechte des API-Tokens |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | Cloudflare-API-Token | regulärer Satz der Worker-Deploys **plus Account → Cloudflare Pages: Edit** |
| `CLOUDFLARE_ACCOUNT_ID` | Account-ID (Cloudflare-Dashboard, rechte Seitenleiste) | — |

Voraussetzung im Repo: `test/ci/production-environment-gate.test.ts` stellt
sicher, dass kein Job außerhalb von `production` `CLOUDFLARE_API_TOKEN` liest.

### Schritt 2 — Actions-Pfad einschalten und nachweisen

Repo → **Settings → Secrets and variables → Actions → Variables**:

| Variable | Wert |
|---|---|
| `CLOUDFLARE_ACTIONS_DEPLOY` | `true` |

Danach Actions → „Deploy to Cloudflare Pages“ → **Run workflow** auf `main`
(oder Push mit Frontend-Änderung). Der Job `Deploy to Cloudflare Pages` wartet
auf „Review deployments“. Nach der Freigabe müssen `Deploy to Cloudflare Pages`
und `Smoke test live routes` grün laufen. Fehlen die Secrets, bricht
`Verify Cloudflare credentials` ab.

Hinweis: Bis Schritt 4 liefern beide Pfade aus (Actions und Git-Integration).

### Schritt 3 — Repo-Secret entfernen

Liegt `CLOUDFLARE_API_TOKEN` zusätzlich als **Repository secret** vor, dieses
löschen. Ein Environment-Secret gleichen Namens überdeckt es nur in Jobs mit
`environment: production`; PR-Workflows könnten das Repo-Secret sonst weiter
lesen.

### Schritt 4 — Cloudflare-Git-Integration trennen

Cloudflare-Dashboard → **Workers & Pages → `realsyncdynamics-ai` → Settings →
Builds & deployments** → Git-Integration trennen bzw. automatische Deploys für
den Produktions-Branch abschalten. Danach ist der Actions-Job der einzige
Deploy-Pfad.

## Verifikation

1. Beliebige Frontend-Änderung auf `main` mergen.
2. Actions → „Deploy to Cloudflare Pages“: `build` → `deploy` (nach Freigabe)
   → `smoke-test` alle grün.
3. Live prüfen: `curl -I https://realsyncdynamicsai.de/` → `HTTP/2 200`, und die
   Änderung ist sichtbar.
4. Auf dem Merge-Commit darf **kein** Check-Run der App „Cloudflare Workers and
   Pages“ mehr erscheinen, bevor die Freigabe erteilt ist.

## Rollback

- Cloudflare-Git-Integration wieder verbinden (Dashboard → Settings → Builds &
  deployments → Repo verbinden), **und**
- Repo-Variable `CLOUDFLARE_ACTIONS_DEPLOY` entfernen (oder auf `false`).

Der Actions-`deploy`-Job wird dann wieder übersprungen, und Cloudflare deployt
wie zuvor direkt aus dem Repo — ohne Production-Gate.

## Referenzen

- `.github/workflows/deploy-cloudflare-pages.yml` — Build, `deploy` (Environment `production`), `smoke-test`
- `test/ci/production-environment-gate.test.ts` — Gate-Regeln (R1)
- `docs/infra/hosting-consolidation-cloudflare-pages.md` — Warum Cloudflare Pages einziges Frontend-Hosting ist
- `wrangler.toml` — `pages_build_output_dir = "dist"`
