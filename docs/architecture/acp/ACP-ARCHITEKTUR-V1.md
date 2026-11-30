# ACP-ARCHITEKTUR-V1 — Zielarchitektur auf dem Bestand (Entwurf)

| Feld | Wert |
|---|---|
| Status | Entwurf zur Owner-Entscheidung, keine Umsetzung |
| Grundlage | `ACP-BESTAND-V1.md`, SYNC-ACP-SPEC-001 V1.0 |
| Leitsatz | Keine zweite Plattform, kein zehntes Produkt, keine parallele Infrastruktur. Die ACP ist der **Ausführungskern des vorhandenen Governance Gateway**. |

## 1. Prinzip: ein Durchsetzungspunkt, vorhandene Bausteine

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

## 2. Wiederverwendung statt Neubau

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

## 3. Agent Registry: Konsolidierungsvorschlag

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

## 4. Autonomie und Risiko getrennt

- **Autonomie L0–L5** ist ein Attribut des Agenten (Konfiguration).
- **Risiko R0–R5** ist ein Attribut der Aktion (Action Registry).
- Entscheidung = PDP über (Agent-Autonomie, Aktionsrisiko, Datenklasse, Mandantenpolicy). Hohe Autonomie hebt
  keine Freigabepflicht auf.
- **R5 (technisch verboten):** nicht über Policy, sondern durch Abwesenheit der Fähigkeit. Beispiele im Bestand:
  Agenten haben keinen Schreibzugriff auf `principals`/`role_bindings` (nur Owner/Admin), Audit-Tabellen sind per
  Trigger unveränderlich (`20260901090000`). Neue R5-Aktionen werden nicht registriert, statt registriert und verboten.

## 5. Kill Switch: Ebenen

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

## 6. Freigabe-Bindung

Eine Freigabe bindet: Mandant, Agent, Aktions-ID, **Hash der kanonischen Parameter**, Ziel, Ablaufzeit,
Einmaligkeit. Vorbild ist `reserve_browser_execution` (`20260930190000:110-175`). Fehlend und zu ergänzen:
Parameter-Hash in PDP-Gates (`_shared/pdp/core.ts:700-718`), Einmalverbrauch statt 7-Tage-Wiederverwendung
(`decide.ts:231-262`), Vergleich `requested_by ≠ decided_by` in `governance-approvals`.

## 7. Abgrenzung

- **Stripe** bleibt Kundenabrechnung; die Laufzeitkontrolle liegt im Ledger (Spec §5.3).
- **ATLAS** ist ein Name für die Nachweisführung über `ai_evidence_events`, kein neues System und keine Autorisierung.
- **SYNC Labs:** Trennung über `environment` am Agenten und getrennte Mandanten bzw. Projekte; ein Labs-Agent
  erhält nie Produktions-Credentials (ACP-T17). Umsetzung erst nach Owner-Entscheidung.

## 8. Offene Architekturentscheidungen

| # | Frage | Empfehlung |
|---|---|---|
| A1 | Führende Agentenidentität: `principals` + `agent_config_versions`? | ja |
| A2 | `runAiTool` als einziger LLM-Kern, `ai-gateway`/`governance-router` darauf umstellen? | ja, schrittweise |
| A3 | PDP für ACP-Aktionen default-deny und `enforce`? | ja, nach Shadow-Auswertung je Mandant |
| A4 | Agent-Runtime: gemeinsames Bearer durch signierte, mandantengebundene Aufrufe ersetzen? | ja (P0 für ACP-T01/T02) |
