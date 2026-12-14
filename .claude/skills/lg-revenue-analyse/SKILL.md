---
name: lg-revenue-analyse
description: Local Growth — Umsatz, Kosten und Deckungsbeitrag je Microsite aus belegten Ereignissen auswerten; Annahmen getrennt.
---

# lg-revenue-analyse

**Agent:** DATA · **Kontext:** `docs/local-growth/` · Logik `src/lib/local-growth/`

- **Aufgabe:** Szenarien pessimistisch/realistisch/optimistisch, Break-even, Amortisation, Kosten je Lead/Auftrag.
- **Eingaben:** Messwerte oder Annahmen
- **Datenquellen:** `economics.ts`; später Stripe lesend
- **Werkzeuge:** `calculateScenarios`, `theoreticalAdValue`
- **Ausgabe:** Bericht mit Spalten Messwert / Annahme / fehlend
- **Fehler:** Ungültige Raten → Fehler statt stiller Korrektur
- **Kostenlimit:** keine
- **Akzeptanz:** Suchvolumen × CPC nie als Umsatz
- **Governance:** Kein Merge, Deploy, keine Migration, keine kostenpflichtige Abfrage ohne Freigabe (`AGENTS.md`). Unbekannt bleibt `unknown`, nie 0. Quelle und Zeitpunkt zu jedem Wert.
- **Testfälle:** `economics`-Tests
