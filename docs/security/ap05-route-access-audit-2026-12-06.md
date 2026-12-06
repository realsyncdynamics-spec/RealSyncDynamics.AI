# AP-05: Routen, Login und Zugriffsschutz

Stand: 06.12.2026, Europe/Berlin. Basis: `main@0f1caa8790d0db8f31572de9a7c321e9cdaa6728`.
Scope: Analyse und Draft-PR; keine Produktionsabnahme. Security-Merge und Produktionsdeploy benötigen getrennte Einzel-Freigaben.

## 1. Die drei benannten Einstiege

Alle drei Views haben bereits einen internen `AuthGate`. Fehlendes `AppGate` im Router ist kein Nachweis eines anonymen Datenzugriffs. Der ältere Guard leitet den Magic-Link-Login allerdings fest nach `/kodee/connections` und im Produktionsbuild auf die Apex-Domain. Das ist für diese Einstiege kein passender Rücksprung.

| Route auf der Basis | Datenzugriff hinter dem internen Guard | Entscheidung im Draft |
|---|---|---|
| `/workflows`, `src/App.tsx:1139` | `WorkflowsView.tsx:52`: `AuthGate`; `workflows`, `workflow_runs`, `workflow-trigger`; das separate `workflowApi.ts` enthält zusätzlich die RPCs `create_workflow`, `update_workflow`, `sync_workflow_status`. | Alias per `Navigate replace` auf das vorhandene `/app/workflows` mit Query-Erhalt. Das Ziel hat `AppGate` und die bestehende Shell. |
| `/market-gaps`, `src/App.tsx:1140` | `MarketGapsView.tsx:35`: `AuthGate`; danach `profiles.is_super_admin`; `market_gaps`, `ceo_briefs`, `ceo-brief-pdf`. | Route erhalten; äußeres `AppGate` für den zentralen Login-Rücksprung. Interner Guard und Adminprüfung bleiben erhalten. |
| `/outreach`, `src/App.tsx:1141` | `OutreachView.tsx:32`: `AuthGate`; danach `profiles.is_super_admin`; `outreach_contacts`. | Route erhalten; äußeres `AppGate`. Interner Guard und Adminprüfung bleiben erhalten. |

## 2. Live-RLS: lesend überprüfter Umfang

Im zugeordneten Live-Projekt wurden ausschließlich Metadaten gelesen und eine Transaktion `BEGIN READ ONLY; SET LOCAL ROLE anon; ... ROLLBACK` ausgeführt. JWT-Claims waren leer; `auth.uid()` war NULL. Es wurden keine Datensätze ausgegeben und keine Daten oder Policies verändert.

| Tabellen | RLS | SELECT als anon ohne Benutzer-ID |
|---|---|---|
| `workflows`, `workflow_runs` | aktiv; Policies mit Besitzer-/Mandantenbezug | jeweils 0 sichtbare Zeilen |
| `market_gaps`, `ceo_briefs`, `outreach_contacts` | aktiv; Policies verlangen Super-Admin-Profil passend zu `auth.uid()` | jeweils 0 sichtbare Zeilen |
| `profiles` | aktiv; SELECT passend zu `auth.uid()` | 0 sichtbare Zeilen |

Das ist ein konkreter anonymer Lesetest, keine vollständige Autorisierungsabnahme: Schreibversuche, fremde authentifizierte Mandanten, RPCs und Edge-Function-Ausführung wurden nicht getestet. Ein Frontend-Guard ersetzt keine serverseitigen Prüfungen.

## 3. Weitere Routen ohne explizites AppGate

Die beigefügte CSV erfasst 546 literale Route-Registrierungen der Basis; 406 davon ohne ausdrückliches `AppGate`. Sie enthält auch öffentliche Seiten und Weiterleitungen. Dynamisch erzeugte Legacy-Aliase sind als zusätzliche Abdeckungslücke zu behandeln; die Zählung ist keine vollständige Laufzeit-Routenliste.

| Gruppe | Gefundener Schutz beziehungsweise Einordnung |
|---|---|
| `/kodee/connections`, `/billing/usage`, `/tenant/invites`, `/tenant/invite/:token`, `/app/leads` | Interner `AuthGate`; Usage/Invites zusätzlich `RequireAal2` im Router; Leads zusätzlich Adminprüfung. |
| `/operations` und sieben Unterpfade | `OperationsShell` enthält `AuthGate`. Das beweist keinen Schutz jedes zuvor ausgeführten Parent-Effekts; API/RLS bleibt separat zu prüfen. |
| `/finance` und sechs Unterpfade | `FinanceShell` enthält `AuthGate`; gleiche Grenze bezüglich Parent-Effekten. |
| `/builder/:slug`, `/builder/:slug/code` | Eigene Authentifizierungsprüfung; Workspace leitet nach `/welcome?next=...`, Code-Builder erstellt keinen Zugriffskontext ohne Auth/Mandant. |
| Admin-Routen, `/dashboard/audit`, `/dashboard/agents` | `SuperAdminRoute` im Router statt `AppGate`. |
| Öffentliche Landing-, Rechts-, Demo-, Scan- und Checkout-Flächen | Fehlendes `AppGate` allein ist kein Befund. Öffentliche Einstiege bleiben eigenständig nutzbar; token- und ergebnisbezogene API-Autorisierung wurde hier nicht flächendeckend abgenommen. |

CSV-Einordnung unterscheidet Router-Wrapper, Redirect, nachverfolgten internen Guard und nicht vertieft geprüfte öffentliche/sonstige Fläche. Sie ist kein pauschales Sicherheitszertifikat.

## 4. Kanonische Pfade: Vorschlag, noch keine Änderung

| Thema | Kanonisches Ziel gemäß vorhandenen Edge-301 | Noch direkt gemountete SPA-Aliase |
|---|---|---|
| Impressum | `/legal/impressum` | `/impressum` |
| Datenschutz | `/legal/privacy` | `/datenschutz`, `/legal/datenschutz` |
| AGB | `/legal/terms` | `/agb` |
| AVV | `/legal/avv` | `/avv` ist bereits `Navigate replace` |
| Widerruf | `/legal/widerruf` | `/widerruf`, `/widerrufsbelehrung`; letzterer ohne eigenen Edge-301 |

Empfehlung: Nach separater Pfadfreigabe SPA-Aliase mit query-erhaltendem `Navigate replace` auf diese Ziele führen. Rechtsinhalte bleiben unberührt. Keine gegengerichteten Weiterleitungen einführen. Die Pfade werden in diesem Security-Draft nicht verändert.

`/governance-os` ist eine Produkt-Landingpage (`ProductLanding`), `/governance-runtime` eine technische Informations-/Demoseite (`GovernanceRuntimePage`). Die Inhalte erfüllen verschiedene Rollen; keine Zusammenlegung als bloße Dublette. `/governance/dashboard` führt auf der Basis zum geschützten Dashboard; PR #2518 ändert diese Zuordnung und muss bei der seriellen Integration berücksichtigt werden.

## 5. Login und Preview

`AppGate` verwendet den Journey-Resolver und bewahrt Pfad und Query in `/welcome?next=...`. `Welcome` und `LoginPage` bilden ihre Callback-URLs aus der aktuellen Origin; relative Navigation wechselt keinen Host. Die äußeren Gates verhindern für die drei Einstiege den Aufruf des älteren, fest auf Kodee gerichteten Loginformulars.

`safeInternalPath` akzeptierte zuvor auch Backslashes und Steuerzeichen. Der Draft lehnt diese mehrdeutigen Rücksprungwerte ab. Ein externer Redirect oder Datenabfluss wurde damit nicht nachgewiesen; getestet wird die strengere Zulassung ausschließlich interner Pfade.

PR #2518 enthält bereits einen eigenen, engen Preview-Callback für `/app/dashboard` und `/app/workspace`. Das ist keine allgemeine Freigabe sämtlicher `*.pages.dev`-Hosts oder Rücksprungziele. Verwandte offene Auth-Arbeit: #2173 und #2575; deren Dateilisten enthalten keine Änderung an `safeInternalPath.ts`. Dieser Draft kopiert keine Callback-Implementierung und ändert keine Supabase-Redirect-Allowlist. Tatsächlicher Magic-Link-/OAuth-Login auf einer Preview bleibt offen.

## 6. Nachweise und Grenzen

- PR #2518 auf `64887036efd2f7d2a5309ccf4f64f97f9d982aba`: Zwei-Dateien-Commit geprüft, Compliance ohne `statusRef`; beobachtete CI-Checks erfolgreich, Produktionsjobs übersprungen. Keine Neuläufe dieses unveränderten Heads gestartet.
- Lokaler Negativnachweis für `safeInternalPath`: Vorher wurden fünf von neun abzulehnenden Eingaben akzeptiert; nachher keine. Drei Rücksprungpfade und URL-Zusammensetzung auf Produktiv-/Preview-Origin geprüft. Node 24.22.3, kein Browser-Login.
- Neue Vitest-Tests prüfen die JSX-Struktur per TypeScript-AST, blockiertes Rendering bei anonymer/ladender Session, Rücksprungparameter und Zugang nach Anmeldung. Ungeschützte AST-Fixtures einschließlich irreführender Kommentare werden abgelehnt.
- Lokales Vitest, vollständiger Typecheck und Build mangels Projektabhängigkeiten nicht ausgeführt. Kein `npm install`. Maßgeblich ist die CI auf dem konkreten Draft-Head; übersprungene Jobs sind kein Erfolg.
- Hotspot `src/App.tsx`: Überschneidung mindestens mit #2518, #2492 und #2575. Serielle Integration, keine automatische Übernahme, kein Rebase/Force-Push.
