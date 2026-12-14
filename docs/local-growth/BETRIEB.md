# SYNC Local Growth Engine — Inbetriebnahme DataForSEO (S-3)

Für Dominik. Stand 14.12.2026. Jeder Schritt ist eine eigene Freigabe; nichts davon passiert automatisch
durch Agenten. Was der Merge in `.github/workflows/deploy.yml` auslöst (geprüft am Code):

- **DB-Job `Push migrations`:** erkennt die neue, rein hinzugefügte Migration und führt `db push` aus
  (Environment `production`). **Merge = Migration.**
- **Functions-Job:** ruft `scripts/ops/plan-edge-deploy.mjs` auf. Das Skript bricht bei einer Änderung an
  `supabase/config.toml` und bei einem neuen Entrypoint (`A …/index.ts`) bewusst ab → **kein**
  Function-Deploy beim Merge; der Job endet rot („Edge-Deploy-Scope nicht sicher bestimmbar“). Erwartet,
  kein Fehler der Migration.

## Reihenfolge

1. PR #2688 (S-2-Adapter) — bereits gemergt.
2. S-3-PR mergen (Deploy-Freigabe, weil die Migration dabei angewendet wird). Die Function ist danach
   **noch nicht** live.
3. Prüfen, dass die Migration angewendet ist (Tabellen `lg_provider_runs`, `lg_keyword_metrics`,
   `lg_serp_snapshots`, RLS aktiv). Falls nicht: Workflow `Deploy` per `workflow_dispatch` mit
   `push_migrations=true` (eigene Freigabe).
4. Secrets setzen — nur Namen hier, Werte nie in Repo, Chat oder Logs:

   ```bash
   supabase secrets set DATAFORSEO_LOGIN=… DATAFORSEO_PASSWORD=…
   supabase secrets set LG_BUDGET_RUN_USD=… LG_BUDGET_MONTH_USD=…
   ```

   Budget in USD (Abrechnungswährung von DataForSEO), beide Werte > 0. Fehlt einer → `blocked_missing_budget`.
5. Erstdeploy der Function als **neuer Slot** (Einzel-Freigabe): Workflow `Deploy` per `workflow_dispatch`
   auf `main` mit
   - `deploy_functions` = `true`
   - `function_names` = `local-growth-provider`
   - `new_function_slots` = `local-growth-provider`
   - `push_migrations` = `false`

   Der Workflow prüft mit `scripts/ops/check-live-edge-scope.mjs` die Kapazität: höchstens 2 neue Slots je
   Lauf, ACTIVE + neu ≤ `EDGE_FUNCTIONS_OBSERVED_MAX` (`src/config/production-edge-functions.ts`, Stand 200;
   gemessen 191 aktiv am 12.12.2026). Danach `local-growth-provider` in
   `src/config/production-edge-functions.ts` nachtragen (eigener PR).
6. **MFA:** Die Function verlangt AAL2 (`aal`-Claim im JWT). Dein Operator-Konto braucht aktive MFA, und
   der Testlauf muss mit einer MFA-bestätigten Sitzung erfolgen — sonst 403 `mfa_required`.
7. Erster Testlauf mit kleinem Budget (Beträge wählst du; der Code schlägt keine vor): eine Keywords-Abfrage
   mit wenigen Keywords und einem Standort, als Plattform-Operator, POST auf
   `/functions/v1/local-growth-provider` mit Nutzer-JWT, Body z. B.
   `{"op":"keywords","keywords":["entrümpelung erfurt"],"location":{"name":"Erfurt,Thuringia,Germany"}}`.
   Danach in `lg_provider_runs` `status`, `reserved_usd`, `cost_usd`, `cost_basis` prüfen und mit dem
   DataForSEO-Dashboard abgleichen.

## Verhalten

| Situation | Antwort | Provider-Aufruf |
|---|---|---|
| kein/ungültiges JWT, kein Plattform-Operator | 401 / 403 | nein |
| Sitzung ohne MFA (`aal1` oder kein `aal`-Claim) | 403 `mfa_required` | nein |
| Mandant nicht eindeutig (mehrere owner/admin-Mitgliedschaften) | 409 → Header `x-tenant-id` | nein |
| Not-Aus des Mandanten aktiv / nicht lesbar (vor Reservierung und erneut direkt vor dem Aufruf) | 403 / 503; nach Reservierung Lauf `failed`, `not_sent`, 0 USD | nein |
| Zugangsdaten bzw. Budget fehlen | 503 `blocked_missing_credentials` / `blocked_missing_budget` | nein |
| Lauf- oder Monatsbudget reicht nicht | 409 `budget_exceeded` | nein |
| gleiche Abfrage am selben UTC-Tag | gespeichertes Ergebnis (`cached`) | nein |
| weniger als 5 s nach dem letzten Lauf | 429 `rate_limited` | nein |
| Provider-Fehler | 502, Lauf `failed`, Kosten gebucht | genau einer, ohne Retry |

Not-Aus: Budget-Secrets entfernen (sofort `blocked_missing_budget`) oder `agent_configuration.enabled = false`
für den Mandanten. Rollback der Tabellen: `supabase/rollback/20261214130000_local_growth_provider_runs.sql`
(löscht den Kostennachweis — vorher exportieren).

## Bekanntes Risiko: Abhängigkeit von `src/lib/local-growth/` (E-LG-9)

Die Function importiert zur Laufzeit `src/lib/local-growth/providers/*.ts` (Adapter, Preise, Validierung).
`deploy.yml` startet nur bei Änderungen unter `supabase/migrations/**`, `supabase/functions/**`,
`supabase/config.toml` und dem Workflow selbst; `plan-edge-deploy.mjs` betrachtet nur Dateien unter
`supabase/functions/` (relative Imports innerhalb dieses Verzeichnisses). **Eine Änderung nur in
`src/lib/local-growth/` (z. B. Preise, Operator-Sperre) wird deshalb nicht automatisch deployt** — die live
Function läuft mit dem alten Stand weiter. Bis E-LG-9 entschieden ist: nach jedem Merge, der
`src/lib/local-growth/providers/` ändert, Workflow `Deploy` per `workflow_dispatch` mit
`deploy_functions=true`, `function_names=local-growth-provider` (ohne `new_function_slots`) auslösen.

