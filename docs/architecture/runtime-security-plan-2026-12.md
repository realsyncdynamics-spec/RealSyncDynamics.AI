# Runtime-Sicherheit — Implementierungsplan (Entwurf)

- Stand: 2026-12-06 · Basis `origin/main` @ `0f1caa87` · nur gelesen, nichts geändert
- Auftrag: Owner-Arbeitsauftrag „ADR 0014 und Plattformfertigstellung“, Teil B
- Bezug: ADR 0014 (PR #2568, Voraussetzungen für B2), ADR 0013 Budget-Autorität (reserviert, noch kein Dokument)
- Status: **Vorschlag. Keine Migration, kein Code, keine Freigabe.** Jede Stufe ist ein eigener PR mit eigener Freigabe; Migrationen und Security-Merges brauchen laut AGENTS.md Einzel-Freigabe.

## Grundsatz

Die Durchsetzung liegt heute in den **Edge Functions** (`runAiTool`, `ai-gateway`), nicht im TS-Executor unter `src/core/runtime`. Der Executor ist Frontend-Code, wird von keiner Edge Function importiert und nur in Tests instanziiert; im Browser kann er keine Autorisierung durchsetzen. Der Plan erweitert deshalb die Edge-Function-Schicht und behandelt den Executor nur als Orchestrierungs-/Anzeigeschicht. Keine zweite Runtime, keine zweite Registry, kein zweites Budget-System (vgl. `docs/ARCHITECTURE_CURRENT.md:66-74`).

## Ist-Stand und Lücken (belegt)

| # | Anforderung | Vorhanden | Lücke |
|---|---|---|---|
| 1 | Budget-Autorität | `cost_check_and_reserve` atomar per `pg_advisory_xact_lock` je Mandant, nur `service_role` (`20261030001500_cost_ledger_atomic_reserve.sql`); TS-Hüllen `reserveLlmBudget`/`settleLlmBudget` (`_shared/cost-cap.ts:68,139`) | Kein ADR-Dokument; `ai-gateway` bucht nur nachträglich (`recordUsage`, `ai-gateway/handler.ts:345`) statt vorher zu reservieren |
| 2 | Atomare Reservierung vor Ausführung | `runAiTool` reserviert vor dem Anbieteraufruf, blockiert bei Nichterreichbarkeit (`_shared/ai.ts:344-389`) | **Fehlerpfad gibt die Ledger-Reservierung nicht frei** (nur Bot-Budget, `ai.ts` ab ~500, gegengeprüft); Settle-Fehler nur geloggt; Sweep `cost_sweep_expired_reservations` läuft laut `cost-cap.ts:18-20` nicht geplant |
| 3 | Kill-Switch fail-closed | je Werkzeug `ai_tools.enabled` → 404 (`ai.ts:221`) | Kein globaler und kein mandantenweiter KI-Schalter; `voice_sessions.kill_switch` nicht durchgesetzt; `VITE_GOVERNANCE_AI_ENABLED` blendet nur UI aus |
| 4 | Mandant aus Auth | `requireUser`, `requireTenantMembership`, `requireAuthAndTenant` (`_shared/auth.ts:34,76,104`); Bot-Pfade nehmen `bot.tenant_id` | Mandant kommt aus dem Body und wird nur auf Mitgliedschaft geprüft; Service-Pfad mit HMAC (`aiGateway/serviceTenant.ts`) erlaubt dem Schlüsselhalter jeden Mandanten |
| 5 | Capabilities und Approval-Gates | Executor-Ablauf (`executor.ts:93-155`), Interface `PermissionChecker` (`permissions.ts:8`), Gates in `runtime_approval_gates` | **Keine `PermissionChecker`-Implementierung**; RLS erlaubt jedem Mitglied UPDATE auf Gates, also Selbstfreigabe (`20260822000000_*.sql`, Policy `runtime_approval_gates_tenant_update`, gegengeprüft) |
| 6 | Idempotenz und Retries | `unique(tenant_id, idempotency_key)` (`20260516300000:28-32`); Gateway-Turnstile mit genau einem Retry (`aiGateway/turnstile.ts`) | Tracer schreibt den Schlüssel nicht (`supabase/tracer.ts:22-31`); keine Deduplizierung im Ausführungspfad; „Phase-2-Workflow-Engine“ existiert nicht |
| 7 | Evidence und Runtime-Events | DB-Adapter `runtime_executions`/`runtime_events`, `TeeEventBus` (`supabase/tracer.ts`, `event-log.ts`); Hashing (`evidence.ts`) | Adapter nirgends verdrahtet; zwei `runtime_events`-Definitionen (`20260516300000:73`, `20260602100000:166` partitioniert); drei Evidence-Tabellen (`audit_evidence`, `ai_evidence_events`, `governance_evidence`) |
| 8 | Prompt-Injection / unautorisierte Tool-Aufrufe | PDP-Guard fail-closed (`aiGateway/pdpGuard.ts`), Tool-Call-PDP (`pdp/toolcall.ts`), Profil-Allowlist (`aiGateway/access.ts`), `KNOWN_TOOLS` (`agent-tools.ts:206`) | PDP-Guard steht standardmäßig auf `shadow`, setzt also nichts durch; ungeprüft, ob der PDP vor `dispatchTool` greift |

## Stufen (Reihenfolge nach Risiko)

| Stufe | Inhalt | Art | Prüfnachweis |
|---|---|---|---|
| S0 | ADR 0013 Budget-Autorität schreiben: `cost_check_and_reserve` als einzige Budget-Autorität für alle kostenpflichtigen Pfade, Lebenszyklus reserve → settle/release → sweep | Doku | DEPUTY-Review |
| S1 | Fehlerpfad in `runAiTool`: Ledger-Reservierung freigeben bzw. als „not sent“ stornieren; Settle-Fehler als Runtime-Event erfassen | Edge Function | Unit-Test für Fehler vor/nach Anbieteraufruf; kein Doppel-Settle |
| S2 | Gate-Freigabe absichern: Approve nur über serverseitige Funktion mit Rollenprüfung, keine Selbstfreigabe (`approver ≠ requester`), RLS-UPDATE für normale Mitglieder entziehen | **Migration** + Edge Function | Negative RLS-Tests (Mitglied, Antragsteller, fremder Mandant) |
| S3 | Mandantenweiter und globaler Kill-Switch, geprüft in `runAiTool` und `ai-gateway` vor Reservierung; Lesefehler = deny | **Migration** + Edge Function | Test: Schalter aus, Tabelle nicht lesbar, Timeout → alles deny |
| S4 | `ai-gateway` auf Reservierung vor Ausführung umstellen (gleiche Hülle wie `runAiTool`) | Edge Function | Test: Limit erreicht → kein Anbieteraufruf |
| S5 | Mandant: wo möglich aus Ressource/Sitzung ableiten statt Body; wo Body nötig, Mitgliedschaft plus Rolle prüfen; HMAC-Service-Pfad auf Allowlist von Aufrufern begrenzen und protokollieren | Edge Function | Negative Tests mit fremdem `tenant_id` |
| S6 | Idempotenz: Schlüssel durchreichen und vor Ausführung deduplizieren; Retry-Regel festschreiben (nur vor Anbieteraufruf, nur mit gleichem Schlüssel) | Edge Function, ggf. Migration | Doppelaufruf ergibt eine Ausführung, eine Buchung |
| S7 | Events und Evidence: gültige `runtime_events`-Definition klären; Tracer in den Edge-Function-Pfad verdrahten; eine Evidence-Zieltabelle festlegen | Doku + Edge Function | Jede Ausführung hat Execution, Events, Hash |
| S8 | PDP-Guard von `shadow` auf `enforce` für definierte Profile, nach Auswertung der Shadow-Daten; PDP vor jedem `dispatchTool` nachweisen | Konfiguration + Edge Function | Test: unbekanntes Werkzeug, PDP-Timeout → deny |
| S9 | `PermissionChecker` nur, falls der Executor serverseitig genutzt wird; sonst als Frontend-Anzeige kennzeichnen | Entscheidung | — |

S1 und S2 sind am dringendsten: S1 ist ein Kostenleck, S2 umgeht die Freigabelogik.

## Nicht Teil dieses Plans

Keine neuen Produkte, kein Windows-Pilot, keine Preis- oder Entitlement-Änderung. Ungeprüft: welche der zwei `runtime_events`-Definitionen produktiv gilt; ob der PDP vor `dispatchTool` greift; Bezug von `workflow_runs` (n8n) zur Retry-Logik.
