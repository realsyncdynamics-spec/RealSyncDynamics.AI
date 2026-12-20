# Agentur-ERP — native workspace I2 (development only)

Stand: 20.12.2026. Voraussetzung: I1, Draft PR #2709, Commit
`012915c181108f19047008782e02e3bcd40b3acd`. Diese Dateien erweitern ausschließlich
das native ERP-Modul; sie verändern keine vorhandene Route und kein bestehendes Modul.

## Beschlossene Zugriffsregel
- Alle angemeldeten RealSync-Kunden mit gültiger Mitgliedschaft im aktiven Mandanten,
  ohne neuen ERP-Tarif oder gesonderten Stripe-Entitlement.
- Owner, Admin, Editor: operative Schreibberechtigung. Viewer/Auditor: nur Lesen.
- Finanzentwürfe und Entwurfspositionen nur Owner/Admin. Die bestehenden Mandantenrollen
  sind maßgeblich; die Datenbank mit RLS muss die Zugriffe unabhängig von der UI erzwingen.
- Keine öffentlichen ERP-Daten, keine globale Administratorabfrage, kein Service-Role-Key
  im Browser und keine parallele Anmeldung.
- Vorhandene Voice-, Website-, App-Builder- und Digital-Employee-Komponenten nicht neu bauen.

## Umfang I2
- `ErpWorkspace.tsx` / CSS: Übersicht I1, Kundendaten, Projekte, menschliches Team,
  Zeiterfassung, Rechnungsentwürfe, mobil nutzbare native Oberfläche.
- `erpWorkspaceApi.ts`: Auth/Mitgliedschaft prüfen, nach Mandant gefilterte Reads/Writes,
  atomare Entwürfe über eine noch nicht ausgerollte RPC; keine Fallback-Demodaten.
- `erpWorkspaceModel.ts`: Rollen, Eingabeprüfung, Geldbeträge in Cent,
  Wiederholungs-ID für Entwurfsanfragen im Workspace.
- `erpWorkspaceModel.test.ts`: Unit-Tests, keine Live-DB-Tests.
- Rechnungsentwürfe sind keine ausgestellten Rechnungen; keine Steuerberechnung,
  keine Rechnungsnummer, kein Versand, kein Stripe-Zugriff. Kein Ersatz für Buchhaltung.
- Listen maximal 200 Zeilen pro Bereich (Hinweis bei Überschreitung); echte Pagination
  und umfangreiche Browser-/Integrationstests sind vor Kundenstart erforderlich.

## Aktivierung (noch nicht durchgeführt)
1. Paralleländerungen an Shell/Navigation im Draft PR #2708 zuerst abgleichen.
2. Separat den privaten additiven Schemaentwurf prüfen und für eine isolierte Testdatenbank
   freigeben. Vorhandene RLS-Helfer, Grants, Constraints, RPC-Rollen, Idempotenz und
   konkurrierende Draft-Erstellung mit getrennten Mandanten und Benutzerrollen testen.
   Keine Produktivmigration oder neuen Datenbankzugriffsrechte aus diesem Branch.
3. Erst danach `/app/erp` in `src/App.tsx` als Lazy-Import von `ErpWorkspace` im
   bestehenden `AppGate` und der `GovernanceBrowserShell` registrieren. Die bestehenden
   kostenlosen, authentifizierten Routen als Integrationsmuster verwenden. Keine neue
   bezahlte Feature-Sperre in `APP_FEATURE_ACCESS`.
4. Das ERP in `governanceModules.ts` und `shellNavGroups.ts` für alle authentifizierten
   Mandantenmitglieder sichtbar machen; SPA-Routen über den vorhandenen Generator synchronisieren.
5. Repo-Typecheck, Lint, Vitest, Mandantentrennung mit echten RLS-Abfragen, Browser/E2E
   auf Desktop/Mobil und Wiederholung/Parallelität eines Entwurfs nachweisen.
6. Erst bei verifizierter Testumgebung und expliziter separater Migrations-/
   Deploymentfreigabe produktive Aktivierung. Kein Merge aus diesem Entwicklungsstand.

I2 ist nicht als Kundenfunktion erreichbar. Der TypeScript-Modelltest wurde lokal
in Node mit ersetztem Vitest-Testimport ausgeführt; kein vollständiger Repo-Build,
kein Browser-Test und keine Datenbankausführung.
