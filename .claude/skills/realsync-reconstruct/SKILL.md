---
name: realsync-reconstruct
description: Master-Orchestrator Wiederaufbau — Bestand sichern, Skills inventarisieren, Recovery- und Architektur-Skills in fester Reihenfolge ausführen, ein Arbeitspaket an REA übergeben. Nur manueller Start per /realsync-reconstruct.
disable-model-invocation: true
---

# RealSync Reconstruction (Orchestrator)

Startet einen **Wiederaufbau-Lauf**. Orchestriert vorhandene Skills, baut selbst keinen Code.
Es gelten `AGENTS.md`, `CLAUDE.md` und der REA-Loop (`.claude/agents/rea.md`); dieser Skill verschärft, lockert nie.

## Eingaben
- `ziel` (optional): Bereich oder Anforderungs-ID; leer = vollständige Bestandsaufnahme
- `zielarchitektur` (optional): Pfad zur Zielarchitektur; ohne Datei bleibt Schritt 4 `BLOCKED`

## Ablauf
1. **Run-ID** `rr-YYYYMMDD-HHMM` vergeben. Zustand in `docs/reconstruction/runs/<run-id>.md`.
2. **Skill-Inventar:** `.claude/skills/`, `.claude/agents/`, `.claude/commands/` per `ls` erfassen;
   je benötigter Fähigkeit klassifizieren: `EXISTING` · `REUSE` · `EXTEND` · `CREATE` · `CONFLICT` · `BLOCKED`.
   Neuen Skill nur bei `CREATE` und nur über den offiziellen `skill-creator`; vorher fragen.
3. **Recovery:** Skill `realsync-code-recovery` ausführen (lesend).
4. **Architektur:** Skill `realsync-architecture-mapping` mit `zielarchitektur`; ohne Datei `BLOCKED` melden, weiter mit 5.
5. **Auswahl:** genau **ein** Arbeitspaket mit Architekturbezug vorschlagen (Requirement-ID oder Recovery-Fund).
6. **Übergabe:** nach Freigabe durch Dominik an REA (`/rea`); Prüfung über `aios-pr-review`,
   `aios-security-audit` (Auth/Edge/Migration), `realsync-browser-testing` (UI), `aios-release-readiness` (vor Merge).
7. **Bericht** nach Ausgabevertrag, Run-Datei aktualisieren.

## Pipelines (Abhängigkeitsmodell, unabhängige Schritte parallel)
- Recovery: `realsync-code-recovery` → `realsync-architecture-mapping` → REA → `aios-pr-review`
- Dashboard/UI: REA → `aios-dashboard-review` → `realsync-browser-testing` → `aios-security-audit`
- Release: `aios-release-readiness` → `realsync-browser-testing` → Freigabe Dominik

## Loop-Grenzen
- Höchstens 3 Reparaturversuche je Fehlerklasse, nie identische Aktion wiederholen.
- Ein Arbeitspaket pro Sitzung. Kein `npm install`/`npm ci` ohne Einzel-Freigabe.
- Stopp bei fehlender Berechtigung, Budget-, Sicherheits- oder Tenant-Risiko → eskalieren, unabhängige Arbeit fortsetzen.

## Ausgaben
- `run`: Run-ID, Ziel, verwendete Skills, Iterationen
- `inventar`: Fähigkeit · Klasse · Quelle
- `vorschlag`: ein Arbeitspaket mit Requirement-Bezug und Abnahmekriterien
- `blocker`: Ursache · betroffene Aktion · nötige Freigabe

## Verboten
Merge, Deploy, Rebase, Force-Push, Migrationen, Löschen von Dateien/Branches/Repos, Schreiben auf
Supabase/Stripe/Cloudflare, Secrets im Bericht, erfundene Ergebnisse.
