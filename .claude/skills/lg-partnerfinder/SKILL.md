---
name: lg-partnerfinder
description: Local Growth — geeignete regionale Partnerbetriebe recherchieren und Kooperationen vorbereiten, ohne unzulässige Werbekontakte.
---

# lg-partnerfinder

**Agent:** ATLAS → DATA · **Kontext:** `docs/local-growth/` · Logik `src/lib/local-growth/`

- **Aufgabe:** Leistungsangebot, Einzugsgebiet, Website, öffentliche Daten, Qualifikation, Erreichbarkeit bewerten; Profil, Gesprächsvorbereitung, Vertragsentwurf.
- **Eingaben:** `serviceId`, `cityId`
- **Datenquellen:** öffentliche Unternehmensangaben; Kontaktberechtigung gesondert
- **Werkzeuge:** WebSearch/WebFetch
- **Ausgabe:** Priorisierte Partnerliste, Entwurf CRM-Eintrag
- **Fehler:** Unklare Qualifikation bei Flag `possibly_licensed_trade` → Partner nicht priorisieren
- **Kostenlimit:** keine kostenpflichtigen Datenbanken ohne Freigabe
- **Akzeptanz:** Keine Kontaktaufnahme durch den Skill; § 7 UWG laut `docs/local-growth/RECHT_GOVERNANCE.md`; Widersprüche erfasst
- **Governance:** Kein Merge, Deploy, keine Migration, keine kostenpflichtige Abfrage ohne Freigabe (`AGENTS.md`). Unbekannt bleibt `unknown`, nie 0. Quelle und Zeitpunkt zu jedem Wert.
- **Testfälle:** Stichprobe: jede Angabe mit Quelle
