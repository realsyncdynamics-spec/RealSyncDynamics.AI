# ADR 0014 — Universal App Factory

- Status: **Vorgeschlagen / Draft — keine Implementierungsfreigabe**
- Datum: 2026-12-06
- Auftrag: SYNC-UAF-001 Rev. 1.1
- Verantwortlich: CHIEF; unabhängige Kontrolle: DEPUTY (ausstehend)
- Bezug: K4, K5, K6; ADR 0012 / PR #2491 (offen), PR #2492 (offen), PR #2518 (offen).

## Kontext und Entscheidungsvorschlag

Eine gemeinsame Plattform, Codebase, Dashboard und Billing bleiben Leitplanken. Native App-Entwicklung beginnt als interne Fähigkeit, nicht als neues Verkaufsprodukt. Der Auftrag Rev. 1.1 nennt Voice als P0; die auf main geltende K6 vom 25.11.2026 setzt dagegen P0 Governance OS (Kontrollschicht), P1 Landingpage-Builder, P2 Voice, P3 App Builder/Automation OS/Software Factory, P4 Creative Studio. K6 bleibt bis zu einer expliziten Founder-Entscheidung unverändert. Das gewünschte neun Produkte umfassende Zielportfolio ist keine Aussage über deren Live-Status. Kein Einfluss auf Preise, Stripe, Entitlements oder bestehende Status-Claims.

Vorschlag: Phasenmodell übernehmen, vorhandene Infrastruktur wiederverwenden, native Builds erst nach gesonderten Freigaben. Kein zweiter Router, keine zweite Plattform. Keine Code-, Policy-, Design-, Workflow- oder Datenbankänderung in diesem ADR.

## Ist-Stand und Nachweise

- [AGENTS.md](../../AGENTS.md), [CLAUDE.md](../../CLAUDE.md), [K6](../PRODUCT_PRIORITIZATION.md): Vite 6, React 19, TypeScript, Supabase EU, Cloudflare Pages; verbindliche Freigaben.
- [Skill Registry](../skills/skill-registry.md), [routeSkill](../../src/lib/skills/router.ts): sieben Profile, deterministische Trigger-Heuristik, Risiko/Guardrails; dokumentierte Runtime-Bindings mit Executor, Manifesten und Approval-Invarianten. Routing allein autorisiert keine Ausführung.
- [REA](../../.claude/agents/rea.md): interner Repo-Entwicklungsagent; kein Kunden-Build-Service. App Studio ADR 0012 (#2491) und Workspace-Isolation (#2492) sind offene PRs, keine bestätigte Produktion. ADR 0013 und ADR-README waren unter den erwarteten Pfaden auf main nicht abrufbar; die Nummerierung ist vor Merge abschließend zu prüfen.
- BuildStudioPage, automation_skills und Context Engineering: Kandidaten aus der vorherigen Bestandsaufnahme; tatsächliche Schnittstellen, Migrationsstand, Auth und Reife vor Phase B erneut aus Code verifizieren. Keine neue Tabelle allein aufgrund dieses ADR.
- [BAMA](https://github.com/daveebbelaar/bama) und [BAWA](https://github.com/daveebbelaar/bawa): jeweilige LICENSE am 06.12.2026 gelesen, MIT, Copyright Dave Ebbelaar 2026; identischer Lizenz-Blob 78ccf7fac5a3b594d1988ea44f54b72893b675f1. Dies ist kein gepinnter Repository-Commit. BAMA Swift/SwiftUI, BAWA C#/WinUI; Entwicklerwerkzeuge mit lokalem Skript-/Build-Zugriff, keine SaaS-Bibliothek. Skill-Anzahl (21/22) und Skriptdetails stammen aus vorangegangener Bestandsaufnahme; kein vollständiger Skript-Audit in diesem ADR. Lizenzhinweise bei Übernahme erhalten, transitive Lizenzen separat prüfen.
- morluto/reverse-engineer-anything: LICENSE-Abruf per GitHub API HTTP 404; vorangegangener Repository-404-Befund übernommen. Kein verifizierter Referenzbestandteil. 404 beweist nicht allgemeine Nichtexistenz (z.B. privat/umbenannt). Keine Ersatzquelle ohne Prüfung.

## Zielarchitektur (konzeptionell)

```mermaid
flowchart TD
  A[Customer Workspace / App Studio] --> B[Projektplan und Phasenstatus]
  B --> C[Bestehende Skill Registry / routeSkill]
  C --> D[Bestehender Executor und Governance]
  D --> E[Web / PWA Build-Adapter]
  D -. spätere Freigabe .-> F[Isolierte native Worker]
  E --> G[Test und Herkunftsnachweis]
  F --> G
  G --> H[Freigabe und Artefakt]
  I[Interne REA / Software Factory] --> J[Separate BAMA / BAWA Pilot-Repos]
```

Routing und Phasenkoordination getrennt halten: routeSkill selektiert deterministisch aus zugelassenen Profilen; der vorhandene Executor prüft Fähigkeiten, Mandant, Budget und Freigabe. Ein möglicher Phasenstatus ist nur Workflow-Daten, keine zweite Policy-Engine. App Studio nutzt bestehende UI-/API-Verträge; kein Client-Zugriff auf Build-Secrets. Web-Vorschau bleibt isoliert; niemals generierten Code in der privilegierten App-Origin ausführen. Supabase dient gegebenenfalls dem autorisierten Status/Artefakt-Metadatenzugriff, Cloudflare Pages der Web-Auslieferung, nicht nativen OS-Builds.

## Roadmap und Gates

| Stufe | Umfang | Exit-Gate |
|---|---|---|
| A0 | Inventar, feste Upstream-Commit-SHAs, statischer Skript-/Dependency-Audit, Lizenzinventar | unabhängiger Review; keine ungeprüfte Ausführung |
| A1 | optionaler Windows Duplicate Finder in separatem Repo, lokal in isolierter VM, ausschließlich synthetische Testdateien | separates GO; keine produktiven Secrets; identischer Inhalt per Hash plus Bytevergleich vor destruktiver Aktion, TOCTOU-Schutz; Hardlinks/Symlinks/Reparse Points prüfen; bestätigte Kopien in Papierkorb, Wiederherstellung testen |
| A2 | optionaler macOS-Pilot, geeigneter Apple-Host | eigenes GO, native UI-/Funktionsprüfungen |
| B0 | aktuelle App-Studio-PRs und bestehende Skill-/Runtime-Verträge abgleichen | Basisarchitektur akzeptiert, keine Doppelstruktur |
| B1 | Discovery, Requirements, Architecture, Planning, Implementation, Design als separat aufrufbare Schritte | Workflow-Vertrag und negative Berechtigungstests |
| B2 | Testing, Security, Packaging, Release, Maintenance für Web/PWA; Artefakt-Manifest, UI-Vorschau | Sandbox-/Mandantentests, reproduzierbarer Build, DEPUTY-Review und bestehende Release-Gates |
| C | Windows/macOS, danach Android/iOS als mögliche App-Builder-Adapter | separate Produkt-, Architektur-, Datenschutz-, Kosten- und Distributionsfreigabe; kein automatisches GO |

A und B sind unterschiedliche Pfade. A dient der internen Lernkurve; B darf K6 P0/P1/P2 nicht verzögern. C bleibt NO-GO bis zur Freigabe. Kein konkreter Liefertermin oder Leistungsclaim.

## Design

AGENTS.md schreibt Hard-Edge vor. Rev. 1.1 wünscht eine helle Kundensicht. Vorschlag: helles Customer Workspace, bestehende Hard-Edge Governance/Security Console, individuell gestaltete generierte Apps. Kontrast, Tastaturnavigation, reduzierte Bewegung, Statusfarben und responsive Darstellung prüfen. Keine Regeländerung ohne separaten Founder-Entscheid. PR #2518 als Referenz prüfen, nicht als bereits geltenden Designstandard behaupten.

[Draftly](https://www.draftly.space/) dient als funktionale Referenz: Designbibliothek, Branchenvorlagen, Prompt-to-Website, visueller Editor, Animationen, Medien, Responsive Preview, Export und Veröffentlichung. Eigene Vorlagen/Assets erstellen oder separat lizenzieren. Keine Kopie proprietärer Designs oder Quellen. Keine externe Medienintegration ohne Datenschutz-, Kosten- und Rechteprüfung.

## Worker- und Kostenvergleich (Orientierung, USD, keine Buchung)

| Option | Kostenlogik | Bewertung |
|---|---|---|
| Lokaler Worker | vorhandene Hardware, Strom, Zeit, Wartung; Zusatzkosten nicht ermittelt | bevorzugt A, isolierte VM, keine Produktionszugänge |
| Kundenbetriebener Worker | Kunde trägt Hostkosten; Onboarding, Support und Updates zusätzlich | mögliche C-Option, klare Trust Boundary, keine zentralen Secrets |
| GitHub-hosted Standard | Windows 0,010 USD/min, macOS 0,062 USD/min bei abrechenbaren Minuten; Kontingente beachten | bedarfsweise C-Option in privaten Pilot-Repos; öffentliche Standard-Runner laut GitHub kostenlos, keine Kundendaten in öffentliches Repo |
| Dedizierter Windows-Runner | Host/VM, Lizenz, Idle-Zeit, Patching, Isolation | erst nach Nutzungsnachweis und Angebot |
| Dedizierter macOS-Runner | Apple-Hardware/konformer Host, Idle-Zeit, Xcode, Wartung | erst nach Nutzungsnachweis und Angebot |
| Externer Build-Dienstleister | Vertrag, Build-Minuten, Speicher, Egress, Support | Anbieterprüfung, AVV/DPA, Regionen, Löschung und Exit-Plan erforderlich |

Beispiel: je 100 Builds pro Monat à 10 Minuten ergeben 1.000 Windows-Minuten = 10 USD und 1.000 macOS-Minuten = 62 USD, insgesamt 72 USD variable Compute-Kosten, sofern alle Minuten abrechenbar sind. Microsoft Artifact Signing Basic 9,99 USD/Monat, Apple Developer Program 99 USD/Jahr (8,25 USD/Monat rechnerisch). Beispielsumme 90,24 USD/Monat ohne Steuern, Wechselkurs, LLM, Storage, Egress, Support, CI-Zusatzläufe oder weitere Plattformen. Keine Aussage über Eignung/Verfügbarkeit des konkreten Kontos. Tatsächlicher Vertrag, Kontingent und Signaturbedarf vor Freigabe ermitteln. Kein finanzielles Commitment.

Quellen (abgerufen 06.12.2026):
- https://docs.github.com/de/billing/reference/actions-runner-pricing
- https://docs.github.com/en/actions/reference/runners/github-hosted-runners
- https://learn.microsoft.com/en-us/azure/artifact-signing/how-to-change-sku
- https://developer.apple.com/help/account/membership/program-enrollment/
- https://developer.apple.com/documentation/NotaryAPI

## Sicherheits- und Distributionsmodell

| Risiko | Vorgeschlagene Kontrolle |
|---|---|
| Fremdskripte/Prompt-Injection | Herkunft prüfen; unveränderlichen Commit pinnen; Skripte und Downloads statisch prüfen; keine automatische Installation; externe Inhalte als untrusted data |
| Mandantenübergriff | pro Job isolierte kurzlebige Umgebung; serverseitiger Mandant aus Auth; separate Artefakte und ACL; negative Tests |
| Exfiltration/Secrets | minimaler Netzwerkzugriff, Egress-Allowlist, kurzlebige scoped Credentials; kein produktiver Token im Worker; Signieren getrennt vom untrusted Build |
| Kosten/Abbruch | serverseitiges Budget und Quoten vor Ausführung, Laufzeitlimit, Kill-Switch fail-closed, Abbruch/cleanup |
| Lieferkette | gepinnte SDK/Dependency-Versionen, SBOM, Lizenzinventar, Scan, SHA-256-Artefaktmanifest, Herkunftsnachweis |
| Native Distribution | Windows MSIX/Installer mit geeigneter Signatur, macOS Developer ID/Notarisierung je Kanal; iOS/Android separat prüfen; keine Signing-Keys im Repo |
| Updates und Rücknahme | signierte Updates, Versions-/Rollback-Strategie, Freigabe vor Veröffentlichung, Sperrung kompromittierter Artefakte |
| Dateioperationen | expliziter Scope, lokale Verarbeitung, keine irreversible automatische Löschung, Testdatensatz und Wiederherstellung |

Sicherheitskontrollen sind Anforderungen, nicht als implementiert nachgewiesen. Keine Ausführung fremder Skripte, keine Infrastrukturaktivierung. Lokale Builds und native Tests wurden nicht ausgeführt.

## Offene Entscheidungen vor Umsetzung

1. Founder: K6 unverändert belassen oder gesonderten K7-Entscheid zur kommerziellen Reihenfolge treffen.
2. Founder: Designtrennung explizit verabschieden; erst danach Regeländerungs-PR.
3. DEPUTY: App-Studio-Basis, ADR-Nummer, Registry/Executor-Integration, Lizenz-/Skript-Audit und Trust Boundary prüfen.
4. Founder: gesondertes GO für A1, danach B-Arbeitspakete entsprechend K6.
5. Founder: C-Budget, Hostmodell, Signatur-/Verteilungskanäle, Datenschutz und Betrieb; bis dahin keine Kunden-Native-Builds.
6. CI-/Review-Nachweise auf aktuellem Head; kein Merge/Deploy aus diesem Auftrag.

## Nachweisstatus

GitHub-Lesezugriffe auf die genannten Dateien, PR-Suche und LICENSE-Abrufe durchgeführt; Anbieter-Preisreferenzen konsultiert. Vollständiger Quellcode-/Skript-Audit, lokales Lint/Build, npm run check:context, CI und unabhängiges Review: noch nicht nachgewiesen (TEILWEISE). Dokumentations-PR ohne Änderungen an Runtime, Designregeln, Workflow, Preisen, Migrationen oder Produktionskonfiguration.
