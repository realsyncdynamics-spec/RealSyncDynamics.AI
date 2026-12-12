# SYNC Builder — Phase 1, lokal

Stand: 2026-12-08. Basis `main` `69548d9ec8cea13eebfde2a4e4e54eefe1aed95d`.
Dieser Zweig enthält zusätzlich die Host-Regel aus `2f423bd`.
Nicht gemergt, nicht deployt, kein DNS, kein Stripe, keine Domainbestellung, keine Migration.

## Drei Pfade

`/build` ohne `kind` zeigt drei Wege. Ein Link mit `kind` (die Produktseite nutzt `kind=landing`) lässt den Prompt wie bisher.

| Weg | Route | Grenze, die die Oberfläche sagt |
| --- | --- | --- |
| Webseite | `/build?kind=landing` | Entwurf im Studio. Keine öffentliche Adresse. |
| Bestehende Anwendung | `/app/siteos/modernize` | Enterprise+ `frontend.modernization`. Der Wizard sperrt selbst. Kein Tarifwechsel. |
| Vollständige Anwendung | `/build?kind=web_app` | Code-Builder. Speichern und Deploy nicht freigegeben. |

Ein optionaler Satz empfiehlt einen Weg (`recommendPath`). Er ruft kein Modell und startet nichts. Der Klick bestätigt.

## Domain-Prüfungen

| Prüfung | Heute | Darf nicht |
| --- | --- | --- |
| Website-Audit | `/domain-check` und `/domain-checker` bleiben auf `/audit` | als Frei-oder-vergeben-Auskunft gelten |
| Registrierbarkeit | kein Registrar | aus einem HTTP-Status abgeleitet werden |
| Inhaberschaft | nicht gebaut | durch Erreichbarkeit ersetzt werden |
| DNS, TLS, Hosting | Preview nur im bestehenden Dialog `/app/websites` | als „verbunden“ gelten, bevor der Anbieter das bestätigt |

`registrationFromWebsiteReachability` setzt `registrable` immer auf `null`.
`unconfiguredDomainProvider` liefert `not_configured` und keinen Preis.

## Anbieter, nicht beauftragt

Keine Sandbox wurde aufgerufen, kein Vertrag geschlossen. Preise ohne Quelle sind nicht eingetragen.

| Anbieter | Was die Doku hergibt | Was fehlt |
| --- | --- | --- |
| Openprovider | REST, Sandbox ohne echten Kauf, `.de` `.com` `.eu`. `.de` verlangt eine Zone vor der Registrierung; Inhaber ohne Sitz in Deutschland brauchen einen Zustellungsbevollmächtigten. Reseller-Pflichten nach ICANN, Guthaben wird bei erfolgreicher Registrierung belastet. | Mindestumsatz und Einkaufspreise hier nicht belegt. Kein Zugang. |
| OpenSRS | Testumgebung ohne echtes Geld. Einmalige Aktivierungsgebühr, Betrag hier nicht belegt. Staffel ab Advanced: 2.000 USD Jahresumsatz und 100 Registrierungen, darüber 50.000/500 und 100.000/1.000. | API-Zugang, AV-Vertrag, konkrete `.de`-Preise. |
| Cloudflare Registrar | API-Beta: Suche, Verfügbarkeit, Registrierung. Transfers laut Changelog 2026-09-30. Voraussetzung: Konto, Abrechnungsprofil, Registrantenkontakt. | Kein belegtes Reseller-Modell für fremde Kunden. Verlängerung über die API in diesem Durchgang nicht bestätigt. |
| Cloudflare for SaaS | Custom Hostnames, eigenes Produkt, nicht der Registrar. | Im Repo nicht angebunden. Ein Teil der Optionen ist Enterprise. |
| Hostinger | Im Repo nur als MCP-Beschreibung und Subprozessor. | Kein Reseller-Nachweis, kein Test. |

## Plattform-Subdomain, nur als Vertrag

Zielname später: `<projekt>.sites.realsyncdynamicsai.de`.
Die Zone gibt es nicht. Wildcard-DNS, Zertifikat und Worker sind nicht angelegt.

Im Code gilt: ein Slug wird nur vorgeschlagen, ein unbekannter Host ergibt keinen Mandanten (`tenantForHostname`). Eine leere Zuordnungstabelle fällt nicht auf ein anderes Projekt zurück. Version und Rollback bleiben an den offenen SiteOS-Drafts, sie sind hier nicht nachgebaut.

## Veröffentlichung

Nach einem Entwurf zeigt das Studio drei Punkte. Die Subdomain und die Neuregistrierung sind nicht klickbar als Bestellung. „Vorhandene Domain verbinden“ führt auf den bestehenden Preview-Dialog `/app/websites`.

## GitHub 403

Der Token handelt als Nutzer `realsyncdynamics-spec`. Die Installation `grok-by-xai` steht auf `repository_selection: all` und listet `contents: write`.
Trotzdem antworten `POST /git/refs` und `PUT /contents` mit `403 Resource not accessible by integration`.
Die aktive Ruleset-Regel heißt `main merge hygiene` und betrifft den geschützten Zweig. Die Fehlermeldung ist die einer App ohne diese Schreibaktion, nicht eine Ablehnung durch die Regel.
Nicht umgangen. Nächster Schritt auf dieser Seite: die GitHub-Verbindung neu freigeben, damit das Token die Contents-Berechtigung wirklich trägt. Kein zweites Token, kein Umgehen der Regel.

## Tests

`node --experimental-strip-types` gegen die reinen Funktionen. Die Vitest-Dateien liegen daneben, `npm ci` wurde für das ganze Repo nicht ausgeführt.
