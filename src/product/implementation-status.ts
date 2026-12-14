/**
 * Public product implementation status — single source of truth.
 *
 * Landing copy, roadmap section, nav badges, and CI claim hygiene read from
 * this registry. Flip `status` here → UI updates. Do not hardcode “live”
 * claims for preview / coming-soon items on the public landing.
 *
 * Measured against reachable routes + repo evidence (not marketing wish-lists).
 * See docs/product/implementation-status.md.
 */

export type ImplementationStatus = 'live' | 'preview' | 'coming-soon';

export type ImplementationGroup =
  | 'surface'
  | 'compliance'
  | 'runtime'
  | 'channels'
  | 'billing'
  | 'activation'
  | 'visual';

export interface ImplementationItem {
  id: string;
  name: string;
  status: ImplementationStatus;
  group: ImplementationGroup;
  /** Honest one-liner for landing / roadmap. */
  description: string;
  /** Public or app route if reachable today. */
  route?: string;
  /** Evidence: file, test, or PR reference. */
  evidence: readonly string[];
  /** Show on public #platform grid when live. */
  showOnPlatform?: boolean;
  /** Show on public #roadmap (defaults true for non-live). */
  showOnRoadmap?: boolean;
  /** Optional landing CTA label when live. */
  ctaLabel?: string;
}

/** Bump when statuses are re-measured. */
export const IMPLEMENTATION_MEASURED_AT = '2026-11-17';

export const IMPLEMENTATION_ITEMS: readonly ImplementationItem[] = [
  {
    id: 'public-landing',
    name: 'Public Landing',
    status: 'live',
    group: 'surface',
    description:
      'Startseite v3 auf `/` (seit 17.11.2026, Claude Design): H1 „Ihre Ideen. In Bewegung.“, Lead „Websites, KI-Agenten und Automatisierungen, die Ihrem Betrieb Arbeit abnehmen und Kunden schneller zum Ziel bringen.“, Primär-CTA „Kostenlosen Check starten“ (#start → /audit?domain=…&source=landing-v3), Sekundär-CTA „AI Receptionist ansehen“ (#receptionist); erster Abschnitt nach dem Hero ist der AI Receptionist (K4, Owner-Entscheidung 18.11.2026): „Ihr KI-Mitarbeiter am Empfang.“, Status „In Vorbereitung“ (Telefonie siehe voice-telephony), nur geplanter Ablauf (Anfrage annehmen → Kontakt erfassen → Terminwunsch aufnehmen → an einen Menschen übergeben), CTAs „Auf die Warteliste“ (/warteliste?interest=bots&source=landing-v3-receptionist) und „Chat-Assistent ausprobieren“ (/chatbot/start, Status aus channel-bots); Produktkatalog nach Owner-Entscheidung 21.11.2026: KI-Bots & Voice-Agenten (/ki-bots), App Builder (/app-builder; Landingpage-Builder als Website-Modus unter /landingpage-builder), Governance OS (/governance-os), Claude Code Optimizer (/claude-code-optimizer), Status nur aus dieser Registry (ohne Eintrag kein Badge); Abschnitt Kontrollschicht (Scan → Report → Build → Automate → Govern), Preise aus der SSoT (Beta-Angebot über `config/beta.ts`), Website-Check, FAQ. 3D-Bühne (three.js) nur lazy auf geeigneten Geräten, sonst Standbild. Landing v6 („Das Governance OS für DSGVO & EU AI Act.“) bleibt als Rückfall unter /design/landing-v6; /design/startseite-v3 leitet auf `/`; v7/v5/v4/v2 unter /design/landing-v7, /design/landing-v5, /design/landing-v4, /design/landing-v2.',
    route: '/',
    evidence: [
      'src/pages/LandingV3.tsx',
      'src/components/landing/v3/landingV3Data.ts',
      'src/components/landing/v3/HeroStage.tsx',
      'src/components/landing/v3/heroScene3D.ts',
      'src/styles/landing-v3.css',
      'public/landing-v3/hero-still.jpg',
      'src/App.tsx#/',
      'test/landing/landing-v3.test.tsx',
    ],
    showOnRoadmap: false,
  },
  {
    id: 'design-landing-ledger',
    name: 'Evidence Ledger Landing (Design)',
    status: 'preview',
    group: 'visual',
    description:
      'DesignLedgerLanding.tsx existiert noch im Tree, aber /design/ledger leitet per Navigate auf `/` um — keine erreichbare Preview-Route, daher nicht auf dem öffentlichen Roadmap.',
    evidence: [
      'src/pages/design/DesignLedgerLanding.tsx',
      'src/App.tsx#/design/ledger→/',
    ],
    showOnRoadmap: false,
  },
  {
    id: 'design-landing-tribunal',
    name: 'Tribunal Landing (Design)',
    status: 'preview',
    group: 'visual',
    description:
      'DesignTribunalLanding.tsx existiert noch im Tree, aber /design/tribunal leitet per Navigate auf `/` um — keine erreichbare Preview-Route, daher nicht auf dem öffentlichen Roadmap.',
    evidence: [
      'src/pages/design/DesignTribunalLanding.tsx',
      'src/App.tsx#/design/tribunal→/',
    ],
    showOnRoadmap: false,
  },
  {
    id: 'welcome',
    name: 'Welcome / Login',
    status: 'live',
    group: 'surface',
    description:
      'OTP/OAuth unter /welcome — ?next= Resume nach Login (auch getSession); öffentliches /login (Magic-Link, Handoff v2) leitet Callbacks wieder nach /welcome; Post-Checkout-Wizard nur mit session=.',
    route: '/welcome',
    evidence: [
      'src/pages/Welcome.tsx',
      'src/pages/LoginPage.tsx',
      'src/App.tsx#/login',
      'src/lib/safeInternalPath.ts',
      'test/welcome/auth-resume-next.test.ts',
    ],
    showOnRoadmap: false,
  },
  {
    id: 'free-audit',
    name: 'Governance Scan',
    status: 'live',
    group: 'compliance',
    description: 'Kostenloser Governance Scan (öffentlicher Website-Scan auf DSGVO-/Governance-Aspekte) als Einstieg ins Governance OS.',
    route: '/audit',
    evidence: ['src/pages/AuditLanding.tsx', 'test/landing/canonical-scan-entry.test.tsx'],
    showOnPlatform: true,
    ctaLabel: 'Kostenlosen Governance Scan starten',
  },
  {
    id: 'app-shell',
    name: 'Governance OS /app',
    status: 'live',
    group: 'runtime',
    description:
      'Authentifiziertes App-Shell: GovernanceBrowserShell gategt alle Shell-Routen via AppGate; Command Center unter /app/dashboard.',
    route: '/app',
    evidence: [
      'src/App.tsx',
      'src/components/governance-os/GovernanceBrowserShell.tsx',
      'src/features/auth/AppGate.tsx',
      'test/routing/app-shell-auth-gate.test.ts',
    ],
    showOnPlatform: true,
  },
  {
    id: 'command-center',
    name: 'Compliance Command Center',
    status: 'live',
    group: 'runtime',
    description:
      'CommandCenterDashboard unter /app/dashboard — oben die Kunden-Startansicht (CustomerStartPanel: nächster Schritt, Einrichtungsfortschritt, Testphase), darunter die Detailansicht mit HandoffOverview, OS-Kachelreihe (KI-Inventar, Bots/Agenten, Residualrisiko-Index, wartende Freigaben, Evidence — echte Mandantenquellen oder ehrlicher Leerzustand), BrowserRuntimePanel, ComplianceStatusView (Mandant/Lage/Jetzt) und Execute-Strip → /app/agents. Während der Einrichtung verlinkt sie die Beispielansicht /app/beispiel (fiktiver Mandant, feste Daten, kein Datenbankzugriff). Kein AgentOsPanel auf dieser Route.',
    route: '/app/dashboard',
    evidence: [
      'src/features/governance/dashboard/DashboardRouter.tsx',
      'src/features/governance/dashboard/CommandCenterDashboard.tsx',
      'src/features/governance/dashboard/CustomerStartPanel.tsx',
      'src/features/governance/dashboard/OsControlStrip.tsx',
      'src/features/governance/dashboard/osControlStripData.ts',
      'src/features/governance/dashboard/SampleWorkspacePage.tsx',
      'src/features/governance/dashboard/ComplianceStatusDashboard.tsx#ComplianceStatusView',
      'src/features/governance/dashboard/workspaceBootstrapSteps.ts',
      'test/features/governance/dashboard/dashboard-command-center-surface.test.ts',
      'test/features/governance/dashboard/dashboard-router-source.test.ts',
      'test/features/governance/dashboard/startPanelModel.test.ts',
      'test/features/governance/dashboard/sampleWorkspace.test.tsx',
      'test/governance/os-control-strip.test.ts',
      'PR #1990',
    ],
    showOnPlatform: true,
  },
  {
    id: 'evidence-surfaces',
    name: 'Evidence / Nachweis-Export',
    status: 'live',
    group: 'compliance',
    description: 'Nachweisflächen unter /app/evidence und öffentliche Evidence-Seiten.',
    route: '/app/evidence',
    evidence: ['src/config/platform-capabilities.ts#evidence-export', 'src/config/platform-capabilities.ts#evidence-vault'],
    showOnPlatform: true,
  },
  {
    id: 'ai-act-classify',
    name: 'EU-AI-Act-Klassifizierung',
    status: 'live',
    group: 'compliance',
    description:
      'Öffentlicher Annex-III-Klassifikator unter /ai-act-klassifikator (Q&A + optionale LLM-Signalextraktion via Edge Function ai-act-classify). Kein Speichern ins Tenant-Inventar — siehe Preview ai-act-inventory-persist.',
    route: '/ai-act-klassifikator',
    evidence: [
      'src/pages/AiActClassifier.tsx',
      'src/App.tsx#/ai-act-klassifikator',
      'supabase/functions/ai-act-classify/index.ts',
      'src/lib/ai-act/signal-extraction.ts',
    ],
    showOnPlatform: true,
  },
  {
    id: 'ai-act-inventory-persist',
    name: 'EU-AI-Act-Inventar (Persistenz)',
    status: 'preview',
    group: 'compliance',
    description:
      'Nur der Pfad Klassifikator → /app/risk-inventory: Ergebnis aus /ai-act-klassifikator ins Tenant-Inventar speichern ist nicht freigeschaltet (ai_classification.limited steht in keinem Plan, kein Upgrade entsperrt; Lock-Copy nach #1743). Button „In Tenant-Inventar speichern“ und ai-act-risk-inventory existieren, Persistenz fehlt noch. Klassifikation im KI-Register siehe ai-system-registry.',
    route: '/app/risk-inventory',
    evidence: [
      'src/pages/AiActClassifier.tsx#saveToInventory',
      'src/features/governance/aiActRiskInventoryApi.ts',
      'supabase/functions/ai-act-risk-inventory/index.ts',
      'src/core/billing/FeatureGate.tsx#ai_classification.limited',
      'src/components/governance-os/useNavLock.ts',
      'PR #1743',
    ],
    showOnRoadmap: true,
  },
  {
    id: 'ai-system-registry',
    name: 'KI-Register',
    status: 'live',
    group: 'compliance',
    description:
      'KI-Register unter /app/ai-systems: Systeme auflisten und anlegen, Registerdaten pflegen (governance-resources op update_asset) und Klassifikation (Risikostufe, Annex III, Art. 50) in /app/ai-systems/:id speichern (op classify_asset).',
    route: '/app/ai-systems',
    evidence: [
      'supabase/functions/governance-resources/index.ts#classify_asset',
      'supabase/functions/governance-resources/registryFields.ts',
      'src/features/governance/ai-registry/AiSystemDetailView.tsx',
      'test/edge/governance-resources-registry-fields.test.ts',
      'test/features/governance/handoff/ai-system-detail-route.test.tsx',
      'test/features/governance/handoff/classify-lock.test.tsx',
      'PR #1924',
    ],
  },
  {
    id: 'kodee',
    name: 'Kodee (VPS-Assistent)',
    status: 'preview',
    group: 'runtime',
    description:
      'Kodee-Chat unter /kodee in allen Plänen; SSH-Server-Aktionen erfordern ai.tool.vps_status (Agency, Enterprise, Partner) — clientseitig im ActionRunner und serverseitig in der Edge Function kodee (verbindungsbesitzender Tenant, sonst 403).',
    route: '/kodee',
    evidence: [
      'supabase/functions/kodee/index.ts',
      'src/components/governance-os/governanceModules.ts#kodee',
      'src/features/kodee/ActionRunner.tsx',
      'test/features/kodee/ActionRunner.entitlement.test.tsx',
      'PR #1917',
      'PR #1922',
    ],
    showOnRoadmap: true,
  },
  {
    id: 'gdpr-audit-module',
    name: 'DSGVO- & Tracking-Audit',
    status: 'live',
    group: 'compliance',
    description: 'Cookie-/Tracker-Scan mit Bericht.',
    route: '/audit',
    evidence: ['src/config/platform-capabilities.ts#gdpr-audit'],
    showOnPlatform: true,
  },
  {
    id: 'governance-runtime-core',
    name: 'Governance Runtime (Kernmodule)',
    status: 'live',
    group: 'runtime',
    description:
      'Risiko, Vorfälle, DSR, DSFA, Vendors und Freigaben — erreichbar im /app-Shell.',
    route: '/governance-runtime',
    evidence: ['src/config/platform-capabilities.ts#governance-runtime'],
    showOnPlatform: true,
  },
  {
    id: 'channel-bots',
    name: 'Bot-Laufzeit — Chat, WhatsApp, Telegram',
    status: 'preview',
    group: 'channels',
    description:
      'Start-Routen und Builder-UI für Chat-, WhatsApp- und Telegram-Bots erreichbar; volle Provider-Laufzeit noch Preview. Telefonie ist ein eigener Eintrag (voice-telephony, Coming Soon).',
    route: '/chatbot/start',
    evidence: [
      'src/pages/product-entry',
      'src/config/public-nav.ts',
      'src/features/governance bots views',
    ],
    showOnPlatform: false,
    showOnRoadmap: true,
  },
  {
    id: 'voice-agent-onboarding',
    name: 'Voice Agent Onboarding',
    status: 'preview',
    group: 'channels',
    description:
      'Branchen-Onboarding des Voice Agents unter voice.realsyncdynamicsai.de/onboarding.html erreichbar (am 03.11.2026 HTTP 200): Branche, Betrieb, Paket, Kanal, Stimme und Freigaben auswählen; die Seite erzeugt einen Konfigurationsdatensatz. Kein Checkout auf der Seite; die Telefonie selbst bleibt voice-telephony (Coming Soon). Verlinkt von /unternehmen (Owner-Freigabe 03.11.2026).',
    evidence: [
      'https://voice.realsyncdynamicsai.de/onboarding.html',
      'src/components/landing/company/companyProducts.ts',
    ],
    showOnPlatform: false,
    showOnRoadmap: false,
  },
  {
    id: 'voice-telephony',
    name: 'Voice / Telefonie',
    status: 'coming-soon',
    group: 'channels',
    description:
      'Telefonie-Kanal (Voice Agent) geplant: /app/voice zeigt nur eine read-only Session-Liste mit Leerzustand „Voice Agent · Geplant“; Features- und FAQ-Seite nennen Telefonie als geplant (#1921). Code für apps/agent-runtime (/voice-tool, /voice-sessions) und den Twilio-Webhook bot-voice-webhook liegt im Tree, aber es gibt keinen funktionierenden Deploy-Pfad für apps/agent-runtime (letzter Lauf von deploy-agent-runtime-vps.yml am 06.10.2026 fehlgeschlagen) und keine produktiv angebundene Telefonie (Rufnummer/Provider). Nicht live.',
    route: '/app/voice',
    evidence: [
      'src/features/governance/voice/VoiceSessionsView.tsx',
      'src/pages/Features.tsx',
      'src/pages/Faq.tsx',
      'apps/agent-runtime/README.md',
      '.github/workflows/deploy-agent-runtime-vps.yml',
      'supabase/functions/bot-voice-webhook/index.ts',
      'PR #1921',
    ],
    showOnPlatform: false,
    showOnRoadmap: true,
  },
  {
    id: 'ai-gateway',
    name: 'AI Gateway',
    status: 'live',
    group: 'runtime',
    description: 'Kontrollierte Modellaufrufe mit Protokollierung und Kostenerfassung.',
    route: '/claude-code-optimizer',
    evidence: ['src/config/platform-capabilities.ts#ai-gateway'],
    showOnPlatform: true,
  },
  {
    id: 'cloud-code-optimizer',
    name: 'Claude Code Optimizer',
    status: 'preview',
    group: 'runtime',
    description:
      'Geführter Website-/Code-Prüfablauf unter /claude-code-optimizer. Vorhandener Scanner und Berichtspfad; keine bestätigte produktive Repository-Code-Korrektur. Nicht mit dem LIVE-Status des separaten AI Gateway gleichsetzen.',
    route: '/claude-code-optimizer',
    evidence: [
      'src/pages/claude-code-optimizer/OptimizerKit.tsx',
      'src/pages/claude-code-optimizer/OptimizerScan.tsx',
      'docs/qa/landing-to-runtime-parity.md',
    ],
    showOnRoadmap: false,
  },
  {
    id: 'sync-research-mode',
    name: 'SYNC Research — Recherche mit Quellen',
    status: 'coming-soon',
    group: 'runtime',
    description:
      'Modus „Research“ im SYNC-Eingabefeld ist sichtbar, aber gesperrt: Es ist keine Websuche angebunden, Ergebnisse mit Quellenpflicht gibt es noch nicht. Einbau später als Operation im bestehenden ai-gateway (keine neue Edge Function).',
    evidence: [
      'src/components/governance-os/syncModes.ts',
      'src/components/governance-os/SyncComposer.tsx',
    ],
    showOnRoadmap: false,
  },
  {
    id: 'creative-studio',
    name: 'AI Creative Studio — Bild und Video',
    status: 'coming-soon',
    group: 'visual',
    description:
      'Bild- und Videogenerierung sind nicht im produktiven Edge-Function-Inventar bereitgestellt und nicht für Kunden freigegeben. Pilot und technische Prüfung ausschließlich im separaten Draft-PR #2271; keine öffentliche Route und keine zusätzliche Edge Function (Function-Limit 200).',
    evidence: [
      'PR #2271',
      'Supabase-Function-Inventar 17.11.2026: creative-studio nicht bereitgestellt',
    ],
    showOnRoadmap: false,
  },
  {
    id: 'automation-n8n',
    name: 'Automations / n8n Runtime',
    status: 'preview',
    group: 'runtime',
    description:
      'Skill-Katalog, automation-trigger und -callback existieren; Skills ohne Workflow-Bindung, Runtime-Host nicht erreichbar. Keine produktive Ausführung.',
    route: '/app/automations',
    evidence: [
      'supabase/functions/automation-trigger/index.ts',
      'supabase/functions/automation-callback/index.ts',
      'src/features/automations/AutomationSkillsView.tsx',
      'test/automations/skill-spalten.test.ts',
      'PR #1750',
    ],
    showOnRoadmap: true,
  },
  {
    id: 'policy-engine',
    name: 'Policy Engine',
    status: 'live',
    group: 'runtime',
    description: 'Governance-Regeln als ausführbare Kontrolllogik.',
    route: '/policy-engine',
    evidence: ['src/config/platform-capabilities.ts#policy-engine'],
    showOnPlatform: true,
  },
  {
    id: 'provenance',
    name: 'Herkunftsnachweis (C2PA)',
    status: 'live',
    group: 'compliance',
    description: 'Inhalte signieren und Herkunft überprüfbar machen.',
    evidence: ['src/config/platform-capabilities.ts#provenance'],
    showOnPlatform: true,
  },
  {
    id: 'hero-earth-scenery',
    name: 'Photoreal Earth Hero Backdrop',
    status: 'preview',
    group: 'visual',
    description:
      'Nicht mehr auf `/`: Landing v6 nutzt ein statisches Europa-Bild. Die three.js-Szene (mountHeroEarth — Blue-Marble/Night/Clouds, Sonne, Mond, Mars, ISS; lazy nach erstem Paint, kein WebGL unter navigator.webdriver) läuft nur noch in der Referenz Landing v4 unter /design/landing-v4.',
    route: '/design/landing-v4',
    evidence: [
      'src/components/landing/v4/heroEarthScene.ts',
      'src/pages/LandingV4.tsx',
      'src/App.tsx#/design/landing-v4',
      'public/textures/hero-v4/',
      'test/landing/landing-v4.test.tsx',
      'PR #1751',
    ],
    showOnRoadmap: false,
  },
  {
    id: 'pricing-monthly',
    name: 'Monatspläne Starter / Growth / Agency',
    status: 'live',
    group: 'billing',
    description:
      'Self-service Monatspreise €79 / €249 / €699 — Checkout-Routen vorhanden. Auf `/` (Startseite v3, #preise) bleibt das öffentliche Beta-Angebot sichtbar (`BETA.publicOffer = true`, Owner-Entscheidung 21.10.2026); die Listenpreise aus der SSoT sind unverändert.',
    route: '/#preise',
    evidence: [
      'shared/pricing.ts',
      'src/config/beta.ts',
      'src/components/landing/v3/landingV3Data.ts#planCards',
      'src/pages/LandingV3.tsx#preise',
    ],
    showOnRoadmap: false,
  },
  {
    id: 'enterprise-inquiry',
    name: 'Enterprise-Anfrage',
    status: 'live',
    group: 'billing',
    description:
      'Enterprise per Anfrage (/contact-sales) — kein Self-Service-Checkout. Seit 21.11.2026 Self-Service pausiert (`ENTERPRISE_SELF_SERVICE_PAUSED` in shared/pricing.ts; Festpreis 1.498 € bleibt sichtbar), bis ein Live-Neukauf mit Webhook, Provisionierung und Entitlement nachgewiesen ist (siehe `stripe-checkout-e2e`). `stripe-checkout` weist neue Enterprise-Sessions nach dem nächsten Edge-Deploy serverseitig mit INQUIRY_ONLY ab.',
    route: '/contact-sales',
    evidence: [
      'src/components/landing/v3/landingV3Data.ts#planCards',
      'src/pages/ContactSales.tsx',
    ],
    showOnRoadmap: false,
  },
  {
    id: 'beta-phase',
    name: 'Offene Beta (Growth-Zugang)',
    status: 'preview',
    group: 'billing',
    description:
      'Kernpfad live: beta-enroll (WP-3, #1874) ist in Produktion und gibt dem Mandanten serverseitig Growth-Umfang bis 31.01.2027 (subscriptions trialing, trial_end; nur owner/admin, nie über Stripe-Abos); Aufruf in der App-Shell über useBetaEnrollment. Aus WP-4 umgesetzt: Startansicht mit geführter Einrichtung und Beispielansicht /app/beispiel (#1990) sowie In-App-Feedback BetaFeedback direkt im Dashboard (Tabelle beta_feedback + /admin/beta-feedback, #1989). Offen (WP-4): automatischer Erst-Scan für leere Mandanten — daher noch nicht vollständig.',
    route: '/welcome',
    evidence: [
      'supabase/functions/beta-enroll/index.ts',
      'supabase/functions/beta-enroll/logic.ts',
      'src/features/billing/useBetaEnrollment.ts',
      'src/config/beta.ts',
      'src/config/production-edge-functions.ts#beta-enroll',
      'src/components/governance-os/BetaFeedback.tsx',
      'src/features/beta/betaFeedback.ts',
      'src/features/admin/BetaFeedbackView.tsx',
      'supabase/migrations/20261026153000_beta_feedback.sql',
      'test/edge/beta-enroll.test.ts',
      'docs/claude/BETA_V5_WORKPLAN.md#WP-4',
      'PR #1874',
      'PR #1989',
      'PR #1990',
    ],
    showOnRoadmap: false,
  },
  {
    id: 'web-builder',
    name: 'DSGVO Web App Builder',
    status: 'preview',
    group: 'channels',
    description:
      'Two-pane Studio unter /build (App Builder + Frontend Designer). Create/Claim plan-gated (limit.sites / siteos.builder); Publish-Berechtigung ab Starter. Publish Controller gebaut (Gate → Cloudflare-Vorschau → Produktion nur mit Owner/Admin-GO); eigene Domain, DNS und Rollback fehlen. Produktstatus bleibt Preview.',
    route: '/build',
    evidence: [
      'src/unified-entry/pages/BuildStudioPage.tsx',
      'src/features/siteos/builderEntitlements.ts',
      'src/features/siteos/BuilderUpgradePanel.tsx',
      'packages/siteos-core',
      'src/config/public-nav.ts',
      'shared/pricing.ts',
      'supabase/functions/siteos/site-entitlements.ts',
    ],
    showOnRoadmap: true,
  },
  {
    id: 'builder-entitlement-gate',
    name: 'Builder-Plan-Freischaltung',
    status: 'preview',
    group: 'billing',
    description:
      'Studio liest siteos.builder / siteos.publish / limit.sites via useEntitlements (Monetisierungs-PR). Publish bleibt Preview; kein Fake-Abo.',
    route: '/build',
    evidence: [
      'src/features/siteos/builderEntitlements.ts',
      'shared/pricing.ts',
      'test/siteos/builder-entitlements.test.ts',
    ],
    showOnRoadmap: true,
  },
  {
    id: 'frontend-modernize-wizard',
    name: 'Frontend Modernization Wizard',
    status: 'preview',
    group: 'channels',
    description:
      'FmtModernizeWizard unter /app/siteos/modernize (Enterprise+, Entitlement frontend.modernization) — AuthGate + Projekt/Source-Persistenz; kein vollständiger Self-Service-Ship, Greenfield bleibt /build.',
    route: '/app/siteos/modernize',
    evidence: [
      'src/features/siteos/fmt/FmtModernizeWizard.tsx',
      'src/features/siteos/fmt/fmtTypes.ts',
      'src/App.tsx#/app/siteos/modernize',
    ],
    showOnRoadmap: true,
  },
  {
    id: 'public-frontend-builder',
    name: 'Frontend Builder Landing',
    status: 'live',
    group: 'surface',
    description:
      'Öffentliche Landing /frontend-builder — Wizard-Funnel postet qualifizierte Anfragen an Edge Function sales-lead (kein Self-Service-Deploy).',
    route: '/frontend-builder',
    evidence: [
      'src/pages/frontend-builder/FrontendBuilderLanding.tsx',
      'src/pages/frontend-builder/builderSteps.ts',
      'src/App.tsx#/frontend-builder',
    ],
    showOnRoadmap: false,
  },
  {
    id: 'public-kontakt',
    name: 'Kontakt',
    status: 'live',
    group: 'surface',
    description: 'Öffentliche Kontaktfläche /kontakt → sales-lead Formular.',
    route: '/kontakt',
    evidence: ['src/pages/KontaktPage.tsx', 'src/pages/ContactSales.tsx'],
    showOnRoadmap: false,
  },
  {
    id: 'auth-logout',
    name: 'Check-out / Logout',
    status: 'live',
    group: 'surface',
    description: 'Echter Sign-out unter /logout, Rückkehr zur Startseite.',
    route: '/logout',
    evidence: ['src/pages/LogoutPage.tsx'],
    showOnRoadmap: false,
  },
  {
    id: 'tenant-custom-domain',
    name: 'Customer Domain ↔ Dashboard',
    status: 'preview',
    group: 'channels',
    description:
      'DomainManager auf /app/websites + website-domain-manager — Cloudflare-Provisioning noch Preview.',
    route: '/app/websites',
    evidence: [
      'src/features/website-operations/DomainManager.tsx',
      'src/features/website-operations/TenantCustomDomainPanel.tsx',
      'supabase/functions/website-domain-manager',
    ],
    showOnRoadmap: true,
  },
  {
    id: 'stripe-checkout-e2e',
    name: 'Stripe Checkout E2E',
    status: 'preview',
    group: 'billing',
    description:
      'Stripe-Live-Produkte/Preise und Webhook sind angelegt, Checkout/Webhook/Portal im Code verdrahtet. Ein erfolgreicher vollständiger Live-Neukauf einschließlich Zahlung, Webhook, Mandanten-Provisionierung und Entitlement ist am 17.11.2026 nicht nachgewiesen. Kein pauschaler E2E-Live-Claim; Jahresabrechnung weiterhin offen.',
    route: '/checkout/starter',
    evidence: [
      'src/features/billing/CheckoutPage.tsx',
      'supabase/functions/stripe-checkout',
      'supabase/functions/stripe-webhook',
      'supabase/functions/stripe-portal',
      'supabase/migrations/20261020130000_stripe_live_net_exclusive_price_ids.sql',
      'test/billing/checkoutPage.test.tsx',
      'PR #1327',
    ],
    showOnRoadmap: false,
  },
  {
    id: 'governance-activation',
    name: 'Governance Activation',
    status: 'live',
    group: 'activation',
    description:
      'Org+Scope Activation unter /app/activation — Resume über /welcome?next= (getSession + SIGNED_IN).',
    route: '/app/activation',
    evidence: [
      'src/features/activation',
      'src/pages/Welcome.tsx',
      'src/components/landing/GovernanceActivationSection.tsx',
      'test/welcome/auth-resume-next.test.ts',
      'PR #1326',
    ],
    showOnRoadmap: false,
    showOnPlatform: true,
  },
  {
    id: 'activation-blueprint',
    name: 'Auto-Blueprint Engine',
    status: 'coming-soon',
    group: 'activation',
    description: 'Automatische Blueprint-Erzeugung in der Activation — noch Preview/Coming Soon.',
    route: '/app/activation',
    evidence: ['PR #1326'],
    showOnRoadmap: true,
  },
  {
    id: 'activation-doc-extract',
    name: 'Document Extraction',
    status: 'coming-soon',
    group: 'activation',
    description: 'Dokument-Extraktion und Mapping für Activation — Coming Soon.',
    route: '/app/activation',
    evidence: ['PR #1326'],
    showOnRoadmap: true,
  },
  {
    id: 'activation-expert-review',
    name: 'Expert Review',
    status: 'coming-soon',
    group: 'activation',
    description: 'Experten-Review-Warteschlange — Coming Soon.',
    route: '/app/activation',
    evidence: ['PR #1326'],
    showOnRoadmap: true,
  },
  {
    id: 'command-center-polish',
    name: 'Command Center Polish',
    status: 'live',
    group: 'runtime',
    description:
      'Dark/Gold/Cream Chrome für /app + /build, ehrliche StatusBar, CommandCenterDashboard mit Startansicht, OS-Kachelreihe, ComplianceStatusView und BrowserRuntimePanel — erreichbar; Agent-OS-Mesh nicht auf /app/dashboard gemountet.',
    route: '/app/dashboard',
    evidence: [
      'src/components/governance-os/osChrome.ts',
      'src/components/governance-os/BrowserTopBar.tsx',
      'src/components/governance-os/GovernanceStatusBar.tsx',
      'src/features/governance/dashboard/CommandCenterDashboard.tsx',
      'src/unified-entry/pages/BuildStudioPage.tsx',
      'test/features/governance/dashboard/dashboard-command-center-surface.test.ts',
    ],
    showOnRoadmap: false,
  },
  {
    id: 'governance-sphere-interactive',
    name: 'Interactive Governance Sphere',
    status: 'preview',
    group: 'visual',
    description:
      'GovernanceSphereHost (DEMO/SIMULATED-HUD, orbit Earth) exists as component — not mounted on public `/` (Landing v6 uses a static Europe image).',
    evidence: [
      'src/components/governance-frontend/GovernanceSphereHost.tsx',
      'test/landing/governance-sphere.test.ts',
    ],
    // Internal visual experiment — not customer-facing on the public roadmap.
    showOnRoadmap: false,
  },
  {
    id: 'pricing-yearly',
    name: 'Jahresabrechnung',
    status: 'coming-soon',
    group: 'billing',
    description: 'Yearly Prices sind in Stripe nicht verdrahtet (yearlyCheckoutUnavailable).',
    evidence: ['shared/pricing.ts'],
    showOnRoadmap: true,
  },
  {
    id: 'continuous-domain-monitoring',
    name: 'Dauerhafte Domain-Überwachung',
    status: 'coming-soon',
    group: 'compliance',
    description:
      'Täglicher Re-Scan der monitored_domains (plan-gated, Drift nur bei Delta, Evidence je Lauf) im Code; Aktivierung ausstehend (Cron-Secret). Öffentlicher Funnel „Diese Domain überwachen“ Coming Soon.',
    route: '/app/monitoring',
    evidence: [
      'src/components/audit/PostScanChoiceRow.tsx',
      'supabase/functions/audit-monitor-cron',
      'supabase/migrations/20261009230000_audit_monitor_daily_cron.sql',
      'docs/product/scan-funnel.md',
    ],
    showOnRoadmap: true,
  },
  {
    id: 'post-scan-choice-row',
    name: 'Post-Scan Choice Row',
    status: 'live',
    group: 'surface',
    description:
      'Vier ehrliche Next Steps nach /audit (Monitor Coming Soon, Fix-Plan, Activation, Export Preview).',
    route: '/audit',
    evidence: [
      'src/components/audit/PostScanChoiceRow.tsx',
      'src/components/audit/Top3RisksPreview.tsx',
      'docs/product/scan-funnel.md',
    ],
    showOnRoadmap: false,
  },
  {
    id: 'agent-governance',
    name: 'Agent Governance',
    status: 'preview',
    group: 'runtime',
    description:
      'Action Request → Policy → Risk → Permission → Evidence — Hub live; Kernel-Slice Preview (#1331).',
    route: '/agent-governance',
    evidence: [
      'src/pages/content/AgentGovernancePage.tsx',
      'src/components/landing/LandingOsSpine.tsx',
      'PR #1331',
    ],
    showOnRoadmap: true,
  },
  {
    id: 'enterprise-sso',
    name: 'Enterprise Single Sign-On (SSO)',
    status: 'preview',
    group: 'runtime',
    description:
      'Preview, nur auf Anfrage (E-V8, 01.11.2026; ADR 0007): kein Self-Service-Build. SSO-/SAML-/OIDC-Anbindung (Entra ID, Google Workspace, Okta) wird je Enterprise-Anfrage geprüft. Stand: 0 aktive Provider, noch kein signInWithSSO, kein sso-provision und keine tenant_sso_domains-Tabelle.',
    evidence: [
      'docs/adr/0007-sso-strategy.md',
      'docs/adr/0004-enterprise-identity.md',
      'src/features/tenants/TenantAdminConsole.tsx',
      'src/components/landing/v7/landing-v7-content.ts',
      'src/pages/Integrations.tsx',
    ],
    showOnRoadmap: true,
  },
  {
    id: 'framework-tisax-dora',
    name: 'TISAX / DORA Frameworks',
    status: 'coming-soon',
    group: 'compliance',
    description:
      'Framework-Strip markiert TISAX/DORA als Roadmap ohne eigene Route — kein Fake-LIVE, kein Policy-Packs-Alias.',
    evidence: ['src/features/governance/dashboard/ComplianceStatusDashboard.tsx'],
    showOnRoadmap: true,
  },
  {
    id: 'agent-os-command-center',
    name: 'RealSync Agent OS™ — Command Center Slice',
    status: 'preview',
    group: 'runtime',
    description:
      'AgentOsPanel (Intent „Was möchtest du erledigen?“) und realsync-os Kernel-Slice existieren im Tree — nicht gemountet auf dem live /app/dashboard (CommandCenterDashboard mountet bewusst kein AgentOsPanel; Agents unter /app/agents).',
    evidence: [
      'docs/product/realsync-agent-os.md',
      'src/features/governance/agent-os/AgentOsPanel.tsx',
      'src/features/governance/dashboard/CommandCenterDashboard.tsx',
      'src/core/realsync-os/complianceArtifacts.ts',
      'test/core/realsync-os/agent-os-slice.test.ts',
      'test/features/governance/dashboard/dashboard-command-center-surface.test.ts',
    ],
    showOnRoadmap: true,
  },
  {
    // Bewusst preview, nicht live (#2071 / M1-a): Migration 20261029140000_agent_registry_v.sql
    // ist nicht auf Prod angewendet; kein RLS-Integrationstest gegen echtes Postgres,
    // kein Playwright-E2E, keine a11y-/Responsive-Prüfung.
    id: 'agent-registry-command-center',
    name: 'Agentenregister / Agentenübersicht',
    status: 'preview',
    group: 'runtime',
    description:
      'Route /app/command-center hinter AppGate (#2071), Nav-Eintrag „Agent Command Center“ (beta, #2073): aktiv sind nur „Übersicht“ und „Alle Agenten“; Decision Inbox ist Platzhalter, Grok-Bots erscheinen als UNBEKANNT. Dritte Quelle seit #2073: Code-Registry aus apps/agent-runtime (7 Agenten, immer UNBEKANNT). Geprüft (#2073): RLS-DB-Test für agent_registry_v, E2E ohne Login, axe-Komponententests, mobile Navigation. Noch offen: E2E mit Login, axe-Kontrastprüfung im echten Browser, visuelle Responsive-Prüfung im eingeloggten Zustand. Preview, weil die View agent_registry_v (Migration 20261029140000) noch nicht in Produktion angewendet ist.',
    route: '/app/command-center',
    evidence: [
      'src/App.tsx#/app/command-center',
      'src/features/command-center/CommandCenterView.tsx',
      'src/features/command-center/agentRegistry.ts',
      'supabase/migrations/20261029140000_agent_registry_v.sql',
      'test/runtime/db/agent-registry-v.db.test.ts',
      'e2e/command-center.spec.ts',
      'PR #2071',
      'PR #2073',
    ],
    // Interne App-Fläche, keine öffentliche Roadmap-Karte.
    showOnRoadmap: false,
  },
  {
    id: 'agent-os-mesh-compliance',
    name: 'Agent OS — Compliance Specialist',
    status: 'preview',
    group: 'runtime',
    description:
      'Mesh-Agent-Code (Compliance Specialist) im Tree; Production bleibt approval-pflichtig. Nicht als Live-Panel auf /app/dashboard verdrahtet.',
    evidence: [
      'src/core/realsync-os/agentMesh.ts',
      'src/core/realsync-os/planner.ts',
      'test/features/governance/dashboard/dashboard-command-center-surface.test.ts',
    ],
    showOnRoadmap: true,
  },
  {
    id: 'agent-os-mesh-specialists',
    name: 'Agent OS — Specialist Mesh (non-compliance)',
    status: 'coming-soon',
    group: 'runtime',
    description:
      'Product, Marketing, Sales, Growth, QA, Pricing, Evidence, Security, DevOps, … — Roster sichtbar, nicht ausführbar.',
    evidence: ['src/core/realsync-os/agentMesh.ts', 'docs/product/realsync-agent-os.md'],
    showOnRoadmap: true,
  },
  {
    id: 'agent-os-chrome-side-panel',
    name: 'Agent OS — Chrome Side Panel',
    status: 'coming-soon',
    group: 'runtime',
    description: 'Analyze Page / GDPR / AI Act / Evidence — Spec only, keine Fake-Extension.',
    evidence: ['docs/product/realsync-agent-os.md'],
    showOnRoadmap: true,
  },
  {
    id: 'agent-os-product-evolution',
    name: 'Agent OS — Product Evolution Integrity Loop',
    status: 'preview',
    group: 'runtime',
    description:
      'Read-only Integrity Panel (Pricing/Entitlements) lebt in AgentOsPanel — Panel ist nicht auf /app/dashboard gemountet; Dominik approved — kein Auto-Merge von PRs.',
    evidence: [
      'src/features/governance/agent-os/AgentOsPanel.tsx',
      'src/core/billing/useEntitlements.ts',
      'test/features/governance/dashboard/dashboard-command-center-surface.test.ts',
    ],
    showOnRoadmap: true,
  },
  {
    id: 'agent-os-api',
    name: 'Agent OS API',
    status: 'preview',
    group: 'runtime',
    description:
      'API-Schlüssel und Einrichtung für kontrollierte Agentenausführung über die API unter /app/keys und /app/api/*; nur angemeldet, Zugriff über Entitlement api.access. Nicht öffentlich beworben.',
    route: '/app/keys',
    evidence: [
      'src/App.tsx#/app/keys',
      'src/App.tsx#/app/api/setup',
    ],
    showOnRoadmap: false,
  },
  {
    id: 'operations-inventory',
    name: 'Lager (Operations)',
    status: 'preview',
    group: 'runtime',
    description:
      'Lagerverwaltung mit Artikeln, Bewegungen, Lieferanten, Lagerorten, Barcodes und Berichten unter /operations; seit 07.12.2026 nur angemeldet und im Arbeitsbereich. Nicht öffentlich beworben.',
    route: '/operations',
    evidence: [
      'src/features/operations/OperationsDashboardView.tsx',
      'supabase/migrations/20260517000000_operations_inventory.sql',
    ],
    showOnRoadmap: false,
  },
  {
    id: 'finance-tax-evidence',
    name: 'Finanzen (Steuernachweise)',
    status: 'preview',
    group: 'runtime',
    description:
      'Steuerbelege, Steuerjahre, Exporte, Erinnerungen und Steuerberater-Prüfungen unter /finance; seit 07.12.2026 nur angemeldet und im Arbeitsbereich. Keine Steuerberatung, nicht öffentlich beworben.',
    route: '/finance',
    evidence: [
      'src/features/finance/FinanceDashboard.tsx',
      'supabase/migrations/20260518000000_tax_evidence_runtime.sql',
      'test/features/finance/evidenceExport.test.ts',
    ],
    showOnRoadmap: false,
  },
  {
    id: 'sync-pages-inbox',
    name: 'SYNC Pages — Anfragen-Inbox',
    status: 'preview',
    group: 'surface',
    description:
      'Formulare veröffentlichter Seiten (Kontakt, Terminwunsch) senden an die Edge Function `site-inbox`; Mandant/Projekt nur serverseitig aus dem Site-Schlüssel, Turnstile Pflicht (ohne Secret abgelehnt), Honeypot, Größen- und Rate-Limits, Einwilligung laut veröffentlichtem Blueprint. Liste unter /app/anfragen. Noch nicht in Betrieb: Migration nicht angewendet, Function nicht deployt, Turnstile-Schlüssel nicht gesetzt; keine E-Mail-Benachrichtigung (Mailweg offen).',
    route: '/app/anfragen',
    evidence: [
      'supabase/functions/site-inbox/handler.ts',
      'supabase/functions/site-inbox/logic.ts',
      'supabase/migrations/20261207150500_site_inbox.sql',
      'packages/siteos-core/src/render/renderer.ts',
      'src/features/site-inbox/SiteInboxView.tsx',
      'test/edge/site-inbox.test.ts',
      'test/siteos/render-inbox-form.test.ts',
    ],
    showOnRoadmap: false,
  },
  {
    id: 'sync-pages-price-calculator',
    name: 'SYNC Pages — Preisrechner',
    status: 'preview',
    group: 'surface',
    description:
      'Baustein „Preisrechner" im Block-Editor: Betrieb pflegt Leistungen, Einheit und Preisspanne je Einheit; Besucher sehen einen Richtpreis mit festem Hinweis „Unverbindliche Schätzung". Anfragen laufen über denselben Eingang wie Kontaktformulare (`site-inbox`); der Richtpreis wird serverseitig aus dem veröffentlichten Blueprint neu berechnet. Optionale KI-Einleitung nur über `ai-gateway`, auf der Website als „KI-formuliert" gekennzeichnet. Noch nicht in Betrieb: hängt an der Inbetriebnahme des Anfragen-Eingangs (Migration, Deploy, Turnstile); kein Ende-zu-Ende-Test auf einer pages.dev-Seite.',
    route: '/app/anfragen',
    evidence: [
      'packages/siteos-core/src/blueprint/price-calculator.ts',
      'packages/siteos-core/src/render/renderer.ts',
      'packages/siteos-core/src/blueprint/edit.ts',
      'supabase/functions/site-inbox/logic.ts',
      'src/features/siteos/editor/AiTextField.tsx',
      'test/siteos/price-calculator.test.ts',
      'test/edge/site-inbox-price-calculator.test.ts',
    ],
    showOnRoadmap: false,
  },
  {
    id: 'local-growth-engine',
    name: 'SYNC Local Growth Engine',
    status: 'preview',
    group: 'surface',
    description:
      'Interner Arbeitsbereich unter /app/local-growth: Katalog (48 Leistungen × 42 Orte), Opportunity-Scoring mit Spanne bei unbekannten Daten, Wirtschaftlichkeitsrechner. Keine Marktdaten angebunden: DataForSEO-Abfrage serverseitig implementiert (Edge Function local-growth-provider, Budget-Reservierung und Persistenz in lg_provider_runs), aber nicht aktiv (Migration nicht angewendet, Function nicht deployt, Secrets nicht gesetzt). Tests nur mit Mock-Transport und Test-DB. Keine Microsites, keine Leads.',
    route: '/app/local-growth',
    evidence: [
      'src/features/local-growth/LocalGrowthPage.tsx',
      'src/lib/local-growth/scoring.ts',
      'src/lib/local-growth/economics.ts',
      'test/local-growth/local-growth.test.ts',
      'src/lib/local-growth/providers/dataforseo.ts',
      'test/local-growth/dataforseo-adapter.test.ts',
      'supabase/functions/local-growth-provider/handler.ts',
      'supabase/migrations/20261214130000_local_growth_provider_runs.sql',
      'test/edge/local-growth-provider.test.ts',
      'test/runtime/db/local-growth-provider-runs.db.test.ts',
      'docs/local-growth/IST_ZUSTAND.md',
    ],
    showOnPlatform: false,
    showOnRoadmap: false,
  },
] as const;

export const LIVE_IMPLEMENTATION = IMPLEMENTATION_ITEMS.filter((i) => i.status === 'live');
export const PREVIEW_IMPLEMENTATION = IMPLEMENTATION_ITEMS.filter((i) => i.status === 'preview');
export const COMING_SOON_IMPLEMENTATION = IMPLEMENTATION_ITEMS.filter(
  (i) => i.status === 'coming-soon',
);

export const PLATFORM_LIVE_ITEMS = LIVE_IMPLEMENTATION.filter((i) => i.showOnPlatform);

export const ROADMAP_ITEMS = IMPLEMENTATION_ITEMS.filter(
  (i) => i.showOnRoadmap !== false && i.status !== 'live',
);

/** Live cards shown on public #roadmap (platform + scan + monthly pricing). */
export const ROADMAP_LIVE_ITEMS = LIVE_IMPLEMENTATION.filter(
  (i) => i.showOnPlatform || i.id === 'free-audit' || i.id === 'pricing-monthly',
);

/** Preview cards for public #roadmap (respects showOnRoadmap: false). */
export const ROADMAP_PREVIEW_ITEMS = PREVIEW_IMPLEMENTATION.filter(
  (i) => i.showOnRoadmap !== false,
);

/** Coming-soon cards for public #roadmap (respects showOnRoadmap: false). */
export const ROADMAP_COMING_SOON_ITEMS = COMING_SOON_IMPLEMENTATION.filter(
  (i) => i.showOnRoadmap !== false,
);

export function getImplementation(id: string): ImplementationItem | undefined {
  return IMPLEMENTATION_ITEMS.find((i) => i.id === id);
}

export function isImplementationLive(id: string): boolean {
  return getImplementation(id)?.status === 'live';
}

export const STATUS_LABEL: Record<ImplementationStatus, string> = {
  live: 'LIVE',
  preview: 'PREVIEW',
  'coming-soon': 'COMING SOON',
};

/**
 * Phrases that must not appear as unqualified live promises on the public
 * landing. CI greps these against landing surfaces.
 */
export const LANDING_FORBIDDEN_LIVE_CLAIMS = [
  'Vollständige KI-Governance',
  'vollständige KI-Governance',
  'voll funktionsfähig',
  'complete runtime',
  'Complete Runtime',
  'vollständig verfügbar',
  'vollständig produktionsbereit',
  'RFC 3161',
  'RFC-3161',
  'monitort kontinuierlich',
  'ohne externe AI-Aufrufe',
  'ohne externe API-Aufrufe',
  'unveränderliches Archiv',
  'Evidence Vault Advanced: unveränderliche Snapshots',
  'Evidence Vault Advanced: immutable snapshots',
  // Beta: bis WP-3 die Freischaltung serverseitig absichert, nur „kostenlos testen”.
  'alle Funktionen kostenlos',
  // Absolute Prüf- und Vollständigkeitsversprechen ohne Beleg.
  'jeden Prüfer überzeugt',
  'Vollständiger DSGVO-Scan',
] as const;
