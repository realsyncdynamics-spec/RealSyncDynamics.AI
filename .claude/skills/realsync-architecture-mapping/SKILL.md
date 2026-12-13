---
name: realsync-architecture-mapping
description: Architektur — Zielarchitektur in Requirement-IDs zerlegen und gegen den Code abgleichen (Coverage-Matrix), kanonische Implementierung je Anforderung bestimmen. Ohne Zielarchitektur-Datei BLOCKED.
---

# Architecture Mapping

Umfasst canonical-selection und architecture-validation.

## Eingaben
- `zielarchitektur` (Pflicht): Pfad zur freigegebenen Zielarchitektur (Markdown)
- `recovery` (optional): Bericht aus `realsync-code-recovery`

## Voraussetzung
Fehlt `zielarchitektur` oder ist sie nicht von Dominik freigegeben → Status `BLOCKED`, Abbruch.
Keine Zielarchitektur aus vorhandener Doku ableiten, außer Dominik verlangt es ausdrücklich;
dann jede Zeile `VORLÄUFIG` markieren und Quelle nennen.

## Ablauf
1. Anforderungen nummerieren: `REQ-<BEREICH>-<NN>` (z. B. `REQ-VOICE-03`), Quelle = Abschnitt der Datei.
2. Je Anforderung Code suchen (`rg`, Routen in `src/App.tsx`, `supabase/functions/`, `apps/`).
3. Status setzen: `VORHANDEN` · `NICHT VERBUNDEN` · `TEILWEISE` · `FEHLT` · `WIDERSPRUCH` · `BLOCKIERT` · `VERIFIZIERT`.
   `VERIFIZIERT` nur mit ausgeführtem Test (Befehl + Ergebnis).
4. Bei mehreren Implementierungen kanonischen Kandidaten wählen: eingebunden > getestet > Tenant-/RLS-konform > neuer.
5. Widersprüche Zielarchitektur ↔ Code ↔ `AGENTS.md` melden, nicht auflösen.

## Ausgaben
- `matrix` in `docs/reconstruction/coverage-matrix.md`: REQ-ID · Anforderung · Status · Codeverweis · Test · Kanon
- `widersprueche`: REQ-ID · Quelle A · Quelle B
- `naechste`: höchstens 3 REQ-IDs als Arbeitspaket-Kandidaten, Priorität nach K6

## Regeln
Keine Codeänderung durch diesen Skill. Jede spätere Neuentwicklung braucht eine REQ-ID.
