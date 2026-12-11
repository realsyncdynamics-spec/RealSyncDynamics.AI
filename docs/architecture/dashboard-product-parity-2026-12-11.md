# Dashboard-Produktparität und digitaler Betrieb
Owner-Auftrag vom 11.12.2026. Ziel /app/dashboard; keine zweite Plattform. Bestehende Spezialrouten und Datenquellen erhalten. CRM als Unteransicht. Landingpage-Angebote sind Abnahmeumfang, keine Vorab-Live-Behauptung.

## REA-Auftragspakete (je eine Sitzung nach .claude/agents/rea.md)
| Paket | Bestand / Anknüpfung | Abnahme |
|---|---|---|
| REA-00 Produktparität | landingV3Data, implementation-status, unifiedCatalog, AppGate, Shell | Jede Landing-CTA führt nach Anmeldung/Freischaltung zum tatsächlichen Werkzeug, Backend, persistierten Ergebnis und Wiederöffnung. |
| REA-01 Website | SiteOS, /build?kind=website, /builder/:slug | Beschreibung, echter Entwurf, Editor, Speicherung, Wiederöffnung, Vorschau, genehmigter Publish mit belegter URL. |
| REA-02 App Builder | bestehender Code-/Puck-Workspace, app_builder_projects | Prompt, Projekt, echte Vorschau/Testbuild, speichern, bearbeiten, genehmigte Veröffentlichung. Auth/RLS für erzeugte Datenanwendungen. |
| REA-03 Voice/Bots | BotsView, Bot-Editor, Voice-Runtime, Inbox | Bots, Stimme, Wissen, Öffnungszeiten/Ausnahmen, Leistungen, Weiterleitung, testen, versioniert aktivieren. Kostenlimit/Not-Aus. |
| REA-04 Kalender | availability_rules, appointments, bot_appointments, appointment-book | Gemeinsame Buchungsquelle pro Betrieb/Ressource; Kalenderansicht Tag/Woche/Monat, Termin anlegen/ändern/stornieren, Arbeitszeiten, Ausnahmen, Puffer, Mitarbeiter, Ressourcen, Dauer. Atomare Reservierung, Doppelbuchungsschutz. |
| REA-05 CRM | feat/crm-dashboard-20261211 und PR #1133 (geschlossen, ungemergt) | Kontakte, Unternehmen, Pipeline, Aufgaben, Projekte, Aktivitäten, Rollen/RLS und Import/Export. Vorhandene Produktprojekte verknüpfen. |
| REA-06 Bild | AI Gateway / Image-Adapter | Prompt, Referenz, Kostenreservierung, echtes Bild, tenant-sicheres Asset, bearbeiten/exportieren. |
| REA-07 Video | Creative Studio und vorhandene Adapter | Prompt/Storyboard, Kostenfreigabe, asynchroner Job, echtes Video, Asset-Bibliothek, bearbeiten/exportieren. |
| REA-08 Social Studio | Social Orchestrator, Scheduler, Medienbibliothek | Visuelle Templates mit festen Designfeldern und änderbaren Textfeldern, Versionierung, Kanalvarianten, Vorschau, speichern. |
| REA-09 Publishing | bestehende Publisher, Scheduler, Approval Gates | OAuth je Mandant/Kanal, Entwurf, Vorschau, Freigabe exakter Revision, reale Veröffentlichung mit Provider-ID, Fehler-/Retry-/Dedupe-Status. |
| REA-10 Terminaktion | REA-03/04/05/08/09 | Tattoo-E2E unten; Buchungslink, atomarer Claim, CRM/Inbox/Benachrichtigung, Rücknahme. |
| REA-11 Restliche Landing-Angebote | Insights, CreatorSeal, Compliance, Workflow, Agent OS API | Reale Ergebnisse, Prüfpfad, Zugriff, Kostenlimits, Integrationen. |
| REA-12 Release | CI, Cloudflare, Staging, Registry | Vollständige Kundenreisen, Mobil/Tastatur, Tenant-Negativtests, Kosten-/Ausfalltests und Regression. |

## Kalender: eine Quelle, mehrere Ansichten
- Bestehendes Dashboard, keine zweite Kalender-Datenbank. Zunächst lesende Agenda aus vorhandener Bot-Terminquelle. Diese zeigt lediglich Terminanfragen, intern bestätigte und abgesagte Termine; ohne Endzeit/Verfügbarkeit keine freie Kapazität ableiten.
- appointments und bot_appointments vor Zusammenführung fachlich/technisch abgleichen; kein unkontrolliertes Kopieren. Firmen-/Standort-/Mitarbeiter-/Ressourcenbezogene Buchungslogik, Öffnungszeiten, Feiertage, Ausnahmen, Dienstleistungsdauer, Vorlauf/Puffer. Zeitzone pro Betrieb; UTC für Persistenz.
- Google Calendar und Microsoft Outlook optional je Kundenmandant autorisiert verbinden, vorhandene Adapter zuerst prüfen. Externe Events über stabile Provider-IDs zuordnen, keine Duplikate oder Konfliktüberschreibungen. Free/busy und echte Schreib-/Read-back-Nachweise; bei fehlender Verbindung ehrlich anzeigen. Interner Kalender bleibt ohne externe Verbindung nutzbar; bei externer autoritativer Ressource und Ausfall keine verbindliche Buchung.
- Kalender mit CRM, Bot-Inbox, Website-Formularen, Voice, WhatsApp, Social-Aktionen verknüpfen. Keine künstliche Bestätigung; externe Kalender-Synchronisation separat nachweisen.

## Referenzworkflow Tattoo-Studio
Eingabe: "Heute von 16 bis 18 Uhr ist ein Termin frei. Mach eine Instagram- und Facebook-Aktion mit meiner Tattoo-Vorlage."
1. Assistent strukturiert Datum, Zeitzone, Start/Ende, Standort, Ressource/Mitarbeiter, Leistung, Kanal, Template.
2. Gemeinsame Booking Engine prüft Kapazität, Öffnungszeiten, Puffer, Ausnahmen, externe autoritative Kalender. Keine erfundene Dauer oder Verfügbarkeit.
3. Bestehende Template-Version wählen. Nur erlaubte Textfelder verändern; Design bleibt erhalten. Entwurf: "Heute kurzfristig frei: 16–18 Uhr. Lust auf dein nächstes Tattoo? Jetzt Termin sichern." Tatsächlicher Buchungslink erst nach serverseitiger Erstellung; keine erfundene URL.
4. Owner bestätigt finale Medien/Text/Link/Kanäle; Kostenreservierung falls erforderlich. Freigabe bindet Inhalt und Slotrevision; Änderungen invalidieren sie.
5. Publisher speichert Provider-ID/Status, dedupliziert Retries. Öffentlicher Link ist opaker, zeitlich begrenzter Token; nur öffentliche Slotinformationen, keine Kundendaten, Rate-Limits, Datenschutz.
6. Interessent gibt minimale Kontaktdaten ein. Backend prüft Slot erneut und bucht atomar genau einmal; bei Konkurrenz nur ein Gewinner. Wiederholte Anfragen idempotent.
7. Buchung, CRM-Zuordnung, Inbox und Benachrichtigungs-Outbox konsistent; externe Synchronisation mit sichtbarem Fehlerstatus, Retry/Dedupe. Keine externe Kommunikation ohne erforderliche Freigabe.
8. Aktion vergeben/abgelaufen; Link sperrt weitere Buchungen. Post-Update/Entfernung nur wenn Plattform unterstützt und autorisiert; sonst Link zeigt vergriffen. Keine Veröffentlichung privater Absage-/Kundendaten.

## Verifizierter Bestand und Lücken
- src/components/landing/v3/landingV3Data.ts und src/product/implementation-status.ts: web-builder, channel-bots, voice-agent-onboarding, automation-n8n preview; voice-telephony, creative-studio coming-soon.
- src/features/unified-dashboard/useLiveWorkspaceBridge.ts: vorhandene SiteOS-/Bot-/Scan-Anbindungen.
- src/features/bots/BotsView.tsx, operationsModel.ts: Absagekandidaten, manuelle Verfügbarkeitsprüfung, Facebook-Entwurf. Keine automatische Buchung.
- supabase/functions/appointment-book/index.ts: legt bot_appointments-Anfrage an, keine Verfügbarkeitsprüfung; docs/product/reality-matrix.md beschreibt zwei Terminspuren. Auth-/Public-Endpoint-Sicherheitsprüfung vor Ausbau erforderlich.
- src/core/social-orchestrator/README.md: bestehende Publisher-Schnittstelle; README beschreibt Mock/In-memory; tatsächliche weitere Adapter/Store/Deployment prüfen.
- supabase/functions/_shared/aiGateway/imageGeneration.ts und src/features/siteos/siteOsApi.ts: Bild-Adapter/API vorhanden, produktive Provider-Konfiguration ungeklärt.
- Google Workspace Events beschreibt create_calendar_event als freigabepflichtig; kein Nachweis einer kundenbezogenen Kalenderverbindung.
- REA ist ein Claude-Code-Subagent; aus diesem Chat nicht direkt ausführbar. Ein Arbeitspaket pro Sitzung, bestehende Skills und 10-Schritt-Loop, unabhängiger Review. Bei Sicherheitsproblemen eskalieren. Kein neuer Feature-PR bei WIP-Stopp; keine Migration, Merge, Deploy, kostenpflichtigen Dienste oder Landing-Claims ohne Einzel-Freigabe.

## Abnahme
2 isolierte Mandanten, echte Persistenz nach Reload, direkte API-Negativtests, 40 parallele Buchungsversuche auf einen Slot exakt ein Erfolg, Request-ID idempotent, DST/Zeitzone, abgelaufene Links, Konflikte, Kalenderausfall, fehlendes OAuth, Freigabestaleness, Budgetlimit, Mobil/Tastatur. Vollständige Kundenreise ab Landingpage. Keine echten Kundendaten in Tests.

## REA-04a — Arbeitsnachweis Kalenderagenda (11.12.2026)
- Kalender innerhalb des bestehenden CommandCenterDashboard über `?view=calendar`; keine neue Hauptdashboard-Route.
- Lesende Agenda aus `loadBotOperations`, Zeitraum heute / 7 / 30 Tage, Statusfilter, explizite Mandantenfilterung und Rückkehr zur bestehenden Terminbearbeitung. Keine Verfügbarkeits- oder Buchungsbehauptung. Europe/Berlin als vorläufige feste Anzeigezone, später Mandanteneinstellung.
- `calendarAgenda.ts` Blob `301c2e61ceeb5d8e96f87fad4a451f55fdbf98a9`: isolierte Ausführung des exakt per Git-Blob-Hash abgeglichenen TS-Moduls unter Node 22.16.0 mit `node --experimental-strip-types --test`: 5/5 bestanden (Sortierung, lokale Zeitgrenzen, 1/7/30 Tage, Sommer-/Winterzeit, leere Daten). Fünf entsprechende Vitest-Fälle im Branch hinterlegt. Kein vollständiger Projekt-Typecheck, Vitest-Lauf, React-Browser-E2E oder Live-Nachweis; Prüfung TEILWEISE.
- `appointments` mit starts_at/ends_at und `bot_appointments` mit requested_at sind unterschiedliche vorhandene Quellen. Nicht zusammenzählen oder automatisch synchronisieren. `appointment-book` speichert Anfragen, kein atomarer Slot-Claim. Vor verbindlicher Buchung: Quellvertrag, Security-Review, isolierte Datenbank und konkurrierende Buchungstests.
- Mindestens 25 offene PRs bei GitHub-Abfrage; WIP-Stopp (>20) gemäß .github/PR_TRIAGE_POLICY.md. Kein neuer Feature-PR, Merge oder Deployment; Branch bleibt erhalten. REA-Subagent nicht tatsächlich gestartet. Keine Kundendaten gelesen oder geändert.
