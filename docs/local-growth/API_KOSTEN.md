# SYNC Local Growth Engine — Datenquellen, Zugang, Kosten

Recherche 14.12.2026 per WebFetch. Preise ändern sich; vor Budget-Freigabe erneut prüfen.
„nicht verifiziert“ = keine Primärquelle gelesen.

| Quelle | Zweck | Zugang | Kosten / Limits | Beleg |
|---|---|---|---|---|
| DataForSEO Keywords Data (Google Ads, alle `/keywords_data/google_ads/*`) | Suchvolumen, CPC, Wettbewerb | Login/Passwort (Basic Auth), serverseitig | **verifiziert (E-LG-8):** Live 0,09 USD je Task (bis 1.000 Keywords), Standard-Queue 0,06 USD; abgerufen 13./14.12.2026, Seitenstand 26.11.2026 | https://dataforseo.com/pricing/keywords-data/google-ads |
| DataForSEO SERP API (Google Organic) | SERP, Local Pack | wie oben | **verifiziert (E-LG-8):** Live 0,002 USD je SERP (= 10 Ergebnisse), Standard 0,0006, Priority 0,0012; `depth`: +1× Basis je weitere angefangene 10 Ergebnisse; `calculate_rectangles`/`load_async_ai_overview`/`resolve_poisoned_results` je +1×; Suchoperatoren 5×; abgerufen 13./14.12.2026 | https://dataforseo.com/pricing/serp/google-organic-serp-api |
| DataForSEO Labs (Keyword Difficulty) | organische KD | wie oben | nicht verifiziert, nicht angebunden | — |
| Google Search Console API | Impressionen, Klicks, Indexierung eigener Seiten | OAuth, verifizierte Property | Search Analytics 1.200 QPM je Site/Nutzer; URL Inspection 2.000/Tag je Site; Preis auf der Limit-Seite nicht genannt | https://developers.google.com/webmaster-tools/limits |
| Bing Webmaster Tools API | Indexierung, Suchanfragen Bing | API-Key, verifizierte Site | nicht verifiziert | — |
| Google Ads API (Keyword Planner) | Suchvolumen-Spannen | Developer Token + Ads-Konto | nicht verifiziert; Zugang an Konto-Freigabe gebunden | — |
| OpenStreetMap / Overpass (öffentliche Instanz) | Strukturdaten, Anbieterdichte | ohne Key | Nutzungsregeln: kommerzielle Nutzung der Hauptinstanz „in fast allen Fällen“ gegen die Policy; eigener Server oder kommerzieller Anbieter nötig. Daten: ODbL (Namensnennung) | https://wiki.openstreetmap.org/wiki/Overpass_API |
| Wikidata | Orts-Stammdaten | ohne Key | CC0; Limits nicht verifiziert | — |

## Stand im Code

`providers/dataforseo.ts` (S-2) plus Edge Function `local-growth-provider` und Migration
`20261214130000_local_growth_provider_runs.sql` (S-3): **implementiert, nicht aktiv** (Migration nicht
angewendet, Function nicht deployt, Secrets nicht gesetzt). Betrieb: `BETRIEB.md`.

Preistabelle `DATAFORSEO_DEFAULT_PRICES` mit Herkunftsnachweis `DATAFORSEO_PRICE_EVIDENCE` (Werte oben):
Keywords `ceil(Keywords/1.000) × 0,09`, SERP `ceil(depth/10) × 0,002` USD. Aufpreis-Optionen sendet der
Adapter nie; Keywords mit Suchoperatoren oder Anführungszeichen werden abgewiesen (5×-Preis wird nicht
geschätzt). Abgerechnet wird mit dem `cost` der Antwort; fehlt er, bleibt die Reservierung abgebucht
(`reservation_fallback`). Die Function sendet je Lauf genau einen Request ohne Retry.

## Kostenregel im Code

Budget nur aus der Function-Konfiguration `LG_BUDGET_RUN_USD` / `LG_BUDGET_MONTH_USD` (USD, > 0);
fehlt eins → `blocked_missing_budget`, kein Aufruf. **Beträge sind nicht festgelegt** — die setzt Dominik.
Monatsverbrauch = Summe aus `lg_provider_runs` über alle Mandanten (ein Konto), offene Reservierungen
zählen mit; Reservierung, Idempotenz und Mindestabstand (5 s) atomar in `lg_reserve_provider_run`.
Rechenbeispiel (Einordnung, kein Budgetvorschlag): 54 Pilot-Kombinationen. Keywords je Standort ein
Task — 9 Orte als eigene Standorte = 9 × 0,09 = 0,81 USD, ein gemeinsamer Standort = 0,09 USD; dazu
108 SERP-Abfragen Desktop/Mobil bei `depth` 10 = 108 × 0,002 = 0,216 USD.
