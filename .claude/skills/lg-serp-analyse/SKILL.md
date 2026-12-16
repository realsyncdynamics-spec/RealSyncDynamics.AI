---
name: lg-serp-analyse
description: Local Growth — tatsächliche Suchergebnisse (Desktop und Mobil getrennt) je priorisiertem Keyword erfassen und bewerten.
---

# lg-serp-analyse

**Agent:** MIRA · **Kontext:** `docs/local-growth/` · Logik `src/lib/local-growth/`

- **Aufgabe:** Top 10, Anzeigen, Local Pack, Verzeichnisse, Portale, lokale Anbieter, technische Qualität und Inhaltslücken erfassen.
- **Eingaben:** `keyword`, `location`, `device`
- **Datenquellen:** DataForSEO SERP (`SerpProvider`), Lighthouse für Wettbewerberseiten
- **Werkzeuge:** `SerpProvider.serp`
- **Ausgabe:** `SerpSnapshot` mit Zeitpunkt, Standortparametern, Quelle; Wettbewerbsbewertung je Stadt
- **Fehler:** Provider blockiert → keine Bewertung
- **Kostenlimit:** Budget je Lauf
- **Akzeptanz:** Verzeichnisanteil nur als Indikator; Desktop/Mobil getrennt
- **Governance:** Kein Merge, Deploy, keine Migration, keine kostenpflichtige Abfrage ohne Freigabe (`AGENTS.md`). Unbekannt bleibt `unknown`, nie 0. Quelle und Zeitpunkt zu jedem Wert.
- **Testfälle:** Typtest `providers/types.ts`; SERP-Fixture erst mit Provider
