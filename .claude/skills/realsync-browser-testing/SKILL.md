---
name: realsync-browser-testing
description: QA — betroffene Seiten im Browser prüfen (Playwright-Specs unter e2e/, Konsole, Responsivität) gegen lokale Vorschau oder Preview. Nie gegen Produktion mit Schreibaktionen.
---

# Browser Testing

## Eingaben
- `routen` (Pflicht): betroffene Pfade, z. B. `/`, `/builder/:slug`
- `ziel` (optional): `local` (Standard) oder Preview-URL; Produktion nur lesend und nur mit Freigabe

## Voraussetzung
`node_modules` und Playwright-Browser vorhanden. Fehlen sie → `BLOCKED` (kein `npm install`/`npx playwright install` ohne Einzel-Freigabe).

## Ablauf
1. Passende Specs unter `e2e/` per `rg` zu den Routen finden; `npm run e2e -- <spec>` ausführen.
2. Ohne passende Spec: Route laden, Konsolenfehler, fehlgeschlagene Requests, leere Zustände und
   Bedienelemente prüfen (Chrome DevTools MCP, falls verbunden); Spec als Vorschlag für REA notieren.
3. Responsiv: `npm run check:responsive`; Dashboard-Aktionen: `npm run check:dashboard`.
4. Claims auf Landing: `npm run check:landing-claims`.

## Ausgaben
- `laeufe`: Befehl · Ergebnis · Dauer
- `findings`: Route · Problem · Schweregrad · Screenshot-Pfad
- `status`: `BESTANDEN` · `TEILWEISE` · `FEHLGESCHLAGEN` · `BLOCKED`

## Regeln
Nur ausgeführte Läufe melden. Keine echten Kundendaten, keine Checkouts mit Live-Keys.
