# Prüfpfad — Landingpage-Builder Ende-zu-Ende (AP-L1)

**Stand:** 2026-11-30 · Basis `origin/main` @ `6fbe4d8` · Branch `claude/verify-landingpage-builder-e2e` · Profil `website`

## Anspruch und Grenzen

Der Kundenablauf des Landingpage-Builders wird einmal vollständig nachvollzogen und je Schritt mit
Datei:Zeile belegt. Befund je Schritt: **OK** · **TEILWEISE** · **BRUCH**.

Prüfpfad dieses Laufs ist ausschließlich **statisches Code-Lesen** (`rg`, `Read`). In der
Sitzung fehlen `node_modules`, `supabase`- und `deno`-CLI; `npm install` ist Agenten untersagt.
Deshalb gilt:

| Prüfung | Status |
|---|---|
| `npm run lint` | `NICHT AUSGEFÜHRT` (kein `node_modules`) |
| `npm test` | `NICHT AUSGEFÜHRT` (kein `node_modules`) |
| `npm run build` | `NICHT AUSGEFÜHRT` (kein `node_modules`) |
| Edge Functions lokal (`supabase functions serve`) | `NICHT AUSGEFÜHRT` (keine CLI) |
| Statische Prüfung Client ↔ Router ↔ Handler | ausgeführt, siehe Tabellen |

Alles, was nur mit laufender Supabase, Cloudflare-Secrets und Testmandant prüfbar ist, steht als
`TEILWEISE (statisch)` mit konkretem manuellem Testschritt in Abschnitt 6.
**Nichts** in diesem Dokument ist „bereitgestellt“ oder „produktiv verifiziert“.

## 1. Ablauf (Soll laut Auftrag) und Ist im Code

```
/build  →  /app/siteos/claim  →  /app/siteos  →  /builder/:slug  →  Prüfen (publish-gate)
        →  Vorschau bereitstellen (project-bind + publish-preview, Cloudflare Pages Preview-Branch)
        →  Live veröffentlichen (publish-production = publish-export + Production-Branch)
        →  Seite unter <cf-projekt>.pages.dev   [eigene Domain: KEIN Pfad aus dem Builder]
```

Abweichung zum Auftragstext: `/build` führt **nicht direkt** nach `/builder/:slug`, sondern über
Übernahme (`/app/siteos/claim`) und Dashboard (`/app/siteos`). Das ist kein Bruch, aber zwei
zusätzliche Klicks (Belege in Schritt 3).

## 2. Schritt-Tabelle mit Herkunftsnachweis

| # | Schritt | Befund | Herkunftsnachweis (Datei:Zeile) |
|---|---|---|---|
| 1 | Route `/build` → `BuildStudioPage` | **OK** | `src/App.tsx:1242`; Aliase `/builder`, `/app/bauen`, `/unified-entry` → `/build` (`src/App.tsx:1238-1241`) |
| 1a | Anmelde-Gate `/build` | **OK** | nicht angemeldet → `/welcome?next=/build…` (`src/unified-entry/pages/BuildStudioPage.tsx:318-320`) |
| 1b | Entitlement-Gate `siteos.builder` | **OK** | `BuildStudioPage.tsx:322-333` → `BuilderUpgradePanel`; Adapter `src/features/siteos/builderEntitlements.ts:82-147`; Keys in `shared/pricing.ts:1921-1922` (nur gelesen) |
| 1c | Beschreibung → Blueprint (Server) | **TEILWEISE (statisch)** | `BuildStudioPage.tsx:359` → `startBuild` (`src/features/siteos/buildSession.ts:103-134`) → `buildAnon` (`siteOsApi.ts:663-669`, Endpunkt `siteos/build-anon`) → Router `supabase/functions/siteos/index.ts:76` → `handleBuildAnon` (`handlers/anonymous.ts:117`). Rückfall ohne Endpunkt: lokaler Bau im Browser, `mode: 'local'`, **nicht übernehmbar** (`buildSession.ts:132-171`) |
| 1d | Verfeinern per Anweisung | **OK (statisch)** | `BuildStudioPage.tsx:373` → `applyInstruction` (`buildSession.ts:177-228`) → `siteos/refine-anon` (`index.ts:77`, `anonymous.ts:199`) |
| 1e | Teilbare Vorschau des Entwurfs (Worker `siteos-preview`) | **TEILWEISE (statisch)** | Schreibpfad `anonymous.ts:173,734-770` → `preview.ts` (`publishPreview`); braucht Function-Secrets `SITEOS_PREVIEW_ORIGIN` + `SITEOS_PREVIEW_WRITE_TOKEN` (`preview.ts:78-79`). Fehlen sie: `preview.status = "not_configured"` — Bau läuft trotzdem. Worker `workers/siteos-preview/src/index.ts`, KV-ID gesetzt (`wrangler.jsonc:31-32`), Deploy-Workflow `.github/workflows/deploy-siteos-preview.yml:49-60` überspringt ohne Cloudflare-Secrets. Letzter dokumentierter Stand: nicht ausgeliefert (`docs/product/siteos-e2e-runbook.md:519-529`, 2026-09-01). Live-Stand statisch nicht prüfbar |
| 2 | „Website übernehmen“ → `/app/siteos/claim` | **OK** | Button nur bei `session.mode === 'server'` (`BuildStudioPage.tsx:587,655-677`) → Route `src/App.tsx:950` (`AppGate`) |
| 2a | Claim → `siteos_blueprints` des Mandanten | **OK (statisch)** | `SiteOsClaimView.tsx:110` → `claimAnonBuild` (`siteOsApi.ts:691-696`, `siteos/claim`) → `handleClaim` (`anonymous.ts:357`); Bearer + `memberships` + Rolle (`anonymous.ts:363-394`), `gateSiteCreate` = `siteos.builder` + `limit.sites` (`anonymous.ts:420`, `site-entitlements.ts:63-77`). Tests: `test/siteos/claim-moves-not-rebuilds.test.ts` |
| 2b | Erste Gate-Bewertung nach Claim | **OK (statisch)** | `SiteOsClaimView.tsx:119-133` → `evaluatePublish`; Fehlen des Endpunkts wird als Hinweis angezeigt, nicht als Abbruch |
| 3 | Claim → `/app/siteos` → `/builder/:slug` | **OK** | „Zum Projekt“ → `/app/siteos` (`SiteOsClaimView.tsx:215`); Dashboard verlinkt `/builder/${slug}` (`SiteOsDashboardView.tsx:263`); Route `src/App.tsx:1253` |
| 4 | Workspace lädt jüngste Version | **OK (statisch)** | Auth-Gate `AppBuilderWorkspacePage.tsx:151`; Tenant aus `useTenant()` (Z. 74), nie aus URL; `siteos.builder` Z. 157/402; `loadLatestBlueprint(tenantId, slug)` Z. 162 (`siteOsApi.ts:303`, RLS-Lesepfad). Test `test/siteos/workspace.test.tsx:165-214` |
| 4a | Puck-Editor → Speichern (`siteos/edit`) | **OK (statisch)** | `src/features/siteos/editor/SiteOsBlockEditor.tsx`, Adapter `blueprintPuckAdapter.ts`; `persist()` Z. 225-281 sendet nur `edits`/`pages`/`design_template` + `base_sha256`; Handler `handlers/edit.ts:77-135` (Bearer, `memberships`, Rollen owner/admin/editor, `gateSiteEdit`). Tests `test/siteos/edit.test.ts`, `editor-adapter.test.ts`, `page-operations-api.test.ts` |
| 5 | „Prüfen“ → `siteos/publish-gate` | **OK (statisch)** | `AppBuilderWorkspacePage.tsx:285-298` → `evaluatePublish` (`siteOsApi.ts:470-476`) → `handlers/publish-gate.ts:99-123`; `authorize()` Z. 669-700 (Bearer, `memberships`), `gateSitePublish` Z. 109 (`siteos.publish`); Bewertung schreibt Scan + Custody + `siteos_publish_evaluations` (Z. 484-581), `publishable` ist DB-generiert (Z. 568-570). Tests `test/siteos/publish-gate*.test.ts`, `four-eyes-contract.test.ts` |
| 6 | „Vorschau bereitstellen“ → `project-bind` | **OK (statisch)** | nur wenn `stored.project_id` fehlt (`AppBuilderWorkspacePage.tsx:305-320`) → `siteos/project-bind` (`handlers/project-bind.ts:21-77`: Bearer, `memberships`, owner/admin, `gateFeature(... 'siteos.publish')`). Test `test/siteos/project-bind-contract.test.ts` |
| 6a | → `siteos/publish-preview` → Cloudflare Pages Preview-Branch | **TEILWEISE (statisch)** | Client Z. 322-327 (`confirm_preview_deploy: true`) → `handlers/publish-preview.ts`: Bearer/`memberships`/owner-admin Z. 51-84; `CLOUDFLARE_API_TOKEN`+`ACCOUNT_ID` sonst `503 CLOUDFLARE_NOT_CONFIGURED` Z. 62-64; Blueprint+`project_id` Z. 87-106; frische Gate-Bewertung Z. 124 (inkl. `siteos.publish`); `publishable` Z. 136; Artefakt-Hash-Bindung Z. 151-161; `deployPagesPreview` (`cloudflare-pages.ts:163-225`, Branch `preview-<sha12>`, nie Production-Branch Z. 191-194); `website_projects.status='preview'`, `preview_url`, `configuration.siteos_last_preview` Z. 176-199; `deployment_logs` + Audit Z. 215-257. Cloudflare-Secrets und reale Antwort statisch nicht prüfbar. Test `test/siteos/cloudflare-preview-contract.test.ts` |
| 6b | Vorschau-Link im Workspace | **TEILWEISE** | `hostedPreview` nur im React-State (`AppBuilderWorkspacePage.tsx:117,329`); nach Reload fehlt der Link und der Button „Live veröffentlichen“ (Bedingung Z. 510), obwohl `website_projects.configuration.siteos_last_preview` serverseitig vorliegt. Kein Lesepfad in `src/features/siteos/` für `website_projects` (rg leer). → Bruch B2 |
| 7 | „Live veröffentlichen“ → `siteos/publish-production` | **TEILWEISE (statisch)** | Client Z. 347-379 (`window.confirm`, `confirm_preview` + `confirm_go`) → `handlers/publish-production.ts`: beide Bestätigungen Z. 84-88; Bearer/`memberships`/owner-admin Z. 94-135; Cloudflare-Konfig Z. 106; Projekt gebunden Z. 158/179; `siteos_last_preview` Pflicht Z. 190-216; Remote-Prüfung Projekt + Preview-Deployment Z. 225-285; `handleExport` (frische Bewertung + GO, `siteos.publish`, owner/admin) Z. 288 ↔ `publish-gate.ts:302-410`; Hash-Dreifachabgleich Z. 313-322; `deployPagesProduction` auf `production_branch` Z. 345-351 (`cloudflare-pages.ts:227-280`); Environment-Check Z. 375-397; `website_projects.status='live'`, `deployment_url` Z. 412-422; `siteos_blueprints.status='deployed'` Z. 430-434. Test `test/siteos/cloudflare-production-contract.test.ts` |
| 8 | Veröffentlichte Seite unter Slug | **TEILWEISE (statisch)** | URL = Cloudflare-Deployment-URL des Pages-Projekts `pagesProjectName(name, projectId)` (`cloudflare-pages.ts:91-101`), nicht der SiteOS-Slug. Anzeige „Live öffnen“ Z. 486-497, ebenfalls nur im Speicher |
| 9 | Eigene Domain | **BRUCH (fehlender Pfad, dokumentiert)** | `publish-production.ts:14` „No domain/DNS operation lives here“; Test `cloudflare-production-contract.test.ts:99` sichert das ab. `website-domain-manager` ist eigene Function (`/app/websites`, `src/App.tsx:880`), Status `preview` (`src/product/implementation-status.ts:545-558`); kein Link vom Workspace dorthin. `cloudflare-deployer` ist ein getrennter Alt-Pfad (`supabase/functions/cloudflare-deployer/index.ts:1-12`), wird vom SiteOS-Publish nicht aufgerufen (rg in `supabase/functions/siteos/` leer) |

Produktstatus laut Code: `web-builder` = `preview`, „eigene Domain, DNS und Rollback fehlen“
(`src/product/implementation-status.ts:461-467`). Der Befund dieses Laufs bestätigt diese Aussage.

## 3. Deploy-Stand der beteiligten Functions (nur Liste, nicht gemessen)

`src/config/production-edge-functions.ts` führt `siteos` (Z. 270), `cloudflare-deployer` (Z. 149)
und `website-domain-manager` (Z. 300) als deployt (letzte Messung 2026-10-30 laut Kopfkommentar).
Alle Builder-Endpunkte laufen über den Router `siteos` (`index.ts:59-82`); ein nicht deployter
**Unter**-Endpunkt wäre dort nicht sichtbar — der Client mappt `404 UNKNOWN_ENDPOINT` auf
`not_deployed` (`siteOsApi.ts:170-175`). Statisch nicht prüfbar, ob die Produktion den Router-Stand von
`main` hat.

## 4. Brüche

| ID | Befund | Ursache | Einordnung | Fix |
|---|---|---|---|---|
| B1 | Governance-Panel behauptete „Auslieferung: kein Pfad vorhanden“ | Text aus Phase vor `publish-preview`/`publish-production` (`panels.tsx:597`) | irreführende UI-Aussage, kein Funktionsbruch | **behoben** (1 Zeile) |
| B2 | Nach Reload des Workspaces verschwinden Vorschau-Link und „Live veröffentlichen“; Kunde muss die Vorschau erneut bereitstellen (neuer Cloudflare-Deploy) | `hostedPreview`/`liveDeployment` nur im Speicher; `website_projects` wird clientseitig nicht gelesen | UX-Bruch im Ablauf, kein Sicherheitsproblem (Server verlangt `siteos_last_preview` ohnehin) | **nicht behoben** — braucht Lesepfad + Hash-Abgleich mit aktueller Version, > 20 Zeilen |
| B3 | Kein Weg vom Builder zu einer eigenen Domain | bewusst nicht gebaut (`publish-production.ts:14`), `website-domain-manager` bleibt `preview` | Funktionslücke, entspricht `implementation-status.ts` | nur dokumentiert; Produktentscheidung |
| B4 | Kopfkommentar des Workspaces widersprach dem Code („`website_projects` ist leer…“, „kein Production-Cutover aus dem Editor“) | Kommentar aus 2026-09-07, Code seit `publish-production` weiter | Doku/Code-Widerspruch (AGENTS.md: melden) | **behoben** (Kommentar) |
| B5 | Kommentare in `buildSession.ts:3-5` beschreiben „Konto hinter dem Ergebnis“; `/build` verlangt aber Anmeldung und `siteos.builder` vor dem ersten Bau (`BuildStudioPage.tsx:318-333`, Test `test/siteos/build-studio-gates.test.tsx:86-112`) | Produktentscheidung Plan-Gating nach dem anonymen Entwurf | Doku/Code-Widerspruch, Verhalten durch Test festgeschrieben | nicht geändert (Entscheidung Dominik: Kommentar oder Gating anpassen) |
| B6 | Preview-Worker `siteos-preview` laut letztem Nachweis nicht ausgeliefert; Secrets offen (`docs/product/siteos-anonymous-build.md:289-293`) | Infrastruktur-Gate | Entwurfsvorschau per Link fehlt, Bau funktioniert | nur dokumentiert; Freigabe Secrets/Deploy |

## 5. Guards je Edge-Handler (benannt, nicht geändert)

| Endpunkt | Auth | Mandant | Rolle | Entitlement | Weitere Schranken |
|---|---|---|---|---|---|
| `build-anon`, `refine-anon`, `session` | anon key | — (ohne Mandant, Sitzungs-ID 128 Bit) | — | — | Rate-Limit + Audit (`anonymous.ts:37-38,658`), Prompt-Länge |
| `claim` | Bearer User-JWT | `memberships` Z. 389-391 | owner/admin/editor Z. 392-394 | `gateSiteCreate` (`siteos.builder`, `limit.sites`) Z. 420 | idempotent, Hash-Nachrechnung |
| `edit` | Bearer | `memberships` Z. 125-127 | owner/admin/editor Z. 128-131 | `gateSiteEdit` Z. 135 | `base_sha256` Konflikt |
| `publish-gate` | Bearer | `authorize()` Z. 669-700 | jede Mitgliedschaft | `gateSitePublish` Z. 109 | Blueprint nur im Mandanten Z. 471-480 |
| `publish-approve` | Bearer | dito | `SITE_APPROVER_ROLES` Z. 142 | `gateSitePublish` Z. 136 | Vier-Augen (`approval-policy.ts`) |
| `publish-export` | Bearer | dito | owner/admin Z. 316 | `gateSitePublish` Z. 312 | `publishable` + Hash Z. 348-382 |
| `project-bind` | Bearer Z. 42 | `memberships` Z. 65-71 | owner/admin Z. 21,73 | `gateFeature('siteos.publish')` Z. 77 | idempotent |
| `publish-preview` | Bearer Z. 51-71 | `memberships` Z. 74-81 | owner/admin Z. 23,82 | indirekt über `handlePublishGate` Z. 124 | `confirm_preview_deploy`, Cloudflare-Konfig, `project_id`, Hash Z. 155 |
| `publish-production` | Bearer Z. 94-117 | `memberships` Z. 124-130 | owner/admin Z. 32,131 | indirekt über `handleExport` Z. 288 | `confirm_preview`+`confirm_go`, `siteos_last_preview`, Remote-Prüfung, Hash Z. 313 |

Alle Handler nutzen `service_role` ausschließlich serverseitig; der Browser überträgt nie Dateien,
Hashes oder Deploy-Ziele. **Kein P0-Befund.** `VITE_*`-Secrets im Builder-Client: keine gefunden
(Cloudflare-Token nur in `Deno.env`).

## 6. Manuelle Testanleitung für Dominik (Testmandant, nie Produktivmandant)

Voraussetzungen: Testmandant mit Plan, der `siteos.builder` + `siteos.publish` + `limit.sites ≥ 1`
gewährt; Rolle owner/admin; Function-Secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` gesetzt.

1. Abgemeldet `/build` öffnen → Erwartung: Umleitung `/welcome?next=%2Fbuild`.
2. Anmelden, `/build`, Beschreibung ≥ 10 Zeichen, „Website bauen“ → Erwartung: Vorschau im
   Rahmen; Kopfzeile **ohne** Badge „Nur lokal — nicht übernehmbar“. Erscheint das Badge, antwortet
   `siteos/build-anon` mit `404 UNKNOWN_ENDPOINT` → Router-Stand prüfen (B-Gate).
3. „Website übernehmen“ → `/app/siteos/claim` → „Jetzt übernehmen“ → Erwartung: Slug angezeigt,
   Gate-Ergebnis oder Hinweis; DB: eine Zeile `siteos_blueprints` (tenant, slug, v1).
4. „Zum Projekt“ → `/app/siteos` → Slug anklicken → `/builder/<slug>` → Erwartung: „Gespeichert · v1“.
5. Block ändern, „Speichern“ → Erwartung: „Version 2 gespeichert“; Konsole zeigt Änderungen.
6. „Prüfen“ → Erwartung: Tab „Probleme“ mit Gate-Status; Zeile in `siteos_publish_evaluations`.
7. „Vorschau bereitstellen“ → Erwartung: Konsole „Website-Projekt angelegt und gebunden“ (nur
   beim ersten Mal), dann „Cloudflare-Vorschau bereit: preview-<sha12>“; Button „Vorschau öffnen“
   zeigt `https://preview-<sha12>.<cf-projekt>.pages.dev`. Bei `503 CLOUDFLARE_NOT_CONFIGURED`:
   Secrets fehlen (Freigabe F2).
8. **Reload der Seite** → Erwartung laut B2: Buttons „Vorschau öffnen“/„Live veröffentlichen“ fehlen
   (bestätigt den Bruch). Dann Schritt 7 wiederholen.
9. „Live veröffentlichen“ → Bestätigungsdialog → Erwartung: „Production veröffentlicht“; `website_projects.status = 'live'`,
   `deployment_url` gesetzt; `siteos_blueprints.status = 'deployed'`. Seite unter `https://<cf-projekt>.pages.dev` erreichbar.
10. Negativ: zweiter Nutzer ohne Mitgliedschaft ruft `publish-preview` mit diesem `tenant_id` →
    Erwartung `403 FORBIDDEN "not a member of this tenant"`.

Nur Schritte 1-6 sind ohne Cloudflare-Secrets durchführbar.

## 7. Bestehende Tests (nicht ausgeführt) und Abdeckung

| Schritt | Tests |
|---|---|
| 1-1b | `test/siteos/build-studio-gates.test.tsx`, `test/build-studio/*.test.ts*`, `test/siteos/builder-entitlements.test.ts`, `test/billing/siteos-builder-entitlements.test.ts` |
| 1c-1e | `test/siteos/anon-preview.test.ts`, `anon-quota-and-preview-wiring.test.ts`, `refine.test.ts`, `builder.test.ts`, `test/security/siteos-preview-worker.test.ts` |
| 2-2b | `test/siteos/claim-moves-not-rebuilds.test.ts` |
| 4-4a | `test/siteos/workspace.test.tsx`, `edit.test.ts`, `editor-adapter.test.ts`, `page-operations-api.test.ts`, `design-template-persist.test.ts` |
| 5 | `test/siteos/publish-gate*.test.ts`, `four-eyes-contract.test.ts`, `publish-approval-evidence.test.ts`, `publish-export-contract.test.ts`, `approval-policy.test.ts` |
| 6-6a | `test/siteos/project-bind-contract.test.ts`, `cloudflare-preview-contract.test.ts` |
| 7 | `test/siteos/cloudflare-production-contract.test.ts`, `test/ci/production-environment-gate.test.ts` |
| Router | `test/edge/siteos-router.test.ts`, `test/backend/edge-function-contract.test.ts` |
| 6b, 8, 9 | **keine** Tests (Reload-Zustand, Live-URL-Anzeige, Domain-Weg) |

Die Contract-Tests prüfen den Quelltext der Handler (String-Assertions), nicht deren Laufzeit.
Laufzeit-Nachweis bleibt der manuelle Lauf (Abschnitt 6) bzw. `docs/product/siteos-e2e-runbook.md`.

## 8. Offene Freigaben und Entscheidungen

| ID | Entscheidung | Wer |
|---|---|---|
| F1 | B2 beheben: Lesepfad `website_projects` (preview_url/deployment_url + `siteos_last_preview.artifact_sha256`) im Workspace, Anzeige nur bei Hash-Gleichheit mit aktueller Version — eigenes Arbeitspaket | Dominik |
| F2 | Function-Secrets `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID` sowie `SITEOS_PREVIEW_ORIGIN`/`SITEOS_PREVIEW_WRITE_TOKEN` setzen und Worker deployen (B6) — Infrastruktur, kostenpflichtiger Dienst | Dominik |
| F3 | Domain-Anbindung aus dem Builder (B3): Link `/app/websites` oder Integration `website-domain-manager` — Produktentscheidung, Status `preview` | Dominik |
| F4 | B5: Kommentar in `buildSession.ts` an Gating anpassen oder Gating lockern | Dominik |
| F5 | Manuellen Lauf nach Abschnitt 6 im Testmandanten durchführen; erst danach Statusänderung in `implementation-status.ts` | Dominik |

## 9. Geänderte Dateien in diesem Lauf

- `src/features/siteos/workspace/panels.tsx` — B1, eine Zeile UI-Text.
- `src/features/siteos/workspace/AppBuilderWorkspacePage.tsx` — B4, nur Kopfkommentar.
- `docs/verify/landingpage-builder-e2e-2026-11-30.md` — dieser Bericht.

Keine Änderung an `supabase/`, `shared/pricing.ts`, Governance-Code, Routen oder Tests.
