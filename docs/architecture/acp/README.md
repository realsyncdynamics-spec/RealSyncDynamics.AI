# Agent Control Plane — AP-ACP-00: Konsolidierter Bericht

| Feld | Wert |
|---|---|
| Auftrag | AP-ACP-00 „Verbindliche technische Bestandsprüfung“ aus SYNC-ACP-SPEC-001 V1.0 (Entwurf 30.11.2026) |
| Code-Stand | `main` @ `6fbe4d8` (29.11.2026) |
| Art | nur lesend; Entwürfe. Keine Migration, keine Policy-Änderung, kein Deploy, keine Prod-Abfrage |
| Status | **STOP nach Bestandsprüfung.** Weitere Umsetzung nur nach ausdrücklicher Freigabe. |

## Dokumente

Die sieben Ergebnisdokumente aus dem Auftrag liegen in drei Dateien. Architektur, Risk Register, Test-Matrix,
WP/AP-Mapping und Umsetzungsplan stehen als Teile A–E in `ACP-PLAN-V1.md`, damit die Doku-Ratsche
(`npm run check:context`) eingehalten bleibt.

| Datei | Inhalt |
|---|---|
| [ACP-BESTAND-V1.md](ACP-BESTAND-V1.md) | Klassifikation aller Bausteine mit Belegen, Abgleich mit Lauf 1 |
| [ACP-PLAN-V1.md (Teil A: Architektur)](ACP-PLAN-V1.md) | Zielarchitektur aus vorhandenen Bausteinen |
| [ACP-BUDGET-ADR-V1.md](ACP-BUDGET-ADR-V1.md) | Budget-Autorität: Optionen und Empfehlung |
| [ACP-PLAN-V1.md (Teil B: Risk Register)](ACP-PLAN-V1.md) | Risiken R-01…R-20, Sicherheitslücken nur als Kennung |
| [ACP-PLAN-V1.md (Teil C: Test-Matrix)](ACP-PLAN-V1.md) | ACP-T01…T18 gegen vorhandene Tests |
| [ACP-PLAN-V1.md (Teil D: WP/AP-Mapping)](ACP-PLAN-V1.md) | Abgleich mit WP/AP, ADRs, Widersprüche |
| [ACP-PLAN-V1.md (Teil E: Umsetzungsplan)](ACP-PLAN-V1.md) | Umsetzungsschritte mit Abnahme |

## 1. Nachgewiesener IST-Zustand

- **Bestand vorhanden, aber zersplittert:** 5 Agent-Register, 4 Budget-Mechanismen, 5 Freigabe-Mechanismen,
  ≥ 7 KI-Protokolltabellen, ≥ 6 Nachweisspeicher, 5 Tool-Kataloge.
- **Stark:** atomare, fail-closed Budgetreservierung (`tenant_cost_ledger`, `bot_usage_*`); Hash-Ketten mit
  Verifier und Ankern (`ai_evidence_events`, `runtime_events`); einmalige, parametergebundene Freigabe in
  `browser-execute`; Voice-Kill-Switch fail-closed; PDP v2 modellunabhängig.
- **Schwach:** kein zentraler Ausführungspfad; PDP default-allow und im Code auf shadow; keine Agentenidentität;
  Kill Switch nur Voice; Freigaben außerhalb Browser wiederverwendbar und ohne Selbstfreigabe-Verbot.

## 2. Abweichungen zur Zielarchitektur

| Spec | Abweichung |
|---|---|
| §2 Agent Identity | keine prüfbare Identität, Zielfelder fehlen |
| §3 Action Registry | mehrere Kataloge, kein Risiko R0–R5/Kosten/Idempotenz einheitlich |
| §4 Policy Engine | default-allow, Enforcement shadow, Policy-Version nicht adressierbar |
| §5 Budget | keine einzige Autorität; kein Tageslimit je Agent |
| §6 Freigabe | Bindung und Einmaligkeit nur im Browser-Pfad |
| §7 Kill Switch | nur Voice-Session |
| §8 ATLAS | kein Bauteil dieses Namens; Nachweise verteilt |
| §9 ACP-T14 | Umgehung nicht blockiert |

## 3. Wiederverwendbare Komponenten

`_shared/ai.ts` (`runAiTool`), `_shared/cost-cap.ts` + `cost_check_and_reserve`, `_shared/bot-budget.ts`,
`_shared/auth.ts`, `_shared/pdp/*` (PDP v2), `reserve_browser_execution`, `voice_sessions.kill_switch`-Muster,
`ai_evidence_events` + `_shared/aiGateway/callEvidence.ts`, `packages/ai-os-core/src/tools.ts` (`TOOL_ACTIONS`),
`principals`/`role_bindings`, `agent_config_versions`.

## 4. P0-Sicherheitslücken

- **Außerhalb des Auftrags gefunden:** SEC-ACP-01…04 und -06 (Mandantenisolation). Bestätigt im Code, Prod [NV].
  Details nicht öffentlich; Behebung als eigener Security-PR mit Einzel-Freigabe.
- **ACP-bezogen:** R-01 Umgehungspfade, R-02 Agentenidentität, R-03 Policy nur shadow, R-04 Kill Switch fehlt.

## 5. Abhängigkeiten

AP-3 (Policy-SSoT, Auftragstext fehlt) → `policy_version`; Owner-Entscheidungen A1/B1 → Registry und Budget;
Migrationsfreigaben → Kill Switch, Ledger-Sperre; ADR 0011 D2 → keine Limits ohne Geschäftsregel.

## 6. Erforderliche Owner-Entscheidungen

| # | Entscheidung | Empfehlung |
|---|---|---|
| O-1 | Security-PR für SEC-ACP-01…06 vor jeder ACP-Arbeit | ja, sofort |
| O-2 | Budget-Autorität Option A (ADR B1) | ja |
| O-3 | Default ohne Mandantenkonfiguration im Kosten-Ledger: 250 USD oder 0 (B2) | 0, nach Prod-Prüfung |
| O-4 | Sweeper für Kosten-Ledger einplanen (B3) | ja |
| O-5 | Tageslimit je Agent: Geschäftsregel festlegen oder aus Spec streichen (B4, ADR 0011 D2) | bis Registry-Entscheid streichen |
| O-6 | Führende Agentenidentität `principals` + `agent_config_versions` (A1) | ja |
| O-7 | ACP-Aktionen default-deny + enforce (A3) | ja, nach Shadow-Auswertung |
| O-8 | AP-3-Auftragstext erstellen lassen | ja |
| O-9 | Claims Kill Switch/Budgets auf öffentlichen Seiten (R-18) | Text anpassen, bis Funktion vorhanden |
| O-10 | Unabhängige Sicherheitsprüfung besetzen (R-19) | vor Produktionsfreigabe |

## 7. Konkrete nächste Schritte

Siehe [ACP-PLAN-V1.md (Teil E: Umsetzungsplan)](ACP-PLAN-V1.md): Schritt 0 Security, 1 Budget, 2 ein
Ausführungskern mit ACP-T14, 3 Kill Switch, 4 Freigabe, 5 Identität, 6 Policy, 7 Zuverlässigkeit.

## 8. Messbare Abnahmekriterien

ACP-T01…T18 nach [ACP-PLAN-V1.md (Teil C: Test-Matrix)](ACP-PLAN-V1.md); heute **abgedeckt 1**, **teilweise 13**,
**fehlt 4** (T01, T14, T15, T17). Produktionsfreigabe erst bei 18/18 grün in CI und unabhängiger Prüfung.

## 9. Prüfpfad dieses Laufs

- Lesend: Code, Migrationen, Tests auf `6fbe4d8`; vier parallele Lese-Durchgänge, zentrale Aussagen selbst
  nachgeprüft (u. a. Budget-RPCs, Mandantenlücken, PDP-Defaults, Freigabe-RPC, Evidence-Policy).
- Korrigierte Fremdaussagen: Evidence-Insert durch Mitglieder ist seit `20260927120000:143-151` auf
  `ai_act_classification` beschränkt; `agent_token_budget` ist ein Migrationsname.
- Ausgeführt: `npm run check:context` (Doku-Budget). Nach dem Abgleich mit `main` (14.12.2026) fünf
  Einzelentwürfe zu `ACP-PLAN-V1.md` zusammengeführt, Inhalt unverändert.
- Nicht ausgeführt: Tests, Build, Prod-Abfragen.
