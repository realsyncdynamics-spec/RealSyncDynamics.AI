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
- [Skill Registry](../skills/skill-registry.md), [routeSkill](../../src/lib/skills/router.ts): Code auf main: neun Profile in `src/lib/skills/registry.ts` (die Registry-Doku listet sieben; `ai-act-risk` und `gdpr-audit` fehlen dort — Doku/Code-Widerspruch, Code maßgeblich), deterministische Trigger-Heuristik, Risiko/Guardrails; dokumentierte Runtime-Bindings mit Executor, Manifesten und Approval-Invarianten. Routing allein autorisiert keine Ausführung.
- [REA](../../.claude/agents/rea.md): interner Repo-Entwicklungsagent; kein Kunden-Build-Service. App Studio ADR 0012 (#2491) und Workspace-Isolation (#2492) sind offene PRs, keine bestätigte Produktion. ADR 0013 und ADR-README waren unter den erwarteten Pfaden auf main nicht abrufbar. AP-02-Befund (06.12.2026): Höchste Nummer auf main ist 0011; 0012 ist durch PR #2491 (App Studio) belegt und wird zugleich in einem lokalen, nicht eingecheckten App-Studio-Entwurf mit Nummer 0013 für eine Budget-ADR genannt. Entschieden am 06.12.2026 (Eigentümer): App Studio = 0012 (#2491), 0013 reserviert für Budget-Autorität, dieses ADR bleibt 0014; Index in PR #2569 (`docs/adr/README.md`). Pilot A1: vorerst kein GO, erst nach DEPUTY-Review dieses ADR.
- BuildStudioPage, automation_skills und Context Engineering: Kandidaten aus der vorherigen Bestandsaufnahme; tatsächliche Schnittstellen, Migrationsstand, Auth und Reife vor Phase B erneut aus Code verifizieren. Keine neue Tabelle allein aufgrund dieses ADR.
- [BAMA](https://github.com/daveebbelaar/bama) und [BAWA](https://github.com/daveebbelaar/bawa): jeweilige LICENSE am 06.12.2026 gelesen, MIT, Copyright Dave Ebbelaar 2026; identischer Lizenz-Blob 78ccf7fac5a3b594d1988ea44f54b72893b675f1. Der Lizenz-Blob ist an beiden gepinnten Commits verifiziert (zweites DEPUTY-Review). Für A0 gepinnte Upstream-Commits (AP-02): BAMA `22dc792ea040a35270c219c669f626594267aa1f` (2026-11-05), BAWA `54bb09a19cad751ed7e217477e81d5c7660221bd` (2026-11-01). BAMA Swift/SwiftUI, BAWA C#/WinUI; Entwicklerwerkzeuge mit lokalem Skript-/Build-Zugriff, keine SaaS-Bibliothek. Skill-Anzahl (21/22) und Skriptdetails stammen aus vorangegangener Bestandsaufnahme; statischer Skript-Audit siehe Anhang A. Lizenzhinweise bei Übernahme erhalten, transitive Lizenzen separat prüfen.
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

Routing und Phasenkoordination getrennt halten: routeSkill selektiert deterministisch aus zugelassenen Profilen; der vorhandene Executor (`src/core/runtime/executor.ts`) prüft heute Registry, Handler, Eingabe, Capabilities und Approval-Gate. **Budget-Reservierung und Kill-Switch prüft er nicht**, und `tenant_id` kommt aus der `ExecutionInput` des Aufrufers (DEPUTY-Befund 06.12.2026). Für B2 sind daher Voraussetzung: serverseitige Budget-Prüfung vor Ausführung (Abhängigkeit von ADR 0013 Budget-Autorität bzw. `cost_check_and_reserve`), Kill-Switch fail-closed und Mandant ausschließlich serverseitig aus der Auth-Sitzung (AGENTS.md). Ein möglicher Phasenstatus ist nur Workflow-Daten, keine zweite Policy-Engine. App Studio nutzt bestehende UI-/API-Verträge; kein Client-Zugriff auf Build-Secrets. Web-Vorschau bleibt isoliert; niemals generierten Code in der privilegierten App-Origin ausführen. Supabase dient gegebenenfalls dem autorisierten Status/Artefakt-Metadatenzugriff, Cloudflare Pages der Web-Auslieferung, nicht nativen OS-Builds.

## Roadmap und Gates

| Stufe | Umfang | Exit-Gate |
|---|---|---|
| A0 | Inventar, feste Upstream-Commit-SHAs, statischer Skript-/Dependency-Audit, Lizenzinventar | unabhängiger Review; keine ungeprüfte Ausführung |
| A1 | optionaler Windows Duplicate Finder in separatem Repo, lokal in isolierter VM, ausschließlich synthetische Testdateien | separates GO; keine produktiven Secrets; identischer Inhalt per Hash plus Bytevergleich vor destruktiver Aktion, TOCTOU-Schutz; Hardlinks/Symlinks/Reparse Points prüfen; bestätigte Kopien in Papierkorb, Wiederherstellung testen |
| A2 | optionaler macOS-Pilot, geeigneter Apple-Host | eigenes GO, native UI-/Funktionsprüfungen |
| B0 | aktuelle App-Studio-PRs und bestehende Skill-/Runtime-Verträge abgleichen | Basisarchitektur akzeptiert, keine Doppelstruktur; Ablageort für Phasenstatus und Artefakt-Manifest festgelegt unter Wiederverwendung vorhandener Bausteine (`ExecutionTracer`/`runtime_events`, Approvals/`runtime_approval_gates`; Evidence-Ziel aus `audit_evidence`, `ai_evidence_events`, `governance_evidence` konkret festlegen), keine neue Parallelstruktur |
| B1 | Discovery, Requirements, Architecture, Planning, Implementation, Design als separat aufrufbare Schritte | Workflow-Vertrag und negative Berechtigungstests |
| B2 | Testing, Security, Packaging, Release, Maintenance für Web/PWA; Artefakt-Manifest, UI-Vorschau | Budget-/Kill-Switch-Prüfung im Ausführungspfad nachgewiesen (siehe Zielarchitektur), Sandbox-/Mandantentests, reproduzierbarer Build, DEPUTY-Review und bestehende Release-Gates |
| C | Windows/macOS, danach Android/iOS als mögliche App-Builder-Adapter | separate Produkt-, Architektur-, Datenschutz-, Kosten- und Distributionsfreigabe; kein automatisches GO |

A und B sind unterschiedliche Pfade. A dient der internen Lernkurve; B darf K6 P0/P1/P2 nicht verzögern. C bleibt NO-GO bis zur Freigabe. Kein konkreter Liefertermin oder Leistungsclaim.

## Design

AGENTS.md schreibt Hard-Edge-UI vor (90°-Kanten, Monospace für Metadaten, Palette Obsidian/Titanium/Security-Blue). Eine helle Kundensicht verträgt sich mit den Kanten, nicht aber mit der Palette; Rev. 1.1 wünscht eine helle Kundensicht. Vorschlag: helles Customer Workspace, bestehende Hard-Edge Governance/Security Console, individuell gestaltete generierte Apps. Kontrast, Tastaturnavigation, reduzierte Bewegung, Statusfarben und responsive Darstellung prüfen. Keine Regeländerung ohne separaten Founder-Entscheid. PR #2518 als Referenz prüfen, nicht als bereits geltenden Designstandard behaupten.

[Draftly](https://www.draftly.space/) dient nur intern als funktionale Referenz (keine öffentliche Aussage, kein Vergleichsclaim): Designbibliothek, Branchenvorlagen, Prompt-to-Website, visueller Editor, Animationen, Medien, Responsive Preview, Export und Veröffentlichung. Eigene Vorlagen/Assets erstellen oder separat lizenzieren. Keine Kopie proprietärer Designs oder Quellen. Keine externe Medienintegration ohne Datenschutz-, Kosten- und Rechteprüfung.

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
| Datenresidenz und Drittland | EU-Verarbeitung bevorzugen; GitHub-hosted Runner und Signing-Dienste sind nicht automatisch EU-gebunden; vor Nutzung Region, Drittlandübermittlung und AVV/DPA je Dienst prüfen; keine Kundendaten in nicht EU-gebundene Dienste ohne Rechtsgrundlage |
| Missbrauch generierter Apps | Nutzungsrichtlinie; Prüfung vor Signatur/Veröffentlichung gegen Phishing/Schadsoftware; Prüfpfad, wer welchen Build ausgelöst, freigegeben und signiert hat |
| Mandantenübergriff | pro Job isolierte kurzlebige Umgebung; serverseitiger Mandant aus Auth; separate Artefakte und ACL; negative Tests |
| Exfiltration/Secrets | minimaler Netzwerkzugriff, Egress-Allowlist, kurzlebige scoped Credentials; kein produktiver Token im Worker; Signieren getrennt vom untrusted Build |
| Kosten/Abbruch | serverseitiges Budget und Quoten vor Ausführung, Laufzeitlimit, Kill-Switch fail-closed, Abbruch/cleanup |
| Lieferkette | gepinnte SDK/Dependency-Versionen, SBOM, Lizenzinventar, Scan, SHA-256-Artefaktmanifest, Herkunftsnachweis |
| Prompt-Injection über Kundenanforderungen | Anforderungen und Referenzinhalte als untrusted data; generierter Code nur in isolierter Sandbox; statische Prüfung und Review vor Build/Freigabe; keine Secrets im Generierungskontext |
| Worker-Images | gepinnte, reproduzierbare Images mit Herkunftsnachweis; definierter Patchzyklus; kurzlebig pro Job |
| Signierschlüssel | Verwahrung in HSM/KMS bzw. Cloud-Signing-Dienst; Signieren als getrennter, freigabepflichtiger Schritt (Vier-Augen); kein Schlüssel im Worker |
| Aufbewahrung und Löschung | Fristen für Artefakte, Build-Logs und Kundeneingaben festlegen; Löschung nachweisbar (DSGVO); Logs ohne personenbezogene Rohdaten |
| Preview-Origin | generierte Web-Apps nur auf separater Sandbox-Domain, nie auf der App-Origin; konkrete Domain vor B2 festlegen |
| Lizenzen generierten Codes | Abhängigkeiten generierter Apps per SBOM und Lizenzscan prüfen; Herkunft von Vorlagen/Assets dokumentieren |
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

## Anhang A — Statischer Skript-Audit (AP-02, TEILWEISE)

Stand 06.12.2026, auf den oben gepinnten Commits. Nur gelesen (GitHub API), nichts ausgeführt oder installiert. Alle Skripte und Plugin-Manifeste vollständig gelesen; `SKILL.md` und Referenzdateien nur per Mustersuche; `specs/*.md`, Bilddateien und transitive NuGet-Abhängigkeiten nicht geprüft.

**Gemeinsam:** `plugin.json`/`marketplace.json` registrieren nur Skills — keine Hooks, MCP-Server oder Commands, nichts läuft automatisch. Einstiegs-Skills `bama`/`bawa` mit `disable-model-invocation: true`. Kein Download-und-Ausführen (`curl|sh`, `iex`), keine Rechteausweitung, keine Registry-Änderung, keine Telemetrie. LICENSE MIT, keine abweichenden Lizenz-Header.

| Befund | Fundstelle | Risiko | Kontrolle für A1 |
|---|---|---|---|
| `allowed-tools` mit `Bash(git *)`, `Bash(dotnet *)`/`Bash(swift *)` erlaubt bei aktivem Skill u. a. `git push` oder `dotnet tool install` ohne Rückfrage | BAWA `skills/start/new-windows-app/SKILL.md:5` (gegengeprüft), `ship/build-and-verify/SKILL.md:4`, `design/app-icon/SKILL.md:4`; BAMA analog | mittel | Frontmatter im Fork entfernen oder einschränken; Agent ohne Push-Recht |
| `link-skills.ps1` entfernt gleichnamige Einträge (Junctions, Dateien, leere Ordner; gefüllte Verzeichnisse scheitern) in `~/.claude/skills` und `~/.agents/skills` (`(Get-Item $link).Delete()`) und legt Junctions an; generische Namen (`research`, `clone`, `performance`); BAMA/BAWA kollidieren | BAWA `scripts/link-skills.ps1:10-11` (gegengeprüft), BAMA `scripts/link-skills.sh:12` (`ln -sfn`) | mittel | nie ausführen; nur Plugin-Installation; BAMA und BAWA nicht gemeinsam verlinken |
| `-ExecutionPolicy Bypass` pro Prozess | BAWA `plan/clone/SKILL.md:45`, `start/new-windows-app/SKILL.md:68-72` | niedrig | bei signaturpflichtiger Policy beachten |
| App-spezifische Löschungen/Kopien außerhalb des Projekts (`rm -rf ~/Applications/<App>.app`, `robocopy /MIR` nach `%LOCALAPPDATA%\Programs\<App>`), `Stop-Process -Force` nach App-Name | BAMA `template/build.sh:42`; BAWA `template/build.ps1:31,46,50-56` | niedrig | nur in isolierter VM |
| Installationen werden empfohlen: `winget install Microsoft.DotNet.SDK.10` ohne Rückfrage-Hinweis; `dotnet tool install --global` mit „Ask before installing“; dauerhafte Änderung `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, ausdrücklich durch den Nutzer | BAWA `start/new-windows-app/SKILL.md:62`, `:69-72`; `code/performance/SKILL.md:39-40` | niedrig | Einzelfreigabe je Installation |
| HIG-JSON-Download von developer.apple.com (nur geparst) | BAMA `design/mac-design/scripts/hig.sh:12,18` | niedrig | — |
| NuGet-Pakete exakt gepinnt (u. a. Microsoft.WindowsAppSDK 2.6.4, Microsoft.Data.Sqlite 10.0.14, CommunityToolkit.Mvvm 8.4.2, Svg.Skia 5.2.3), aber ohne Lockfile; BAMA ohne externe Swift-Pakete | BAWA-Template `*.csproj`; BAMA `Package.swift` | niedrig | Lockfile und SBOM im Pilot-Repo |

**Urteil:** Für einen internen Pilot (A1) vertretbar unter den Bedingungen: (1) nur `/plugin install`, kein `link-skills`; (2) `allowed-tools` entfernt/eingeschränkt; (3) separates Repo, Agent ohne Push-Recht; (4) Installationen nur nach Einzelfreigabe. Der Audit ist TEILWEISE und ersetzt kein unabhängiges DEPUTY-Review.

## Nachweisstatus

GitHub-Lesezugriffe auf die genannten Dateien, PR-Suche und LICENSE-Abrufe durchgeführt; Anbieter-Preisreferenzen konsultiert. Statischer Skript-Audit TEILWEISE (Anhang A); lokales Lint/Build, npm run check:context, CI und unabhängiges Review: noch nicht nachgewiesen (TEILWEISE). Dokumentations-PR ohne Änderungen an Runtime, Designregeln, Workflow, Preisen, Migrationen oder Produktionskonfiguration.
