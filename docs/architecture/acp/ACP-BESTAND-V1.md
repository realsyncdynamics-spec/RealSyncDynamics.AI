# ACP-BESTAND-V1 — Technische Bestandsprüfung Agent Control Plane (AP-ACP-00)

| Feld | Wert |
|---|---|
| Auftrag | AP-ACP-00, SYNC-ACP-SPEC-001 V1.0 (Entwurf vom 30.11.2026) |
| Code-Stand | `main` @ `6fbe4d8` (29.11.2026, 21:48) |
| Art | nur lesend: Code, Migrationen, Tests; **keine** Prod-, Deploy- oder Backend-Abfrage |
| Kennzeichen | **[B]** im Code belegt · **[T]** durch vorhandenen Test abgedeckt · **[NV]** NICHT VERIFIZIERBAR (Prod, Env-Werte, Deploy) |

Vorhandener Code ist nicht gleich Deployment, produktiver Nutzung oder bestandenem Test. Diese Prüfung
belegt nur den Code. Jeder Prod-Zustand ist [NV].

## 1. Ergebnis in fünf Sätzen

1. Die ACP ist **kein Neubau**: Für 12 von 16 Bausteinen gibt es Bestand, aber **verteilt auf parallele
   Mechanismen** (5 Agent-Register, 4 Budget-Mechanismen, 5 Freigabe-Mechanismen, mindestens 6 Nachweisspeicher).
2. Die Policy-Engine (PDP v2) entscheidet serverseitig und modellunabhängig, ist aber **default-allow** und im
   Code überall auf **Shadow** voreingestellt. Ohne Umschaltung wird protokolliert, nicht durchgesetzt.
3. Es gibt **keinen** zentralen Ausführungspfad: Mehrere serverseitige Pfade rufen LLM-Anbieter direkt auf und
   umgehen Budget, Residenzprüfung und PDP. ACP-T14 ist heute nicht erfüllt.
4. Kill Switch existiert nur **je Voice-Session**. Agenten haben keine eigene, prüfbare Identität.
5. Bei der Prüfung fielen **bestätigte Sicherheitslücken außerhalb des Auftrags** auf (SEC-ACP-01 bis -15,
   davon 5 × P0). Sie werden nach Sicherheitsprofil nicht öffentlich detailliert, sondern in einem eigenen
   Security-PR mit Einzel-Freigabe behoben.

## 2. Klassifikation je Baustein

Klassen: **IN** implementiert und nachgewiesen · **TI** teilweise implementiert · **NI** implementiert, aber nicht
integriert · **RE** redundant · **NV** nicht vorhanden · **?** nicht verifizierbar

| Baustein (Spec) | Klasse | Bestand | Beleg |
|---|---|---|---|
| Agent Registry | **RE / TI** | 5 Register ohne gemeinsame Quelle: `governance_agent_registry` (kein Schreiber im Code), `agent_registry_v` (View über `autonomous_agents` + `agent_profiles`, laut Statuskatalog nicht in Prod), `AGENT_CATALOG` (Frontend, ersetzt `DEMO_AGENTS` seit WP5), Enterprise-AI-OS-Liste (statisch), Voice-Register (statisch) | [B] `20260817000000_governance_agent_registry.sql:16-84`, `20261029140000_agent_registry_v.sql:13-61`, `src/features/governance/agents/agentCatalog.ts:211`, `supabase/functions/_shared/enterprise-ai-os-agents.ts:42`, `apps/agent-runtime/src/agent-registry.ts:13-80` |
| Zielfelder §2 (owner_id, role_id, autonomy_level, policy_version, budget_profile_id, environment, parent_agent_id) | **NV** | in keinem Register vollständig; `autonomyLevel` nur statisch im Enterprise-Register, `capabilities[]`/`tools` als Näherung für allowed_tools | [B] wie oben |
| Agent Identity (Credential) | **NV** | keine Schlüssel je Agent, keine Agent-Claims im JWT. `principals.type='agent'` ist RBAC-Subjekt ohne Credential. Agent-Runtime nutzt ein gemeinsames Bearer-Token; Agent- und Mandanten-ID stammen aus dem Request | [B] `20260824120000_org_subject_model_approval_gates.sql:128-197`, `apps/agent-runtime/src/env.ts:29`, `apps/agent-runtime/src/gateway.ts:107-159` |
| Delegation / Subagenten | **TI** | nur Aufgabenebene: `agent_tasks.parent_task_id`, Trigger gegen Zyklen, Tiefe > 50 und Mandantenmischung. Keine Rechte-Einschränkung je Delegation | [B] `20261030140000_agent_task_coordination.sql:41-80` |
| Selbst-Rechteänderung | **TI** | `governance_agent_registry`, `agent_profiles`: nur service_role. `autonomous_agents`: **jedes Mandantenmitglied** darf `type/config/enabled` ändern. Versionierte Agent-Konfiguration nur Owner/Admin, unveränderlich | [B] `20260705180000_autonomous_agents_core.sql:237-246`, `20261030100000_agent_config_versions.sql:32-108` |
| Tenant Isolation (Edge) | **TI** | gemeinsamer Resolver `requireAuthAndTenant` (Mandant aus Request, gegen `memberships` geprüft), RLS-Tests vorhanden. **Lücken:** SEC-ACP-01 bis -06 (Mandant aus Request ohne serverseitige Prüfung) | [B] `supabase/functions/_shared/auth.ts:34-172`; [T] `test/runtime/db/rls.db.test.ts`, `gate0-rls-hardening.db.test.ts` |
| Policy Engine | **TI** | PDP v2 `evaluateSnapshot` serverseitig, strengste Regel gewinnt. **Default allow** ohne Treffer, Enforcement-Default **shadow**. Zwei Alt-Engines entscheiden auf einigen Pfaden weiter | [B] `_shared/pdp/core.ts:581-591`, `_shared/aiGateway/pdpGuard.ts:48-51`, `_shared/pdp/botmessage.ts:63-66`, `apps/agent-runtime/src/pdp-client.ts:76-78`; [T] `test/governance/pdp-toolcall.test.ts` |
| Policy-Versionierung | **TI** | `snapshot_version` = FNV-1a-Hash (nicht kryptografisch), best-effort in `policy_snapshots`; `governance_policy_versions` nur bei UPDATE/DELETE, nicht bei INSERT; `ai_policies` unversioniert. AP-3 ohne Auftragstext (O6) | [B] `_shared/pdp/core.ts:332-348`, `_shared/pdp/decide.ts:106-128`, `20260620000004_governance_policy_versions.sql:28-42`, `.claude/os-funnel/governed-evolution.md:146-148` |
| Action / Tool Registry | **RE / TI** | 5 Kataloge: `TOOL_ACTIONS` (default-deny, Klassen read/write/critical, nur `ai-os-control`), `AGENT_TOOLS` (Schemas, kein Risiko), Voice-`VOICE_TOOLS` (default-deny, Schreibtools aus), Agent-Runtime-Register (unbekannt = deny, keine Parameterschemas), `skills` (nur Routing). Kein Kostenkatalog | [B] `packages/ai-os-core/src/tools.ts:5,59-259`, `supabase/functions/_shared/agent-tools.ts:67-208`, `apps/agent-runtime/src/voice-tools.ts:12-53`, `apps/agent-runtime/src/policy-engine.ts:24-31` |
| Budget Guard | **RE / TI** | 4 Mechanismen, zwei davon atomar und fail-closed. Details und Empfehlung: `ACP-BUDGET-ADR-V1.md` | [B][T] siehe ADR |
| Agent Ledger | **RE / TI** | KI-Aufrufe in ≥ 7 Tabellen (`ai_evidence_events`, `runtime_events`, `tenant_cost_ledger`, `agent_runs`, `ai_tool_runs`, `ai_runtime_events`, `governance_events`); keine trägt `approval_id` oder `policy_version`. `token_usage` ohne Schreiber | [B] `supabase/functions/_shared/aiGateway/callEvidence.ts:48-84,331-341`, `20260602100000` (`runtime_events`), `20260604000000:20-130` |
| Human Approval | **RE / TI** | 5 Mechanismen. Nur `browser-execute` erzwingt eine Freigabe vor Ausführung (einmalig, Fingerprint, atomar). PDP-Gates: ohne Parameterbindung, 7 Tage wiederverwendbar. Keine Trennung Antragsteller/Freigebender. Atomare RPC `decide_governance_approval` ohne Aufrufer. Vier-Augen nur SiteOS | [B] `supabase/functions/browser-execute/index.ts:190-192,377-384`, `20260930190000_browser_execution_reservations.sql:110-175`, `_shared/pdp/core.ts:700-718`, `_shared/pdp/decide.ts:231-262`, `20261028095440_browser_runtime_governed_sessions.sql:191-254`, `20261025100000_siteos_four_eyes_approval.sql:100-157`; [T] `test/browser/consumed-approval.test.ts` |
| Kill Switch | **TI** (nur Voice) | `voice_sessions.kill_switch`, je Tool-Entscheidung neu gelesen, Lesefehler = aktiv. Kein Schalt-Endpunkt, keine UI zum Setzen, keine Reaktivierungsregel. Plattform, Mandant, Agent, Tool, Provider, Browser: **nicht vorhanden** | [B] `20260928130000_voice_runtime_foundation.sql:105,348-364`, `apps/agent-runtime/src/session-runtime.ts:270-331`; [T] `apps/agent-runtime/test/voice-policy.test.ts`, `session-runtime.test.ts` |
| Injection Defense | **TI** | strukturell: PDP bewertet nur Fakten und Argumentnamen, nie Werte oder Modelltext; Voice-Toolaufrufe gelten als untrusted, Mandant/Grant/Kill Switch nur aus Serversession. **Fehlt:** Output-DLP (`scanVoicePii` markiert nur) | [B] `_shared/pdp/toolcall.ts:4-139`, `apps/agent-runtime/src/voice/tool-gateway.ts:134-160`, `apps/agent-runtime/src/voice-pii.ts:17-25`; [T] `test/governance/pdp-botmessage.test.ts:88-116` |
| Evidence Vault („ATLAS“) | **RE / TI** | Ein ATLAS-Bauteil **existiert nicht** (Name nur als Stimme und gesperrter Agentenname). Echte Hash-Ketten: `ai_evidence_events` (je Mandant, Verifier, signierte Anker) und `runtime_events`. Daneben `evidence_snapshots`, `evidence_items` (veränderbar), `audit_evidence`, `governance_evidence` u. a.; drei UIs lesen drei Speicher. Purge-Funktionen ohne Zeitplan | [B] `20260510_ai_governance_core.sql:50-250`, `20260901090000` (Trigger), `20260701140000_evidence_vault_advanced.sql`, `20260705040000` (`evidence_items`); [T] `evidence-integrity.db.test.ts`, `append-only.db.test.ts` |
| Automation Monitoring | **TI** | Schrittgrenzen nur im Governance-Agent (`MAX_ITERATIONS = 8`) und Voice (`maxTurns 20`, `maxTools 8`). Keine Schleifenerkennung, kein Sweep für hängende Automationsläufe; `health` prüft keine Agentenläufe | [B] `supabase/functions/governance-agent/index.ts:92,103-105,536`, `apps/agent-runtime/src/gateway.ts:599`, `supabase/functions/_shared/health.ts:80-116` |
| Umgebungstrennung (SYNC Labs ↔ Prod) | **NV** | `environment` nur an Governance-Tabellen (`production/staging/development/testing`), nicht an Agenten; kein Labs-Konzept | [B] `20260515600000_multi_environment.sql:5-16` |

## 3. Gateways im Vergleich

| Pfad | Auth/Mandant | USD-Deckel | PDP | Nachweis | Kill Switch |
|---|---|---|---|---|---|
| `runAiTool` (`_shared/ai.ts`) | Aufrufer muss prüfen | **ja, fail-closed** | nein | `ai_tool_runs` | nur `ai_tools.enabled` |
| `ai-gateway` | JWT + Mandant oder interner Key + HMAC | **nein** (bucht nur, `index.ts:189-190`) | ja, Default shadow | fail-closed vor Aufruf | nein |
| `governance-router` | Ingest-Key, Mandant aus Key | nein | ja, Default shadow | fail-closed | nein |
| `ai-os-control` | Plattformoperator, AAL2 | — (kein LLM) | `TOOL_ACTIONS` default-deny | Aktionslog vor Ausführung | — |
| `apps/agent-runtime` | gemeinsames Bearer, Mandant aus Request | nein | PDP-Client, Default shadow | stdout | je Voice-Session |

## 4. Umgehungspfade (ACP-T14)

Serverseitige Pfade mit direktem Anbieteraufruf **außerhalb** von `runAiTool`/`ai-gateway`/`governance-router`:
**9 Edge-Function-Pfade** und **3 Dienste außerhalb Supabase** (U1–U12). Keiner bucht in `tenant_cost_ledger`.
Die Einzelliste mit Zeilenbelegen ist vertraulich (Sicherheitsprofil, öffentliches Repo) und liegt dem Owner vor.

Kein Anbieterschlüssel im Frontend, kein `VITE_*`-Providerkey [B]. `src/features/local-ai/runtimeClient.ts` ruft
die eigene lokale Ollama-Instanz der Nutzenden direkt aus dem Browser, ohne Plattformschlüssel und ohne Protokoll.

## 5. Abgleich mit Lauf 1 (Owner-Bericht vom 30.11.2026)

| Punkt Lauf 1 | Ergebnis |
|---|---|
| U1–U5 Direktaufrufe | bestätigt [B] |
| U6 Voice ohne Budget | eingegrenzt: in `apps/agent-runtime/src` kein Budgetaufruf; `bot_voice_call_reserve` nur Edge-seitig |
| „altes `agent_token_budget`“ | korrigiert: Migrationsname; Tabelle `agent_token_usage`, nur von totem Client-Code gelesen |
| „drei Ledger“ | korrigiert: ≥ 7 Protokoll-/Kostentabellen, 4 Budget-Mechanismen |
| 205 Functions nur nach Hosts gesucht | ergänzt um SDK-Importe und `callProvider`-Direktaufrufe → weitere Pfade |
| S1 (kein Tageslimit je Agent) | bestätigt [B] |
| S2–S4, Matrix V1.3/V1.4, E2/E3/E7, BAUMEISTER | im Repo nicht vorhanden → [NV] in diesem Lauf |

## 6. Nebenbefunde (nicht sicherheitskritisch)

- **Claims-Abweichung:** `/agent-governance` (`src/pages/content/AgentGovernancePage.tsx:65-67`) und
  `AgentOversightSection` (`src/components/sections/AgentOversightSection.tsx:41`, eingebunden in
  `src/pages/AiActPage.tsx`) versprechen Kill Switch je Agent und Budgets je Lauf. Der Code trägt das nicht.
  Änderung nur mit Claims-Freigabe.
- **Doku ↔ Code:** `.claude/os-funnel/PLAN.md` verweist auf `.claude/commands/ap3-policy-ssot.md`; die Datei fehlt.
- **Doku ↔ Code:** Migration `20261028095440` beschreibt den Browser-Fingerprint als HMAC `browser:v2`, der Code
  erzeugt SHA-256 `browser:v1` (`browser-execute/index.ts:190-192`).
- **Platzhalter-Hash:** `iso42001-evidence-vault/index.ts:129` schreibt `sha256-${Date.now()}` als Datei-Hash.
- **Doppelte Tabelle:** `tenant_cost_ledger` wird in zwei Migrationen angelegt (`20260603100000`, `20260604000000`).
- **`count_ai_tokens_by_tenant`** ist `IMMUTABLE` deklariert, liest aber eine Tabelle (`20260705100000:68-85`).
- **Toter Code:** `src/lib/governanceAgent.ts` (fail-open, ohne Aufrufer), `_shared/middleware.ts:155-180`
  (`X-Tenant-ID` ungeprüft, ohne Importeur), `_shared/cost-writer.ts` (nur im Test genutzt).

## 7. Nicht geprüft

- Prod-Werte von `AI_GATEWAY_ENFORCEMENT`, `BOT_PDP_ENFORCEMENT`, `AGENT_ENFORCEMENT`, angewandte Migrationen, Deploy-Status.
- `_shared/agent-tools.ts` vollständig (indirekte Rechteänderung über Tools).
- `docs/MCP_GOVERNANCE_SERVER.md` gegen den Code.
- Laufzeitverhalten (keine Tests ausgeführt außer `npm run check:context`).
