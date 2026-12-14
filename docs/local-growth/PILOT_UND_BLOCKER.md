# SYNC Local Growth Engine — Pilot (§28), Blocker, Entscheidungen

## Pilot-Auswahlverfahren

Kandidaten: Leistungen Entrümpelung, Haushaltsauflösung, Gebäudereinigung, Gartenpflege, Dachreinigung,
Schädlingsbekämpfung × Orte Sonneberg, Saalfeld, Suhl, Erfurt, Jena, Coburg, Ilmenau, Meiningen, Kassel
(= 54 Kombinationen, `pilotRegion` in `catalog.ts`).

1. Suchvolumen, CPC, Trend je Kombination (Provider, Budget-Limit).
2. SERP Desktop + Mobil je Kombination; Wettbewerb, Verzeichnisanteil (nur Indikator), Inhaltslücken.
3. Partnerverfügbarkeit (Recherche ohne Kontaktaufnahme).
4. `scoreOpportunity` + Gates; nur Klasse A/B mit erteilten Gates.
5. Rechner mit belegten Werten; Owner wählt den Pilot.

**Ergebnis heute: keine Pilotauswahl.** Ohne reale Daten wäre jede Auswahl geraten (Masterprompt:
„nicht aufgrund der Beispiele aus einem Video“). Schädlingsbekämpfung ist durch Risikoflags derzeit
höchstens Klasse C. Eine Preview-Microsite folgt erst nach Auswahl.

## Blocker

| Nr. | Blocker | Wirkung |
|---|---|---|
| B-1 | S-3 implementiert, nicht aktiv: Migration nicht angewendet, Function nicht deployt, Secrets (Zugangsdaten, Budgetbeträge) nicht gesetzt | keine Marktdaten, kein Scoring mit Werten |
| B-2 | Migrationen `site_inbox`, `sync_action_approvals` nicht angewendet | kein Lead-Eingang, kein serverseitiges Approval Gate |
| B-3 | Kein CRM (`/app/crm` fehlt) | Partnerverwaltung nur als Entwurf |
| B-4 | Kein Zugriff auf Supabase-Live-Schema in dieser Sitzung | Datenmodell ungeprüft gegen Bestand |

## Slices

- **S-2 DataForSEO-Adapter — erledigt (implementiert, nicht produktiv angebunden):** injizierter
  `fetch`-Transport, Keywords Data (Batching bis 1.000 Keywords je Request, Validierung ohne stilles Kürzen),
  SERP Desktop/Mobil getrennt, Laufzeitvalidierung, HTTP- und Task-Status getrennt, Timeout, Retry nur bei
  429/5xx/Netzfehler, Drossel, Budgetreservierung vor dem Aufruf und Abrechnung mit `cost`. Tests nur mit
  Mock-Transport (`test/local-growth/dataforseo-adapter.test.ts`). Keine echten Aufrufe.
- **S-3 Edge Function + Persistenz — implementiert, nicht aktiv (gestapelt auf S-2):** Function
  `local-growth-provider` (JWT, Plattform-Operator, Mandant aus `memberships`, Not-Aus, Secrets/Budget aus
  der Konfiguration), Migration `20261214130000_local_growth_provider_runs.sql` (Läufe, Keyword-Messwerte,
  SERP-Snapshots, RLS, Reservierung/Abrechnung atomar) mit Rollback; Tests mit Mock-Transport und Test-DB.
  Inbetriebnahme: `BETRIEB.md`.
- **S-4 Integration SiteOS / `site-inbox`:** Seitenplan → Blueprint, Formular → `site_inquiries`;
  setzt die P1-01-Freigaben (Migration, Deploy, Turnstile) voraus.

## Abnahme

Lokale Prüfungen dieser Sitzung sind `TEILWEISE` (separate Testumgebung). Abnahme nur mit grüner CI
am jeweiligen Head des PRs und Owner-Freigabe; Merge ≠ Deploy.

## Entscheidungen für Dominik

- **E-LG-1 — freigegeben 14.12.2026:** DataForSEO als Provider, Zugang und Budget. Offen: Budgetbeträge
  (`LG_BUDGET_RUN_USD`, `LG_BUDGET_MONTH_USD`) und Zugangsdaten setzt Dominik selbst als Secrets.
- **E-LG-2** Rechtliche Prüfung: Vermittlungsmodell, Lead-Weitergabe, Partnerkontakt (§ 7 UWG),
  Impressum/Datenschutz je Microsite — wer prüft, wann gilt das Gate „freigegeben“?
- **E-LG-3** Geschäftsmodelle für den Pilot (Lead-Verkauf, Miete, Provision); Preise erst danach
  (nur über `shared/pricing.ts` mit Einzel-Freigabe).
- **E-LG-4** Local Growth als Programm im Arbeitsbereich (`programs.ts`) oder internes Werkzeug?
- **E-LG-5** Design: Repo-Regel Hard-Edge/Security-Blue vs. Masterprompt (Bernstein, kein Blau).
- **E-LG-6 — freigegeben 14.12.2026 (Bau):** Migration im PR gebaut und in CI validiert. Anwenden auf
  Produktion ist ein eigener Schritt nach Merge (Merge auf `main` löst `db push` aus → Deploy-Freigabe nötig).
- **E-LG-7** Branch-Name: Masterprompt `feat/sync-local-growth-engine`, REA-Regel `claude/…` — umsetzen wie gewählt?
- **E-LG-8 — freigegeben 14.12.2026:** Preise bestätigt (Keywords Live 0,09 USD je Task, SERP Live
  0,002 USD je 10 Ergebnisse); Quellen und Abrufdatum in `API_KOSTEN.md`, im Code `DATAFORSEO_PRICE_EVIDENCE`.
- **E-LG-9 (offen, Freigabe Dominik — Workflow-Änderung):** `deploy.yml`-Pfadfilter und
  `scripts/ops/plan-edge-deploy.mjs` kennen Laufzeit-Imports aus `src/lib/local-growth/` nicht; Änderungen
  dort deployen `local-growth-provider` nicht automatisch. Optionen: Pfadfilter + Abhängigkeitsgraph um
  `src/`-Imports erweitern, oder Adapter nach `supabase/functions/_shared/` verlagern (mit Drift-Check).
  Bis dahin manueller `workflow_dispatch` (`BETRIEB.md`).

