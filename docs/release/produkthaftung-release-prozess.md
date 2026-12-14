# Release- und Sicherheitsnachweise für die Produkthaftung (ab 09.12.2026)

> Stand 07.12.2026. Entwurf, keine Rechtsberatung. Die Angaben zur Rechtslage stammen aus Sekundärquellen
> (Bundesregierung, IHK, DIHK) und sind **Annahmen**, bis ein Anwalt sie bestätigt.

## 1. Warum

Ab 09.12.2026 gilt das neue Produkthaftungsrecht auch für Software und KI (Annahme: auch als Online-Dienst).
Hersteller haften ohne Verschulden, auch für fehlende Sicherheitsupdates. Gerichte können anordnen, Beweismittel
offenzulegen. Wer nicht belegen kann, welcher Stand wann ausgeliefert war und wie mit Sicherheitslücken umgegangen
wurde, riskiert eine Fehlervermutung.

Vor diesem PR fehlten im Repo: Versionen und Releases (`package.json` `0.0.0`, keine GitHub-Releases),
Dependabot/Renovate, SBOM, ein Audit-Scan in CI und eine `security.txt`. Das öffentliche Changelog endete am
07.05.2026, und `/security` und `/trust` nannten unterschiedliche Antwortzeiten (72 h und 48 h) sowie ein
Bug-Bounty-Programm „für Q4/26“, für das es keinen Beleg gibt.

## 2. Release-Nachweis je Stand auf `main`

- Workflow `.github/workflows/release-record.yml`, Skript `scripts/release/release-record.mjs`, Test `test/release/release-record.test.ts`.
- Job `record` (immer auf `main`, nur lesend): Nachweis als JSON und Markdown mit Commit, PR, geänderten Bereichen
  und SHA-256 von SBOM und Audit-Bericht. Ablage als Workflow-Artefakt (90 Tage).
- Job `publish` (nur mit Repo-Variable `RELEASE_RECORDS_ENABLED=true`): dauerhafte Ablage als GitHub-Release
  `prod-JJJJMMTT-HHMM-<sha7>`, nicht als „latest“ markiert. Tags lösen keinen anderen Workflow aus (geprüft: kein
  Workflow hat einen `tags`- oder `release`-Trigger).
- Der Nachweis belegt den Stand auf `main`, **nicht** die Live-Auslieferung (`deployment_confirmed: false`), siehe Abschnitt 4.

**Entscheidungen (Owner):**
1. `RELEASE_RECORDS_ENABLED=true` setzen, damit Nachweise dauerhaft bleiben. Ohne das verfallen sie nach 90 Tagen.
2. Aufbewahrungsdauer festlegen. Vorschlag: mindestens 10 Jahre, weil Ansprüche so lange laufen können (Annahme).
   GitHub-Releases bleiben bestehen, solange das Repo besteht. Eine zweite Ablage im Evidence Vault ist ein
   Folgeschritt mit Migration (eigene Freigabe).

## 3. Sicherheitsupdates für Abhängigkeiten

- `.github/dependabot.yml`: npm (Root, `apps/agent-runtime`, `apps/mcp-server`) wöchentlich, GitHub Actions monatlich.
  Nur PRs, kein Auto-Merge (`auto-merge.yml` greift nur bei Label `automerge`).
- `.github/workflows/supply-chain.yml`: `npm audit` gegen die Lockfiles und CycloneDX-SBOM per `npm sbom`, bei
  Änderungen an Paketdateien, auf `main` und wöchentlich. **Nicht blockierend.**
- Befund 07.12.2026 (`npm audit --package-lock-only --omit=dev`, lokal ausgeführt):

  | Lockfile | critical | high | moderate | low |
  |---|---|---|---|---|
  | Root | 2 | 10 | 27 | 1 |
  | `apps/agent-runtime` | 1 | 3 | 1 | 0 |
  | `apps/mcp-server` | 1 | 4 | 0 | 0 |

  Kritisch im Root: `cross-spawn` (GHSA-ghv9-86vm-4v8m), `proxy-addr` (GHSA-jqcg-44mw-7w3h); hoch u. a.
  `react-router-dom`, `vite`, `ws`, `postcss`. Für alle meldet npm einen Fix. Die Lockfiles hat dieser PR nicht
  geändert (kein `npm install` durch Agenten).

**Entscheidungen (Owner):**
1. Dependabot-Sicherheitsupdates in den Repo-Einstellungen einschalten (Settings → Code security).
2. Patch-Fristen festlegen. Vorschlag: kritisch 7 Tage, hoch 30 Tage, nach Bekanntwerden eines Fixes.
3. Ab wann `supply-chain.yml` bei `critical` in Produktionsabhängigkeiten fehlschlägt. Vorschlag: nachdem die
   heutigen kritischen Befunde behoben sind.

## 4. Frontend-Produktionsdeploy ohne Freigabe (offen)

Gemessen am 07.12.2026 auf `main` `659e203`:

| Check-Run | Ergebnis |
|---|---|
| `Cloudflare Pages: realsyncdynamics-ai` (App `cloudflare-workers-and-pages`) | success |
| `Deploy to Cloudflare Pages` (Actions) | skipped |
| `Smoke test live routes` (Actions) | skipped |

Das Frontend wird also weiter bei jedem Push auf `main` über die Cloudflare-Git-Integration ausgeliefert,
ohne Freigabe in der Environment `production` und ohne Smoke-Test. Damit gilt der Befund aus R1
(25.11.2026) weiter. Die Environment-Regeln und Repo-Variablen konnte ich nicht lesen (Proxy sperrt die API-Pfade).

**Vorschlag (Option A aus R1, Schritte nur durch den Owner):**
1. Environment `production`: Pflicht-Freigabe durch den Owner, nur Branch `main`.
2. `CLOUDFLARE_API_TOKEN` (nur Pages:Edit) und `CLOUDFLARE_ACCOUNT_ID` als Environment-Secrets, Repo-Variable
   `CLOUDFLARE_ACTIONS_DEPLOY=true`.
3. „Deploy to Cloudflare Pages“ manuell starten, freigeben, grünen Deploy und Smoke-Test nachweisen.
4. Erst danach in Cloudflare die automatischen Produktions-Deployments der Git-Integration für `main` abschalten
   (Vorschau-Deployments behalten).

Danach kann `release-record.yml` den Nachweis an den freigegebenen Deploy-Lauf hängen statt an den Push.
Das ist ein Folgeschritt.

## 5. Weitere Lücken (nicht in diesem PR)

- Produkthinweise je Produkt (bestimmungsgemäßer Gebrauch, KI-Grenzen, Update- und Supportzeitraum), mit Anwalt.
- Klären, wer bei generierten Kunden-Websites und -Apps (SiteOS, App Builder) als Hersteller gilt, mit Anwalt.
- Runbook „Sicherheitsfehler im Produkt“: Bewertung, Patch, Kundeninformation, Evidence.
- Prüfen, ob das Postfach `security@realsyncdynamicsai.de` existiert und betreut wird (von hier nicht prüfbar).
- Changelog: Die Seite sagt jetzt ehrlich, dass sie seit 07.05.2026 nicht fortgeführt wird. Ob sie aus den
  Release-Nachweisen neu befüllt wird, ist eine Inhaltsentscheidung.
