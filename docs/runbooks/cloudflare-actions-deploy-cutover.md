# Runbook: Frontend-Produktion über GitHub Actions (Option B)

Stand: 2026-12-04 · Auftrag SYNC-INFRA-CICD-001 (AP-02) · Entscheidung Dominik: **Option B**.
Ersetzt die Fassung vom 2026-07-21. Die alte Reihenfolge („Secrets setzen, dann
Git-Integration trennen“) hätte beim ersten `main`-Push doppelt in Produktion
deployt und durch das Trennen auch die PR-Previews abgeschaltet.

## Zielbild

| Rolle | Wer | Weg |
|---|---|---|
| Produktion `realsyncdynamicsai.de` | **nur** GitHub Actions | `deploy-cloudflare-pages.yml` → Job `deploy` (Environment `production`, Freigabe R1) → `smoke-test` |
| PR-/Branch-Previews | Cloudflare-Git-Integration | bleibt unverändert (`<branch>.realsyncdynamics-ai.pages.dev`) |
| Canary / Rollback-Probe | GitHub Actions | Job `deploy-canary` → Pages-Preview-Branch `actions-canary` |
| Hosting, Edge, DNS | Cloudflare | unverändert |

## Schalter im Workflow

| Ereignis | Repo-Variable `CLOUDFLARE_ACTIONS_DEPLOY` | Ergebnis |
|---|---|---|
| Pull Request | egal | nur Build, kein Upload |
| Push auf `main` | nicht `true` | nur Build — Git-Integration liefert aus (heutiger Zustand) |
| Push auf `main` | `true` | Build → Freigabe `production` → Deploy → Smoke-Test |
| Dispatch `target=canary` | egal | Upload auf `actions-canary`, Smoke-Test gegen die Canary-URL, **keine** Prod-Wirkung |
| Dispatch `target=production` | nicht `true` | **Abbruch** (wäre Doppel-Deploy) |
| Dispatch `target=production` | `true` | wie Push, nach Freigabe |
| Dispatch mit `ref=<sha>` | – | baut diesen Commit; `ref` muss in der Historie von `main` liegen, sonst Abbruch |

Der Smoke-Test prüft zuerst die **Herkunft**: Das Einstiegs-Bundle der Zielseite
muss das Bundle dieses Laufs sein (bis zu 2 Minuten Wartezeit für das CDN).
Danach folgen die bisherigen Inhaltsprüfungen (prerenderte Routen, SPA-Shell,
Kontroll-URL). Jeder Produktions-Deploy schreibt Commit, Lauf-ID, Pages-
Deployment-URL und Bundle in die Job-Zusammenfassung; Cloudflare erhält die SHA
über `--commit-hash`.

## Einrichtung (Dominik, in dieser Reihenfolge)

### Schritt 1 — API-Token mit minimalen Rechten

Cloudflare-Dashboard → *My Profile → API Tokens → Create Token → Custom token*:

| Einstellung | Wert |
|---|---|
| Permissions | **Account → Cloudflare Pages → Edit** (sonst nichts) |
| Account Resources | nur das Konto mit `realsyncdynamics-ai` |
| TTL | optional; bei Ablauf schlägt der Deploy fail-closed fehl |

### Schritt 2 — Repo-Secrets

Repo → *Settings → Secrets and variables → Actions → Secrets*:

| Secret | Inhalt |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Token aus Schritt 1 |
| `CLOUDFLARE_ACCOUNT_ID` | Account-ID (Dashboard, rechte Seitenleiste) |

Ab hier ändert sich an der Produktion **nichts**: Ohne die Variable aus Schritt 5
deployt Actions nicht nach Produktion.

### Schritt 3 — Canary-Nachweis

Actions → „Deploy to Cloudflare Pages“ → *Run workflow* auf `main`, `target=canary`.
Abnahme: `build`, `deploy-canary`, `smoke-test` grün; Zusammenfassung nennt Commit
und Canary-URL; der Smoke-Test meldet „Herkunft … liefert das Bundle dieses Laufs“.

### Schritt 4 — Rollback-Probe (nicht produktiv)

Erneut *Run workflow*, `target=canary`, `ref=<SHA eines älteren main-Commits>`.
Abnahme: grün, die Canary-URL liefert das Bundle des älteren Commits. Damit ist
das Rollback-Verfahren getestet, ohne die Produktion zu berühren.

### Schritt 5 — Umschalten (Produktionswirkung)

Nur wenn 3 und 4 grün sind, ohne laufende Merges dazwischen:

1. Cloudflare-Dashboard → *Workers & Pages → `realsyncdynamics-ai` → Settings →
   Build → Branch control* → **„Enable automatic production branch deployments“
   ausschalten** und speichern. *Preview branch* bleibt auf „All non-Production
   branches“. Die Git-Integration **nicht** trennen (Quelle: Cloudflare-Doku
   „Git integration → Disable automatic deployments“ und „Branch deployment
   controls“; ein Git-Projekt kann nicht auf Direct Upload umgestellt werden,
   Wrangler-Deploys funktionieren trotzdem).
2. Repo-Variable `CLOUDFLARE_ACTIONS_DEPLOY` = `true` (*Settings → Secrets and
   variables → Actions → Variables*).
3. *Run workflow*, `target=production` → Freigabe in `production` erteilen.
   Abnahme: `deploy` und `smoke-test` grün auf `https://realsyncdynamicsai.de`.

Ab jetzt gilt: Merge auf `main` → Build → Freigabe → Deploy → Smoke-Test.

### Schritt 6 — Nachweis „genau ein Produktionsweg“

Beim nächsten Frontend-Merge auf `main`:

- Actions-Lauf mit `deploy` + `smoke-test` grün, und
- **kein** neues Production-Deployment aus der Git-Integration im Dashboard
  (Previews dürfen weiter erscheinen).

## Rollback

| Fall | Vorgehen |
|---|---|
| Fehlerhaftes Release | *Run workflow*, `target=production`, `ref=<letzter grüner Produktions-Commit>` (steht in der Zusammenfassung des letzten grünen Laufs) → Freigabe. Danach Revert-PR auf `main`, sonst bringt der nächste Merge den Fehler zurück. |
| Actions-Pfad selbst defekt | Notfall: Dashboard → Deployments → vorheriges Production-Deployment → *Rollback*. |
| Umstellung zurücknehmen | Variable `CLOUDFLARE_ACTIONS_DEPLOY` entfernen **und** automatische Production-Deployments der Git-Integration wieder einschalten — in dieser Reihenfolge, sonst kurzzeitig Doppel-Deploy. |

## Referenzen

- `.github/workflows/deploy-cloudflare-pages.yml`
- `docs/infra/frontend-staging.md` — Previews als Staging
- `docs/runbooks/deployment-kette-messen.md` — wie man den Ausliefernden misst
