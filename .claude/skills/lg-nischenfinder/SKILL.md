---
name: lg-nischenfinder
description: Local Growth — Leistung-Ort-Kombinationen mit echten Keyword-Daten erheben und als Messwerte mit Herkunft speichern. Ohne Provider-Freigabe nur Status melden.
---

# lg-nischenfinder

**Agent:** MIRA mit ATLAS-Daten · **Kontext:** `docs/local-growth/` · Logik `src/lib/local-growth/`

- **Aufgabe:** Für Leistungen × Orte aus `src/lib/local-growth/catalog.ts` Suchvolumen, Saisonalität, CPC, Anzeigenwettbewerb, Keyword Difficulty, Suchintention erheben.
- **Eingaben:** `services` (IDs, Standard: alle 48), `cities` (IDs, Standard: alle 42), `budgetEur` (Pflicht für Abfragen)
- **Datenquellen:** DataForSEO Keywords Data/Labs (`providers/dataforseo.ts`), später GSC; Kosten `docs/local-growth/API_KOSTEN.md`
- **Werkzeuge:** `buildKeywordCombinations`, `DataForSeoAdapter` (nur serverseitig)
- **Ausgabe:** Tabelle je Kombination: Wert oder `unbekannt`, Quelle, `collectedAt`, Qualität
- **Fehler:** `blocked_missing_credentials` / `budget_exceeded` → Status melden, keine Ersatzwerte
- **Kostenlimit:** Kein Lauf ohne `budgetEur > 0`; Abbruch bei Erreichen
- **Akzeptanz:** 2.016 Kombinationen eindeutig; kein Wert ohne Quelle; CPC nie als Lead-Preis ausgewiesen
- **Governance:** Kein Merge, Deploy, keine Migration, keine kostenpflichtige Abfrage ohne Freigabe (`AGENTS.md`). Unbekannt bleibt `unknown`, nie 0. Quelle und Zeitpunkt zu jedem Wert.
- **Testfälle:** `test/local-growth/local-growth.test.ts` (catalog, providers)
