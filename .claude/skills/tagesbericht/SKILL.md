---
name: tagesbericht
description: Kurzer Tagesbericht zum Repo RealSyncDynamics.AI auf Deutsch – offene PRs, letzte Commits auf main, fehlgeschlagene Checks, Blocker und nächster Schritt in höchstens 15 Zeilen. Verwenden bei /tagesbericht, „Tagesbericht“, „Stand heute“, „was ist offen im Repo“ oder als Morgenroutine. Nur lesen.
---

# Tagesbericht

**Rechte:** nur lesen. Kein Merge, kein Push, kein Kommentar, kein Label, kein Re-Run von Checks.

## Datenquellen (in dieser Reihenfolge versuchen)

1. GitHub-MCP oder `gh api` (REST; GraphQL ist in Claude-Code-Sitzungen gesperrt).
2. Fehlt beides: nur lokale Git-Daten (`git log origin/main`) und im Bericht vermerken,
   dass PRs und Checks nicht abrufbar waren. Nichts schätzen oder erfinden.

Repo: `realsyncdynamics-spec/RealSyncDynamics.AI`, Basis-Branch `main`.

## Ablauf

1. **Offene PRs:** `gh api 'repos/realsyncdynamics-spec/RealSyncDynamics.AI/pulls?state=open&per_page=30'`
   → Nummer, Titel, Draft ja/nein, Alter in Tagen.
2. **Letzte Commits auf main:** `gh api 'repos/realsyncdynamics-spec/RealSyncDynamics.AI/commits?sha=main&per_page=5'`
   → Kurz-SHA und erste Zeile der Nachricht.
3. **Fehlgeschlagene Checks:** für den Head von `main` und für jeden offenen Nicht-Draft-PR
   `gh api repos/realsyncdynamics-spec/RealSyncDynamics.AI/commits/<sha>/check-runs`
   → nur `conclusion` = `failure`, `timed_out` oder `action_required`.
4. **Blocker bestimmen:** roter Check auf `main`, roter Check auf einem Nicht-Draft-PR,
   Nicht-Draft-PR älter als 7 Tage ohne Bewegung.
5. **Nächsten Schritt** wählen: genau eine konkrete Handlung, die den wichtigsten Blocker
   löst – oder, ohne Blocker, den ältesten prüfbereiten PR nennen.

## Ausgabe (max. 15 Zeilen, Deutsch)

```
Tagesbericht <TT.MM.JJJJ>
Blocker: <Anzahl> – <kurz, wichtigster zuerst> | keine
Offene PRs: <Anzahl> (davon <n> Draft)
  #<nr> <Titel gekürzt> · <Draft/bereit> · <n> Tage
Letzte Commits auf main:
  <sha> <Nachricht gekürzt>
Rote Checks: <Check-Name> auf <main | #PR> | keine
Nächster Schritt: <eine konkrete Handlung>
Quelle: <gh api | GitHub-MCP | nur lokal (PRs/Checks nicht abrufbar)>
```

- Höchstens 5 PRs und 3 Commits listen; Rest als „+<n> weitere“.
- Nur Werte nennen, die tatsächlich abgefragt wurden. Unklares als „unbekannt“ kennzeichnen.
- Keine Merge- oder Deploy-Empfehlung als erledigt darstellen: Merge und Deploy entscheidet Dominik.
