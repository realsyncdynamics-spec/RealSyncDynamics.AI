# Agentur-ERP — I1: Lesender Baustein (Entwurf)

Dieser Entwicklungs-Slice ergänzt die bestehende RealSync-Architektur, ohne eine zweite Runtime aufzubauen. Die Komponente ist **absichtlich noch nicht in Routing oder Navigation eingehängt**. Der Owner hat eine gezielte WIP-Ausnahme ausschließlich für diesen Draft-PR freigegeben; keine Freigabe für Merge, Produktion, Berechtigungsänderungen oder Datenbankmigration.

## Datenvertrag

Die Komponente verwendet `TenantProvider` und den bestehenden Supabase-Client. Authentifizierte Benutzer und Mandantenzugehörigkeit werden vor und nach dem Laden geprüft. Jede Zählabfrage ist explizit nach `tenant_id` gefiltert, zusätzlich bleibt die serverseitige RLS maßgeblich; die clientseitige Maßnahme ist keine Autorisierungsgrenze. Ein Mandanten-/Session-Wechsel verwirft veraltete Ergebnisse. Nur HEAD-Abfragen auf IDs werden ausgeführt; keine Nachrichten, Kontaktdaten oder sonstige Inhalte geladen. Zugriffs-/Netzfehler erscheinen als `—` (unbekannt), nicht als Null.

| Quelle | Vorhandener Fachbereich |
|---|---|
| `site_inquiries` | Website-Anfragen |
| `bot_conversations` | Bot-Gespräche |
| `bot_appointments` | Terminanfragen |
| `website_projects` | Website-Projekte |
| `app_builder_projects` | App-Builder-Projekte |

Die vorhandenen Routen `/app/anfragen`, `/app/bots/inbox` und `/app/websites` bleiben unverändert. Vertriebssysteme und Plattformabrechnung (u. a. Stripe) werden nicht als Kunden-ERP-Umsätze behandelt. Kein Service-Role-Key, keine alternative Bot-/Website-Infrastruktur, kein neuer Schreibzugriff.

## Abgrenzung

- Kein Routing, Feature-Gate, Plan oder Preis geändert; keine neue öffentliche Seite.
- Keine SQL-Datei, Migration, ACL-/Policy-Änderung, Edge Function, CI-Workflow oder Deployment.
- Keine CRM-Duplizierung: Vorhandene Inboxen bleiben die kanonischen Quellen. Die laufende Business-OS- (#2667) und Digital-Employee-Arbeit (#2708) wird nicht angefasst.
- Nächste freizugebende Schritte: kanonischen Entitlement-/Route-Vertrag für ERP und pro Quelle klären; Komponente im bestehenden Workspace unter `/app/erp` (vorgeschlagen) schützen/einhängen; RLS- und E2E-Nachweise mit Testmandanten; erst danach einen separaten ERP-Kern-Migrationsentwurf prüfen. Rechnungsentwürfe und tatsächliche Rechnungsausstellung bleiben gesonderte fachliche/Sicherheits-Arbeit.

## Prüfpfad

Die zehn Testfälle in `test/features/erp/overviewModel.test.ts` wurden lokal mit Node 24.24.0 ausgeführt, indem **ausschließlich** der Import des Test-Runners temporär von `vitest` auf `node:test` geändert wurde. Ergebnis: 10/10 bestanden. Als `TEILWEISE` kennzeichnen: kein vollständiger Repo-Checkout/Typecheck, kein Vitest-Lauf mit Repo-Abhängigkeiten, kein React-Browser-/E2E-Test und kein Endnutzer-JWT-Zugriff auf eine Live-Datenbank. Vollständige CI auf dem PR-Head, Supabase-Testmandant/RLS und UI-Prüfung bleiben erforderlich.
