# ACP-RISK-REGISTER-V1 — Risiken der Agent Control Plane (Entwurf)

| Feld | Wert |
|---|---|
| Stand | `main` @ `6fbe4d8`, nur Code gelesen; Prod [NV] |
| Skala | **P0** kritisch, vor jeder ACP-Produktionsfreigabe zu beheben · **P1** hoch · **P2** mittel · **P3** niedrig |
| Vertraulichkeit | Sicherheitslücken außerhalb des Auftrags stehen nur als Kennung SEC-ACP-xx. Details liegen dem Owner vor und gehören in einen eigenen Security-PR mit Einzel-Freigabe (`docs/claude/CONTEXT_POLICY.md`, Profil Security). |

## 1. Sicherheitslücken außerhalb des Auftrags (Kennungen)

| ID | Prio | Kategorie | Status |
|---|---|---|---|
| SEC-ACP-01 … 04 | **P0** | Mandantenisolation: Mandant aus Request, Service-Rolle, keine serverseitige Prüfung | im Code bestätigt, Prod [NV] |
| SEC-ACP-05 | P1 | Mandantenisolation: Fremd-Einträge in Audit-Tabelle möglich | bestätigt |
| SEC-ACP-06 | **P0** | Mandantenisolation über API-Key-Pfad | bestätigt |
| SEC-ACP-07, 08 | P2 | fehlende Auth bzw. Rolle an Steuerungsendpunkten | bestätigt / teilweise |
| SEC-ACP-09 | P1 | Datenresidenz: Umgehung per Client-Flag | bestätigt |
| SEC-ACP-10 | P2 | ungedeckelte LLM-Kosten durch Mandantenmitglieder | bestätigt |
| SEC-ACP-11 | P3 | Secret-Vergleich nicht in konstanter Zeit | teilweise |
| SEC-ACP-12 … 15 | P2 | Fail-open-Dienst außerhalb Kern, SSH-Aktionen ohne Freigabe, SSRF-Lücken, öffentliche Kostenpfade ohne Bot-Schutz | **nicht selbst geprüft** (Lese-Agent) |

## 2. ACP-Risiken

| ID | Risiko | Prio | Ursache im Bestand | Beleg | Maßnahme | Test |
|---|---|---|---|---|---|---|
| R-01 | Direkte LLM-Aufrufe umgehen Budget, Residenz und PDP | **P0** | 9 Edge-Pfade + 3 Dienste außerhalb des Gateways (U1–U12, vertraulich) | `ACP-BESTAND-V1.md` §4 | alle auf `runAiTool`/ACP-Kette umstellen; statischer Verbotstest | ACP-T14 |
| R-02 | Agenten haben keine prüfbare Identität | **P0** | gemeinsames Bearer in Agent-Runtime, Agent-/Mandanten-ID aus Request | `apps/agent-runtime/src/gateway.ts:107-159`, `env.ts:29` | mandantengebundene, signierte Aufrufe; Agent aus Registry | ACP-T01, T02 |
| R-03 | Policy wird nur protokolliert, nicht durchgesetzt | **P0** | Enforcement-Default `shadow` in allen PEPs; ohne Treffer `allow` | `_shared/aiGateway/pdpGuard.ts:48-51`, `_shared/pdp/core.ts:591`, `apps/agent-runtime/src/pdp-client.ts:76-78` | ACP-Aktionen default-deny + `enforce`; Prod-Werte prüfen [NV] | ACP-T06, T07 |
| R-04 | Kein Kill Switch außer Voice | **P0** | Ebenen Plattform/Mandant/Agent/Tool/Provider fehlen | `ACP-BESTAND-V1.md` §2 | Ebenen nach `ACP-ARCHITEKTUR-V1.md` §5 | ACP-T11 |
| R-05 | Freigaben wiederverwendbar und ohne Parameterbindung | P1 | PDP-Gates: Fingerprint ohne Payload, 7 Tage gültig | `_shared/pdp/core.ts:700-718`, `decide.ts:231-262` | Parameter-Hash + Einmalverbrauch nach Muster `reserve_browser_execution` | ACP-T09, T10 |
| R-06 | Selbstfreigabe möglich | P1 | kein Vergleich Antragsteller/Freigebender | `governance-approvals/index.ts:153-208,280-296` | `requested_by ≠ decided_by` serverseitig; atomare RPC nutzen | ACP-T08 |
| R-07 | Budget-Doppelwahrheit, widersprüchliche Defaults | P1 | 4 Mechanismen; 250 USD vs. 0 ohne Konfiguration | `ACP-BUDGET-ADR-V1.md` | Option A + B1–B5 | ACP-T03, T04 |
| R-08 | Offene Reservierungen im Kosten-Ledger laufen nie ab | P2 | Sweeper nicht eingeplant (blockiert Budget, kein Überbuchen) | `20261030001500_cost_ledger_atomic_reserve.sql:9-10` | pg_cron nach Freigabe | ACP-T04 |
| R-09 | Mandantenmitglieder ändern Agentenkonfiguration | P1 | `autonomous_agents` UPDATE/INSERT für alle Mitglieder | `20260705180000_autonomous_agents_core.sql:237-246` | Owner/Admin oder stilllegen (Prod-Existenz [NV]) | ACP-T05 |
| R-10 | Keine Rechtebegrenzung bei Delegation | P1 | nur Aufgabenkette, keine Scope-Vererbung | `20261030140000_agent_task_coordination.sql:41-80` | Scope = Schnittmenge Eltern/Kind | ACP-T15 |
| R-11 | Endlosschleifen nicht überall begrenzt | P2 | Grenzen nur Governance-Agent und Voice | `governance-agent/index.ts:92`, `apps/agent-runtime/src/gateway.ts:599` | Schritt-/Kosten-/Zeitlimit je Lauf in der Kette | ACP-T12 |
| R-12 | Kritische Aktion ohne verfügbaren Nachweis | P2 | `ai-invoke` Evidence fail-open; Agent-Runtime-Audit nur stdout | `ai-invoke/index.ts:96`, `apps/agent-runtime/src/audit-log.ts` | Evidence vor R3+-Aktionen fail-closed | ACP-T13 |
| R-13 | Ledger ohne `approval_id`/`policy_version` | P2 | keines der Protokolle trägt die Felder | `_shared/aiGateway/callEvidence.ts:48-84` | Felder im Evidence-JSON ergänzen | ACP-T13 |
| R-14 | Nachweise verteilt auf ≥ 6 Speicher, einer veränderbar, Platzhalter-Hash | P2 | `evidence_items` mit UPDATE-Policy; `sha256-${Date.now()}` | `20260705040000:50-57`, `iso42001-evidence-vault/index.ts:129` | `ai_evidence_events` führend; Platzhalter durch echten Hash ersetzen | ACP-T18 |
| R-15 | Löschpflichten in Nachweisen nicht eingeplant | P2 | Purge-Funktionen ohne Aufrufer/Zeitplan | `ai_evidence_purge_expired`, `evidence_purgeable` | Zeitplan + Aufbewahrungsklassen (Owner/Recht) | ACP-T18 |
| R-16 | Kein Labs/Prod-Trennkonzept für Agenten | P2 | `environment` nur an Governance-Tabellen | `20260515600000_multi_environment.sql` | `environment` am Agenten, getrennte Credentials | ACP-T17 |
| R-17 | Idempotenz externer Aktionen nur punktuell | P2 | Einmalverbrauch nur Browser; Webhooks über `event_key` in `bot_usage` | `20261027120000` (Unique `event_key`) | Idempotenzschlüssel je Aktion in der Registry | ACP-T16 |
| R-18 | Öffentliche Claims ohne Code-Deckung (Kill Switch je Agent, Budgets je Lauf) | P1 (Claims) | Marketingtexte | `src/pages/content/AgentGovernancePage.tsx:65-67`, `src/components/sections/AgentOversightSection.tsx:41` | Texte anpassen oder Funktion liefern — Claims-Freigabe | — |
| R-19 | Unabhängige Sicherheitsabnahme nicht besetzt | P1 (Organisation) | Spec §11 verlangt SEC-INDEPENDENT; Owner gibt laut Lauf 1 vorerst allein frei [NV] | — | Person/Dienstleister benennen vor Produktionsfreigabe | Gate |
| R-20 | Policy-Versionen nicht adressierbar | P2 | FNV-Hash, INSERT unversioniert, AP-3 ohne Auftrag | `_shared/pdp/core.ts:332-348`, `governed-evolution.md:146-148` | AP-3 beauftragen oder ACP-eigene Versionsnummer | ACP-T13 |

## 3. Annahmen

- Prod entspricht `main`. Nicht geprüft: angewandte Migrationen, Env-Werte, Deploy-Status. Jede P0 kann in Prod
  schwächer oder stärker ausfallen.
- Prompt Injection gilt als nicht filterbar (Spec §4). Bewertet wird daher, ob Tool-Rechte, Ziele und ausgehende
  Daten modellunabhängig begrenzt sind.
