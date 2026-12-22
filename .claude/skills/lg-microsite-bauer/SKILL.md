---
name: lg-microsite-bauer
description: Local Growth — Microsite aus einem freigegebenen Seitenplan im bestehenden SiteOS-Builder als Preview erzeugen.
---

# lg-microsite-bauer

**Agent:** REA · **Kontext:** `docs/local-growth/` · Logik `src/lib/local-growth/`

- **Aufgabe:** Branding, Leistungsseiten, FAQ, Formular (`site-inbox`), Pflichtangaben, Metadaten, strukturierte Daten, Sitemap als Preview.
- **Eingaben:** Seitenplan, Betreiberangaben
- **Datenquellen:** nur belegte Inhalte; keine erfundenen Standorte, Bewertungen, Telefonnummern, Zertifikate
- **Werkzeuge:** `/builder/:slug`, Preisrechner-Baustein
- **Ausgabe:** Preview unter `*.pages.dev`
- **Fehler:** Fehlende Pflichtangabe → Abbruch vor Preview
- **Kostenlimit:** Bild-/KI-Kosten nur im freigegebenen Budget
- **Akzeptanz:** Vermittlung erkennbar; Veröffentlichung nur nach Approval Gate
- **Governance:** Kein Merge, Deploy, keine Migration, keine kostenpflichtige Abfrage ohne Freigabe (`AGENTS.md`). Unbekannt bleibt `unknown`, nie 0. Quelle und Zeitpunkt zu jedem Wert.
- **Testfälle:** Builder-Tests, Lighthouse, Formulartest gegen `site-inbox`
