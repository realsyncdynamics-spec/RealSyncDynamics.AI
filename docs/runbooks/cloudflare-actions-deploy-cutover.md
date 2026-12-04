# Runbook: Frontend-Produktion über GitHub Actions (Option B)

Stand: 2026-12-04 · Auftrag SYNC-INFRA-CICD-001 (AP-02) · Entscheidung Dominik: **Option B**.
Ersetzt die Fassung vom 2026-07-21 und schließt den Ansatz aus #2481
(Zugangsdaten nur als Environment-Secrets in `production`) ein. Die alte Reihenfolge („Secrets setzen, dann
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

Hinweis: Auch Canary-Läufe erscheinen in der Deployment-Historie der
Environment `production` (nur dort liegen die Zugangsdaten); die Zuordnung
steht in der Job-Zusammenfassung (`target`). Solange die Git-Integration
denselben Stand baut, belegt die Bundle-Prüfung den Build-Inhalt, nicht den
Weg — den Weg belegen Schritt 6 und das Dashboard.

Der Smoke-Test prüft zuerst die **Herkunft**: Das Einstiegs-Bundle der Zielseite
muss das Bundle dieses Laufs sein (bis zu 2 Minuten Wartezeit für das CDN).
Danach folgen die bisherigen Inhaltsprüfungen (prerenderte Routen, SPA-Shell,
Kontroll-URL). Jeder Produktions-Deploy schreibt Commit, Lauf-ID, Pages-
Deployment-URL und Bundle in die Job-Zusammenfassung; Cloudflare erhält die SHA
über `--commit-hash`.

## Einrichtung (Dominik, in dieser Reihenfolge)

### Schritt 1 — Token prüfen bzw. anlegen

Die Zugangsdaten liegen als **Environment-Secrets nur in `production`**. Der
Build-Job (läuft auch für PRs) liest keine Cloudflare-Secrets; das sichert
`test/ci/production-environment-gate.test.ts` („Kein Job außerhalb von
production liest CLOUDFLARE_API_TOKEN“).

Wahrscheinlich existiert das Token dort schon: Die Worker-Deploys
(`deploy-backend-cloudflare.yml`, `deploy-govard-gateway.yml`,
`deploy-siteos-preview.yml`) lesen dasselbe `CLOUDFLARE_API_TOKEN` in
`production` und liefen erfolgreich, während der Pages-Build außerhalb von
`production` es nie sah (Schluss aus der Laufhistorie, nicht direkt geprüft).

Repo → *Settings → Environments → `production` → Environment secrets*:

| Secret | Inhalt |
|---|---|
| `CLOUDFLARE_API_TOKEN` | **ein** Token für alle Jobs in `production`: die bisherigen Worker-Rechte **plus Account → Cloudflare Pages → Edit**. Nur auf das Konto mit `realsyncdynamics-ai` beschränken. |
| `CLOUDFLARE_ACCOUNT_ID` | Account-ID (Dashboard, rechte Seitenleiste) |

Fehlt *Pages: Edit*, Token im Cloudflare-Dashboard bearbeiten (nicht neu
anlegen, sonst brechen die Worker-Deploys).

### Schritt 2 — gleichnamiges Repo-Secret entfernen

Falls unter *Settings → Secrets and variables → Actions → Repository secrets*
ebenfalls `CLOUDFLARE_API_TOKEN` steht: löschen. Das Environment-Secret
überdeckt es nur in `production`-Jobs; als Repo-Secret wäre es für jeden Job
lesbar.

Bis hierhin ändert sich an der Produktion **nichts**.

### Schritt 3 — Canary-Nachweis

Actions → „Deploy to Cloudflare Pages“ → *Run workflow* auf `main`, `target=canary`,
danach Freigabe in `production` erteilen (der Canary braucht sie, weil nur dort
die Zugangsdaten liegen; hochgeladen wird trotzdem nur auf `actions-canary`).
Abnahme: `build`, `deploy-canary`, `smoke-test` grün; Zusammenfassung nennt Commit
und Canary-URL; der Smoke-Test meldet „Herkunft … liefert das Bundle dieses Laufs“.

### Schritt 4 — Rollback-Probe (nicht produktiv)

Erneut *Run workflow*, `target=canary`, `ref=<SHA eines älteren main-Commits>`.
Abnahme: grün, die Canary-URL liefert das Bundle des älteren Commits. Damit ist
das Rollback-Verfahren getestet, ohne die Produktion zu berühren.

### Schritt 5 — Umschalten (Produktionswirkung)

Nur wenn 3 und 4 grün sind, ohne laufende Merges dazwischen:

0. **Branch-Policy der Environment belegen:** *Settings → Environments →
   `production` → Deployment branches and tags* muss auf **nur `main`** stehen
   (plus Pflicht-Reviewer). Die `main`-Prüfung im Workflow steht in der
   Workflow-Datei des gestarteten Branches und ließe sich dort entfernen;
   wirksam schützt erst diese Einstellung (DEPUTY-Auflage 2). Screenshot oder
   API-Auszug als Nachweis ablegen.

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
