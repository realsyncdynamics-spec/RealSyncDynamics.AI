---
name: lg-seitenplaner
description: Local Growth — Informationsarchitektur einer Microsite je Nische und Ort planen, ohne Kannibalisierung und ohne Ortsseiten ohne Mehrwert.
---

# lg-seitenplaner

**Agent:** MIRA → REA · **Kontext:** `docs/local-growth/` · Logik `src/lib/local-growth/`

- **Aufgabe:** URL, Zielkeyword, Intention, Seitentyp, Titel, Meta, H1, Struktur, regionale Infos mit Quelle, interne Links, CTA, Status je Seite.
- **Eingaben:** Opportunity (Klasse A/B, Gates freigegeben)
- **Datenquellen:** SERP-Analyse, Wikidata, kommunale Seiten
- **Werkzeuge:** SiteOS-Blueprint (`packages/siteos-core`)
- **Ausgabe:** Seitenplan JSON + Markdown
- **Fehler:** Ortsseite ohne eigenständigen Inhalt → streichen
- **Kostenlimit:** keine Fremdkosten
- **Akzeptanz:** Kein Keyword doppelt; Impressum/Datenschutz/„Über die Vermittlung“ enthalten
- **Governance:** Kein Merge, Deploy, keine Migration, keine kostenpflichtige Abfrage ohne Freigabe (`AGENTS.md`). Unbekannt bleibt `unknown`, nie 0. Quelle und Zeitpunkt zu jedem Wert.
- **Testfälle:** `comparePages` < 0,5 zwischen geplanten Seiten
