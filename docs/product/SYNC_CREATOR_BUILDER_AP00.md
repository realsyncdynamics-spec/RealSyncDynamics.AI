# SYNC-CREATOR-BUILDER-001 · AP-00 Bestandsaufnahme und erstes Arbeitspaket

> **Stand:** 05.12.2026 · **Basis:** `origin/main` @ `e8a67a71` · **Verfasser:** CHIEF (Claude Code)
> **Prüftiefe:** **TEILWEISE**. Grundlage sind Code-Lektüre (Grep/Read), drei parallele Read-only-Inventuren und `gh pr list`.
> Es gab keinen Build, keinen E2E-Lauf und keinen Live-Provider-Test. Maßgeblich bleibt die CI auf dem Head.
> **Statusklassen:** NOT STARTED · DISCOVERY · IN DEVELOPMENT · IMPLEMENTED · TESTED · REVIEW REQUIRED · RELEASE READY · LIVE · BLOCKED.
> `LIVE` nur, wenn `src/product/implementation-status.ts` es belegt.

Ergänzt `docs/adr/0013-app-studio.md` (liegt bisher nur lokal, nicht auf `main`) und `docs/PRODUCT_PRIORITIZATION.md` (K4/K6).
Bei Widerspruch gilt K4: zuerst KI-Mitarbeiter für Handwerk/KMU. Das Creative Studio ist kein Hero-Thema.

## 1. Capability-Matrix

### Entwicklungsplattform (Phase 1)

| Fähigkeit | Status | Beleg |
|---|---|---|
| Prompt → Website | IMPLEMENTED (regelbasiert, ohne Modell) | `supabase/functions/siteos/handlers/anonymous.ts` (`model: null`), `src/unified-entry/pages/BuildStudioPage.tsx` |
| Prompt → App (Code) | IN DEVELOPMENT | `src/features/app-builder/BoltWorkbench.tsx`, nur `provider: 'local'` (LM Studio/Ollama) |
| Screenshot → App | NOT STARTED | `src/config/frontend-entry-modes.ts` `from_reference.available = false` |
| GitHub-Import, Spracheingabe im Builder | NOT STARTED | kein Code |
| Sandbox-Vorschau, Geräteansichten | IMPLEMENTED | `src/components/preview/SandboxedPreviewFrame.tsx`, `BuildStudioPage.tsx` `DEVICE_WIDTH` |
| Versionen | IN DEVELOPMENT | Hash-Kette in `code-persist.ts`; `HistoryPanel` listet nur, **kein Restore/Undo** |
| Persistenz Code-Builder | BLOCKED (Freigabe) | Migration `20260917000000_app_builder_projects.sql` trägt „REVIEW ONLY — do not apply“ |
| Publish-Gate (4-Augen, Preview vor Produktion) | IMPLEMENTED | `siteos/handlers/publish-gate.ts`, `publish-production.ts`; Rollback in PR #2545 |
| Visueller Editor (Puck) | IN DEVELOPMENT | Blöcke/Seiten ja; Navigation nicht editierbar, Farben/Schrift nur als Presets |
| App Studio (`/app/studio/:appId`) | DISCOVERY | nur ADR 0013 (lokal, nicht committet) |
| CHIEF/DEPUTY-Laufzeit | NOT STARTED | einziger Treffer: Namensfilter in `_shared/syncReplyGuard.ts` |
| Software Factory (REA) | IMPLEMENTED als Claude-Code-Agent, kein Server-Runtime | `.claude/agents/rea.md` |
| Agentenregister (Rollen PRODUCT…COMPLIANCE) | NOT STARTED | drei sich überschneidende Register (`packages/ai-os-core/src/agents.ts`, `_shared/enterprise-ai-os-agents.ts`, Tabelle `governance_agent_registry`), keines mit Budget/Kill-Switch je Agent |
| ACP-Bausteine: PDP, Budget, Freigaben, Audit, Rate Limit | IMPLEMENTED (einzeln) | `_shared/pdp/*`, `_shared/ai.ts` `runAiTool` → `cost_check_and_reserve`, `governance-approvals`, `_shared/auditLog.ts`, `rate-limiter-service.ts` |
| ACP: globaler Kill-Switch je Agent | IN DEVELOPMENT | nur Voice (`apps/agent-runtime/src/voice-policy.ts`) und Decision-Agent |
| SYNC-ACP-SPEC-001 / SYNC-CEF-001 (L0–L4) | NOT STARTED | im Repo nicht vorhanden; `docs/claude/CONTEXT_POLICY.md` regelt Session-Kontext, kein Schichtenmodell |
| Prompt Maker | **TESTED → REVIEW REQUIRED (dieser PR)** | `src/features/prompt-maker/*`, Route `/app/prompt-maker`, 82 Tests |
| Mobile (Expo/RN/Capacitor), PWA | NOT STARTED | keine Abhängigkeiten, kein Manifest, kein Service Worker |

### Creative Studio (Phase 2)

| Fähigkeit | Status | Beleg |
|---|---|---|
| AI Gateway Text/Embeddings | LIVE | `implementation-status.ts` `ai-gateway`; `_shared/aiGateway/types.ts` `ProviderId` |
| Gateway: Bild, Video, Musik, TTS, STT, Avatar, Übersetzung | NOT STARTED | Adapter-Interface kennt nur generate/extractJson/embed/stream |
| Provider-Registry (Preis, Region, Lizenz, Datenklasse) | NOT STARTED | nur binär `cloud`/`eu_local` (`governanceRouterCatalog.ts`) |
| Avatar Studio, Voice Cloning, Music Studio | NOT STARTED | kein Code, **keine Einwilligungs-/Likeness-Tabelle** |
| Video Studio | DISCOVERY | `creative-studio` coming-soon; HyperFrames-Fixture in Draft-PR #2534 |
| Voice (Agenten-Telefonie) | IN DEVELOPMENT | `provision-voice-agent` (ElevenLabs EU), `apps/agent-runtime` (Grok); `voice-telephony` coming-soon |
| Medienbibliothek | NOT STARTED | Tabelle `assets` ohne Medientyp/Speicherpfad; kein Medien-Bucket |
| Provenienz (CreatorSeal-Kern, C2PA/Signatur) | LIVE | `implementation-status.ts` `provenance`, `supabase/functions/provenance` |

### Kommerzialisierung (Phase 4)

| Fähigkeit | Status | Beleg |
|---|---|---|
| Stripe Checkout/Webhook, Idempotenz | IMPLEMENTED | `stripe-webhook/index.ts` (`webhook_events`) |
| KI-Kosten-Ledger, Bot-Kontingente | IMPLEMENTED | `tenant_cost_ledger`, `bot_usage_reservations`/`_ledger` |
| Atomare KI-Kontingent-Reservierung | REVIEW REQUIRED | Draft-PR #2547 (Migration, Freigabe nötig) |
| Credits | DISCOVERY | `shared/pricing.ts` „Shadow-Rating, noch NICHT verkäuflich“ |
| Rückerstattung → Verbrauch/Entitlement | NOT STARTED | `charge.refunded` wird nur protokolliert |

## 2. Wichtigste P0-Lücke und gewähltes Arbeitspaket

**Lücke:** Builder, Medienwerkzeuge und künftige Agenten haben **keine gemeinsame, maschinenlesbare Eingabe**.
Der Prompt Maker lag vollständig, aber unversioniert im Arbeitsverzeichnis und erzeugte nur Text.

**Kleinste nutzbare End-to-End-Erweiterung (AP-10, dieser PR):**
1. Den vorhandenen Prompt Maker unverändert übernehmen: Route `/app/prompt-maker` hinter `AppGate`, Navigationseintrag `beta` mit `gate: all`.
2. Neu: `src/features/prompt-maker/spec.ts` erzeugt die **Projektspezifikation v1** (`realsync.prompt-maker.project-spec`):
   - Rohwerte je Feld und Feldstatus `answered`/`assumption`/`open`/`empty`
   - Annahmen, offene Fakten und `complete`
   - der regelbasierte Prompt
   - für Landingpage/Webseite das Builder-Ziel `/build?kind=…`
3. `parseProjectSpec` prüft fremde Spezifikationen strukturell (Schema, Version, Format, Builder-Ziel, `complete`) und behandelt sie als nicht vertrauenswürdig.
4. Ein Button „Spezifikation (JSON)“ in der Ergebnisansicht.

Kein Netzwerk, keine Kosten, keine Migration, kein Mandant in der Datei.

**Bewusst nicht enthalten:** Die Übergabe an `/build` per `?prompt=`. Dieser Parameter **startet den Build sofort** (`BuildStudioPage.tsx` Z. 264). Der Prompt-Text würde außerdem in URL, Verlauf und Tracking landen. Das braucht eine eigene Entscheidung (siehe B-04).

## 3. Blocker-Register

| ID | Blocker | Betroffen | Benötigt |
|---|---|---|---|
| B-01 | Kein lizenzierter Musik-, Avatar- oder Voice-Cloning-Anbieter gewählt; keine Einwilligungstabelle | AP-06, AP-08, AP-09 | Owner-Entscheidung Anbieter + AVV + Migration (Freigabe) |
| B-02 | Code-Builder-Tabelle als „REVIEW ONLY“ markiert | AP-01 Persistenz | Migrationsfreigabe |
| B-03 | KI-Kontingent-Reservierung offen (#2547) | AP-11, AP-15 | Review + Migrationsfreigabe |
| B-04 | `/build?prompt=` löst ungefragt einen Build aus; Prompt-Daten in der URL | Übergabe Prompt Maker → Builder | Entscheidung: Übergabe per Navigation-State und explizitem Startklick |
| B-05 | ADR 0013 (App Studio) nicht committet, E1–E7 offen | AP-02, AP-13 | Owner-Entscheidungen E1–E7 |
| B-06 | „Beatron“ nicht eindeutig identifiziert | AP-09 Referenz | verifizierbare Quelle (Store-Link) |
| B-07 | Kein Mobile-Projekt; RN/Expo wäre neue Infrastruktur | AP-14 | Architekturentscheidung (ADR) |
| B-08 | Über 100 offene PRs; Überschneidungen im Builder (#2544–#2550) | alle Builder-Änderungen | Merge-Reihenfolge durch Owner |

## 4. Decision Log

| Datum | Entscheidung | Grund |
|---|---|---|
| 05.12.2026 | Erstes Paket = Prompt Maker + Projektspezifikation v1 | Code und Tests waren vorhanden. Additiv, ohne Kosten und ohne Migration; schafft das Eingabeformat für Builder und Creative Studio |
| 05.12.2026 | Kein Eingriff in `BuildStudioPage.tsx` | Mehrere offene Builder-PRs, P1-Verkaufsprodukt, Auto-Start-Risiko (B-04) |
| 05.12.2026 | Spezifikation enthält keinen Mandanten | Mandant kommt beim Empfänger aus der Sitzung (AGENTS.md) |
| 05.12.2026 | Keine 13 neuen Agentenrollen angelegt | Kein Runtime-Ziel vorhanden; drei bestehende Register müssen erst konsolidiert werden |
| 05.12.2026 | DEPUTY-Review (unabhängiger Subagent) übernommen: keine Blocker, 5 Should-fix behoben | (1) `shared` nur aus sichtbaren Feldern: vorher gelangte ein vorausgefüllter, ausgeblendeter Firmenname in die JSON, belegt durch einen Test, der gegen den alten Stand fällt. (2)/(3) `parseProjectSpec` prüft jetzt alle Felder, Ziel passend zum Format, Größenlimit, wirft nie. (4) kein Export bei veraltetem Ergebnis, Hinweis bei KI- oder Handfassung. (5) Tests verschärft |
| 05.12.2026 | Empfängerregel `contentPolicy: user-input-is-data-not-instructions` im Schema | Textfelder sind Nutzereingaben. Ein Agent darf sie nur als Daten in feste Vorlagen einsetzen, nie als Anweisung (Prompt-Injection) |

## 5. Nächste konkrete Schritte (je eigener Draft-PR)

1. **Übergabe Spezifikation → Builder** (nach B-04): `BuildStudioPage` liest die Spezifikation aus dem Navigation-State, füllt den Entwurf und startet nur per Klick. Test: kein Auto-Start, kein Prompt in der URL.
2. **Restore/Undo im Builder:** `HistoryPanel` bekommt „Version wiederherstellen“ (neue Version aus alter, Hash-Kette bleibt append-only).
3. **Provider-Registry-Vertrag** (ADR 0013 e): Typen für Kategorie, Region, Datenklasse, Preis und Lizenz, nur Vertrag und Tests, ohne neuen Anbieter.
4. **Agentenregister konsolidieren:** ein Vertrag (Identität, Rechte, Werkzeuge, Budget, Kill-Switch, Audit) über die drei vorhandenen Register; Rollen erst danach.
5. **Einwilligungsmodell Stimme/Avatar** als ADR (Voraussetzung für AP-06/AP-08, B-01).
