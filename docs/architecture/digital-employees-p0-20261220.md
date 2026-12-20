# P0 — Mitarbeiterpersistenz und Avatar-Anbindung

Stand: 20.12.2026, Europe/Berlin. Vorbereitung, keine Produktivaktivierung.

## Umfang und vorhandene Basis

`public.bots` bleibt die Identität des Mitarbeiters. Mitgliedschaften stammen
aus `public.memberships` über die bestehenden Helfer `is_tenant_member` und
`is_tenant_writer`. Die neue Migration ändert keine alte Migrationsdatei und
ersetzt keine vorhandene Voice-Runtime.

- `digital_employee_profiles`: 1:1 zu Bots, Avatar-Konfiguration, Kanäle,
  Betriebsart und zunächst aktivierter Not-Aus. Zusammengesetzte Fremdschlüssel
  binden Bot, Mandant und Einwilligung auch bei privilegierten Schreibzugriffen.
- `media_voice_consents`: getrennte Zwecke `avatar_display` / `voice_synthesis`.
  Clients dürfen lesen und als schreibberechtigtes Mitglied widerrufen.
  Verifikation und Nachweisaufnahme erfolgen ausschließlich im vertrauenswürdigen
  Backend. Verifizierte Nachweise sind unveränderlich; Widerruf ist endgültig.
- `webhook_event_dedup`: eindeutiger Eingang je Provider, Providerkonto und
  Ereignis-ID. Die service-only RPC `claim_employee_webhook_event` leitet den
  Mandanten aus dem serverseitig bestimmten Bot ab. Bei falscher Wiederzuordnung
  wird abgelehnt. Signaturprüfung und Konto-Bot-Auflösung müssen davor erfolgen.
- Privater Bucket `employee-media`, maximal 20 MiB, eingeschränkte Medientypen.
  Pfade: `<tenant>/<bot>/avatars/...`, `/voices/...`, Nachweise `/consents/...`.
  Medienzugriff erfordert eine aktuelle verifizierte Einwilligung zum exakten
  Pfad. Nachweisdokumente bleiben service-only. Keine Client-Updates/-Löschungen
  von Objekten; neue Fassungen benötigen einen neuen Pfad und Einwilligungsnachweis.

Webhook-Eingang ist **keine** genau-einmalige Geschäftsausführung oder Abrechnung.
Verarbeitung nach Absturz, Retries fehlgeschlagener Aktionen und transaktionale
Geschäftseffekte gehören zum späteren Verbraucher. Der Not-Aus ist hier nur
persistierte Konfiguration; die bestehende Telefon-Runtime wertet ihn noch nicht
aus. Auch Kanalaktivierungen werden dadurch nicht produktiv provisioniert.

## Vorbereiteter Worker-Adapter

`workers/shared/digital-employee-store.mjs` bietet `readProfile`, `saveProfile`
und `readAvatar` für den bestehenden Avatar-Worker. Er benötigt eine feste
Supabase-Projekt-URL und den öffentlichen Anon-/Publishable-Key. Kein
Service-Role-Key im Worker. Für Backend-Verifikation von Einwilligungen sind die
bestehenden serverseitigen Edge-Function-Grenzen zu verwenden.

Jede Operation verifiziert die Bearer-Session über Supabase `/auth/v1/user` und
führt anschließend PostgREST/Storage mit demselben Nutzer-JWT aus. Es gibt keinen
lokalen Session-Cache und keinen selbst implementierten JWT-Prüfer. Bot und
Mandant stammen aus dem RLS-geschützten Datenbankzugriff; Identitätsfelder im
Änderungsobjekt werden abgelehnt. Teiländerungen erhalten ausgelassene Felder.

Die Avatar-Ausgabe prüft zusätzlich Bot-Aktivität, Not-Aus und den aktuellen
Einwilligungsnachweis. Sie reicht private Bytes ohne Cache weiter. Keine
signierte URL, die nach einem Widerruf weiter verwendbar bleibt. Bereits
übertragene Bytes können dadurch nicht zurückgerufen werden. Der Adapter
implementiert weder eine neue Avatar-Oberfläche noch einen zweiten Modellserver.

## Noch fehlende Verbindung zum vorhandenen Avatar Studio

Der im Plan genannte Quellpfad `cloudflare-subdomain/src/worker.js` ist weder im
geprüften Hauptrepository noch in den geprüften Voice-Repositories vorhanden.
Quellort/Branch wurde angefragt. Deshalb ist noch kein vorhandener Map-Speicher
ersetzt und kein produktiver Mandantenumschalter entfernt worden.

Nach Bereitstellung des tatsächlichen Workers:

1. Dessen vorhandene API-Routen an den Adapter anschließen; Rückgabeverträge und
   Projekt-/Avatar-Datenstruktur vorher prüfen. Die vorbereitete Profiltabelle
   speichert Bot-Konfiguration; separate Projektversionen sind nicht behauptet.
2. Bestehende Supabase-Anmeldung/PKCE verwenden. SSO zwischen Subdomains benötigt
   eine geprüfte Code-Übergabe; Browser-localStorage wird nicht über Origins
   geteilt. Niemals Access-/Refresh-Token in Links, Query/Hash oder Logs übertragen.
3. Zugriff nur per Authorization-Header, enge CORS-Allowlist bei Cross-Origin-API,
   keine Cookie-Authentifizierung im Adapter. Herkunft ist kein Mandantennachweis.
4. Demo-Map und offenen Mandantenumschalter im vorhandenen Code ersetzen.
5. Backend-Pfad für Aufnahme, Prüfung und Widerruf von Medienrechten anbinden;
   keine Selbstbestätigung durch Browserdaten und kein automatisches Bestätigen.
6. Zwei Nutzer aus zwei Mandanten, Viewer, abgelaufene Session, fehlende/
   widerrufene Einwilligung und Neustart im echten Studio prüfen.

## P2 — bestätigte Beträge separat erhalten

Der vorhandene lokale Zweig `fix/jarvis-voice-catalog-20261220`, Commit `683bb88`,
enthält bereits die am 20.12.2026 bestätigte Preisstaffel. P0 baut separat auf
`main` (`ca5796c`) auf und nimmt keine Tarifmigration oder Checkout-Aktivierung vor.

| Volumen | Betrag |
|---|---:|
| 100 Minuten/Monat | 49 €/Monat |
| 250 Minuten/Monat | 79 €/Monat |
| 500 Minuten/Monat | 129 €/Monat |
| 1.000 Minuten/Monat | 219 €/Monat |
| 2.500 Minuten/Monat | 499 €/Monat |
| 5.000 Minuten/Monat | 949 €/Monat |
| +250 Minuten | 59 € einmalig |
| Avatar | Preis offen; nicht kaufbar |

Preise/Steuermodus werden beim Anschluss ausschließlich aus `shared/pricing.ts`
bezogen. Das vorliegende Dokument setzt keinen Steuermodus neu fest. Die
Preisbeträge wurden im vorhandenen Tarifzweig per direktem Import geprüft;
der Deno-Mirror ist dort synchron. `main` enthält weiterhin den alten Katalog.

## Prüfungen und Aktivierung

Direkt ausführbar ohne Paketinstallation:

```bash
node --test test/workers/digital-employee-store.test.mjs
node --check workers/shared/digital-employee-store.mjs
npm run check:migration-rollbacks
npm run check:migration-collisions
```

16 Adaptertests bestehen lokal. Der Vitest-Wrapper nimmt dieselben Tests in
die vorhandene Unit-Test-Suite auf. HTTP-Mocks belegen Adapterentscheidungen,
**keine** tatsächlich angewendete RLS oder Supabase-Storage-Integration.
Syntaxprüfung und Rollback-Pflichtprüfung bestehen. Die Kollisionsprüfung
gegen `origin/main` besteht; der automatische Abgleich gegen andere offene PRs
lief ohne GitHub-Token nicht und bleibt daher **TEILWEISE**.

`test/runtime/db/digital-employee-p0.db.test.ts` erzeugt auf dem lokalen
PostgreSQL-Testserver eine eigene leere Datenbank, führt die SQL-Fixture
`test/db/digital-employee-p0.integration.sql` mit der echten Migration aus und
entfernt die Testdatenbank danach. Die Fixture prüft Rollen, Mandantentrennung,
Consent-Verifikation/Widerruf, Webhook-Duplikate und einen leeren Rollback.
Sie verändert weder das gemeinsame Testschema noch einen entfernten Server.

```bash
REQUIRE_DB_TESTS=1 TEST_DB_URL='<lokaler Testserver>' npm test -- test/runtime/db/digital-employee-p0.db.test.ts
```

Lokal noch **nicht ausgeführt**: SQL-/DB-/Storage-Integration, Vitest-Wrapper,
vollständiger Typecheck, Browser-SSO und Studio-End-to-End. In dieser Umgebung
fehlen PostgreSQL/psql und die bereitgestellten Projektabhängigkeiten; es wurden
keine Pakete nachinstalliert. Die Edge-Syntax-/Referenzprüfungen scheitern hier
am fehlenden `typescript`; der Funktions-ACL-Check überspringt mangels Secrets.

Vor Aktivierung zusätzlich erforderlich:

- Gegen vollständige Supabase-Testumgebung migrieren; vorhandene globale
  Storage-Policies auf unerwünschte zusätzliche Freigaben prüfen (Policies werden
  mit OR kombiniert). Private Downloads, Upload-Konflikte und Widerruf testen.
- Parallele Webhook-Zustellung und Absturzfälle des tatsächlichen Verbrauchers
  testen; die SQL-Fixture prüft sequenzielle Duplikate.
- Nicht-leeren Rollback separat negativ testen. Der Rückbau verlangt explizites
  `SET realsync.allow_employee_p0_rollback = 'on'` und bricht bei Profilen,
  Einwilligungen, Webhook-Eingängen oder gespeicherten Medien ab. Kein `CASCADE`.
- Aktuellen `main` und Migrationskollisionen vor Merge erneut prüfen.
- Migration und Security-/Deploy-Wirkung einzeln freigeben. Ein Merge von
  `supabase/migrations/**` nach `main` löst derzeit die Produktionsmigration aus.

Bei gefüllten Tabellen nur Aufrufer zurücksetzen und das additive Schema
erhalten. Keine Belege oder Medien für einen Rollback löschen.
