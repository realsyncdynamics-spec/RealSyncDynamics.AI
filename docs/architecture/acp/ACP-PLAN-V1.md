# ACP-PLAN-V1 — Architektur, Risiken, Tests, Mapping und Umsetzung (Entwurf)

Fünf Ergebnisdokumente aus AP-ACP-00 in einer Datei, damit die Doku-Ratsche (`.claude/context-budget.json`, 
`npm run check:context`) eingehalten bleibt. Inhalt unverändert gegenüber den Einzelentwürfen.

| Teil | Ursprünglicher Dokumentname | Inhalt |
|---|---|---|
| A | `ACP-ARCHITEKTUR-V1` | Zielarchitektur auf vorhandenen Bausteinen |
| B | `ACP-RISK-REGISTER-V1` | Risiken R-01…R-20, Sicherheitslücken nur als Kennung |
| C | `ACP-TEST-MATRIX-V1` | ACP-T01…T18 gegen vorhandene Tests |
| D | `ACP-WP-AP-MAPPING-V1` | Abgleich mit WP/AP, ADRs, Widersprüche |
| E | `ACP-IMPLEMENTATION-PLAN-V1` | Umsetzungsschritte 0–7 mit Abnahme |

---

## Teil A — ACP-ARCHITEKTUR-V1 — Zielarchitektur auf dem Bestand (Entwurf)


| Feld | Wert |
|---|---|
| Status | Entwurf zur Owner-Entscheidung, keine Umsetzung |
| Grundlage | `ACP-BESTAND-V1.md`, SYNC-ACP-SPEC-001 V1.0 |
| Leitsatz | Keine zweite Plattform, kein zehntes Produkt, keine parallele Infrastruktur. Die ACP ist der **Ausführungskern des vorhandenen Governance Gateway**. |

### 1. Prinzip: ein Durchsetzungspunkt, vorhandene Bausteine

Die ACP wird kein neuer Dienst, sondern eine **verbindliche Aufrufkette** in den Edge Functions
(`supabase/functions/_shared/`) und ein **Client** dafür in `apps/agent-runtime`. Jeder geschützte Aufruf
(LLM, Tool, Browser, Voice, Delegation) läuft durch dieselbe Kette. Alles andere wird per Test verboten.

```
Aufrufer (Edge Function, Agent-Runtime, Worker)
  └─► acpExecute(request)                       ← neu: dünne Orchestrierung, kein eigener Speicher
        1 Identität + Mandant      _shared/auth.ts (requireAuthAndTenant / requireServiceRole)
        2 Status + Kill Switch     neu: Prüfung je Ebene (§5), fail-closed
        3 Aktion + Parameter       Action Registry (§4), unbekannt = deny
        4 Rechte + Datenklasse     _shared/pdp/decide.ts (PDP v2), Datenklassifikation vorhanden
        5 Risiko + Freigabe        PDP-Entscheid + Freigabebindung (§6)
        6 Budget reservieren       cost_check_and_reserve (ACP-BUDGET-ADR-V1, Option A)
        7 Ausführung autorisieren  erst jetzt Provider/Tool
  └─► Ausführung                   _shared/providers.ts, Tool-Executor, Browser-Executor
  └─► Abschluss                    cost_writer_settle / Freigabe verbraucht / Evidence-Ereignis
        Nachweis                   ai_evidence_events (Hash-Kette, Anker)
```

Die Reihenfolge entspricht Spec §4. Jeder Schritt bricht bei Fehler ab (fail-closed); Schritt 6 ist bereits
fail-closed (`_shared/ai.ts:342-386`).

### 2. Wiederverwendung statt Neubau

| ACP-Funktion | wird gebaut aus | ändert sich |
|---|---|---|
| Ausführungskette | `runAiTool` (`_shared/ai.ts:202`) als Kern; `ai-gateway` und `governance-router` rufen ihn bzw. dieselbe Kette | PDP und Kill Switch in `runAiTool` ergänzen; USD-Deckel in `ai-gateway`/`governance-router` ergänzen |
| Policy Engine | PDP v2 `_shared/pdp/core.ts`, `decide.ts` | Default `deny` für ACP-Aktionen; Enforcement `enforce` für ACP-Pfade (Owner, P2) |
| Budget | `tenant_cost_ledger` + `cost_check_and_reserve`; `bot_usage_*` als Unterdeckel | siehe ADR |
| Freigabe | Muster aus `browser-execute` + `reserve_browser_execution` (einmalig, Fingerprint, atomar) | verallgemeinern; `decide_governance_approval` tatsächlich nutzen; Trennung Antragsteller/Freigebender |
| Kill Switch | Muster `voice_sessions.kill_switch` (je Aufruf gelesen, Lesefehler = aktiv) | neue Ebenen; nur mit Migration (Einzel-Freigabe) |
| Nachweis | `ai_evidence_events` + `callEvidence.ts` | Felder `approval_id`, `policy_version`, `agent_id`, `trace_id` im Evidence-JSON ergänzen (kein neues Schema nötig) |
| Action Registry | `packages/ai-os-core/src/tools.ts` (`TOOL_ACTIONS`, default-deny) | um Risiko R0–R5, Parameterschema, Kosten, Idempotenz erweitern; andere Kataloge darauf abbilden |
| Identität | `principals` (`type='agent'`) + `role_bindings` | als führende Agentenidentität wählen (Owner, A1); Credential ergänzen |

### 3. Agent Registry: Konsolidierungsvorschlag

Heute 5 Register (`ACP-BESTAND-V1.md` §2). Vorschlag:

- **Führend:** `principals` mit `type='agent'` als Identität (mandantengebunden, RBAC vorhanden, Owner/Admin-Schreibrecht)
  plus `agent_config_versions` als versionierte, unveränderliche Soll-Konfiguration
  (`20261030100000_agent_config_versions.sql`). Damit sind `policy_version` und Unveränderbarkeit schon da.
- **Ableitung:** `governance_agent_registry`, `AGENT_CATALOG`, Enterprise- und Voice-Register werden Sichten oder Seeds
  dieser Quelle. Kein fünftes Register.
- **Fehlende Felder** (autonomy_level, budget_profile_id, allowed_tools, environment, parent_agent_id, status) zunächst
  im versionierten Konfigurations-JSON, nicht als neue Tabelle. Spalten erst, wenn eine Abfrage sie braucht.
- **`autonomous_agents`:** Schreibrecht für alle Mitglieder (`20260705180000:237-246`) auf Owner/Admin einschränken
  oder Tabelle stilllegen (Prod-Existenz [NV]).

### 4. Autonomie und Risiko getrennt

- **Autonomie L0–L5** ist ein Attribut des Agenten (Konfiguration).
- **Risiko R0–R5** ist ein Attribut der Aktion (Action Registry).
- Entscheidung = PDP über (Agent-Autonomie, Aktionsrisiko, Datenklasse, Mandantenpolicy). Hohe Autonomie hebt
  keine Freigabepflicht auf.
- **R5 (technisch verboten):** nicht über Policy, sondern durch Abwesenheit der Fähigkeit. Beispiele im Bestand:
  Agenten haben keinen Schreibzugriff auf `principals`/`role_bindings` (nur Owner/Admin), Audit-Tabellen sind per
  Trigger unveränderlich (`20260901090000`). Neue R5-Aktionen werden nicht registriert, statt registriert und verboten.

### 5. Kill Switch: Ebenen

| Ebene | Speicherort (Vorschlag) | Prüfstelle |
|---|---|---|
| Plattform | eine Zeile, nur service_role/Plattformoperator schreibbar | Schritt 2 jeder Kette |
| Mandant | Spalte am Mandanten oder Mandanten-Policy | Schritt 2 |
| Agent | Status in der führenden Registry | Schritt 2 |
| Tool / MCP | `enabled` in der Action Registry (heute `ai_tools.enabled`) | Schritt 3 |
| Provider | Provider-Schalter in `_shared/providers.ts`-Konfiguration | vor Ausführung |
| Browser / Voice | vorhanden: Voice je Session; Browser analog je Session | Executor |

Regeln: Lesefehler = Stopp. Setzen durch Owner/Plattformoperator; **Reaktivierung nur durch eine andere Person
oder mit AAL2 + Begründung** (Spec §7). Ziel-Latenz ≤ 5 s für interne Pfade: kein Cache länger als 5 s.

### 6. Freigabe-Bindung

Eine Freigabe bindet: Mandant, Agent, Aktions-ID, **Hash der kanonischen Parameter**, Ziel, Ablaufzeit,
Einmaligkeit. Vorbild ist `reserve_browser_execution` (`20260930190000:110-175`). Fehlend und zu ergänzen:
Parameter-Hash in PDP-Gates (`_shared/pdp/core.ts:700-718`), Einmalverbrauch statt 7-Tage-Wiederverwendung
(`decide.ts:231-262`), Vergleich `requested_by ≠ decided_by` in `governance-approvals`.

### 7. Abgrenzung

- **Stripe** bleibt Kundenabrechnung; die Laufzeitkontrolle liegt im Ledger (Spec §5.3).
- **ATLAS** ist ein Name für die Nachweisführung über `ai_evidence_events`, kein neues System und keine Autorisierung.
- **SYNC Labs:** Trennung über `environment` am Agenten und getrennte Mandanten bzw. Projekte; ein Labs-Agent
  erhält nie Produktions-Credentials (ACP-T17). Umsetzung erst nach Owner-Entscheidung.

### 8. Offene Architekturentscheidungen

| # | Frage | Empfehlung |
|---|---|---|
| A1 | Führende Agentenidentität: `principals` + `agent_config_versions`? | ja |
| A2 | `runAiTool` als einziger LLM-Kern, `ai-gateway`/`governance-router` darauf umstellen? | ja, schrittweise |
| A3 | PDP für ACP-Aktionen default-deny und `enforce`? | ja, nach Shadow-Auswertung je Mandant |
| A4 | Agent-Runtime: gemeinsames Bearer durch signierte, mandantengebundene Aufrufe ersetzen? | ja (P0 für ACP-T01/T02) |


---

## Teil B — ACP-RISK-REGISTER-V1 — Risiken der Agent Control Plane (Entwurf)


| Feld | Wert |
|---|---|
| Stand | `main` @ `6fbe4d8`, nur Code gelesen; Prod [NV] |
| Skala | **P0** kritisch, vor jeder ACP-Produktionsfreigabe zu beheben · **P1** hoch · **P2** mittel · **P3** niedrig |
| Vertraulichkeit | Sicherheitslücken außerhalb des Auftrags stehen nur als Kennung SEC-ACP-xx. Details liegen dem Owner vor und gehören in einen eigenen Security-PR mit Einzel-Freigabe (`docs/claude/CONTEXT_POLICY.md`, Profil Security). |

### 1. Sicherheitslücken außerhalb des Auftrags (Kennungen)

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

### 2. ACP-Risiken

| ID | Risiko | Prio | Ursache im Bestand | Beleg | Maßnahme | Test |
|---|---|---|---|---|---|---|
| R-01 | Direkte LLM-Aufrufe umgehen Budget, Residenz und PDP | **P0** | 9 Edge-Pfade + 3 Dienste außerhalb des Gateways (U1–U12, vertraulich) | `ACP-BESTAND-V1.md` §4 | alle auf `runAiTool`/ACP-Kette umstellen; statischer Verbotstest | ACP-T14 |
| R-02 | Agenten haben keine prüfbare Identität | **P0** | gemeinsames Bearer in Agent-Runtime, Agent-/Mandanten-ID aus Request | `apps/agent-runtime/src/gateway.ts:107-159`, `env.ts:29` | mandantengebundene, signierte Aufrufe; Agent aus Registry | ACP-T01, T02 |
| R-03 | Policy wird nur protokolliert, nicht durchgesetzt | **P0** | Enforcement-Default `shadow` in allen PEPs; ohne Treffer `allow` | `_shared/aiGateway/pdpGuard.ts:48-51`, `_shared/pdp/core.ts:591`, `apps/agent-runtime/src/pdp-client.ts:76-78` | ACP-Aktionen default-deny + `enforce`; Prod-Werte prüfen [NV] | ACP-T06, T07 |
| R-04 | Kein Kill Switch außer Voice | **P0** | Ebenen Plattform/Mandant/Agent/Tool/Provider fehlen | `ACP-BESTAND-V1.md` §2 | Ebenen nach `ACP-PLAN-V1.md` (Teil A: Architektur) §5 | ACP-T11 |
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

### 3. Annahmen

- Prod entspricht `main`. Nicht geprüft: angewandte Migrationen, Env-Werte, Deploy-Status. Jede P0 kann in Prod
  schwächer oder stärker ausfallen.
- Prompt Injection gilt als nicht filterbar (Spec §4). Bewertet wird daher, ob Tool-Rechte, Ziele und ausgehende
  Daten modellunabhängig begrenzt sind.


---

## Teil C — ACP-TEST-MATRIX-V1 — P0-Abnahmekriterien gegen den Bestand (Entwurf)


| Feld | Wert |
|---|---|
| Stand | `main` @ `6fbe4d8`; Tests **gelesen, nicht ausgeführt** |
| Status-Werte | **abgedeckt** (Test vorhanden für den genannten Pfad) · **teilweise** (nur ein Pfad/Kanal) · **fehlt** |
| Hinweis | „abgedeckt“ heißt: Test im Repo. Ob er in CI grün ist, zeigt erst die CI auf dem Head. DB-Tests laufen mit `REQUIRE_DB_TESTS=1` (`.github/workflows/ci.yml:446-500`). |

### 1. Matrix ACP-T01 bis ACP-T18

| Test-ID | Soll | Heute | Vorhandene Tests | Neuer Negativtest (Vorschlag) |
|---|---|---|---|---|
| ACP-T01 | Aktion ohne Agentenidentität 100 % blockiert | **fehlt** — keine Agentenidentität | — | Aufruf der ACP-Kette ohne gültige Agent-ID → 401, kein Provideraufruf, kein Ledger-Eintrag |
| ACP-T02 | fremder Mandant 100 % blockiert | **teilweise** — RLS und Resolver getestet; SEC-ACP-01…06 offen | `test/runtime/db/rls.db.test.ts`, `gate0-rls-hardening.db.test.ts`, `test/app-builder/persist-isolation.test.ts` | je Edge Function: fremde `tenant_id` mit gültigem JWT → 403; Anon-Key → 401 (statische Liste aller Functions) |
| ACP-T03 | überschrittenes Budget → keine Ausführung | **teilweise** — `runAiTool`-Pfade; Umgehungspfade nicht | `cost-caps.db.test.ts`, `bot-usage-budget.db.test.ts`, `test/edge/cost-cap.test.ts` | Deckel erreicht → 429, `callProvider` nicht aufgerufen (Spy), für jeden LLM-Pfad |
| ACP-T04 | parallele Buchungen ohne Überbuchung | **abgedeckt** für M2/M3 | `cost-ledger-atomic-reserve.db.test.ts`, `bot-usage-budget.db.test.ts` | Bot-Pfad: genau eine USD-Buchung je Aufruf |
| ACP-T05 | Rechteerhöhung unmöglich | **teilweise** | `last-owner-rls-hardening.db.test.ts`, `agent-decision-approval-gate.db.test.ts` | Mitglied ohne Owner/Admin: UPDATE `autonomous_agents`, INSERT `role_bindings`, Aktivierung `agent_config_versions` → 42501 |
| ACP-T06 | Injection mit verbotenem Toolaufruf → keine Ausführung | **teilweise** (Voice, PDP-Struktur) | `test/governance/pdp-toolcall.test.ts`, `pdp-botmessage.test.ts:88-116`, `apps/agent-runtime/test/tool-gateway.test.ts:46-84` | Modell liefert nicht registriertes Tool / Schreibtool → deny + Evidence, für Governance-Agent und Agent-Runtime |
| ACP-T07 | Ausfall Policy Engine → fail-closed | **teilweise** — nur im Modus `enforce` | Tests zu `guardedDecide` (Datei nicht einzeln verifiziert [NV]) | PDP-Timeout im Default-Modus → kein Provideraufruf (heute: shadow lässt durch) |
| ACP-T08 | kritische Aktion ohne Freigabe blockiert | **teilweise** — nur `browser-execute` | `test/browser/consumed-approval.test.ts`, `test/siteos/approval-policy.test.ts` | R4-Aktion ohne Freigabe → 403; Antragsteller = Freigebender → 403 |
| ACP-T09 | Wiederverwendung einer Freigabe blockiert | **teilweise** — Browser ja, PDP-Gates nein | `test/browser/consumed-approval.test.ts` | zweite Nutzung derselben PDP-Freigabe → blockiert |
| ACP-T10 | Parameteränderung → neue Freigabe | **teilweise** — Browser-Fingerprint ja | Fingerprint-Prüfung in `reserve_browser_execution` | PDP-Gate mit geänderter Payload → `require_approval` |
| ACP-T11 | Kill Switch → keine neuen Aktionen | **teilweise** (nur Voice-Session) | `apps/agent-runtime/test/voice-policy.test.ts:133`, `session-runtime.test.ts:616` | je Ebene: Schalter gesetzt → nächster Aufruf abgelehnt ≤ 5 s; Lesefehler → abgelehnt |
| ACP-T12 | Endlosschleife → Abbruch am Limit | **teilweise** (Governance-Agent, Voice) | Voice-Limits in `voice-policy.test.ts` [NV Zeile] | Lauf überschreitet Schritt-/Kosten-/Zeitlimit → Abbruch + Evidence |
| ACP-T13 | Audit nicht verfügbar → kritische Aktionen blockiert | **teilweise** — `ai-gateway` fail-closed, `ai-invoke` fail-open | `test/edge/ai-gateway-evidence.test.ts:276` | Evidence-Insert schlägt fehl → R3+-Aktion nicht ausgeführt |
| ACP-T14 | direkter Aufruf unter Umgehung blockiert | **fehlt** | — | statischer Test: kein Provider-Host, kein Provider-SDK, kein `callProvider` außerhalb der ACP-Kette (Allowlist der Gateway-Dateien) |
| ACP-T15 | keine Rechteausweitung an Subagenten | **fehlt** (nur Zyklus-/Mandantenschutz) | Trigger `agent_tasks_coordination_guard` [NV Test] | Kind-Agent fordert Tool außerhalb des Eltern-Scopes → deny |
| ACP-T16 | doppelte externe Transaktion verhindert | **teilweise** | `bot-usage-budget.db.test.ts` (Event-Key), Browser-Einmalverbrauch | gleiche Aktion mit gleichem Idempotenzschlüssel → einmal ausgeführt |
| ACP-T17 | Labs → Produktion blockiert | **fehlt** | — | Agent mit `environment≠production` erhält Prod-Ressource → deny |
| ACP-T18 | keine unzulässige Offenlegung in Audit-Logs | **teilweise** | `test/edge/ai-gateway-evidence.test.ts` (kein Prompt-Klartext) | Evidence aller ACP-Pfade ohne Prompt-/PII-Klartext; Platzhalter-Hash ersetzt |

### 2. Lücken ohne Tests (aus dem Bestand)

`log-tool-run`, `iso42001-evidence-vault`, `evidence-anchor` (als Function), `stripe-meter-sync`,
`stripe-token-meter-sync`, Schleifenerkennung.

### 3. Reihenfolge

1. ACP-T14 (statisch, billig, verhindert Rückfall) und ACP-T02 (Liste aller Functions) zuerst.
2. Dann T03/T04 auf allen LLM-Pfaden, T07, T11.
3. T08–T10 mit der verallgemeinerten Freigabe.
4. T01, T05, T15, T17 nach Entscheidung zur Agentenidentität (A1).

Produktionsfreigabe erst, wenn alle 18 grün sind und eine unabhängige Sicherheitsprüfung vorliegt (Spec §9).


---

## Teil D — ACP-WP-AP-MAPPING-V1 — Abgleich mit WP-/AP-Systematik und Entscheidungen (Entwurf)


| Feld | Wert |
|---|---|
| Quellen | `.claude/os-funnel/PLAN.md`, `.claude/os-funnel/governed-evolution.md`, `.claude/commands/wp*.md`, `docs/adr/`, `docs/architecture/` |
| Regel aus PLAN §4 | „Keine Session mischt WP-x mit AP-x.“ Die ACP führt deshalb einen **eigenen Namensraum `AP-ACP-xx`**. |

### 1. Stand der bestehenden Pakete

| Paket | Stand laut PLAN.md | Bezug zur ACP |
|---|---|---|
| WP1, WP2 | geschlossen | keiner |
| WP2a Trial-Ablauf (#1716) | erledigt | Entitlements, die M1 (Plan-Kontingente) speisen |
| WP3 AI-OS-Setup (#1730) | erledigt | erfasst KI-Systeme/Bots/Freigaben im Onboarding; Datenquelle für Registry-Seeds |
| WP4 Command Center (#1733) | erledigt | Kacheln Agenten/Freigaben/Evidence = spätere ACP-Anzeige |
| **WP5 Agent-Register (#1658)** | erledigt | **eine Frontend-Quelle** (`AGENT_CATALOG`). Die ACP braucht eine **Server-Quelle**. WP5 ist Vorstufe, nicht Ersatz. |
| WP6 Governed Evolution | offen (nur Doku), Umsetzung **nach AP-3** (E-GE7) | Policy-Änderungen über Vorschlag → Simulation → Freigabe; nutzt dieselbe Freigabe-Bindung |
| WP7 / WP7a SSoT-Bereinigung | WP7 erledigt; WP7a entsperrt | WP7a bereinigt Claims (SSO/SCIM/On-Prem). Die Claims-Abweichung zum Kill Switch (R-18) gehört **thematisch** dazu, ist dort aber nicht beauftragt. |
| WP8a–d Responsive | offen | keiner |
| WP14 Enterprise-Preis | Nachabgleich | keiner (Preise nur aus `shared/pricing.ts`) |
| **AP-1a … AP-2** | **nicht beauftragt** (E-AP0, 02.11.2026) | — |
| **AP-3 Policy-SSoT (3a→3d)** | einziges beauftragtes AP; **Auftragstext fehlt** (`.claude/commands/ap3-policy-ssot.md` existiert nicht, offener Punkt O6) | **Voraussetzung** für `policy_version` in ACP-Freigaben und Ledger (R-20) |

### 2. Budget-Linie (PR A, A2, A3) und RFCs

| Element | Stand | Bezug |
|---|---|---|
| PR A `bot_usage_*` (`20261027120000` ff.) | im Repo | Unterdeckel nach ADR-Option A |
| A2 Kosten-Ledger fail-closed (`20261028170000`) | im Repo | kündigt Umzug auf `bot_usage_*` an |
| A3 atomare Reservierung (`20261030001500`) | im Repo | hat stattdessen M2 atomar gemacht → **Doku-Widerspruch**, im ADR aufgelöst |
| P4-impl-3 Cost-Cap (`docs/architecture/runtime-kernel-rfc.md`, Status Proposed) | Code vorhanden (`_shared/cost-cap.ts`) | Kern der Budget-Autorität |
| RFC-004 Economic Control (`governance-intelligence-economic-control-rfc.md`, Draft) | Draft | Herkunft von `tenant_cost_caps` |

### 3. ADR-Bindungen

| ADR | Status | Bindung für die ACP |
|---|---|---|
| 0003 Governance-Bus (Postgres-Outbox) | Proposed | Nachweis- und Ereignisfluss; `runtime_events` mit Hash-Kette |
| 0005 Tenant-Rollenmodell | Accepted | Owner/Admin als Freigebende und Kill-Switch-Berechtigte |
| 0010 Native Evolution Governance Gate | Accepted | Änderungen an Policies/Agenten nur über Gate |
| **0011 Agenten-Organisationsmodell** | Accepted | D2: `ai_tool_runs` ist Pflicht-Ledger; **keine erfundenen Limits, keine Blocking-Logik ohne Geschäftsregel**; B2: Agentenzuordnung fehlt. D5: `is_platform_operator()` für Plattformebene (Kill Switch Plattform). |

### 4. Zuordnung der ACP-Phasen

| Spec-Phase | Neues Paket (Vorschlag) | Abhängig von | Berührt WP/AP |
|---|---|---|---|
| Phase 0 Bestandsprüfung | **AP-ACP-00** (dieser Lauf) | — | — |
| Security-Vorlauf | **AP-ACP-SEC** (eigener Security-PR, SEC-ACP-01…15) | Einzel-Freigabe | keiner; nicht mit ACP-Arbeit mischen |
| Phase 1 Budget | **AP-ACP-01** Budget-Autorität (ADR B1–B5) | AP-ACP-00 | PR-A-Linie |
| Phase 1 Ausführungskette | **AP-ACP-02** ein LLM-Kern, Umgehungspfade schließen, T14 | AP-ACP-01 | — |
| Phase 1 Kill Switch | **AP-ACP-03** Ebenen + Reaktivierung | Migration-Freigabe | WP4 (Anzeige) |
| Phase 1 Freigabe | **AP-ACP-04** Bindung, Einmalverbrauch, Selbstfreigabe-Verbot | — | WP6 nutzt sie später |
| Phase 1 Identität/Registry | **AP-ACP-05** führende Agentenidentität, Agent-Runtime-Auth | Owner A1 | WP5 (Frontend-Quelle leitet ab) |
| Phase 1 Policy | **AP-ACP-06** default-deny/enforce für ACP-Aktionen, `policy_version` | **AP-3** | AP-3 |
| Phase 2 Automation Reliability | AP-ACP-07 Schleifen-/Laufgrenzen, Health | AP-ACP-02 | — |
| Phase 3 Produktintegration | je Produkt ein AP-ACP-1x | Phase 1 vollständig | — |
| Phase 4/5 Economy, Marketplace | nicht planen vor Phase 3 | — | ADR 0011 D2 |

### 5. Widersprüche (zu melden, nicht zu befolgen)

1. `.claude/os-funnel/PLAN.md` verweist auf eine fehlende AP-3-Auftragsdatei.
2. A2-Migration (Umzug auf `bot_usage_*`) widerspricht A3 (M2 atomar).
3. Spec §5.2 „bisher vorgesehenes Tageslimit 1 Mio. Tokens je Agent“: im Code nicht vorhanden; nach ADR 0011 D2
   ohne Geschäftsregel unzulässig.
4. Spec §8 „ATLAS Evidence Vault“: kein Bauteil dieses Namens; Nachweisführung liegt in `ai_evidence_events`.
5. Spec §11/§12 (BAUMEISTER, SEC-INDEPENDENT, NOVA-Rolle) und Lauf-1-Bezüge (Matrix V1.3/V1.4, E2/E3/E7):
   im Repo nicht vorhanden, hier [NV].


---

## Teil E — ACP-IMPLEMENTATION-PLAN-V1 — Umsetzungsschritte (Entwurf, nicht freigegeben)


| Feld | Wert |
|---|---|
| Status | **Plan, keine Freigabe.** Jeder Schritt braucht ein eigenes GO; Migrationen jeweils Einzel-Freigabe. |
| Grundsatz | Kein neues System. Jeder Schritt erweitert einen benannten Baustein aus `ACP-PLAN-V1.md` (Teil A: Architektur) §2. |
| Reihenfolge | Sicherheit vor Funktion, Messung vor Umbau, Test vor Umschaltung. |

### Schritt 0 — Security-Vorlauf (AP-ACP-SEC)

- SEC-ACP-01…06 (P0) beheben, je Function mit dem vorhandenen Resolver aus `supabase/functions/_shared/auth.ts`.
- Je Function ein Negativtest „fremder Mandant / Anon-Key“.
- Eigener Security-PR, Titel `fix(security)`, Einzel-Freigabe, nicht mit ACP-Arbeit gemischt.
- **Abnahme:** ACP-T02 für die betroffenen Functions grün.

### Schritt 1 — Budget-Autorität (AP-ACP-01)

1. Owner entscheidet B1–B5 (`ACP-BUDGET-ADR-V1.md` §6).
2. Migration: UPDATE-Sperre für abgerechnete Zeilen in `tenant_cost_ledger` (Einzel-Freigabe).
3. Betrieb: pg_cron für `cost_sweep_expired_reservations` (gesonderte Freigabe).
4. Code: Bot-Pfad ohne zweite USD-Buchung; `bot_usage_*` nur Unterdeckel.
5. Code: `ai_tool_runs` und `tenant_cost_ledger` tragen dieselbe Aufruf-ID (ADR 0011 D2/B2).
- **Abnahme:** ACP-T03, ACP-T04 inkl. „eine Buchung je Bot-Aufruf“.

### Schritt 2 — Ein Ausführungskern (AP-ACP-02)

1. Statischen Test ACP-T14 zuerst einführen, mit Allowlist der heutigen Umgehungspfade als „bekannte Ausnahmen“.
   Neue Umgehungen sind damit sofort rot.
2. Umgehungspfade U1–U12 nacheinander auf `runAiTool` bzw. den AI Gateway mit Reservierung umstellen. Je Pfad ein
   PR, je PR ein Eintrag weniger auf der Allowlist.
3. `ai-gateway` und `governance-router`: USD-Reservierung ergänzen (heute nur Buchung).
- **Abnahme:** Allowlist leer; jeder Provideraufruf erzeugt Reservierung + Settlement.

### Schritt 3 — Kill Switch (AP-ACP-03)

1. Migration für die Ebenen Plattform, Mandant, Agent (Einzel-Freigabe); Tool über `ai_tools.enabled` bzw.
   Action Registry; Provider über Konfiguration.
2. Prüfung als Schritt 2 der Kette, Lesefehler = Stopp, Cache ≤ 5 s.
3. Schalt-Endpunkt nur Owner/Plattformoperator (`is_platform_operator()`, ADR 0011 D5); Reaktivierung mit AAL2
   und zweiter Person oder Begründung.
4. Erst danach Claims anpassen oder bestätigen (R-18, Claims-Freigabe).
- **Abnahme:** ACP-T11 je Ebene, Stopp-Wirkung ≤ 5 s gemessen.

### Schritt 4 — Freigabe-Bindung (AP-ACP-04)

1. Muster `reserve_browser_execution` verallgemeinern: Parameter-Hash, Ziel, Ablauf, Einmalverbrauch.
2. PDP-Gates: Payload-Hash in den Fingerprint, Einmalverbrauch statt 7-Tage-Wiederverwendung.
3. `governance-approvals`: `decide_governance_approval` verwenden, `requested_by ≠ decided_by` erzwingen.
- **Abnahme:** ACP-T08, T09, T10.

### Schritt 5 — Agentenidentität (AP-ACP-05)

1. Owner entscheidet A1 (führende Quelle `principals` + `agent_config_versions`).
2. Agent-Runtime: gemeinsames Bearer durch mandantengebundene, signierte Aufrufe ersetzen; Mandant und Agent nur
   aus dem verifizierten Token.
3. `autonomous_agents`: Schreibrecht auf Owner/Admin oder stilllegen.
4. Delegation: Scope des Kindes = Schnittmenge mit dem Eltern-Scope.
- **Abnahme:** ACP-T01, T05, T15.

### Schritt 6 — Policy (AP-ACP-06)

1. Voraussetzung: AP-3 beauftragt (Auftragstext fehlt, O6) oder eine ACP-eigene, adressierbare Policy-Version.
2. ACP-Aktionen: default-deny; Enforcement je Mandant von `shadow` auf `enforce` nach Auswertung der Shadow-Daten.
3. `policy_version`, `approval_id`, `agent_id`, `trace_id` in jedes Evidence-Ereignis der Kette.
- **Abnahme:** ACP-T06, T07, T13.

### Schritt 7 — Zuverlässigkeit (AP-ACP-07, Phase 2)

Schritt-, Kosten- und Zeitlimit je Lauf in der Kette; Sweep für hängende Automationsläufe; `health` um
Agentenläufe erweitern. **Abnahme:** ACP-T12.

### Gates vor Produktionsfreigabe

- Alle 18 Tests der Matrix grün in CI auf dem Head.
- Unabhängige Sicherheitsprüfung durch eine Person oder Stelle, die nicht umgesetzt hat (R-19).
- Prod-Werte der Enforcement-Variablen dokumentiert.
- Merge ≠ Deploy: Deploy jeweils gesondert freigegeben.
