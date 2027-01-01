# Agentur-ERP — native workspace I2 (development only)

Stand: 20.12.2026. Voraussetzung: I1, Draft PR #2709, Commit
`012915c181108f19047008782e02e3bcd40b3acd`. I3 ergänzt auf dem Entwicklungszweig die geschützte Route /app/erp, Navigation und einen isolierten PostgreSQL-Test. Produktionsmigration und Merge bleiben getrennte Entscheidungen.

## Beschlossene Zugriffsregel
- Alle angemeldeten RealSync-Kunden mit gültiger Mitgliedschaft im aktiven Mandanten,
  ohne neuen ERP-Tarif oder gesonderten Stripe-Entitlement.
- Owner, Admin, DPO, Editor: operative Schreibberechtigung gemäß bestehendem is_tenant_writer. Viewer/Auditor: nur Lesen.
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

## I3: Testintegration (nicht produktiv)
1. Route, Menü und generierte Routenliste sind auf dem Testzweig ergänzt. Paralleländerungen am Hotspot in PR #2708 müssen vor einem späteren Merge seriell abgeglichen werden.
2. Isolierte Testmigration vom Owner freigegeben. Der DB-Test lädt die Schema-Kandidaten ausschließlich gegen lokale PostgreSQL-CI, prüft Rollen, echte RLS, Mandantentrennung, CRUD und Entwurfs-RPC mit synthetischen Daten und rollt alles zurück. Keine Datei unter supabase/migrations, keine Produktivmigration. Konkurrenztest noch ausstehend.
3. Testweise `/app/erp` in `src/App.tsx` als Lazy-Import von `ErpWorkspace` im
   bestehenden `AppGate` und der `GovernanceBrowserShell` registrieren. Die bestehenden
   kostenlosen, authentifizierten Routen als Integrationsmuster verwenden. Keine neue
   bezahlte Feature-Sperre in `APP_FEATURE_ACCESS`.
4. Das ERP ist im Testzweig in `governanceModules.ts` und `shellNavGroups.ts` für alle authentifizierten
   Mandantenmitglieder sichtbar; SPA-Routen wurden über den vorhandenen Generator synchronisiert.
5. Repo-Typecheck, Lint, Vitest, Mandantentrennung mit echten RLS-Abfragen, Browser/E2E
   auf Desktop/Mobil und Wiederholung/Parallelität eines Entwurfs nachweisen.
6. Erst bei verifizierter Testumgebung und expliziter separater Migrations-/
   Deploymentfreigabe produktive Aktivierung. Kein Merge aus diesem Entwicklungsstand.

I2/I3 sind noch nicht produktiv. 12 Workspace- und 4 Twin-Modelltests lokal in Node mit ersetztem Vitest-Testimport bestanden. CI muss den vollständigen Build, gesetzte RLS und den Testfluss belegen; angemeldeter Browser-E2E und Konkurrenztest sind noch ausstehend. Digitaler Zwilling: Kapazität, Zeit, aktueller Leistungswert, Budgetverbrauch, optionale Kosten-Annahmen und 1–36 Monats-Szenarien; keine erfundenen Umsätze oder Finanzprognose.
