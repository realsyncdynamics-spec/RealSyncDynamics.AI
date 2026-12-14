# SYNC Local Growth Engine — Inbetriebnahme DataForSEO (S-3)

Für Dominik. Stand 14.12.2026. Jeder Schritt ist eine eigene Freigabe; nichts davon passiert automatisch
durch Agenten. **Merge auf `main` wendet die Migration an und deployt die Function** (`deploy.yml`) —
deshalb erst nach den Schritten 1–2 mergen und den Merge als Deploy-Freigabe behandeln.

## Reihenfolge

1. PR #2688 (S-2-Adapter) mergen.
2. S-3-PR mergen (erst danach; er ist auf #2688 gestapelt). Wirkung: Migration
   `20261214130000_local_growth_provider_runs.sql` und Function `local-growth-provider` gehen live —
   ohne Secrets antwortet die Function nur mit `blocked_missing_*` und ruft nichts auf.
3. Prüfen, dass die Migration angewendet ist (Tabellen `lg_provider_runs`, `lg_keyword_metrics`,
   `lg_serp_snapshots` vorhanden, RLS aktiv). Falls der Deploy sie nicht angewendet hat: separat anwenden.
4. Secrets setzen — nur Namen hier, Werte nie in Repo, Chat oder Logs:

   ```bash
   supabase secrets set DATAFORSEO_LOGIN=… DATAFORSEO_PASSWORD=…
   supabase secrets set LG_BUDGET_RUN_USD=… LG_BUDGET_MONTH_USD=…
   ```

   Budget in USD (Abrechnungswährung von DataForSEO), beide Werte > 0. Fehlt einer → `blocked_missing_budget`.
5. Function deployen, falls Schritt 2 sie nicht deployt hat: `supabase functions deploy local-growth-provider`.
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
| Not-Aus des Mandanten aktiv / nicht lesbar | 403 / 503 | nein |
| Zugangsdaten bzw. Budget fehlen | 503 `blocked_missing_credentials` / `blocked_missing_budget` | nein |
| Lauf- oder Monatsbudget reicht nicht | 409 `budget_exceeded` | nein |
| gleiche Abfrage am selben UTC-Tag | gespeichertes Ergebnis (`cached`) | nein |
| weniger als 5 s nach dem letzten Lauf | 429 `rate_limited` | nein |
| Provider-Fehler | 502, Lauf `failed`, Kosten gebucht | genau einer, ohne Retry |

Not-Aus: Budget-Secrets entfernen (sofort `blocked_missing_budget`) oder `agent_configuration.enabled = false`
für den Mandanten. Rollback der Tabellen: `supabase/rollback/20261214130000_local_growth_provider_runs.sql`
(löscht den Kostennachweis — vorher exportieren).
