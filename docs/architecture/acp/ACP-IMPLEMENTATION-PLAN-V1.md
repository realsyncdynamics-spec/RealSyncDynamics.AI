# ACP-IMPLEMENTATION-PLAN-V1 — Umsetzungsschritte (Entwurf, nicht freigegeben)

| Feld | Wert |
|---|---|
| Status | **Plan, keine Freigabe.** Jeder Schritt braucht ein eigenes GO; Migrationen jeweils Einzel-Freigabe. |
| Grundsatz | Kein neues System. Jeder Schritt erweitert einen benannten Baustein aus `ACP-ARCHITEKTUR-V1.md` §2. |
| Reihenfolge | Sicherheit vor Funktion, Messung vor Umbau, Test vor Umschaltung. |

## Schritt 0 — Security-Vorlauf (AP-ACP-SEC)

- SEC-ACP-01…06 (P0) beheben, je Function mit dem vorhandenen Resolver aus `supabase/functions/_shared/auth.ts`.
- Je Function ein Negativtest „fremder Mandant / Anon-Key“.
- Eigener Security-PR, Titel `fix(security)`, Einzel-Freigabe, nicht mit ACP-Arbeit gemischt.
- **Abnahme:** ACP-T02 für die betroffenen Functions grün.

## Schritt 1 — Budget-Autorität (AP-ACP-01)

1. Owner entscheidet B1–B5 (`ACP-BUDGET-ADR-V1.md` §6).
2. Migration: UPDATE-Sperre für abgerechnete Zeilen in `tenant_cost_ledger` (Einzel-Freigabe).
3. Betrieb: pg_cron für `cost_sweep_expired_reservations` (gesonderte Freigabe).
4. Code: Bot-Pfad ohne zweite USD-Buchung; `bot_usage_*` nur Unterdeckel.
5. Code: `ai_tool_runs` und `tenant_cost_ledger` tragen dieselbe Aufruf-ID (ADR 0011 D2/B2).
- **Abnahme:** ACP-T03, ACP-T04 inkl. „eine Buchung je Bot-Aufruf“.

## Schritt 2 — Ein Ausführungskern (AP-ACP-02)

1. Statischen Test ACP-T14 zuerst einführen, mit Allowlist der heutigen Umgehungspfade als „bekannte Ausnahmen“.
   Neue Umgehungen sind damit sofort rot.
2. Umgehungspfade U1–U12 nacheinander auf `runAiTool` bzw. den AI Gateway mit Reservierung umstellen. Je Pfad ein
   PR, je PR ein Eintrag weniger auf der Allowlist.
3. `ai-gateway` und `governance-router`: USD-Reservierung ergänzen (heute nur Buchung).
- **Abnahme:** Allowlist leer; jeder Provideraufruf erzeugt Reservierung + Settlement.

## Schritt 3 — Kill Switch (AP-ACP-03)

1. Migration für die Ebenen Plattform, Mandant, Agent (Einzel-Freigabe); Tool über `ai_tools.enabled` bzw.
   Action Registry; Provider über Konfiguration.
2. Prüfung als Schritt 2 der Kette, Lesefehler = Stopp, Cache ≤ 5 s.
3. Schalt-Endpunkt nur Owner/Plattformoperator (`is_platform_operator()`, ADR 0011 D5); Reaktivierung mit AAL2
   und zweiter Person oder Begründung.
4. Erst danach Claims anpassen oder bestätigen (R-18, Claims-Freigabe).
- **Abnahme:** ACP-T11 je Ebene, Stopp-Wirkung ≤ 5 s gemessen.

## Schritt 4 — Freigabe-Bindung (AP-ACP-04)

1. Muster `reserve_browser_execution` verallgemeinern: Parameter-Hash, Ziel, Ablauf, Einmalverbrauch.
2. PDP-Gates: Payload-Hash in den Fingerprint, Einmalverbrauch statt 7-Tage-Wiederverwendung.
3. `governance-approvals`: `decide_governance_approval` verwenden, `requested_by ≠ decided_by` erzwingen.
- **Abnahme:** ACP-T08, T09, T10.

## Schritt 5 — Agentenidentität (AP-ACP-05)

1. Owner entscheidet A1 (führende Quelle `principals` + `agent_config_versions`).
2. Agent-Runtime: gemeinsames Bearer durch mandantengebundene, signierte Aufrufe ersetzen; Mandant und Agent nur
   aus dem verifizierten Token.
3. `autonomous_agents`: Schreibrecht auf Owner/Admin oder stilllegen.
4. Delegation: Scope des Kindes = Schnittmenge mit dem Eltern-Scope.
- **Abnahme:** ACP-T01, T05, T15.

## Schritt 6 — Policy (AP-ACP-06)

1. Voraussetzung: AP-3 beauftragt (Auftragstext fehlt, O6) oder eine ACP-eigene, adressierbare Policy-Version.
2. ACP-Aktionen: default-deny; Enforcement je Mandant von `shadow` auf `enforce` nach Auswertung der Shadow-Daten.
3. `policy_version`, `approval_id`, `agent_id`, `trace_id` in jedes Evidence-Ereignis der Kette.
- **Abnahme:** ACP-T06, T07, T13.

## Schritt 7 — Zuverlässigkeit (AP-ACP-07, Phase 2)

Schritt-, Kosten- und Zeitlimit je Lauf in der Kette; Sweep für hängende Automationsläufe; `health` um
Agentenläufe erweitern. **Abnahme:** ACP-T12.

## Gates vor Produktionsfreigabe

- Alle 18 Tests der Matrix grün in CI auf dem Head.
- Unabhängige Sicherheitsprüfung durch eine Person oder Stelle, die nicht umgesetzt hat (R-19).
- Prod-Werte der Enforcement-Variablen dokumentiert.
- Merge ≠ Deploy: Deploy jeweils gesondert freigegeben.
