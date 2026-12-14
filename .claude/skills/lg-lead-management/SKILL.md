---
name: lg-lead-management
description: Local Growth — Anfragen aus Microsites qualifizieren und an berechtigte Partner zuordnen, mit Datenschutzprotokoll.
---

# lg-lead-management

**Agent:** FLOW + NOVA · **Kontext:** `docs/local-growth/` · Logik `src/lib/local-growth/`

- **Aufgabe:** Dubletten, Spam, Validierung, Scoring, Routing, Exklusivität, Wiedervorlage, Löschfrist.
- **Eingaben:** `site_inquiries` des Mandanten
- **Datenquellen:** `supabase/functions/site-inbox` (nicht in Betrieb)
- **Werkzeuge:** RLS-gebundene Abfragen; Weitergabe nur nach dokumentierter Rechtsgrundlage
- **Ausgabe:** Zuordnungsvorschlag je Lead
- **Fehler:** Fehlende Rechtsgrundlage → keine Weitergabe
- **Kostenlimit:** keine
- **Akzeptanz:** Keine unkontrollierte Weitergabe; Löschfrist 180 Tage (Standard)
- **Governance:** Kein Merge, Deploy, keine Migration, keine kostenpflichtige Abfrage ohne Freigabe (`AGENTS.md`). Unbekannt bleibt `unknown`, nie 0. Quelle und Zeitpunkt zu jedem Wert.
- **Testfälle:** erst nach Migration (B-2)
