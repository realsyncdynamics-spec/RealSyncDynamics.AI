/**
 * Welche Edge Functions in Produktion tatsächlich laufen.
 *
 * ## Warum diese Datei existiert
 *
 * Ein Button, der eine Function aufruft, die nicht deployt ist, sieht im Code
 * fertig aus und liefert dem Nutzer ein 404. Das ist der teuerste Fehlertyp
 * dieses Repos: Er ist in keinem Build, keinem Lint und keinem Typecheck
 * sichtbar, weil Vite und `tsc` nur Strings sehen.
 *
 * ## Stand der Messung
 *
 * 2026-12-12T10:25Z, Supabase-Funktionsliste (RealSyncDynamicsLive, read-only) nach Löschung
 * per `delete-edge-function.yml` (Freigabe Owner 12.12.): **191 ACTIVE**. Gelöscht und aus Repo
 * und Liste genommen (PR chore/edge-functions-aufraeumen-v2, ersetzt #2333): seed-integrations,
 * governance-audit-report-gen, governance-evidence-handler, governance-gap-analyzer,
 * governance-workflow-intake, notify-terminal-event, report-generator, evidence-r2.
 * Bewusst BEHALTEN (Owner-Entscheidung 12.12.): `nis2-deadline-calculator` (P0-Sperre N1,
 * am 12.12. deployt) und `tenant-branding-get` (möglicher öffentlicher GET für White-Label-Domains).
 * Der Drift-Guard auf diesem PR bestätigt die Messung.
 *
 * 2026-12-02T08:21Z, Drift-Guard (Lauf 46840548037, PR #2511) gegen RealSyncDynamicsLive:
 * **199 ACTIVE**, `webhook-deliver` als OVERSTATED_PROD_LIST (in der Liste, nicht deployt) — aus der Liste genommen.
 * 2026-12-05: Quellordner `supabase/functions/webhook-deliver/` im PR `fix/sec-tenant-guards`
 * entfernt (Sicherheitsbefund K1, Entscheidung E-06). Für interne Zustellung bleibt `api-webhook-deliver`.
 *
 * 2026-10-30T11:46Z, Drift-Guard (Lauf 41050437804) gegen RealSyncDynamicsLive:
 * **200 ACTIVE**, neu `agent-questions` (#2095) als STALE_PROD_LIST — Liste nachgezogen.
 *
 * 2026-10-29T10:29Z, Drift-Guard (Lauf 40857313382) gegen RealSyncDynamicsLive:
 * **199 ACTIVE**, neu `ai-os-control` und `provision-voice-agent` als STALE_PROD_LIST — Liste nachgezogen.
 *
 * 2026-10-10T12:49Z, Drift-Guard (PR #1830) gegen RealSyncDynamicsLive:
 * **194 ACTIVE**, neu `agent-change-evidence-webhook` (#1769) als STALE_PROD_LIST — Liste hier nachgezogen.
 *
 * 2026-09-29T08:43Z, Drift-Guard (PR #1668) gegen RealSyncDynamicsLive:
 * **193 ACTIVE**, neu `provision-tenant` (#1695) als STALE_PROD_LIST — Liste hier nachgezogen.
 *
 * 2026-09-28T11:01Z, Drift-Guard (PR #1668) gegen RealSyncDynamicsLive:
 * **192 ACTIVE**, neu `local-ai-runtime` als STALE_PROD_LIST — Liste hier nachgezogen.
 *
 * 2026-09-26T06:10Z, Supabase Management API gegen RealSyncDynamicsLive:
 * **191 ACTIVE**, neu `browser-execute` v1 mit `verify_jwt=true`.
 *
 * 2026-09-25T22:20Z, Drift-Guard (Lauf 36196220814) gegen das Live-Projekt:
 * **190 deployt, 190 Verzeichnisse**. Neu ist `email-auth-rescan` (PR #1585),
 * ausgerollt mit Deploy-Lauf 36194769211 auf `main` @ `8b44c43f`
 * ("Alle 190 Edge Functions erfolgreich deployt"). Der Guard meldete sie als
 * STALE_PROD_LIST - einzige Abweichung.
 *
 * Frühere Messung:
 *
 * 2026-09-08T21:51Z, Deploy-Lauf 34282015173 auf `main` @ `2380d027`:
 * **189 deployt, 189 Verzeichnisse**, `comm` in beide Richtungen leer.
 * `governance-router` ist in diesem Lauf angekommen (Bundling + Deploy im
 * Log, „Alle 189 Edge Functions erfolgreich deployt").
 *
 * Frühere Messung:
 *
 * 2026-09-08T17:22Z, Drift-Guard gegen das Live-Projekt: **188 deployt**,
 * 189 Verzeichnisse im Branch (`governance-router` noch nicht deployt).
 * Neu gegenüber der Liste vom 2026-09-04: `evidence-anchor`,
 * `governance-access`, `governance-decide`, `integration-credentials`,
 * `microsoft365-audit-sync`, `microsoft365-connect`.
 *
 * Frühere Messung:
 *
 * 2026-09-04T23:23Z, Management-API gegen das Live-Projekt: **182 deployt,
 * 182 Verzeichnisse im Repository, `comm` in beide Richtungen leer.** Neu ist
 * `mcp-api-key-manager` (PR #1160); die Liste hier war nicht mitgezogen, der
 * Drift-Guard hat das als STALE_PROD_LIST gemeldet.
 *
 * Frühere Messung:
 *
 * 2026-09-01 (nach dem Deploy-Lauf 33562518753 zu PR #1195), Management-API
 * gegen das Live-Projekt: **181 deployt, 181 Verzeichnisse im
 * Repository, `comm` in beide Richtungen leer.** Damit ist
 * `subscription-addons` live und aus `UNBACKED_CALLERS` entfallen.
 *
 * Frühere Messung:
 *
 * 2026-08-23 (nach Merge von PR #1131 und dem zugehörigen `deploy.yml`-Lauf),
 * Management-API gegen das Live-Projekt: 178 Function-Verzeichnisse im
 * Repository, **178 deployt — deckungsgleich in beide Richtungen** (weder
 * eine nicht deployte Function noch eine deployte ohne Verzeichnis). Das ist
 * ein Momentzustand, kein Naturgesetz: Der nächste Merge, der eine Function
 * hinzufügt, öffnet die Lücke wieder, bis `deploy.yml` gelaufen ist.
 *
 * Zur Geschichte der vermeintlichen 100er-Obergrenze (am 2026-08-19 durch den
 * Deploy von Function 101 widerlegt, Lücke bis 2026-08-22 vollständig
 * geschlossen): `docs/runbooks/edge-function-kontingent.md` und `CLAUDE.md` §5.
 * Die Lehre bleibt: messen, nicht herleiten.
 *
 * ## Wie diese Liste entsteht
 *
 * Messung gegen das Live-Projekt (`RealSyncDynamicsLive`, eu-central-1) über
 * `supabase functions list` bzw. die Management-API. **Nicht** aus dem
 * Repository ableiten — die Existenz eines Verzeichnisses unter
 * `supabase/functions/` sagt nichts über Produktion aus.
 *
 * Bei jeder Neumessung: Liste ersetzen, `MEASURED_AT` und `MEASURED_COUNT`
 * mitziehen, `UNBACKED_CALLERS` durchsehen (siehe dort). Der beobachtete
 * Höchststand steigt nur bei einem höheren belegten Stand.
 */

/**
 * Der höchste Stand, der nachweislich gleichzeitig deployt war.
 *
 * Bewusst kein „Plan-Limit": Diese Zahl ist eine Beobachtung, keine Schranke.
 * Sie darf steigen, sobald jemand einen höheren Stand misst — und sie ist
 * kein Argument dafür, dass ein weiterer Deploy scheitern wird.
 */
export const EDGE_FUNCTIONS_OBSERVED_MAX = 200;

/** Datum der letzten Messung gegen das Live-Projekt. */
export const PRODUCTION_EDGE_FUNCTIONS_MEASURED_AT = '2026-12-12T10:25Z';

/** Anzahl aktiver Functions bei dieser Messung, getrennt vom historischen Höchststand. */
export const PRODUCTION_EDGE_FUNCTIONS_MEASURED_COUNT = 191;

/**
 * Die in Produktion aktiven Function-Slugs — alphabetisch, damit ein Diff
 * einer Neumessung lesbar bleibt.
 */
export const PRODUCTION_EDGE_FUNCTIONS: readonly string[] = [
  'add-auditor',
  'agent-change-evidence-webhook',
  'agent-os-runner',
  'agent-questions',
  'agent-scheduler',
  'ai-act-auto-classify',
  'ai-act-classify',
  'ai-act-risk-inventory',
  'ai-gateway',
  'ai-invoke',
  'ai-os-control',
  'api-audit',
  'api-gateway',
  'api-webhook-deliver',
  'appointment-book',
  'audit-claim',
  'audit-determinism-verify',
  'audit-drip-cron',
  'audit-monitor-cron',
  'audit-recheck-weekly',
  'audit-report-email',
  'audit-report-pdf',
  'auditor-engagement',
  'automation-callback',
  'automation-trigger',
  'automation-trigger-trial-webhook',
  'beta-enroll',
  'bot-chat',
  'bot-voice-enforcer',
  'bot-voice-webhook',
  'browser-action-log',
  'browser-execute',
  'bulk-scan',
  'business-metrics-cron',
  'c2pa-manifest-generate',
  'calculate-seo-metrics',
  'ceo-brief-pdf',
  'certification-readiness',
  'checkout-siteos-project',
  'checkout-website-rebuild',
  'classify-document',
  'cloudflare-deployer',
  'compliance-alert-trigger',
  'compliance-remediation-execute',
  'cookie-scan',
  'cookie-scan-deep',
  'create-trial-subscription',
  'daily-digest',
  'dashboard-digest-generate',
  'dashboard-intelligence',
  'email-auth-rescan',
  'email-delivery-webhook',
  'email-notify-send',
  'enterprise-ai-os-agent-runs-list',
  'enterprise-ai-os-agents-list',
  'enterprise-ai-os-agents-run',
  'enterprise-ai-os-discovery-intake',
  'enterprise-ai-os-discovery-pending',
  'enterprise-ai-os-evaluate',
  'enterprise-ai-os-feedback',
  'enterprise-ai-os-founding-access',
  'evidence-anchor',
  'evidence-export',
  'evidence-vault',
  'evidence-vault-export',
  'export-audit',
  'gdpr-audit',
  'gdpr-delete',
  'gdpr-export',
  'generate-certification-report',
  'generate-compliance-report',
  'generate-document',
  'governance-access',
  'governance-agent',
  'governance-agents-list',
  'governance-analytics-aggregator',
  'governance-analytics-export',
  'governance-approvals',
  'governance-connectors',
  'governance-deadline-monitor',
  'governance-decide',
  'governance-dpias',
  'governance-dsr',
  'governance-erasure-sweeper',
  'governance-incidents',
  'governance-ingest',
  'governance-keys',
  'governance-memory',
  'governance-monitoring-scheduler',
  'governance-remediate',
  'governance-resources',
  'governance-risk-escalate',
  'governance-risk-score',
  'governance-router',
  'governance-score-calculator',
  'governance-vendors',
  'governance-webhooks',
  'health',
  'hostinger-agent-brief',
  'integration-credentials',
  'invoice-email',
  'iso42001-control-detail',
  'iso42001-controls-library',
  'iso42001-evidence-vault',
  'iso42001-gap-analysis',
  'kodee',
  'kodee-advise',
  'kodee-diagnose',
  'kodee-onboard',
  'legal-embed',
  'legal-retrieve',
  'local-ai-runtime',
  'log-tool-run',
  'maintenance-schedule',
  'market-scanner',
  'marketing-event',
  'mcp-api-key-manager',
  'memory-confidence-trigger',
  'memory-decay-worker',
  'mfa-admin-reset',
  'mfa-recovery-redeem',
  'microsoft365-audit-sync',
  'microsoft365-connect',
  'newsletter-confirm',
  'newsletter-subscribe',
  'nis2-deadline-calculator',
  'oauth2-apps',
  'oauth2-token',
  'onboarding-orchestrator',
  'optimize-analyze',
  'optimize-execute',
  'order-intake',
  'partner-provision-tenant',
  'pitch-deck-pdf',
  'plans',
  'policy-packs',
  'provenance',
  'provision-tenant',
  'provision-voice-agent',
  'rebuild-website',
  'remediation-agent',
  'remediation-workflow',
  'sales-lead',
  'save-company-profile',
  'schedule-data-syncs',
  'scheduler',
  'scheduler-dispatch',
  'security-signal-ingest',
  'seo-dashboard-data',
  'share-dashboard',
  'shopify-callback',
  'shopify-install',
  'shopify-scan',
  'shopify-webhooks',
  'siteos',
  'skills',
  'social-orchestrator-persistence',
  'social-publisher-worker',
  'stripe-checkout',
  'stripe-checkout-verify',
  'stripe-meter-sync',
  'stripe-oauth-callback',
  'stripe-portal',
  'stripe-token-meter-sync',
  'stripe-webhook',
  'sub-processor-notify',
  'subscription-addons',
  'sync-ga-metrics',
  'sync-stripe-metrics',
  'telegram-channels',
  'telegram-webhook',
  'telemetry-ai-event',
  'tenant-audit',
  'tenant-branding-get',
  'tenant-branding-update',
  'tenant-invite',
  'tenant-members',
  'track-pageview',
  'train-forecast-models',
  'update-member-role',
  'usage-increment',
  'webhook-dispatcher',
  'webhook-retry-cron',
  'website-domain-manager',
  'website-maintenance-agent',
  'website-maintenance-daily-cron',
  'website-operations-agent',
  'welcome-email',
  'whatsapp-webhook',
  'workflow-callback',
  'workflow-trigger',
];

const PRODUCTION_SET = new Set(PRODUCTION_EDGE_FUNCTIONS);

/** Läuft dieser Slug in Produktion? Basis jeder Verfügbarkeitsanzeige. */
export function isEdgeFunctionInProduction(slug: string): boolean {
  return PRODUCTION_SET.has(slug);
}

/**
 * Was das Frontend aufruft, ohne dass es in Produktion existiert.
 *
 * Diese Liste ist bewusst **fest eingetragen und nicht berechnet**: Ein neuer
 * Eintrag entsteht nur, wenn jemand einen Knopf an eine Function hängt, die
 * es nicht gibt — und dann soll die CI rot werden, nicht die Liste wachsen.
 *
 * `test/backend/edge-function-contract.test.ts` prüft beide Richtungen:
 * kein unbekannter unbelegter Aufruf, und kein Eintrag hier, der inzwischen
 * deployt ist. Beides bricht den Test — der zweite Fall ist der schöne.
 *
 * Genau der schöne Fall trat mit der Neumessung vom 2026-08-23 ein: 19
 * Einträge (u. a. `website-domain-manager`, `bulk-scan`, das gesamte
 * SEO-Dashboard und die ISO-42001-Strecke) sind inzwischen deployt und
 * wurden hier entfernt. Übrig bleibt, was wirklich fehlt.
 */
export interface UnbackedCaller {
  /** Function-Slug, den das Frontend aufruft. */
  slug: string;
  /** Wo im UI das hängt — für den, der es abstellt. */
  surface: string;
  /** Erreichbar ohne Login? Öffentliche Sackgassen wiegen schwerer. */
  publicPath: boolean;
}

export const UNBACKED_CALLERS: readonly UnbackedCaller[] = [
  // Internes AI-OS: im Repo; Deploy nach Freigabe (Migration ai_os_action_log + Secret AI_OS_GITHUB_TOKEN).
  // Voice-Agent-Abo: im Repo; Deploy nach Freigabe (Migration 20261118120000,
  // Secrets STRIPE_PRICE_VOICE_<ID>, VOICE_CHECKOUT_ENABLED). Die Kaufseite zeigt
  // ohne Deploy einen Hinweis statt des Knopfs (isEdgeFunctionInProduction).
  { slug: 'checkout-voice-agent', surface: '/voice/checkout/:offerId (nach Login, hinter VITE_VOICE_CHECKOUT_ENABLED)', publicPath: false },
];

const UNBACKED_SET = new Set(UNBACKED_CALLERS.map((c) => c.slug));

/**
 * Bekannt unbelegt? Bewusst getrennt von `!isEdgeFunctionInProduction()`:
 * „nicht in Produktion" ist eine Messung, „bekannt unbelegt" eine
 * Entscheidung, die jemand getroffen und hier hinterlegt hat.
 */
export function isKnownUnbacked(slug: string): boolean {
  return UNBACKED_SET.has(slug);
}
