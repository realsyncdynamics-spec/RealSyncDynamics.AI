# ACP-WP-AP-MAPPING-V1 — Abgleich mit WP-/AP-Systematik und Entscheidungen (Entwurf)

| Feld | Wert |
|---|---|
| Quellen | `.claude/os-funnel/PLAN.md`, `.claude/os-funnel/governed-evolution.md`, `.claude/commands/wp*.md`, `docs/adr/`, `docs/architecture/` |
| Regel aus PLAN §4 | „Keine Session mischt WP-x mit AP-x.“ Die ACP führt deshalb einen **eigenen Namensraum `AP-ACP-xx`**. |

## 1. Stand der bestehenden Pakete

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

## 2. Budget-Linie (PR A, A2, A3) und RFCs

| Element | Stand | Bezug |
|---|---|---|
| PR A `bot_usage_*` (`20261027120000` ff.) | im Repo | Unterdeckel nach ADR-Option A |
| A2 Kosten-Ledger fail-closed (`20261028170000`) | im Repo | kündigt Umzug auf `bot_usage_*` an |
| A3 atomare Reservierung (`20261030001500`) | im Repo | hat stattdessen M2 atomar gemacht → **Doku-Widerspruch**, im ADR aufgelöst |
| P4-impl-3 Cost-Cap (`docs/architecture/runtime-kernel-rfc.md`, Status Proposed) | Code vorhanden (`_shared/cost-cap.ts`) | Kern der Budget-Autorität |
| RFC-004 Economic Control (`governance-intelligence-economic-control-rfc.md`, Draft) | Draft | Herkunft von `tenant_cost_caps` |

## 3. ADR-Bindungen

| ADR | Status | Bindung für die ACP |
|---|---|---|
| 0003 Governance-Bus (Postgres-Outbox) | Proposed | Nachweis- und Ereignisfluss; `runtime_events` mit Hash-Kette |
| 0005 Tenant-Rollenmodell | Accepted | Owner/Admin als Freigebende und Kill-Switch-Berechtigte |
| 0010 Native Evolution Governance Gate | Accepted | Änderungen an Policies/Agenten nur über Gate |
| **0011 Agenten-Organisationsmodell** | Accepted | D2: `ai_tool_runs` ist Pflicht-Ledger; **keine erfundenen Limits, keine Blocking-Logik ohne Geschäftsregel**; B2: Agentenzuordnung fehlt. D5: `is_platform_operator()` für Plattformebene (Kill Switch Plattform). |

## 4. Zuordnung der ACP-Phasen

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

## 5. Widersprüche (zu melden, nicht zu befolgen)

1. `.claude/os-funnel/PLAN.md` verweist auf eine fehlende AP-3-Auftragsdatei.
2. A2-Migration (Umzug auf `bot_usage_*`) widerspricht A3 (M2 atomar).
3. Spec §5.2 „bisher vorgesehenes Tageslimit 1 Mio. Tokens je Agent“: im Code nicht vorhanden; nach ADR 0011 D2
   ohne Geschäftsregel unzulässig.
4. Spec §8 „ATLAS Evidence Vault“: kein Bauteil dieses Namens; Nachweisführung liegt in `ai_evidence_events`.
5. Spec §11/§12 (BAUMEISTER, SEC-INDEPENDENT, NOVA-Rolle) und Lauf-1-Bezüge (Matrix V1.3/V1.4, E2/E3/E7):
   im Repo nicht vorhanden, hier [NV].
