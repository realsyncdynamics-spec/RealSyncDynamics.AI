# ADR 0012 — App Studio: jede Dashboard-App im selben Studio

> **Status:** Proposed · 2026-12-02 — wartet auf Eigentümer-Freigabe (Phase 1)
> **Entscheid:** Eigentümer · **Umsetzung:** Plattform (BAUMEISTER, NOVA, DATA, FLOW, VIO)
> **Ausgangsstand:** `origin/main@6fbe4d85`, nur lesend geprüft
> **Related:** `src/features/build-studio/contract.ts` (Builder-01),
> `src/unified-entry/pages/BuildStudioPage.tsx`, ADR 0011,
> `docs/architecture/target-architecture.md`, `src/product/implementation-status.ts`
> **Bindet:** Phase 2 (Studio-Hülle) und Phase 3 (App für App) des Auftrags
> „Sync.AI – App Studio“ vom 30.11.2026

Diese ADR ändert keinen Code. Sie hält fest, **was es schon gibt**, **was
wiederverwendet wird** und **welche Entscheidungen offen sind**. Alles unter
„Entscheidungen“ ist ein Vorschlag, bis der Eigentümer zustimmt.

---

## Review der begrenzten Phase 2a (02.12.2026)

Die Implementierung in #2492 ist eine **begrenzte Studio-Hülle**, kein Abschluss
des gesamten Zielbilds dieser ADR. Geprüfter Quellstand vor Sicherheitskorrektur:
`de69f8d9`; Nacharbeit: `9992804e`. Diese Prüfung ist keine Eigentümerfreigabe.

| Frage | Tatsächliche Umsetzung in Phase 2a | Entscheidung für spätere Erweiterung |
|---|---|---|
| F1 Route | Additiv `/app/studio/:appId`; bestehendes `/build` bleibt erhalten | Bestehende App-Routen erst in eigenem Auftrag ersetzen |
| F2 Shell-Chat | Bleibt unverändert; App-Assistent ist zusätzlich sichtbar | Einklappen des Shell-Chats bleibt offen |
| F3 Design/Layout | Eigene Hülle nutzt vorhandene Klassen; `BuildStudioPage` wird **nicht** umgebaut | Die im Zielbild beschriebene Layout-Extraktion ist nicht implementiert |
| F4 Grok/Personendaten | Nur regelbasierter Landingpage Builder registriert; kein neuer Modell- oder Voice-Aufruf | Provider-/Residency-/Telefonieentscheidung vor deren Implementierung |
| F5 Budgetanzeige | Gemessener Monatsverbrauch aus `token_usage_monthly`, ausdrücklich kein Restbudget und keine Credits | Budgetobergrenze und atomare Reservierung vor einem kostenpflichtigen Studio-Modellaufruf prüfen |
| F6 Externe Voice-App | Keine externe App registriert oder eingebettet | Option C/B weiterhin Vorschlag; kein SSO-/iframe-Vertrag beschlossen |

**Bestandskorrektur Voice:** Auf `main@3f0f50b8` existiert bereits `GrokProvider implements VoiceProvider` in `apps/agent-runtime/src/providers/grok-provider.ts`; README beschreibt dessen Session-Anbindung. Die frühere pauschale Aussage „Grok nur als Residency-Kategorie“ war falsch. Vorhandenen Adapter prüfen und wiederverwenden. Weder dessen Existenz noch diese Lesestichprobe belegen einen produktiven Telefonanruf oder eine abgeschlossene Datenschutz-/Security-Abnahme.

**Belegte Grenzen des Codes:**

- Manifest und Status verweisen auf vorhandene Quellen; derzeit ist nur
  `landing-builder` registriert. Die Obergrenze von drei Apps wird als Vertrag
  getestet; eine reale Mehr-App-Ansicht ist mit nur einer registrierten App
  noch nicht nachgewiesen.
- `useTenant().activeTenantId` bestimmt Workspace und Kostenabruf;
  `?tenant=` wird nicht gelesen. Das beweist allein weder serverseitige
  Autorisierung aller Builder-Endpunkte noch vollständige Datentrennung.
- Sicherheitsnacharbeit `9992804e`: keine Studio-App bei unbekannten
  Entitlements; Spalteninstanz mit Workspace-Schlüssel, damit ungesendete
  lokale Eingaben beim Wechsel verworfen werden. Negativfälle sind in
  `test/app-studio/app-studio.test.tsx` ergänzt; maßgeblich ist deren neue CI.
- Der Builder verwendet weiterhin `resumeBuild/startBuild/applyInstruction`
  der vorhandenen Build-Sitzung. Ein noch keinem Workspace zugeordneter
  Entwurf wird nicht durch diese Hülle zu einem mandantengebundenen Datensatz.
  Die Zuordnung/Persistenz ist vor weiteren Studio-Apps separat zu prüfen.
- Der Monatsverbrauch ist Messwert, **keine** Durchsetzung eines Kostenlimits.
  Eine KI-Chat-Implementierung, neue Provider, Skill-Migrationen und ein
  eigener Publish-Pfad sind in dieser Phase nicht enthalten.

**Technische Abnahmeempfehlung:** Nur die begrenzte Phase 2a beurteilen, nach
grüner CI auf dem Sicherheits-Head und Prüfung des bestehenden
Build-Sitzungsvertrags. Die Entscheidungen (a)–(g) bleiben das vorgeschlagene
Zielbild; weder Voice noch Modellrouting, Restbudget, Skills oder
Produktionsbereitschaft sind dadurch freigegeben. Gesamtkoordination: #2516.

---

## Kontext

Ziel: Nach dem Login öffnet jede App in der Mitte des Workspace im selben
Aufbau — Chat mit dem App-Assistenten links, das Gebaute als Live-Vorschau
rechts, Kopfzeile mit Status, Budget und Freigaben. Alle Apps teilen Konto,
Mandant, AI Gateway, Skill-/Prompt-Registry, Budget und Governance.

### Was der Code heute tatsächlich hat

| Baustein | Ist-Zustand | Fundstelle |
|---|---|---|
| Studio mit zwei Bereichen | Nur der Builder. `/build`: Raster `lg:grid-cols-[minmax(280px,360px)_minmax(0,1fr)]`, links `AppBuilderPane` (Eingabe + Seitenliste, kein Chat-Verlauf), rechts `SandboxedPreviewFrame` | `BuildStudioPage.tsx:682-735`, `:838` |
| Code-Builder | Drei Spalten Dateien · Auftrag · Vorschau (iframe `srcDoc`), eigenes Layout, laut README eingefroren | `features/app-builder/BoltWorkbench.tsx` |
| Produktidentität | `BuildProject` mit `surfaces` (`site`/`code`); `BUILD_STUDIO_LIMITS = { persistence: 'none', tenantSource: 'session', deploy: 'not_authorised' }` | `features/build-studio/contract.ts:46`, `:135` |
| App-Shell `/app/*` | `AppGate` → `GovernanceBrowserShell`: TopBar · Seitenleiste · Inhalt · **globaler Chat rechts** (`GovernanceChatSidebar`, 380 px) · eingebetteter Browser · Ctrl+K | `components/governance-os/GovernanceBrowserShell.tsx:141`, `:203-221` |
| Navigation | konfigurationsgetrieben: `SHELL_NAV`, `SHELL_NAV_GROUPS`, `GOVERNANCE_MODULES` (mit `status` und `gate`) | `shellNav.ts:28`, `shellNavGroups.ts:31`, `governanceModules.ts:32` |
| Zugriffsprüfung | `AppGate` = nur Anmeldung; `RouteEntitlementGate` mit Regeln je Pfad (längster Treffer) | `features/auth/AppGate.tsx:43`, `core/access/featureAccess.ts:62-115` |
| Split-Ansicht | existiert nicht | — |
| KI-Pfad A | `ai-gateway` (Router LM Studio → Anthropic → OpenAI; `ProviderId = lm_studio \| ollama \| openai \| anthropic \| mock`); PDP fail-closed; Evidence zweistufig (`ai:call_started` → `ai:call`); bucht nur Zähler `limit.ai_calls_monthly` / `limit.ai_tokens_monthly`, **keine Budget-Reservierung** | `_shared/aiGateway/types.ts:22`, `router.ts`, `pdpGuard.ts`, `callEvidence.ts`, `ai-gateway/index.ts:202` |
| KI-Pfad B | `_shared/ai.ts` → `runAiTool` mit eigenem `providers.ts` (`anthropic \| google \| openai \| ollama`), Budget über `cost-cap.ts` bzw. `bot-budget.ts`; genutzt von `ai-invoke` und den Bot-Kanälen inkl. Telefon | `_shared/ai.ts:202`, `_shared/providers.ts:76` |
| KI-Pfad C | globaler Shell-Chat → Edge Function `governance-agent` | `features/governance/AgentWidget/agentApi.ts:50` |
| Prompt-Registry | 5 Governance-Prompts, Version = Datum, als Code-Konstante doppelt (Browser + Deno) | `_shared/aiGateway/promptRegistry.ts`, `src/core/ai-gateway/promptRegistry.ts` |
| Skills | `automation_skills`: 6 Einträge, n8n-gebunden, alle mit `n8n_workflow_id = NULL`; Status `automation-n8n` = preview, „keine produktive Ausführung“ | Migration `20260614100000_automation_skills.sql`, `implementation-status.ts:352` |
| Budget | drei Mechanismen: (1) `tenant_cost_ledger` + `cost_check_and_reserve`/`cost_writer_settle` (`cost-cap.ts`), (2) `bot_usage_limits`/`_reservations`/`_ledger` (`bot-budget.ts`, nur öffentliche Bot-Kanäle), (3) Monatszähler `limit.ai_*` (`usage.ts`) | Migrationen `20260604000000`, `20261027120000` |
| „Credits“ | `Runtime Credits` stehen in der SSoT ausdrücklich als **nicht verkäuflich** (Shadow-Rating) | `shared/pricing.ts:1136-1190` |
| Voice | `voice-telephony` = **coming-soon**; `/app/voice` = read-only Sitzungsliste; Twilio-Webhook im Repo, nicht produktiv; `provision-voice-agent` legt ElevenLabs-Agenten an; separater Grok-Voice-Adapter und Session-Runtime sind bereits in `apps/agent-runtime` vorhanden; kein produktiver Telefon-E2E hiermit nachgewiesen | `implementation-status.ts:294`, `provision-voice-agent/elevenlabs.ts`, `apps/agent-runtime/src/providers/grok-provider.ts`, `apps/agent-runtime/README.md` |
| Edge-Function-Kontingent | Status-Register nennt ein Limit von 200; jede neue Function kostet einen Platz | `implementation-status.ts:344` |

### Nicht im Repo auffindbar

- **Produktstrategie K6** und **Definition of Done V4.1**: nicht vorhanden.
  „K6“ bezeichnet im Repo anderes (offenes Sicherheitskriterium in
  `docs/command-center/M9-abnahme-und-rollout.md:16`; Prompt-Injection-Befund
  in `docs/architecture/governance-os-enforcement-plan.md:419`).
- **Budget-ADR `acp-budget-adr-v1`**: nicht im Repo.

Die App-Reihenfolge unter (g) folgt deshalb dem Auftragstext, nicht einem
geprüften Dokument.

---

## Entscheidungen (Vorschlag)

### (a) App-Vertrag

Ein Manifest je App, abgelegt neben dem Builder-Vertrag als
`src/features/app-studio/contract.ts`. Es **verweist** auf bestehende Quellen,
statt Status, Rechte oder Preise zu duplizieren.

```ts
import type { ImplementationItem } from '../../product/implementation-status';
import type { BuildProjectKind } from '../build-studio/contract';

export type StudioMode = 'chat' | 'research' | 'agent' | 'build';
export type ModelChoice = 'auto' | { profile: string }; // Profil, nie Anbieter-Key im Browser
export type DataClass = 'public' | 'internal' | 'personal';

export interface StudioAppManifest {
  id: string;                                  // 'landing-builder', 'voice', …
  name: string;
  route: `/app/studio/${string}`;              // siehe Frage F1
  /** Status kommt aus der Status-SSoT, nicht aus dem Manifest. */
  statusRef: ImplementationItem['id'];
  /** Navigation: Verweis auf GOVERNANCE_MODULES, kein zweiter Nav-Eintrag. */
  navModuleId: string;
  assistant: {
    promptKey: string;                         // Eintrag der Prompt-Registry (d)
    allowedSkills: readonly string[];          // ids aus der Skill-Registry (d)
    modes: readonly StudioMode[];
    defaultModel: ModelChoice;
    /** Serverseitig verbindlich; der Browser zeigt sie nur an. */
    dataClass: DataClass;
  };
  preview:
    | { kind: 'site'; buildKind: BuildProjectKind }       // SiteOS-Engine
    | { kind: 'code'; buildKind: BuildProjectKind }       // App-Builder-Engine
    | { kind: 'component'; load: () => Promise<unknown> } // lazy, eigene Vorschau
    | { kind: 'external'; origin: string; mode: 'link' | 'api' } // siehe (c)
    | { kind: 'planned' };                                 // nichts vortäuschen
  actions: readonly {
    id: string;                                // 'edit', 'version', 'share', 'publish'
    label: string;
    /** Kostenart für Reservierung (f); kein Betrag im Code. */
    costKind: 'llm' | 'voice' | 'none';
    approval: 'none' | 'owner_admin' | 'policy';
  }[];
  access: {
    entitlements: readonly string[];           // ENTITLEMENT_KEYS aus shared/pricing.ts
    modules?: readonly string[];               // hasModule-Schlüssel
  };
  publish: 'siteos-publish-gate' | 'external' | 'none';
}
```

Regeln: Mandant immer aus der Sitzung (`useTenant`), nie aus der URL — wie
`createBuildProject` es schon erzwingt. Rechte über `hasPermission` /
`hasModule` / `limitOf` und `RouteEntitlementGate`, nie über Plan-Namen.

### (b) Studio-Hülle

1. Aus `BuildStudioPage` wird **nur das Layout** herausgelöst:
   `AppStudioLayout` mit den Slots `header`, `assistant` (links), `preview`
   (rechts) und unter `lg` Tabs „Chat / Vorschau“. Klassen, Tokens und
   Komponenten bleiben exakt die heutigen (Design-Freeze §10).
2. `BuildStudioPage` rendert sich danach über `AppStudioLayout`. `/build`
   bleibt als Route, Verhalten und Darstellung unverändert; Absicherung per
   Snapshot- und E2E-Test vor und nach dem Umbau.
3. Neu: `AppStudioPage` unter `/app/studio/:appId`, eingebettet in die
   bestehende `GovernanceBrowserShell`. Sie liest das Manifest, prüft Zugriff
   über `RouteEntitlementGate` und zeigt bei fehlendem Recht einen sichtbar
   gesperrten Zustand mit Upgrade-Link (Muster `BuilderUpgradePanel`).
4. Linker Chat: neue Komponente auf Basis des Gateway-Clients
   (`src/core/ai-gateway/edgeClient.ts`, `op: 'stream'`), **nicht** über
   `governance-agent`. `feature = 'app_studio.<appId>'`.
5. Split: bis zu drei Apps nebeneinander über Query
   `/app/studio/:appId?with=voice,workflows`; ab der vierten wird abgelehnt.
   Jede Spalte ist eine eigene `AppStudioPage`-Instanz mit eigenem
   Gateway-Trace. Unter `xl` wird Split zu Tabs.
6. Doppelter Chat: Auf Studio-Routen wäre der globale Shell-Chat rechts ein
   zweiter Assistent. Vorschlag: dort eingeklappt. Das ist eine
   **Funktionsänderung** an Bestehendem → Frage F2.

### (c) Externe Apps (Telefonassistent `voice.realsyncdynamicsai.de`)

Das separate Repo `vertical-voice-agent` wurde **nicht** geprüft; sein
Mandanten- und Auth-Modell ist hier unbekannt.

| Option | Sicherheit | Aufwand | Mandantentrennung |
|---|---|---|---|
| **A** Einbetten (iframe) mit kurzlebigem signiertem Token | mittel: Token-Übergabe über URL/`postMessage`, CSP `frame-ancestors`, Clickjacking, Third-Party-Cookies; Token-Ausgabe braucht eine Function (Kontingent) | hoch, beide Repos | nur so gut wie die Token-Prüfung in der Fremd-App; heute nicht belegbar |
| **B** API-Anbindung: Studio-Vorschau ist eigene UI, Daten über eine dokumentierte API der Voice-App bzw. die vorhandenen Tabellen `voice_sessions` & Co. | hoch: Server-zu-Server, Mandant serverseitig, Evidence im eigenen Prüfpfad | mittel–hoch | sauber, wenn die API mandantenfähig ist |
| **C** Absprung mit Kennzeichnung „extern“ | hoch: keine Datenübergabe | gering | trivial getrennt (zwei Konten möglich) |

**Empfehlung:** jetzt **C** (ehrlicher Absprung, read-only Sitzungsliste aus
`voice_sessions` in der Vorschau), Zielbild **B**. **A** nicht, solange das
Auth-Modell der Voice-App nicht geprüft ist.

### (d) Skill- und Prompt-Registry — keine zweite Struktur

- **Prompts** bleiben versionierter Code (`promptRegistry`, beide Spiegel).
  Erweiterung von `PromptEntry` um `app`, `inputs`, `outputSchema`,
  `approvalLevel`. Freigabe = PR-Review. Paritätstest Browser ↔ Deno nach dem
  Muster `test/governance/rfc003-sql-parity.test.ts`.
- **Skills** bleiben in `automation_skills`. Additive Spalten: `app_id`,
  `executor` (`'n8n' | 'gateway_prompt'`), `prompt_key`, `prompt_version`,
  `approval_level`. Ein Skill mit `executor = 'gateway_prompt'` läuft über das
  `ai-gateway` statt über n8n. Migration → eigene Freigabe (Phase 3).
- Versionen: Prompt-Text versioniert im Code; die Skill-Zeile pinnt
  `prompt_key@prompt_version`. Keine eigene Versionstabelle.

### (e) Multi-Modell

- **Ein Eintrittspunkt:** Das App Studio spricht ausschließlich
  `ai-gateway`. `providers.ts` (Pfad B) wird **nicht** parallel erweitert;
  die Konsolidierung von Pfad B ist eigene Folgearbeit.
- Neue `ProviderId`: `xai`, `mistral`, `google`. Wo der Anbieter eine
  OpenAI-kompatible Schnittstelle bietet, über einen generischen Adapter auf
  Basis von `openaiAdapter.ts` mit konfigurierbarer `baseUrl` — vor Umsetzung
  je Anbieter zu prüfen. Typ-Spiegel `src/core/ai-gateway/types.ts` mitziehen.
- **Routing nach Datenklasse:** `dataClass` setzt der Server aus Manifest und
  Skill, nie der Browser. `personal` → nur Anbieter, deren Region in der
  Provider-Registry als `eu` belegt ist (Nachweis je Anbieter durch den
  Eigentümer, nicht durch Code) oder lokal (`lm_studio`, `ollama` mit
  `AI_GATEWAY_LOCAL_REGION=eu`). Danach Fähigkeit, dann Kosten.
- **Fallback** unverändert nach MP-0: aus, außer eine mandantenspezifische,
  verbgebundene `provider_fallback`-Policy erlaubt ihn
  (`fallbackExplicitlyAllowed`). Kein Wechsel von lokal in die Cloud bei
  `personal` — auch nicht mit Policy.
- „Auto“ in der UI = Profilwahl durch den Server, angezeigt wird der
  tatsächlich genutzte Anbieter aus der Antwort.

### (f) Budget

- Das `ai-gateway` reserviert künftig **vor** dem Anbieteraufruf über
  `cost-cap.ts` (`cost_check_and_reserve`, `tenant_cost_ledger`) und rechnet
  **danach** gemessen ab (`cost_writer_settle`) — dieselben RPCs, die
  `runAiTool` schon nutzt. Kein neues System, keine Tabelle.
- `bot_usage_*` bleibt den öffentlichen Bot-Kanälen vorbehalten.
- Die Kopfzeile zeigt **„KI-Budget diesen Monat“** (Deckel
  `limit.ai_cost_monthly_cents` aus der SSoT, Verbrauch aus
  `tenant_cost_ledger`), **nicht „Guthaben“ oder „Credits“** — Runtime Credits
  sind laut SSoT nicht verkäuflich. Frage F5.
- Kosten je Aktion = Schätzung vor Ausführung (Token-Obergrenze ×
  Anbieterkosten aus `providerCost.ts`). Das sind Einkaufskosten, keine
  Kundenpreise; Kundenpreise nur aus `shared/pricing.ts`.
- Offen: Verhältnis `tenant_cost_caps` ↔ `limit.ai_cost_monthly_cents` ist
  nicht geprüft (siehe offene Punkte).

### (g) Reihenfolge der Apps (laut Auftrag, K6 nicht verifiziert)

1. Landingpage Builder · 2. Telefonassistent · 3. App Builder ·
4. WhatsApp Bot · 5. Workflows · 6. Agenten · 7. Compliance ·
8. Evidence Vault · 9. Abrechnung · 10. Einstellungen ·
11. Bild & Video Studio · 12. Software Factory (nur interne Rolle)

**Anmerkung:** Platz 2 ist blockiert (Grok-Datenschutzregel, Telefonie nicht
produktiv). Vorschlag: App Builder vorziehen, Telefonassistent zunächst als
Option C aus (c). Abrechnung und Einstellungen sind Verwaltungsflächen ohne
Assistent und Vorschau — sie gehören in die Navigation, nicht ins Studio.

---

## Bestandsaufnahme je App

| App | Route heute | Stand | Was für das Studio fehlt | Aufwand |
|---|---|---|---|---|
| Landingpage Builder | `/build?kind=website`, `/builder/:slug` | **vorhanden** (preview, `web-builder`) | Layout als `AppStudioLayout` herauslösen; Chat-Verlauf statt Einzeleingabe; Einbettung in Shell | S–M |
| Telefonassistent | `/app/voice` | **teilweise / fehlt** (coming-soon, `voice-telephony`) | Produktiven Telefon-E2E belegen, vorhandenen Grok-Adapter/Session-Runtime prüfen und wiederverwenden, Studio-Anbindung und Testanruf; externe App (c) separat | L |
| App Builder | `/builder/:slug/code` | **teilweise** (preview, eingefroren) | Persistenz/Freigabe, kein Deploy, eigenes Drei-Spalten-Layout angleichen | M |
| WhatsApp Bot | `/app/bots/whatsapp` | **teilweise** (preview, `channel-bots`) | Assistent zur Bot-Konfiguration, Testchat als Vorschau | M |
| Bot-Inbox | `/app/bots/inbox` | **vorhanden** (nur lesend) | Antworten / Übergabe an Menschen; Ziel aller Bot-Ergebnisse | S–M |
| Workflows | `/app/workflows` | **teilweise** (kein Status-Eintrag) | Chat-Editor, Ablaufdiagramm als Vorschau, n8n-Bindung der Skills | M |
| Agenten | `/app/agents` | **teilweise** (preview) | Chat-Verlauf je Lauf, Laufvorschau | M |
| Compliance | `/app/compliance` | **vorhanden** (kein Status-Eintrag) | Berichtsvorschau, Assistent | S–M |
| Evidence Vault | `/app/evidence-vault` | **vorhanden** (kein eigener Status-Eintrag) | Exportvorschau | S |
| Abrechnung | `/app/billing` | **vorhanden** (AAL2) | bleibt Verwaltungsfläche; nur Budgetanzeige im Studio-Kopf | S |
| Einstellungen | `/app/settings` | **vorhanden** | bleibt Verwaltungsfläche | S |
| Bild & Video Studio | — | **fehlt** (coming-soon, Pilot nur in Draft-PR #2271) | alles; Function-Kontingent beachten | L |
| Software Factory | — (nur Claude-Agent „REA“ in `.claude/`) | **fehlt** | interne Route hinter `SuperAdminRoute` | L |
| Skills & Modelle (Querschnitt) | — | **teilweise** (Registry 5 Prompts, Skills ohne Bindung) | Registry-Erweiterung (d), Provider (e) | M |

Fundstellen der Routen: `src/App.tsx` Zeilen 860 (Dashboard), 863 (Voice),
942 (Evidence Vault), 953–955 (Bots), 959 (Workflows), 961 (Compliance),
1003 (Billing), 1018 (Agents), 1021 (Settings), 1242 (`/build`),
1252–1253 (Builder).

---

## Befunde (außerhalb des Auftrags, gemeldet statt behoben)

1. **Status-Widerspruch Voice/Bots.** `GOVERNANCE_MODULES` führt Voice als
   `live` (`governanceModules.ts:92-96`) und Bots als `live` (`:279-285`); die
   Status-SSoT sagt `coming-soon` bzw. `preview`. Verstößt gegen AGENTS.md
   „Status aus `implementation-status.ts`“. Korrektur ist eine Änderung an
   Bestehendem → Fragepflicht.
2. **Drei KI-Pfade** (A `ai-gateway`, B `runAiTool`, C `governance-agent`) mit
   unterschiedlicher Budget- und Evidence-Behandlung. Das Studio nutzt nur A;
   B und C bleiben Schulden.
3. **`ai-gateway` ohne Vorab-Reservierung** — Kostendeckel greifen dort nur
   über nachträgliche Zähler.
4. **`tenant_id` im Gateway-Body.** Der Wert wird serverseitig gegen die
   Mitgliedschaft geprüft (`resolvePrincipal`), ist also ein Anspruch, kein
   Vertrauen. Das Studio sendet ausschließlich den Sitzungs-Mandanten.
5. **Doku/Code:** `featureAccess.ts:93` nennt `/build` „bewusst anonym“, die
   Seite leitet ohne Anmeldung um (`BuildStudioPage.tsx:318-320`).
6. **Status-Register ohne Eintrag** für Workflows, Compliance-Bericht,
   Evidence Vault (erweitert), Einstellungen, Bot-Inbox.

Offene P0-Befunde: In `M9-abnahme-und-rollout.md` ist K6 „Keine bekannten
kritischen Sicherheitslücken“ **offen** (Cron-Secrets, 401 bei zwei
Cron-Zielen). Die Studio-Hülle (Phase 2) hängt davon nicht ab; jede App, die
Cron nutzt, schon.

---

## Ergänzung 06.12.2026 — Voice-Laufzeit, Mandantenquelle, Design

Herkunft: paralleler ADR-Entwurf vom 02.12.2026 (Grundlage laut Entwurf
`realsyncdynamics.ai@6fbe4d8`, `vertical-voice-agent@cb16f29`). Hier wird
nur übernommen, was diese ADR noch nicht enthält. Ein zweites ADR zum selben
Thema wird nicht angelegt.

**Kennzeichen:** [B] im Hauptrepo nachgeprüft · [E] laut Entwurf, Fremdrepo,
hier **nicht** nachgeprüft · [V] Vorschlag.

### Bestand, der in (c) fehlt

- [E] `vertical-voice-agent` ist ein Cloudflare Worker (`vva-sip-webhook`)
  mit Durable Object, Sprach-Kern xAI Realtime (Grok) und **eigener
  D1-Datenbank** mit den Tabellen `tenants`, `calls`, `tasks`, `templates`,
  `transcripts` (`workers/vva-sip-webhook/migrations/0001_init.sql`). Drei
  Werkzeuge: `lead_erfassen`, `terminwunsch_aufnehmen`,
  `an_mensch_uebergeben`. Stand laut dessen `ARCHITECTURE.md`: „implementiert,
  getestet, deployt (Test), nicht produktiv“, `TELEPHONY_ENABLED=false`,
  Telnyx-Nummer nicht bestellt, xAI-ZDR vor Livegang Pflicht.
- [E] `vva-onboarding-import`: Entwurf, nicht bereitgestellt (Domain →
  Entwurf von Betriebsdaten).
- Damit gibt es **drei** Voice-Wege: `provision-voice-agent` (ElevenLabs,
  [B] `supabase/functions/provision-voice-agent/elevenlabs.ts`),
  `GrokProvider` in `apps/agent-runtime` ([B], siehe Bestandskorrektur oben)
  und die VVA-Runtime ([E]).

### Widersprüche

- **W1 Zwei Mandantenquellen:** Supabase `tenants` und VVA-D1 `tenants` [E].
  Widerspricht dem Grundsatz „Tenant-Isolation bei jedem Zugriff“ mit einer
  führenden Quelle.
- **W2 Design:** `BuildStudioPage.tsx:11` und `:104` legen „Dark / Gold /
  Cream“ fest [B]; AGENTS.md verlangt „Obsidian/Titanium/Security-Blue,
  90°-Kanten“ [B]; der Entwurf nennt zusätzlich „weiß“ aus V3.1 §2 (im Repo
  nicht gefunden). F3 fragt nur nach dem Seitentyp, nicht nach dieser
  Farbvorgabe.

### Konkretisierung von Option B aus (c) [V]

1. Supabase `tenants` ist die einzige führende Mandantenquelle. Die D1-Tabelle
   `tenants` bekommt `platform_tenant_id` und ist nur noch Laufzeitkopie für
   die Rufnummern-Zuordnung am Rand (kein Supabase-Roundtrip im Anruf).
2. Konfiguration (Begrüßung, Wissen, Skills, Übergabenummer) wird im Studio
   gepflegt und in Supabase gespeichert; eine Edge Function schreibt sie
   HMAC-signiert und kurzlebig über einen neuen Admin-Endpunkt in den Worker.
   Function-Kontingent beachten (`implementation-status.ts:344`).
3. Ergebnisse der drei Werkzeuge schickt der Worker signiert in die
   vorhandene Bot-Inbox (`/app/bots/inbox`). Minuten laufen über die
   vorhandenen Voice-Kontingente (`bot_voice_call_reserve`,
   `limit.bot_voice_minutes_monthly`; [B] Migrationen `20261027120000`,
   `20261027140000`), passend zu (f): `bot_usage_*` für Bot-Kanäle.
4. Der Audiopfad bleibt Telnyx ↔ xAI; das `ai-gateway` liegt wegen Latenz
   nicht im Audiopfad. xAI wird trotzdem in der Provider-Registry geführt,
   damit Regionsregel aus (e) und Kostenzuordnung greifen.
5. `provision-voice-agent` (ElevenLabs) wird nicht weiter ausgebaut, bis F8
   entschieden ist.

### Weitere Punkte

- **Bot-Inbox** fehlt in der Reihenfolge (g), obwohl sie Ziel aller
  Bot-Ergebnisse ist. Vorschlag: direkt nach WhatsApp Bot.
- **Budget/Preis:** Eigentümer-Vorschlag „49 €/Monat mit Guthaben“ ist ein
  Planungskandidat zu F5. Ein Preis kommt nur über `shared/pricing.ts` als
  Endpreis; diese ADR legt keinen fest.
- **Bestand Gateway:** Auf `main@ee4233f9` enthält `ProviderId` zusätzlich
  `nebius` [B]. Die Zeile „KI-Pfad A“ oben spiegelt den älteren Stand dieses
  Branches.
- **Nummer:** Der Entwurf nahm an, 0012 sei für eine Budget-ADR reserviert.
  Das ist falsch; `acp-budget-adr-v1` liegt weiter nicht im Repo.

---

## Fragen an den Eigentümer (Zielbild und Erweiterungen nach Phase 2a)

- **F1 Route:** neue Route `/app/studio/:appId` (additiv, bestehende
  `/app/<app>`-Seiten bleiben) — oder bestehende `/app/<app>` auf das Studio
  umstellen (Änderung an Bestehendem)? Empfehlung: additiv.
- **F2 Funktionsänderung:** Auf Studio-Routen den globalen Shell-Chat rechts
  einklappen, damit es nur einen Assistenten gibt? Ja oder nein?
- **F3 Design:** Das Studio übernimmt Layout und Tokens von `/build`
  unverändert. Ist der neue Seitentyp „Studio in der Shell“ als Ergänzung (§10
  Regel 2) freigegeben, oder soll die Drei-Fragen-Regel angewendet werden?
- **F4 Grok:** Datenschutzregel für xAI/Grok als Sprach-Kern. Telefonate
  enthalten Personendaten; nach (e) wären sie dann nur EU/lokal zulässig.
- **F5 Anzeige:** „KI-Budget diesen Monat“ statt „Guthaben/Credits“, bis die
  SSoT Credits verkäuflich macht?
- **F6 Voice:** Option C jetzt, B als Ziel?
- **F7 Mandantenquelle Voice:** Supabase `tenants` führend, VVA-D1 nur
  Laufzeitkopie mit `platform_tenant_id` (siehe Ergänzung)?
- **F8 ElevenLabs:** `provision-voice-agent` stilllegen oder nur für
  bestimmte Branchenvorlagen behalten?
- **F9 Farbvorgabe:** Dark/Gold/Cream (`BuildStudioPage`),
  Obsidian/Titanium/Security-Blue (AGENTS.md) oder Weiß (V3.1)?

## Folgen

- Phase 2 braucht **keine** Migration, **keine** neue Edge Function und keine
  Preisänderung: Layout-Extraktion, `AppStudioPage`, Chat über `ai-gateway`,
  Manifest für den Landingpage Builder, Tests (Rendering, Routing, Mandant aus
  Sitzung, gesperrter Zustand ohne Entitlement).
- Phase 3 braucht je nach App Migrationen (Skills), Gateway-Änderungen
  (Provider, Reservierung) und eigene Freigaben je PR.
- Risiko: Regression an `/build` durch die Layout-Extraktion — abgefangen durch
  Tests vor dem Umbau.
