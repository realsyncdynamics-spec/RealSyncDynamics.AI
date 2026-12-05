# AP-AA-00: Agentic AI und Scope-Harmonisierung

Status: **AA-D1 bis AA-D4 am 04.12.2026 zur Dokumentationsumsetzung in PR #2530 freigegeben.** Kein Merge, Deployment oder Umsetzungs-GO für nachgelagerte Pakete.
Auftrag: SYNC-AA-001 / AP-AA-00. Prüfgrundlage: `e8a67a715ac2db1e99daa4ba89d8788862396ecb` und die unten verlinkten PR-Snapshots. Nur Dokumentation; kein Runtime-, Preis-, Claim-, Rechte-, Workflow- oder Deploy-Eingriff.

## 1. Bindender Bestand und aufgelöster Dokumentationskonflikt

- [PRODUCT_PRIORITIZATION.md, K4](../PRODUCT_PRIORITIZATION.md): entschieden am 27.10.2026. Plattform für KI-Mitarbeiter mit eingebauter Governance; ein Produkt, eine Codebase, ein Billing. Erster Kundenablauf: AI Receptionist für Handwerk (Anfrage, Kontakt, Terminwunsch, menschliche Übergabe).
- [PRODUCT_FOCUS.md](../PRODUCT_FOCUS.md): in diesem PR an K4 angeglichen. Der bisherige Widerspruch zwischen Governance als einziger Produktpositionierung und KI-Mitarbeitern als Kernangebot wird dokumentarisch aufgelöst. Die Freigabepflicht für neue Domänen bleibt.
- [RealSync OS Kernel](../product/realsync-os-kernel.md): Intent → Policy → Plan → Execute → Observe → Verify → Evidence. Bestehende SiteOS- und Governance-Bausteine wiederverwenden.
- [AGENTS.md](../../AGENTS.md): Sicherheitsregeln, einzeln freizugebende Änderungen und nachweisbare Produktclaims bleiben bindend. Kein automerge-Label.

## 2. Freigegebene Entscheidungen AA-D1 bis AA-D4

| ID | Entscheidung |
|---|---|
| AA-D1 | K4 bleibt Marktpositionierung. Governance Runtime ist verbindlicher technischer Kontrollkern, kein zweites Produkt. Keine eigenständige allgemeine Agentenplattform. |
| AA-D2 | Pages, App Builder, Voice, Ads, Insights, CreatorSeal, Compliance, Workflow und Agent OS API bilden das **strategische Ausbauziel**, ohne einzelnen Domänen, Produktiv-Claims oder Releases vorzugreifen. AI Receptionist für Handwerk ist der erste kommerzielle Kundenablauf. |
| AA-D3 | Agent OS (Ausführung), Context Engineering (zulässige, auftragsbezogene Quellen) und ACP (Steuerung und Nachweise) bilden eine gemeinsame Zielarchitektur. App Studio und Workspace sind Oberflächen, keine zusätzlichen Runtimes. Interne Entwicklungsagenten bleiben getrennt von Kundenagenten. Vorhandene Identität, Policy, Ledger, Freigaben, Tenant-RLS und Evidence wiederverwenden; keine zweite Datenbank, kein zweites Billing, keine neuen Limits ohne Entscheidung. |
| AA-D4 | PRODUCT_FOCUS.md ist in PR #2530 gezielt an K4 angeglichen. ROADMAP und übrige Doku separat auf Konsistenz prüfen. Neue Produktdomänen, Preise, Datenschutzprofile, Produktions-Claims und Änderungen an AGENTS.md benötigen ihre vorgesehenen Einzel-Freigaben. |

**Klarstellung des Owners vom 05.12.2026:** K6 vom 25.11.2026 gilt für die Produktreihenfolge (P0 Governance OS als Kontrollschicht, P1 Landingpage-Builder, P2 Voice Agent / AI Receptionist, P3 App Builder, Automation OS, Software Factory, P4 Creative Studio). Soweit AA-D1, AA-D2 und AA-D4 den AI Receptionist für Handwerk als ersten kommerziellen Kundenablauf nennen, sind sie dadurch überholt: Der erste Kundenablauf ist der Landingpage-Builder, der AI Receptionist der zweite. Die Positionierung aus K4 sowie AA-D3 bleiben unverändert. `PRODUCT_FOCUS.md` folgt K6.

## 3. Abgleich laufender Arbeit (keine parallelen Implementierungen)

| Arbeit | Referenz | Konsequenz für AP-AA |
|---|---|---|
| ACP-Bestandsaufnahme und Budget-ADR | [#2484](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2484), offen | AP-AA-01 verweist auf AP-ACP-00 ff.; B1–B5 und Registry-/Policy-Entscheidungen nicht vorwegnehmen. |
| Skill-first Engineering | [#2489](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2489), Draft | vorhandene Recovery-/Mapping-/QA-Skills berücksichtigen; SYNC-CEF-001 nicht als im main belegte Spezifikation ausgeben. |
| App Studio | [#2491](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2491) / [#2492](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2492), offen | ADR 0012 fachlich weiterhin Proposed (GitHub-PR offen, kein Draft); UI-Hülle ≠ vollständige Ausführungsplattform; bestehende Entitlements und Build-Sitzungsvertrag verifizieren. |
| Workspace | [#2518](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2518), offen (kein Draft) | baut auf #2492; keine zweite Workspace-Shell. Chat/Research/Agent-Anbindung nicht behaupten. |
| Runtime EU-VPS | [#2519](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2519), Draft | externe Betriebsblocker laut PR: Host/Secret/Environment-Gate. Keine Bereitstellung aus Codeexistenz ableiten. |
| ACP-Sicherheit | [#2523](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2523), offen | Actor aus JWT, Quota vor Provider, direkte Gateway-Aufrufe; nach Merge und Tests neu inventarisieren, nicht doppelt implementieren. |
| Deployment | [#2525](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2525), [#2527](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2527), [#2528](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2528), gemergt | Cloudflare bleibt Hosting. Actions-Cutover ist vorbereitet, nicht als vollzogen behaupten. |

**Abgleich am 04.12.2026:** Die Dateilisten der sieben Architektur-PRs überschneiden sich nicht mit den beiden Dokumenten in #2530. #2492 und #2518 überschneiden sich dagegen in der Studio-Hülle und in Routing, Navigation und Tests. #2491 bleibt der fachliche Bezug für #2492; #2518 baut auf dessen Hülle auf. #2519 ist ein separater Betriebsstrang, keine Betriebsfreigabe aus AP-AA-00. #2484 und #2523 ergänzen sich als Entwurf bzw. laufende Sicherheitsnacharbeit; offene Budget- und Policy-Entscheidungen werden nicht doppelt festgelegt. #2489 betrifft interne Engineering-Skills, nicht Kundenagenten. Geprüfte Heads: [#2484](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2484) `ef017391`, [#2489](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2489) `b01a7c1b`, [#2491](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2491) `b0bd8fcc`, [#2492](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2492) `9992804e`, [#2518](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2518) `9bfdc4f1`, [#2519](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2519) `dd417a96`, [#2523](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2523) `30d277ff`.

**Offene Doku-Folgearbeit:** [ROADMAP.md](../../ROADMAP.md) und die ältere [Agent-OS-Architekturdoku](./agent-os.md) verwenden noch die frühere externe Compliance-Positionierung. Für die Produktpositionierung gilt K4; beide Referenzen bleiben hier unverändert. Die strategischen Modulnamen begründen keinen öffentlichen Agent-OS-Claim. Die dort dokumentierten Reife- und Sicherheitsanforderungen bleiben bestehen.

## 4. Capability-Matrix (statische Stichprobe, keine Produktionsabnahme)

| Fähigkeit | Beleg auf Prüfstand | Reife / offene Abnahme |
|---|---|---|
| Voice | `supabase/functions/provision-voice-agent/handler.ts`, `apps/agent-runtime/src/voice-policy.ts`, `test/edge/provision-voice-agent.test.ts` | Provisionierung, Policy, Testcode vorhanden. Telefon-E2E, Provider-Konfiguration und Grok/ElevenLabs-Datenschutzabnahme offen. |
| Kundenservice | `docs/ARCHITECTURE_CURRENT.md` W0 (Inbox-Bestand), K4 | PR C, kanonischer Handoff und vollständiger Kundenablauf nicht hier verifiziert. |
| Workflow | `src/features/workflows/WorkflowsView.tsx`, `supabase/functions/workflow-trigger/index.ts`, `docs/product/automation-skills.md` | n8n-Bridge und Run-Modell vorhanden; Skill-Bindungen und Live-Callbacks verifizieren; atomare Quota separat prüfen. |
| Lead | `supabase/functions/sales-lead/index.ts`, `src/features/admin/LeadsView.tsx` | Erfassung/Verwaltung belegt, autonome Qualifizierung/Vertrieb nicht nachgewiesen. |
| Wissen | `docs/ai-os/README.md`, `src/core/hermes-agent/README.md` | interne Wissensbasis und Hermes-Bausteine; kundenbezogene, autorisierte Wissensquellen, Herkunft, RLS und Prompt-Injection-Abnahme offen. |
| Agent OS / ACP | `apps/agent-runtime/src/voice-policy.ts`, `supabase/functions/agent-os-runner/index.ts`, #2484/#2523 | Verträge und Teile der Ausführung vorhanden; flächendeckende Autorität, Identität, Budget, Freigaben und produktive Pfade nicht nachgewiesen. |
| Self-Healing | `src/core/runtime/remediation.ts`, `supabase/migrations/20260505000000_workflow_runs_sweeper.sql` | Remediation-Vertrag und Recovery-Mechanismen; keine autonome Produktionsreparatur behaupten. |

## 5. Ausführungsgates

1. AP-AA-00: Freigegebene Scope-Dokumentation im bestehenden PR prüfen. CI auf dessen aktuellem Head und technisch unabhängige GitHub-Review vor einer separaten Merge-Entscheidung nachweisen.
2. AP-AA-01: bestehendes ACP-Paket fortführen, insbesondere B1–B5; AP-3 Policy-SSoT und offene Sicherheits-PRs prüfen. Kein pauschales Limit erfinden. Prüfen, ob ein Aufruf genau eine Kostenreservierung und einen Ausführungsnachweis hat.
3. AP-AA-02/03: AI Receptionist mit Testmandant durchgängig abnehmen (Anfrage → Anliegen/Kontakt → Terminwunsch → Mensch; bestätigte Buchung nur mit Nachweis). Fehlende Runtime-Infrastruktur ausdrücklich als Blocker ausweisen. Keine echten Kundendaten in Tests.
4. AP-AA-04–07: vorhandene Workflows, Wissen, Lead-Funktionen und Remediation nach K4 priorisieren; neue Domänen erst nach gesonderter Freigabe. Pro Fähigkeit echte Ausführung, Tenant-Negativtest, Berechtigungsprüfung, Budget-/Fehlerpfad und Evidence belegen.
5. Status ausschließlich gemäß `src/product/implementation-status.ts`; keine Live-Behauptung aus Tests, PR oder Vorschau. Bestehende PR-Freigaben unverändert.

## 6. Nachweisgrenzen

GitHub-Code und ausgewählte PR-Metadaten/Dateilisten gelesen. Kein vollständiger Scan aller offenen PRs und keine produktive DB-, Provider- oder Telefonie-Prüfung. Maßgeblich für CI und Review sind die aktuellen GitHub-Nachweise zu PR #2530. Die vollständigen externen Auftragstexte SYNC-ACP-SPEC-001 und SYNC-CEF-001 wurden auf dem untersuchten main-Suchstand nicht gefunden; #2484 referenziert ACP als Entwurf. Keine operative Freigabe aus diesem Dokument ableiten.
