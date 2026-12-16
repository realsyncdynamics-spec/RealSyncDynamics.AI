# Landingpage als Arbeitsoberfläche

## Verhalten

`/app/dashboard` und `/app/studio` bleiben dieselbe geschützte Dashboard-Route.
`CommandCenterDashboard` zeigt die neue `LandingWorkspaceDashboard` vor den
bestehenden Einrichtungs- und Compliance-Details. Helle Oberflächen, Typografie,
SYNC-Maskottchen, Produktbilder und Produktrad kommen aus der vorhandenen
Landingpage. Zusätzliche Styles bleiben auf den Arbeitsbereich begrenzt.

Das Dashboard verwendet den `PRODUCTS`-Katalog der Landingpage. Auf der
Startfläche ohne `?product=` stehen Produktauswahl, Suche und wenige
Betriebs-Einstiege. Ein Produkt wird mit „Arbeitsbereich öffnen“ geöffnet;
`?product=` bleibt für direkte Links und den Login-Rücksprung erhalten.
Die Produktauswahl löst keine Generierung aus. Ein ungespeicherter Website-Prompt
bleibt beim Wechsel der Produkte im selben Mandanten erhalten.

Im Arbeitsbereich erscheinen zwei vorhandene Hauptwerkzeuge; die übrigen
Werkzeuge und Funktionslücken sind aufklappbar. Website-Projekte und der
Generator erscheinen nur in SYNC Pages; Scan und Ergebnisse nur in Insights
und Compliance. Andere Fachwerkzeuge öffnen weiterhin ihre vorhandenen
geschützten Ansichten. Der öffentliche Produktkatalog bleibt unverändert.

| Produkt | Fachlicher Arbeitsablauf |
| --- | --- |
| SYNC Pages | Landingpage auswählen oder entwerfen, im Projekteditor bearbeiten, speichern und getrennt zur Veröffentlichung freigeben. |
| App Builder | App-Projekt anlegen und Code/Vorschau bearbeiten; kein visueller Datenbank-Designer vorgetäuscht. |
| Voice | Bot auswählen, Konfiguration bearbeiten und Anfragen im bestehenden Posteingang abarbeiten. |
| Ads | Werbetexte im vorhandenen Assistenten vorbereiten; Publishing, Medienjobs und Planung sind nicht abgenommen. |
| Insights | Website prüfen und echte Befunde, Überwachung und Berichte öffnen. |
| CreatorSeal | Herkunftsregister und Prüfsummen nutzen; keine vollständige C2PA-Prüfung behaupten. |
| Compliance | Befunde, Aufgaben, Freigaben und Nachweise über vorhandene Module bearbeiten. |
| Workflow | Vorhandene Automatisierungen, Läufe und Verbindungen öffnen, nicht automatisch starten. |
| Agent OS API | Vorhandene Agenten-, Schlüssel- und API-Verwaltung nutzen; kundenbezogene MCP-Registry und SDK bleiben offen. |

## Angebundene Arbeit

- Alle 54 angekündigten Werkzeugnamen sind explizit zugeordnet: 39 bestehende
  Arbeitsbereichslinks, drei Aktionen (Website-Generator und Website-Scan in zwei
  Produkten) sowie zwölf offen bezeichnete Funktionslücken.
- Website-Generator: `buildSite` → bestehende `siteos/builder`-Function → deren
  zurückgegebener Slug → vorhandener Editor `/builder/:slug`. Keine automatische
  Veröffentlichung, keine erfundene Projekt-ID.
- Website-Check: `runScan` → bestehende `siteos/runtime-scan`-Function. Tatsächliche
  Befunde werden unmittelbar angezeigt. Historie über `listScans`; sie wird nicht
  mit der separaten Governance-Scanquelle vermischt.
- Gespeicherte Websites: `listSites` → vorhandene Projektübersicht. Fehlgeschlagene
  Abfragen sind unbekannte Daten, keine Nullwerte oder fingierten Leerzustände.
- Bots, Termine, Bestellungen, Betrieb, Freigaben, Vorfälle, Herkunftsnachweise,
  Workflow-Verwaltung und Kosten öffnen ihre bestehenden Arbeitsbereiche.
- Werkzeug-Suche umfasst alle neun Produkte. Vorbereitete Werkzeuge erklären beim
  Aufklappen ihre jeweilige Lücke.
- Studio, Browser und Terminal bleiben unter einem aufklappbaren Abschnitt
  erhalten. Erstes Öffnen mountet das Studio; Zuklappen verwirft dessen Zustand
  nicht. Mandantenwechsel erzeugen eine neue Instanz.

Die zwölf Lücken: Datenbank-Designer, GitHub-Export, produktive Bildgenerierung,
produktive Videogenerierung, Markenkit, Kampagnenplaner, Social-Inhaltskalender,
Keyword-Daten, Wettbewerbsdaten, vollständige C2PA-Prüfung, kundenbezogene
MCP-Registry und Kunden-SDK. Bestehende Teiladapter sind kein vollständiger
Kundennachweis dieser Funktionen. Der visuelle Editor gestaltet Oberflächen;
Datenanwendungen haben einen separaten Code-Pfad. Rückrufwünsche sind im
Gesprächseingang erreichbar, keine neue eigenständige Rückrufdatenbank.

## Zugriffe und Nebenwirkungen

Keine neue Benutzerverwaltung, Datenbank oder Migration. Bestehende Server-APIs
bleiben verantwortlich für Mandantenmitgliedschaft und Berechtigungen. Die
direkten Projekt-/Scanflächen laden erst mit aktivem Mandanten und bestätigter
`siteos.builder`-Freischaltung. Verlinkte Module behalten ihre vorhandenen Gates.

Die Dashboard-Instanz ist nach Mandant geschlüsselt. Antworten nach Unmount
dürfen weder navigieren noch Daten in einen anderen Arbeitsbereich übernehmen.
Parallele Klicks auf Generator und Check werden während einer Anfrage abgefangen.
Eine ältere Listenabfrage darf ein gerade erhaltenes Scanergebnis nicht ersetzen.
Die URL-Normalisierung ist Eingabehilfe; Zielvalidierung bleibt im Scanner.
Keine echten Benutzerdateien oder Kundendaten für die Prüfung verwendet.

## Ausgeführte Prüfungen und Grenzen

| Prüfung | Ergebnis |
|---|---|
| Isolierter Node-Lauf des tatsächlichen `landingWorkspaceModel.ts` | Neun Produkt-IDs, 54 Werkzeugnamen gegen AST des Landing-Katalogs, alle Werkzeug-/Ablauf-Routen gegen `src/App.tsx`, URL-Eingaben bestanden |
| TS/TSX-Parser des vorhandenen Playwright-Babels | Sechs neue/geänderte TS-/TSX-Dateien syntaktisch gültig; kein Typecheck |
| `git diff --check` | Bestanden |
| `npm run check:dashboard` | Inventar konsistent; bestehender Gesamtstand: fünf PARTIAL, ein BROKEN, ein CLIENT_ONLY. Kein vollständiger Funktionsnachweis der neuen Fläche |
| Gezieltes `npm test` | Blockiert: `vitest` fehlt |
| `npm run lint` | Blockiert: Projekt-TypeScript fehlt |
| `npm run build` | Routen-Generierung erfolgreich, dann blockiert: `vite` fehlt |
| Isolierte CSS-Layoutprüfung mit Chromium | Nicht ausgeführt: Launcher vorhanden, Browser-Binärdatei fehlt |

Status **TEILWEISE**. Regressionstests für Produktwechsel ohne Ausführung,
Prompt-Erhalt, tatsächliche API-Übergaben, Backendfehler, Freischaltung,
Mandantenwechsel und konkurrierende Listen-/Scanantworten sind ergänzt, jedoch
hier nicht ausgeführt. Vor Freigabe sind vollständige CI und Browser-Abnahme
bei Desktop, Tablet, 390 px sowie mit zwei isolierten Testmandanten erforderlich.
Produktive Provider, End-to-End-Buchungen und alle neun vollständigen Produkte
sind damit nicht als abgenommen erklärt.

Bei einem später freigegebenen Merge betreffen die Änderungen das Pages-Frontend.
Rollback: den Dashboard-Einstieg auf die vorherige Fassung zurückstellen; keine
Datenmigration erforderlich.
