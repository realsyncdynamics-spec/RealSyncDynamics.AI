---
name: lg-standortanalyse
description: Local Growth — Regionen nach Nachfrage, Wettbewerb und Partnerverfügbarkeit vergleichen; Thüringen und Umgebung zuerst.
---

# lg-standortanalyse

**Agent:** ATLAS → DATA · **Kontext:** `docs/local-growth/` · Logik `src/lib/local-growth/`

- **Aufgabe:** Einwohner, Haushalte, Gewerbestruktur, Erreichbarkeit, Wettbewerber und mögliche Partner je Ort ermitteln; nicht pauschal Großstädte bevorzugen.
- **Eingaben:** `cities`, `serviceId`
- **Datenquellen:** Wikidata (CC0), amtliche Statistik, OSM nur über zulässigen Zugang (Overpass-Hauptinstanz nicht kommerziell)
- **Werkzeuge:** WebSearch/WebFetch (ATLAS), `scoring.ts` Kriterium `regionalScalability`
- **Ausgabe:** Standortprofil je Ort mit Quellen
- **Fehler:** Fehlende Kennzahl → `unknown` mit Grund
- **Kostenlimit:** Nur kostenfreie Quellen ohne Freigabe
- **Akzeptanz:** Jede Zahl mit Quelle und Stand; Pilotregion aus `pilotRegion`
- **Governance:** Kein Merge, Deploy, keine Migration, keine kostenpflichtige Abfrage ohne Freigabe (`AGENTS.md`). Unbekannt bleibt `unknown`, nie 0. Quelle und Zeitpunkt zu jedem Wert.
- **Testfälle:** Stichprobe 3 Orte gegen Primärquelle
