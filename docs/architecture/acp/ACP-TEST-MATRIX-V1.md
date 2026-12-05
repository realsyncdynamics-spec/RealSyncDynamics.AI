# ACP-TEST-MATRIX-V1 — P0-Abnahmekriterien gegen den Bestand (Entwurf)

| Feld | Wert |
|---|---|
| Stand | `main` @ `6fbe4d8`; Tests **gelesen, nicht ausgeführt** |
| Status-Werte | **abgedeckt** (Test vorhanden für den genannten Pfad) · **teilweise** (nur ein Pfad/Kanal) · **fehlt** |
| Hinweis | „abgedeckt“ heißt: Test im Repo. Ob er in CI grün ist, zeigt erst die CI auf dem Head. DB-Tests laufen mit `REQUIRE_DB_TESTS=1` (`.github/workflows/ci.yml:446-500`). |

## 1. Matrix ACP-T01 bis ACP-T18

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

## 2. Lücken ohne Tests (aus dem Bestand)

`log-tool-run`, `iso42001-evidence-vault`, `evidence-anchor` (als Function), `stripe-meter-sync`,
`stripe-token-meter-sync`, Schleifenerkennung.

## 3. Reihenfolge

1. ACP-T14 (statisch, billig, verhindert Rückfall) und ACP-T02 (Liste aller Functions) zuerst.
2. Dann T03/T04 auf allen LLM-Pfaden, T07, T11.
3. T08–T10 mit der verallgemeinerten Freigabe.
4. T01, T05, T15, T17 nach Entscheidung zur Agentenidentität (A1).

Produktionsfreigabe erst, wenn alle 18 grün sind und eine unabhängige Sicherheitsprüfung vorliegt (Spec §9).
