# ACP-BUDGET-ADR-V1 — Eine Budget-Autorität für Agenten (Entwurf)

| Feld | Wert |
|---|---|
| Status | **Entwurf, nicht entschieden** — Owner-Entscheidung B1–B5 offen |
| Auftrag | AP-ACP-00 (SYNC-ACP-SPEC-001 §5.1), nur lesend |
| Code-Stand | `main` @ `6fbe4d8` (29.11.2026) |
| Prod-Stand | NICHT VERIFIZIERBAR (keine Prod-Abfrage in diesem Lauf) |
| Regel | Keine neue Budgettabelle ohne gesonderte Freigabe |

## 1. Kontext

Die Spezifikation verlangt **eine** atomare Budget-Autorität für Tokens, Tool-Kosten, Voice-Minuten,
Browser-Läufe und delegierte Agentenaufgaben. Im Code bestehen heute **vier** Mechanismen mit
eigenen Zählern, Defaults und Ablehnungsgründen, dazu zwei verwaiste Tabellen.

## 2. Bestand (belegt)

| # | Mechanismus | Speicher | Atomar | Fehlerfall | Default ohne Mandantenzeile | Aufrufer | Beleg |
|---|---|---|---|---|---|---|---|
| M1 | Plan-Kontingente | `usage_totals` ← `usage_events`, Limits aus `tenant_entitlements` | **nein** (lesen, prüfen, später `recordUsage`) | nicht fail-closed geprüft | aus Plan | `runAiTool` | `supabase/functions/_shared/ai.ts:240-260`, `_shared/usage.ts:45-110` |
| M2 | USD-Mandantendeckel | `tenant_cost_ledger`, `tenant_cost_caps`, RPC `cost_check_and_reserve` / `cost_writer_settle` | **ja**, `pg_advisory_xact_lock` je Mandant | **fail-closed** (kein Provideraufruf ohne Reservierung) | **250 USD/Monat** | `runAiTool` für alle Nicht-Ollama-Aufrufe | `supabase/migrations/20261030001500_cost_ledger_atomic_reserve.sql:55-67`, `_shared/ai.ts:342-386`, `_shared/cost-cap.ts:66-117` |
| M3 | Bot-Kanal-Budget | `bot_usage_limits`, `bot_usage_reservations`, `bot_usage_ledger`, `bot_rate_buckets` | **ja**, Advisory-Lock je Mandant + Ressource | **fail-closed** (`BotBudgetError('unavailable')`) | **0** (Owner-Entscheid 28.10.2026, Option A) | `bot-chat`, `whatsapp-webhook`, `bot-voice-webhook`, Restaurant-Flow über `runAiTool(opts.budget)` | `20261027120000_bot_usage_budget_hardening.sql:36-55,289`, `_shared/bot-budget.ts:107-130` |
| M4 | Anfragekontingent Governance-Agent | `llm_query_history`, `llm_quota_for_tenant` | nicht geprüft | fail-closed (Test `test/edge/llm-quota.test.ts`) | aus Funktion | nur `governance-agent` | `supabase/functions/governance-agent/index.ts:228-229,444`, `20260609000000_llm_query_quota_history.sql:92,187` |
| — | verwaist | `agent_token_usage` / `agent_configuration` (Migration `20260706011047_agent_token_budget.sql`) | nein | **fail-open** | 10 000 Tokens/h (Client-Konstante) | nur `src/lib/governanceAgent.ts`, **ohne Aufrufer** | `src/lib/governanceAgent.ts:32,72,93` |
| — | verwaist | `token_usage` | — | — | — | kein Schreiber gefunden | `20260515700000_token_tracking.sql` |

Hinweis zum Namen: `agent_token_budget` ist nur der Dateiname einer Migration. Die Tabelle heißt
`agent_token_usage`. Die ursprüngliche `USING (true)`-Policy ist seit
`20260927120000_gate0_rls_hardening.sql:68-85` behoben.

### Eigenschaften im Vergleich

| Eigenschaft | M2 `tenant_cost_ledger` | M3 `bot_usage_*` |
|---|---|---|
| Geltungsbereich | **alle** `runAiTool`-Aufrufe | nur öffentliche Bot-Kanäle |
| Zuordnung | `agent_ref`, `flow_ref`, `trace_id` (Pflicht: mindestens eins, `cost-cap.ts:69-73`) | Mandant, Bot, Kanal, `request_ref` |
| Unveränderbarkeit | DELETE gesperrt (`20260604000000:127-130`), **UPDATE erlaubt** (`:132`) | UPDATE/DELETE gesperrt (`20261027120000:162-183`) |
| Ablauf offener Reservierungen | Sweeper vorhanden, **nicht eingeplant** (`20261030001500:9-10`) | pg_cron alle 5 min (`20261027120000:820-824`) |
| Messung/Schätzung/Korrektur | `value_basis` (`20261028170000`) | `measured`/`estimated`/`corrected` |
| Nicht-LLM-Kosten | seit A3 **abgelehnt** (`20261030001500:6-7`) | Voice-Sekunden, Gleichzeitigkeit, Kanal-Tages-/Monatsdeckel |
| Stripe | `stripe-token-meter-sync` liest über `count_ai_tokens_by_tenant` | ausdrücklich nicht mit Stripe verbunden |
| Tests | `cost-caps`, `cost-ledger-atomic-reserve`, `cost-ledger-fail-closed` (`.db.test.ts`) | `bot-usage-budget.db.test.ts`, `bots-quota.db.test.ts` |

## 3. Probleme

1. **Doppelte Wahrheit im Bot-Pfad:** Ein Bot-Aufruf reserviert in M3 **und** in M2 (`_shared/ai.ts:322-333`
   und `:342-350`). Dieselben Kosten stehen in zwei Ledgern mit unterschiedlichen Deckeln.
2. **Widersprüchliche Defaults:** M2 erlaubt ohne Konfiguration 250 USD/Monat, M3 erlaubt 0.
3. **Plan-Kontingent M1 nicht atomar:** Parallele Aufrufe können das Monatskontingent überschreiten.
   M2 begrenzt den Schaden in USD, nicht in Aufrufen.
4. **M4 ist eine Insel:** `governance-agent` ruft den Provider selbst auf. Seine Kosten erreichen M2 nicht.
5. **Umgehungspfade:** Mehrere Edge Functions rufen Provider direkt auf und erreichen weder M1 noch M2
   (siehe `ACP-BESTAND-V1.md` §4, Liste vertraulich).
6. **Kein Agentenbezug:** Kein Mechanismus kennt `agent_id` oder `budget_profile_id`. `agent_ref` in M2 ist
   heute der `tool.key`, keine Agentenidentität (`_shared/ai.ts:346`).
7. **Kein Tageslimit je Agent:** Das in der Spezifikation genannte Tageslimit von 1 Mio. Tokens je Agent
   existiert im Code nicht. Es gibt nur Monatsdeckel (M1, M2) sowie Tagesdeckel je Mandant und Kanal (M3).
8. **Widerspruch Doku ↔ Code:** Die A2-Migration kündigt an, A3 werde die Budgetprüfung auf `bot_usage_*`
   umziehen (`20261028170000:37-39`). A3 hat stattdessen M2 atomar gemacht (`20261030001500:1-10`).

### Bindende Vorentscheidung: ADR 0011 D2 (Accepted, 01.09.2026)

`docs/adr/0011-agent-organisationsmodell-plattform-scope.md:60-86` legt fest:

- `ai_tool_runs` ist der **verpflichtende Ausführungs-Ledger** für jeden Agent-Call.
- Das Datenmodell wird budgetfähig gebaut (Platform → Team → Director/Agent, später
  `agent_daily_budget` u. a.), aber **ohne erfundene Limits und ohne Blocking-Logik**, solange die
  Geschäftsregeln nicht entschieden sind.
- Die Agentenzuordnung muss **beim Schreiben** erfasst werden. Laut Befund B2 (`:291-300`) fehlt sie in
  `ai_tool_runs` heute.

Folgen für diesen ADR:

1. Die Rollen werden getrennt. `ai_tool_runs` bleibt der **Ausführungs-Ledger**, also der Nachweis je Aufruf.
   `tenant_cost_ledger` ist die **Budget-Autorität**, also Reservierung und Deckel. Das ist kein Widerspruch,
   solange beide dieselbe Aufruf-ID tragen.
2. Das Tageslimit von 1 Mio. Tokens je Agent aus Spec §5.2 ist genau ein Limit ohne entschiedene
   Geschäftsregel. Nach D2 darf es erst eingeführt werden, wenn der Owner Zahl und Geltung entscheidet (B4).
3. Die bestehenden Mandantendeckel (M2, M3) sind keine neuen Limits im Sinne von D2. M3 beruht auf einer
   Owner-Entscheidung (Option A, 28.10.2026).

## 4. Optionen

| Option | Inhalt | Für | Gegen |
|---|---|---|---|
| **A** | **M2 `tenant_cost_ledger` ist die einzige USD-Autorität je Mandant.** Ein ACP-Budget-Guard orchestriert in fester Reihenfolge: M2-Mandantendeckel, danach Unterdeckel aus M3 (Kanal, Voice-Sekunden, Gleichzeitigkeit). M1 bleibt Abrechnungs- und Entitlement-Zähler, keine Freigabeinstanz. | deckt bereits alle `runAiTool`-Pfade ab; trägt Zuordnungsfelder; Stripe liest dort; deckt sich mit Lauf 1 („Variante A“) | UPDATE erlaubt, Sweeper nicht eingeplant, Default 250 USD; Nicht-LLM-Arten fehlen |
| B | **M3 `bot_usage_*` wird zur Autorität für alles.** | reifste Mechanik (unveränderlich, Sweeper aktiv, Default 0, Voice) | auf Bots zugeschnitten (Kanal/Bot als Schlüssel), kein Agent-/Trace-Bezug, nicht Stripe-angebunden; größter Umbau |
| C | Status quo, je Pfad ein Mechanismus | kein Aufwand | erfüllt ACP-T03/T04 nicht pfadübergreifend; widerspricht §5.1 |

## 5. Empfehlung (Entwurf)

**Option A**, unter vier Bedingungen, die jeweils eine eigene Freigabe brauchen:

1. **Unveränderbarkeit:** UPDATE auf abgerechnete Zeilen von `tenant_cost_ledger` per Trigger sperren
   (Muster `bot_usage_ledger_block_mutation`). Migration, Einzel-Freigabe.
2. **Sweeper einplanen:** `cost_sweep_expired_reservations` per pg_cron. Betriebsentscheidung, laut A3
   ausdrücklich gesondert freizugeben.
3. **Default festlegen:** 250 USD oder 0 ohne Mandantenzeile (Owner, siehe B2).
4. **M3 wird Unterdeckel:** Keine zweite USD-Buchung im Bot-Pfad. M3 behält Voice-Sekunden,
   Gleichzeitigkeit und Kanaldeckel, ohne eigenen Mandanten-USD-Deckel. Umbau erst nach Testmatrix
   ACP-T03/T04 grün.

M4 wird in M2 überführt (Provideraufrufe von `governance-agent` über `runAiTool` oder den AI Gateway mit
Reservierung). `agent_token_usage`, `agent_configuration`, `token_usage` und `src/lib/governanceAgent.ts`
werden zum Rückbau vorgemerkt, nur nach `npm run check:dead` und gesonderter Freigabe.

Agentenbezug ohne neue Tabelle: `agent_ref` in M2 auf die Registry-ID setzen, sobald eine Registry
führend ist (siehe `ACP-PLAN-V1.md` (Teil A: Architektur) §3). Ein `budget_profile_id` je Agent ist erst nach
Owner-Entscheidung B4 vorzusehen.

## 6. Owner-Entscheidungen

| # | Frage | Empfehlung |
|---|---|---|
| B1 | Option A als Budget-Autorität bestätigen? | ja |
| B2 | Default ohne Mandantenzeile in M2: 250 USD oder 0? | 0 (fail-closed, gleich wie M3 Option A); vorher prüfen, welche Mandanten heute ohne Zeile arbeiten (Prod) |
| B3 | `cost_sweep_expired_reservations` einplanen? | ja, alle 5 min wie M3 |
| B4 | Tageslimit je Agent (Spec §5.2, 1 Mio. Tokens) umsetzen oder streichen? | Erst nach Registry-Entscheidung und einer Geschäftsregel nach ADR 0011 D2. Bis dahin in der Spec als „geplant, nicht umgesetzt“ führen. Die Agentenzuordnung in `ai_tool_runs` (ADR 0011 B2) vorher nachziehen. |
| B5 | Nicht-LLM-Kostenarten (Browser, Tools, delegierte Läufe) in M2 aufnehmen? | ja, je Art eigenes Audit von Einheit und Ablauf vor Freigabe (A3-Vorgabe) |

## 7. Abnahme (messbar)

- Jeder Provideraufruf im Repo erzeugt genau eine Reservierung in `tenant_cost_ledger`
  (statischer Test: kein Provider-Host und kein Provider-SDK außerhalb des Gateways).
- `cost-ledger-atomic-reserve.db.test.ts` deckt N parallele Reservierungen ohne Überbuchung ab (ACP-T04).
- Bot-Pfad: genau eine USD-Buchung je Aufruf (neuer Test).
- Ausfall der Ledger-RPC führt zu keinem Provideraufruf (bestehend: `ai-cost-ledger-fail-closed.test.ts`).
