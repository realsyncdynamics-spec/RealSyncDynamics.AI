---
name: realsync-code-recovery
description: Recovery — vorhandenen RealSync-Code in Hauptrepo, Branches, offenen PRs und Alt-Repos finden, Herkunft und Duplikate bestimmen, Kandidaten für Übernahme ins Hauptrepo melden. Nur lesend.
---

# Code Recovery

Umfasst project-discovery, repository-intelligence, git-archaeology, duplicate-detection und dependency-mapping.
**Nur lesend.** Originale bleiben, nichts wird gelöscht, verschoben oder überschrieben.

## Eingaben
- `bereich` (optional): Pfad oder Fähigkeit (z. B. `voice`, `builder`); leer = Übersicht
- `repos` (optional): weitere Repos `owner/name`; Standard nur Hauptrepo

## Ablauf
1. **Hauptrepo:** Bereich per `rg`/`ls` erfassen (kein Root-Glob, keine gesperrten Pfade aus `.claude/README.md`).
   Status aus `src/product/implementation-status.ts`; tote Kandidaten aus `npm run check:dead` (nur Kandidaten, kein Löschbeleg).
2. **Branches/PRs:** `git ls-remote --heads origin`; offene PRs per `gh pr list --state open`.
   Geparkte Branches mit Bezug zum Bereich nennen (Name, letzter Commit, Datum).
3. **Alt-Repos** (nur genannte): `git clone --depth 1` in eigenes leeres Verzeichnis außerhalb des Repos,
   Code nie ausführen, kein `npm install`. Struktur, Stack, letzte Aktivität erfassen.
4. **Duplikate:** gleiche Fähigkeit an mehreren Orten (Hauptrepo ↔ Branch ↔ Alt-Repo) gegenüberstellen.
5. **Abhängigkeiten:** Einbindung im Hauptrepo (Route in `src/App.tsx`, Edge Function, Tabelle) je Fund.
6. **Bewerten** je Fund: `ÜBERNEHMEN` · `VERGLEICHEN` · `REFERENZ` · `VERWERFEN?` (nur Vorschlag).

## Ausgaben
- `funde`: Ort · Fähigkeit · Stack · letzte Änderung · eingebunden ja/nein · Bewertung
- `duplikate`: Fähigkeit · Orte · kanonischer Kandidat mit Begründung
- `luecken`: nicht geprüfte Quellen (fehlender Zugriff, nicht genannte Repos)

## Regeln
- Keine destruktiven Git-Befehle, kein Push in Alt-Repos, kein Archivieren (Gate-Entscheidung Dominik).
- Ungeprüfte Quellen als `NICHT GEPRÜFT`, nie als „nicht vorhanden“.
- Keine Secrets aus `.env*` oder Konfigurationen in den Bericht übernehmen.
