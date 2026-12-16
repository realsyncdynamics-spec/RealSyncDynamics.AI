---
name: lg-local-seo-audit
description: Local Growth — Microsite oder Seitenplan auf Inhaltsqualität, Doorway- und Scaled-Content-Risiken sowie Technik prüfen.
---

# lg-local-seo-audit

**Agent:** MIRA + NOVA · **Kontext:** `docs/local-growth/` · Logik `src/lib/local-growth/`

- **Aufgabe:** Ähnlichkeit (auch projektübergreifend), Keyword Stuffing, Faktenquellen, Canonicals, strukturierte Daten, Core Web Vitals.
- **Eingaben:** Seitentexte, URLs
- **Datenquellen:** `src/lib/local-growth/quality.ts`, Lighthouse, Google-Spam-Richtlinien
- **Werkzeuge:** `comparePages`
- **Ausgabe:** Befundliste mit Risiko `niedrig/erhöht/hoch`
- **Fehler:** —
- **Kostenlimit:** keine
- **Akzeptanz:** Kein Paar „hoch“; Hinweis: Werte sind Indikatoren, keine Konformitätsgarantie
- **Governance:** Kein Merge, Deploy, keine Migration, keine kostenpflichtige Abfrage ohne Freigabe (`AGENTS.md`). Unbekannt bleibt `unknown`, nie 0. Quelle und Zeitpunkt zu jedem Wert.
- **Testfälle:** `quality`-Tests
