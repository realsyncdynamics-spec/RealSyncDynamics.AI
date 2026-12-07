# Sync & AI: Produktfokus

> Dieses Dokument definiert den Produktumfang. Grundlage sind die [Founder-Entscheidungen K4 vom 27.10.2026 (Positionierung) und K6 vom 25.11.2026 (Produktreihenfolge)](./PRODUCT_PRIORITIZATION.md), harmonisiert durch [AP-AA-00](./architecture/agentic-ai-scope-harmonisierung-2026-12-04.md). Strategischer Ausbau, Umsetzungsfreigabe und nachgewiesene Produktreife sind getrennte Entscheidungen. Neue Domänen brauchen weiterhin eine ausdrückliche Owner-Entscheidung, bevor dafür Code hinzugefügt wird.

## Was wir sind

**Eine Plattform für KI-Mitarbeiter mit eingebauter Governance** für KMU mit Kundenkontakt. Kunden sollen mehr Anfragen erreichen, Terminwünsche erfassen und Routinearbeit abgeben können. Berechtigungen, Freigaben, Monitoring und Nachweise sind Teil der Plattform, kein separates Produkt. Es bleibt bei einem Produkt, einer Codebase, einem gemeinsamen Dashboard und einem Billing. Kostenlose Checks bleiben ein Einstieg, nicht das einzige Angebot.

## Produktreihenfolge (K6)

| Priorität | Produkt | Rolle |
|---|---|---|
| P0 | Governance OS | Verpflichtende Kontrollschicht unter allen Produkten; keine eigene Vermarktungspriorität |
| P1 | Landingpage-Builder | Erstes Verkaufsprodukt, Teil des App Builders |
| P2 | Voice Agent / AI Receptionist | Zweites Verkaufsprodukt |
| P3 | App Builder, Automation OS, Software Factory | Danach |
| P4 | Creative Studio | Danach |

Diese Reihenfolge ist keine Aussage zur heutigen Verfügbarkeit.

## Erster kommerzieller Kundenablauf: Landingpage-Builder (P1)

Ein Betrieb erstellt eine geführte Landingpage, prüft und veröffentlicht sie. Freigaben, Monitoring und Nachweise laufen über die Governance-Schicht (P0). Der konkrete Abnahmeablauf wird in einem eigenen Arbeitspaket festgelegt.

## Zweiter Kundenablauf: AI Receptionist (P2)

1. Anfrage entgegennehmen.
2. Anliegen und Kontaktdaten erfassen.
3. Terminwunsch aufnehmen, klar getrennt von einer bestätigten Buchung.
4. Anliegen und Kontext an einen Menschen übergeben. Einen Termin erst nach nachweislich erfolgreicher Buchung bestätigen; bei Unsicherheit übergeben.

Branchen und Zielwerte des Voice Agents regelt K5 (PR #2441).

## Strategisches Ausbauziel

Die neun Module sind das gemeinsame strategische Ausbauziel, kein paralleles Bau- oder Releaseprogramm. Die Tabelle definiert Zielrollen, keinen aktuellen Lieferstand, keine neuen Entitlements und keine kommerzielle Aktivierung.

| Modul | Zielrolle |
|---|---|
| SYNC Pages | Geführte Landingpages und Websites für Kundenabläufe. |
| App Builder | Geführte Erstellung von Anwendungen in der gemeinsamen Oberfläche. |
| Voice | Sprach- und Telefonassistenten, beginnend mit dem AI Receptionist (P2). |
| Ads | Unterstützte Werbeabläufe im selben Workspace. |
| Insights | Gemeinsame Auswertung von Anfragen und Abläufen. |
| CreatorSeal | Herkunftsnachweise für digitale Inhalte; nicht Teil der ersten Abnahme. |
| Compliance | Prüfungen, Freigaben und Nachweise in Kundenabläufen. |
| Workflow | Kontrollierte Automatisierung von Kundenabläufen. |
| Agent OS API | Schnittstelle für autorisierte, kontrollierte Agentenausführung. |

## Gemeinsame Zielarchitektur

- **Agent OS** führt typisierte Kundenagenten und Abläufe mit klaren Fähigkeiten aus. Die [Kernel-Architektur](./product/realsync-os-kernel.md) beschreibt den Zielpfad von Absicht und Policy bis Verifikation und Evidence. App Studio und Workspace sind Oberflächen, keine eigenen Runtimes. Agent OS API ist ein Modul, nicht eine zweite Plattform.
- **Context Engineering** stellt pro Auftrag nur die benötigten, mandantengebundenen und zulässigen Quellen mit nachvollziehbarer Herkunft bereit. Kontext erteilt keine Berechtigung. Interne Entwicklungsagenten bleiben von Kundenagenten und Kundendaten getrennt.
- **Agent Control Plane (ACP)** ist die gemeinsame Steuerung für Identität, Mandant, Policy, Budget, Freigaben, Kill Switch und Audit/Evidence. Vorhandene Identität, Policy, Ledger und Tenant-RLS wiederverwenden. Ziel ist eine einheitliche Kontrolle, keine Behauptung, dass jeder Pfad bereits angebunden ist. Detailentscheidungen zu Budgets und Limits bleiben separat.
- Die **Governance Runtime** ist der technische Kontrollkern unter den Kundenabläufen. Kein zweites Backend, keine zweite Datenbank und kein zweites Billing aus dieser Entscheidung ableiten.

## Was wir nicht sind

| Nicht | Abgrenzung |
|---|---|
| ERP, Warenwirtschaft, Buchhaltung oder eigenes CRM | Bestehende Systeme anbinden statt ersetzen. |
| Eigenes IAM oder Ticket-System | Vorhandene Identität, Mandantentrennung und Übergabekanäle nutzen. |
| Allgemeine, unkontrollierte Agentenplattform | Nur klar abgegrenzte Kundenabläufe mit expliziten Rechten und Nachweisen. |
| Beliebiger Website- oder App-Baukasten | Geführte Builder unterstützen konkrete Kundenabläufe. |
| LLM-only-Datenschutzerklärungen | Regelengine, Vorlagen und Evidence statt bloßer Freitextgenerierung. |

## Kern-Bausteine (Phase A — laufend)

Diese vier vorhandenen Governance-Bausteine bilden den technischen Unterbau. Die Liste ist keine Betriebsabnahme.

1. **Event-Bus mit eingefrorenen Schemata**
   - Quelle: `src/core/runtime/governanceEvents.ts`
   - Persistenz: `public.runtime_events` (append-only, RLS-isoliert)
   - Subscriber müssen idempotent sein.

2. **Evidence-Chain**
   - Append-only, immutable, deterministische Hashes (SHA-256 über kanonisches JSON).
   - Quelle: `src/core/runtime/evidence.ts`
   - Replay-fähig via `runtime_events` + `runtime_executions.input_hash/output_hash`.

3. **Agent-Contracts**
   - Quelle: `src/core/runtime/types.ts` + `src/lib/enterprise-ai-os/agents/`
   - Jeder Agent: typisierte Inputs/Outputs, explizite Capabilities,
     explizite Autonomie-Stufe. Keine "intelligenten Super-Agenten".

4. **Remediation-Layer**
   - Quelle: `src/core/runtime/remediation.ts`
   - Erkanntes Problem → typisierter Fix-Vorschlag → Delivery-Kanal
     (Webhook / Ticket / Snippet / manueller Review). Niemals nur Alert.

## Reihenfolge und Abgrenzung

- Produktreihenfolge nach K6 (siehe oben). Innerhalb von P2 bleiben die K4-Schritte gültig: Sicherheit und Kostenkontrolle der Bot-Kanäle (PR A), Dokumentation (PR B), danach Anfragen-Posteingang und menschliche Übergabe (PR C). Das ist keine Aussage über den Abschluss dieser Schritte.
- Erster Abnahmepunkt: der Landingpage-Builder (P1), zweiter: der AI Receptionist einschließlich nachvollziehbarer menschlicher Übergabe (P2). CMS-Plugins, das vollständige Evidence-Vault, umfassende AI-Act- und DSB-Funktionen sowie CreatorSeal blockieren diese Abläufe nicht. Die Abgrenzung verschiebt nicht den schlanken Evidence-Trail aus dem Governance-Unterbau.
- Neue Funktionen zuerst auf K6-Priorität, K4-Nutzen, Anschluss an vorhandene Bausteine, Personal- und Mandantengrenzen, Nachweisbarkeit und reale Abnahme prüfen. Keine Parallelplattform aufbauen.
- Produktstatus gemäß [`src/product/implementation-status.ts`](../src/product/implementation-status.ts); Preise und Angebote werden hier nicht definiert. Backend, Datenbank, Stripe, Preise, Verträge, Rechte und Produktion bleiben unverändert.

## Referenzen

- [Founder-Entscheide K4 und K6](./PRODUCT_PRIORITIZATION.md) und [AP-AA-00](./architecture/agentic-ai-scope-harmonisierung-2026-12-04.md)
- [ROADMAP.md](../ROADMAP.md), [Agent OS](./architecture/agent-os.md), [AGENTS.md](../AGENTS.md)
