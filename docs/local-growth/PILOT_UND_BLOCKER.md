# SYNC Local Growth Engine — Pilot (§28), Blocker, Entscheidungen

## Pilot-Auswahlverfahren

Kandidaten: Leistungen Entrümpelung, Haushaltsauflösung, Gebäudereinigung, Gartenpflege, Dachreinigung,
Schädlingsbekämpfung × Orte Sonneberg, Saalfeld, Suhl, Erfurt, Jena, Coburg, Ilmenau, Meiningen, Kassel
(= 54 Kombinationen, `pilotRegion` in `catalog.ts`).

1. Suchvolumen, CPC, Trend je Kombination (Provider, Budget-Limit).
2. SERP Desktop + Mobil je Kombination; Wettbewerb, Verzeichnisanteil (nur Indikator), Inhaltslücken.
3. Partnerverfügbarkeit (Recherche ohne Kontaktaufnahme).
4. `scoreOpportunity` + Gates; nur Klasse A/B mit erteilten Gates.
5. Rechner mit belegten Werten; Owner wählt den Pilot.

**Ergebnis heute: keine Pilotauswahl.** Ohne reale Daten wäre jede Auswahl geraten (Masterprompt:
„nicht aufgrund der Beispiele aus einem Video“). Schädlingsbekämpfung ist durch Risikoflags derzeit
höchstens Klasse C. Eine Preview-Microsite folgt erst nach Auswahl.

## Blocker

| Nr. | Blocker | Wirkung |
|---|---|---|
| B-1 | Keine DataForSEO-Zugangsdaten / kein Budget | keine Marktdaten, kein Scoring mit Werten |
| B-2 | Migrationen `site_inbox`, `sync_action_approvals` nicht angewendet | kein Lead-Eingang, kein serverseitiges Approval Gate |
| B-3 | Kein CRM (`/app/crm` fehlt) | Partnerverwaltung nur als Entwurf |
| B-4 | Kein Zugriff auf Supabase-Live-Schema in dieser Sitzung | Datenmodell ungeprüft gegen Bestand |

## Entscheidungen für Dominik

- **E-LG-1** DataForSEO (oder Alternative) als Provider freigeben, Budget je Lauf und Monat festlegen,
  Zugangsdaten als Edge-Function-Secrets hinterlegen.
- **E-LG-2** Rechtliche Prüfung: Vermittlungsmodell, Lead-Weitergabe, Partnerkontakt (§ 7 UWG),
  Impressum/Datenschutz je Microsite — wer prüft, wann gilt das Gate „freigegeben“?
- **E-LG-3** Geschäftsmodelle für den Pilot (Lead-Verkauf, Miete, Provision); Preise erst danach
  (nur über `shared/pricing.ts` mit Einzel-Freigabe).
- **E-LG-4** Local Growth als Programm im Arbeitsbereich (`programs.ts`) oder internes Werkzeug?
- **E-LG-5** Design: Repo-Regel Hard-Edge/Security-Blue vs. Masterprompt (Bernstein, kein Blau).
- **E-LG-6** Datenmodell-Migration (Entwurf in `ARCHITEKTUR.md`) beauftragen.
- **E-LG-7** Branch-Name: Masterprompt `feat/sync-local-growth-engine`, REA-Regel `claude/…` — umsetzen wie gewählt?
