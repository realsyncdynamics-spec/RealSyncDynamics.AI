# SYNC Local Growth Engine — Zielarchitektur, Datenmodell (Entwurf)

Grundsatz: Wiederverwendung statt Neubau (`AGENTS.md`). Ist-Zustand: `IST_ZUSTAND.md`.

## Bausteine

| Stufe | Baustein | Umsetzung | Status |
|---|---|---|---|
| Niche/Local SEO Intelligence | Katalog, Kombinationen, Scoring | `src/lib/local-growth/{catalog,scoring}.ts` | implementiert; Unit-Tests lokal `TEILWEISE`, maßgeblich CI am Head |
| Wirtschaftlichkeit | Rechner §18, Szenarien | `src/lib/local-growth/economics.ts` | implementiert; Tests lokal `TEILWEISE` |
| Datenquellen | Provider-Schnittstelle, DataForSEO-Adapter | `src/lib/local-growth/providers/` — nur serverseitig (Edge Function), Zugangsdaten als Function-Secrets | **implementiert, nicht aktiv** (S-2 Adapter, S-3 Edge Function `local-growth-provider` + Migration `lg_*`): Migration nicht angewendet, Function nicht deployt, Secrets nicht gesetzt; Tests mit Mock-Transport und Test-DB |
| Seitenplaner / Microsite Factory | SiteOS-Blueprint je Nische × Ort | `packages/siteos-core`, `/builder/:slug` | nicht begonnen, **keine Integration** in diesem PR |
| Inhaltsqualität | Shingle-Jaccard, Doorway-Hinweis | `src/lib/local-growth/quality.ts` | implementiert (Indikator, keine Garantie) |
| Lead Engine | Formular → `site-inbox` → `site_inquiries` | vorhanden, nicht in Betrieb | **nicht integriert** in diesem PR; Inbetriebnahme = P1-01-Freigaben |
| Freigaben / Kill Switch | `sync_action_approvals`, `set_sync_agent_paused` | vorhanden, nicht angewendet | Approval Gate für Veröffentlichung/Kontakt |
| Partner-CRM, Verträge, Abrechnung | fehlt; Stripe nur nach Freigabe | — | E-LG-3 |
| Oberfläche | `/app/local-growth` hinter `AppGate` + `GovernanceBrowserShell` | `src/features/local-growth/LocalGrowthPage.tsx` | Vorschau |

Ablauf (Zielbild, §26): Branche/Region → Provider-Job (Edge Function, Budget-Limit, Audit) →
`keyword_research`/`serp_snapshots` → Scoring → Rechner → Owner wählt Pilot → SiteOS-Blueprint →
Qualitätsprüfung → Preview (`*.pages.dev`) → **Freigabe** → Veröffentlichung → `site-inbox` → Partner.
Keine Stufe veröffentlicht, kontaktiert oder bucht ohne Approval Gate.

## Datenmodell (Entwurf; `lg_provider_runs`, `lg_keyword_metrics`, `lg_serp_snapshots` als Migration in S-3)

Alle Tabellen `tenant_id NOT NULL`, RLS: Lesen Mitglieder (`is_tenant_member`), Schreiben nur
Edge Functions (service_role) bzw. `is_tenant_writer`; Mandant nie aus Request-Body.

| Tabelle | Zweck | Pflichtfelder (Auszug) |
|---|---|---|
| `lg_keyword_metrics` | Messwerte je Keyword/Ort (S-3) | `run_id, keyword, location_code/location_name, search_volume, cpc_usd, competition, competition_index NULL = unbekannt, monthly_searches, source, collected_at` |
| `lg_serp_snapshots` | SERP je Gerät (S-3) | `run_id, keyword, location_*, device, depth, items jsonb, check_url, source, collected_at` |
| `lg_opportunities` | Scoring-Ergebnis | `service_id, city_id, score_min, score_max, coverage, class, reasons jsonb, weights jsonb` |
| `lg_gate_reviews` | rechtliche/technische Prüfung | `opportunity_id, gate, state, reviewer, note, decided_at` |
| `lg_provider_runs` | Kosten-/Budget-Nachweis (S-3) | `provider, endpoint, status, reserved_usd, cost_usd, cost_basis, request_hash, started_at, finished_at, error_code` (USD, Abrechnungswährung) |
| `lg_partners`, `lg_contact_permissions` | Partner + Kontaktberechtigung/Widerspruch | `legal_basis, objection_at` |
| `lg_agreements`, `lg_revenue_events` | Miete/Provision/Lead-Verkauf | erst nach E-LG-3 |

Leads: bestehende `site_inquiries` + Zuordnungstabelle (`lead_assignments`), keine zweite Lead-Tabelle.
Wert `NULL` + `state = 'unknown'` statt 0 (gleiche Regel wie `types.ts`). Scoring-Ergebnis `INSUFFICIENT`
(„Daten unzureichend“) ist ein eigener Zustand, nicht Klasse D.

## Agenten

Zuständigkeit: ATLAS (externe Recherche), MIRA (SEO), REA (Umsetzung),
NOVA (Governance-Gates), DATA (Wirtschaftlichkeit). Skills: `.claude/skills/lg-{nischenfinder,standortanalyse,serp-analyse,seitenplaner,microsite-bauer,local-seo-audit,microsite-expansion,partnerfinder,lead-management,rank-and-rent,revenue-analyse}` (Präfix `lg-` = gezielte Ausnahme in `.gitignore`; `aios-*` bleibt dem AI-OS-Register `packages/ai-os-core/src/skills.ts` vorbehalten).
