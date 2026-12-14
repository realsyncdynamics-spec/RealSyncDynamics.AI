---
name: lg-microsite-expansion
description: Local Growth — eine bewährte Microsite evidenzbasiert auf weitere Orte oder Leistungen erweitern (§27).
---

# lg-microsite-expansion

**Agent:** DATA → REA · **Kontext:** `docs/local-growth/` · Logik `src/lib/local-growth/`

- **Aufgabe:** Erweiterung nur mit eigenen wirtschaftlichen, redaktionellen und technischen Akzeptanzkriterien.
- **Eingaben:** Bestehende Microsite, Messwerte (Leads, Umsatz, Rankings)
- **Datenquellen:** `site_inquiries`, GSC
- **Werkzeuge:** `scoreOpportunity`, `calculateEconomics`
- **Ausgabe:** Erweiterungsvorschlag mit Begründung
- **Fehler:** Keine belegten Ergebnisse der Ausgangsseite → keine Erweiterung
- **Kostenlimit:** wie Nischenfinder
- **Akzeptanz:** Höchstens 3 neue Standorte je Phase 2
- **Governance:** Kein Merge, Deploy, keine Migration, keine kostenpflichtige Abfrage ohne Freigabe (`AGENTS.md`). Unbekannt bleibt `unknown`, nie 0. Quelle und Zeitpunkt zu jedem Wert.
- **Testfälle:** Szenarienrechnung mit Messwerten
