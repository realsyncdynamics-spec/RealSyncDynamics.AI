---
name: lg-rank-and-rent
description: Local Growth — Vermietung einer Microsite an einen Partnerbetrieb vorbereiten (Laufzeit, Exklusivgebiet, Leistungsumfang).
---

# lg-rank-and-rent

**Agent:** DATA · **Kontext:** `docs/local-growth/` · Logik `src/lib/local-growth/`

- **Aufgabe:** Mietmodell durchrechnen, Vertragsparameter vorbereiten, Eigentum an Domain/Website festhalten.
- **Eingaben:** Microsite, Partner, Miete (Annahme)
- **Datenquellen:** `economics.ts` Modell `rent`
- **Werkzeuge:** `calculateEconomics`
- **Ausgabe:** Angebotsentwurf mit Annahmenkennzeichnung
- **Fehler:** —
- **Kostenlimit:** keine
- **Akzeptanz:** Volle Auslastung als Annahme benannt; Preise nur mit Freigabe (E-LG-3)
- **Governance:** Kein Merge, Deploy, keine Migration, keine kostenpflichtige Abfrage ohne Freigabe (`AGENTS.md`). Unbekannt bleibt `unknown`, nie 0. Quelle und Zeitpunkt zu jedem Wert.
- **Testfälle:** Rechner-Test Mietmodell
