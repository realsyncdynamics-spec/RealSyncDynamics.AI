# AP-AA-00 — Agentic AI: Scope-Harmonisierung (Entwurf)

Status: **Proposed**, 2026-12-04. Keine neue Owner-Entscheidung vorweggenommen.
Auftrag: SYNC-AA-001 / AP-AA-00. Prüfgrundlage: `e8a67a715ac2db1e99daa4ba89d8788862396ecb` und die unten verlinkten PR-Snapshots. Nur Dokumentation; kein Runtime-, Preis-, Claim-, Rechte-, Workflow- oder Deploy-Eingriff.

## 1. Bindender Bestand und Konflikt

- [PRODUCT_PRIORITIZATION.md, K4](../PRODUCT_PRIORITIZATION.md): entschieden am 27.10.2026. Plattform für KI-Mitarbeiter mit eingebauter Governance; ein Produkt, eine Codebase, ein Billing. Erster Kundenablauf: AI Receptionist für Handwerk (Anfrage, Kontakt, Terminwunsch, menschliche Übergabe).
- [PRODUCT_FOCUS.md](../PRODUCT_FOCUS.md): ältere Scope-Regel schließt allgemeine Agentenausführung und generische Builder aus; neue Domänen bedürfen einer bewussten Entscheidung. K4 sieht die separate Angleichung ausdrücklich vor. Widerspruch nicht durch Codeänderung umgehen.
- [RealSync OS Kernel](../product/realsync-os-kernel.md): Intent → Policy → Plan → Execute → Observe → Verify → Evidence. Bestehende SiteOS- und Governance-Bausteine wiederverwenden.
- [AGENTS.md](../../AGENTS.md): Sicherheitsregeln, einzeln freizugebende Änderungen und nachweisbare Produktclaims bleiben bindend. Kein automerge-Label.

## 2. Entscheidungsvorschlag AA-D1 bis AA-D4

| ID | Vorschlag |
|---|---|
| AA-D1 | K4 bleibt Marktpositionierung. Governance Runtime ist verbindlicher technischer Kontrollkern, kein zweites Produkt. Keine eigenständige allgemeine Agentenplattform. |
| AA-D2 | Die neun vom Auftrag vorgeschlagenen Module Pages, App Builder, Voice, Ads, Insights, CreatorSeal, Compliance, Workflow, Agent OS API sind **Zielkandidaten**, keine Freigabe neuer Domänen oder Produktiv-Claims. Jede Domäne wird anhand K4, Scope und realer Fähigkeiten einzeln entschieden. AI Receptionist bleibt erster Kundenablauf. |
| AA-D3 | ACP und Context Engineering sind plattformweite Fähigkeiten; App Studio ist eine gemeinsame Oberfläche, keine neue Runtime. Interne Entwicklungsagenten bleiben getrennt von Kundenagenten. Vorhandene Identität, Policy, Ledger, Freigaben, Tenant-RLS und Evidence wiederverwenden; keine zweite Datenbank, kein zweites Billing, keine neuen Limits ohne Entscheidung. |
| AA-D4 | Nach Owner-Freigabe die veralteten Aussagen in PRODUCT_FOCUS.md gezielt an K4 angleichen. ROADMAP und übrige Doku separat auf Konsistenz prüfen. Neue Produktdomänen, Preise, Datenschutzprofile, Produktions-Claims und Änderungen an AGENTS.md benötigen ihre vorgesehenen Einzel-Freigaben. |

## 3. Abgleich laufender Arbeit (keine parallelen Implementierungen)

| Arbeit | Referenz | Konsequenz für AP-AA |
|---|---|---|
| ACP-Bestandsaufnahme und Budget-ADR | [#2484](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2484), offen, Head ef017391 | AP-AA-01 verweist auf AP-ACP-00 ff.; B1–B5 und Registry-/Policy-Entscheidungen nicht vorwegnehmen. |
| Skill-first Engineering | [#2489](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2489), Draft | vorhandene Recovery-/Mapping-/QA-Skills berücksichtigen; SYNC-CEF-001 nicht als im main belegte Spezifikation ausgeben. |
| App Studio | [#2491](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2491) / [#2492](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2492), offen | ADR 0012 Proposed; UI-Hülle ≠ vollständige Ausführungsplattform; bestehende Entitlements und Build-Sitzungsvertrag verifizieren. |
| Workspace | [#2518](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2518), Draft | baut auf #2492; keine zweite Workspace-Shell. Chat/Research/Agent-Anbindung nicht behaupten. |
| Runtime EU-VPS | [#2519](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2519), Draft | externe Betriebsblocker laut PR: Host/Secret/Environment-Gate. Keine Bereitstellung aus Codeexistenz ableiten. |
| ACP-Sicherheit | [#2523](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2523), offen | Actor aus JWT, Quota vor Provider, direkte Gateway-Aufrufe; nach Merge und Tests neu inventarisieren, nicht doppelt implementieren. |
| Deployment | [#2525](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2525), [#2527](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2527), [#2528](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI/pull/2528), gemergt | Cloudflare bleibt Hosting. Actions-Cutover ist vorbereitet, nicht als vollzogen behaupten. |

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

1. AP-AA-00: Owner entscheidet AA-D1–D4; erst danach Scope-Dokument ändern.
2. AP-AA-01: bestehendes ACP-Paket fortführen, insbesondere B1–B5; AP-3 Policy-SSoT und offene Sicherheits-PRs prüfen. Kein pauschales Limit erfinden. Prüfen, ob ein Aufruf genau eine Kostenreservierung und einen Ausführungsnachweis hat.
3. AP-AA-02/03: AI Receptionist mit Testmandant durchgängig abnehmen (Anfrage → Anliegen/Kontakt → Terminwunsch → Mensch; bestätigte Buchung nur mit Nachweis). Fehlende Runtime-Infrastruktur ausdrücklich als Blocker ausweisen. Keine echten Kundendaten in Tests.
4. AP-AA-04–07: vorhandene Workflows, Wissen, Lead-Funktionen und Remediation nach K4 priorisieren; neue Domänen erst nach AA-D2. Pro Fähigkeit echte Ausführung, Tenant-Negativtest, Berechtigungsprüfung, Budget-/Fehlerpfad und Evidence belegen.
5. Status ausschließlich gemäß `src/product/implementation-status.ts`; keine Live-Behauptung aus Tests, PR oder Vorschau. Bestehende PR-Freigaben unverändert.

## 6. Nachweisgrenzen

GitHub-Code und ausgewählte PR-Metadaten/Dateilisten gelesen. Kein vollständiger Scan aller offenen PRs, keine neue CI, keine produktive DB-, Provider- oder Telefonie-Prüfung. Keine unabhängige Reviewer-Freigabe erfolgt. Die vollständigen externen Auftragstexte SYNC-ACP-SPEC-001 und SYNC-CEF-001 wurden auf dem untersuchten main-Suchstand nicht gefunden; #2484 referenziert ACP als Entwurf. Keine Freigabe aus diesem Dokument ableiten.
