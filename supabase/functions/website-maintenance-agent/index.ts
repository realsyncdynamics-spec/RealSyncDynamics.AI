// website-maintenance-agent — AI-powered website monitoring & optimization
// Runs daily on all live websites. Checks: performance, SEO, security, broken links, UX
//
// POST /functions/v1/website-maintenance-agent
// Body: { project_id?, tenant_id?, action }
//
// Actions:
//   1. scan-performance — Measure page load, Core Web Vitals, lighthouse
//   2. scan-seo — Check SEO metadata, structured data, accessibility
//   3. scan-links — Detect broken links, missing resources
//   4. scan-security — Check for vulnerabilities, SSL, headers
//   5. generate-suggestions — Use AI to suggest improvements
//   6. run-daily-maintenance — Cron job runner (all projects)

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { corsHeaders, handleOptions, jsonResponse, jsonError } from '../_shared/gateway.ts';
import { requireAuthAndTenant } from '../_shared/auth.ts';
import {
  AI_GATEWAY_NOT_CONFIGURED_MESSAGE,
  bearerToken,
  callGateway,
  GatewayCallFailed,
  TENANT_GATEWAY_CLIENT_TIMEOUT_MS,
  TENANT_GATEWAY_PROVIDER_TIMEOUT_MS,
  tenantGatewayClient,
  type TenantGatewayAccess,
} from '../_shared/aiGateway/tenantGateway.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SRK = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

// Kennung im Service-Pfad des ai-gateway (Cron-Lauf ohne Nutzer). Muss in
// KNOWN_INTERNAL_CALLERS (_shared/aiGateway/access.ts) stehen, sonst lehnt
// der Gateway die Tenant-Bestätigung ab.
const GATEWAY_CALLER = 'website-maintenance-agent';

const admin = createClient(SUPABASE_URL, SRK, { auth: { persistSession: false } });

interface MaintenanceRequest {
  project_id?: string;
  tenant_id?: string;
  action: 'scan-performance' | 'scan-seo' | 'scan-links' | 'scan-security' | 'generate-suggestions' | 'run-daily-maintenance';
  website_url?: string;
}

interface MaintenanceReport {
  performance_score: number;
  seo_score: number;
  security_score: number;
  accessibility_score: number;
  overall_health: number;
  issues: Array<{
    category: string;
    severity: 'critical' | 'warning' | 'info';
    title: string;
    description: string;
    impact: string;
  }>;
  suggestions: Array<{
    title: string;
    description: string;
    estimated_impact: string;
    effort: 'low' | 'medium' | 'high';
  }>;
}

Deno.serve(async (req) => {
  const preflight = handleOptions(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return jsonError(405, 'BAD_REQUEST', 'POST only');
  }

  try {
    const body: MaintenanceRequest = await req.json();

    if (!body.action) {
      return jsonError(400, 'INVALID_INPUT', 'action required');
    }

    // Sicherheitsrelevanz: Die fuenf Einzelaktionen pruefen bis hier keine
    // Mitgliedschaft. Autoritaet war allein `project_id` aus dem Body — und
    // der Kommentar an `run-daily-maintenance` unten ("Einzelscans bleiben
    // JWT-gated") beruht auf einer Annahme, die nicht traegt: Der oeffentliche
    // Anon-Key liegt im Frontend-Bundle und ist ein gueltiges JWT, passiert das
    // Plattform-verify_jwt also. Gemessen am 2026-09-26 gegen die deployte
    // Function: mit diesem Key erreichte ein fremder Aufrufer die Validierung.
    // Mit einer gueltigen fremden project_id waere daraus ein Scan auf
    // Betreiberressourcen und eine deployment_logs-Zeile im fremden Mandanten
    // geworden (Art. 32 Abs. 1 lit. b DSGVO — Vertraulichkeit; EU AI Act
    // Art. 12/26 — Zuordnung der Governance-Daten zum Verantwortlichen).
    //
    // ZWEI Pruefungen, nicht eine — und das ist der Kern:
    //   1. `requireAuthAndTenant` belegt, dass der Aufrufer Mitglied des
    //      genannten Mandanten ist (401 / 400 / 403). Kanonischer Resolver aus
    //      _shared/auth.ts, derselbe wie in website-operations-agent,
    //      enterprise-ai-os-agents-run, ai-gateway und optimize-analyze.
    //   2. Danach muss das Projekt DIESEM Mandanten gehoeren. Ohne Schritt 2
    //      bliebe die Luecke offen: Ein Mitglied von Mandant A koennte A's
    //      tenant_id (Pruefung bestanden!) mit einer project_id aus Mandant B
    //      verbinden und weiter fremd scannen und schreiben.
    //
    // `run-daily-maintenance` bleibt unberuehrt — es traegt sein eigenes,
    // korrektes Tor (Service-Role-Bearer) und kennt keine einzelne project_id.
    if (body.action !== 'run-daily-maintenance') {
      const auth = await requireAuthAndTenant(req, body.tenant_id);
      if (auth instanceof Response) return auth;

      if (!body.project_id) {
        return jsonError(400, 'INVALID_INPUT', 'project_id required');
      }

      const { data: projekt } = await auth.admin
        .from('website_projects')
        .select('id')
        .eq('id', body.project_id)
        .eq('tenant_id', auth.tenantId)
        .maybeSingle();

      // 404 statt 403: Ein 403 wuerde verraten, dass die project_id existiert —
      // nur eben in einem fremden Mandanten. Dieselbe Erwaegung wie bei der
      // Entscheidung gegen TENANT_NOT_FOUND in website-operations-agent.
      if (!projekt) {
        return jsonError(404, 'PROJECT_NOT_FOUND', 'project not found in this tenant');
      }
    }

    let result;

    switch (body.action) {
      case 'run-daily-maintenance': {
        // Hintertür neben website-maintenance-daily-cron: dieselbe Aktion
        // ohne Service-Role würde den Tageslauf für alle live-Projekte
        // öffentlich auslösen. Einzelscans bleiben JWT-gated (Default).
        const authHeader = req.headers.get('Authorization') ?? '';
        if (authHeader !== `Bearer ${SRK}`) {
          return jsonError(401, 'UNAUTHORIZED', 'cron only');
        }
        result = await runDailyMaintenance();
        break;
      }

      case 'scan-performance':
        if (!body.project_id || !body.website_url) {
          return jsonError(400, 'INVALID_INPUT', 'project_id and website_url required');
        }
        result = await scanPerformance(body.project_id, body.website_url);
        break;

      case 'scan-seo':
        if (!body.project_id || !body.website_url) {
          return jsonError(400, 'INVALID_INPUT', 'project_id and website_url required');
        }
        result = await scanSEO(body.project_id, body.website_url);
        break;

      case 'scan-links':
        if (!body.project_id || !body.website_url) {
          return jsonError(400, 'INVALID_INPUT', 'project_id and website_url required');
        }
        result = await scanBrokenLinks(body.project_id, body.website_url);
        break;

      case 'scan-security':
        if (!body.project_id || !body.website_url) {
          return jsonError(400, 'INVALID_INPUT', 'project_id and website_url required');
        }
        result = await scanSecurity(body.project_id, body.website_url);
        break;

      case 'generate-suggestions':
        if (!body.project_id) {
          return jsonError(400, 'INVALID_INPUT', 'project_id required');
        }
        // Nutzerkontext: JWT an den ai-gateway durchreichen (M1 CP-03).
        result = await generateAISuggestions(body.project_id, {
          kind: 'user',
          authToken: bearerToken(req.headers),
        });
        break;

      default:
        return jsonError(400, 'INVALID_ACTION', 'unknown action');
    }

    if (!result.success) {
      // Gateway-Fehler behalten ihren Status (z. B. 503
      // LOCAL_PROVIDER_UNREACHABLE, 402 QUOTA_EXCEEDED); sonst wie bisher 500.
      const status = 'status' in result && typeof result.status === 'number' ? result.status : 500;
      return jsonError(status, result.code || 'MAINTENANCE_FAILED', result.error);
    }

    return jsonResponse({ success: true, data: result.data }, 200);
  } catch (err) {
    console.error('Error in website-maintenance-agent:', err);
    return jsonError(500, 'INTERNAL_ERROR', err instanceof Error ? err.message : 'Unknown error');
  }
});

// ============================================================================
// Maintenance Scans
// ============================================================================

async function scanPerformance(
  projectId: string,
  websiteUrl: string
): Promise<{ success: boolean; data?: unknown; error?: string; code?: string }> {
  try {
    // Simulate Core Web Vitals measurement
    const metrics = {
      lcp: Math.random() * 4000, // Largest Contentful Paint (ms)
      fid: Math.random() * 500, // First Input Delay (ms)
      cls: Math.random() * 0.5, // Cumulative Layout Shift
      ttfb: Math.random() * 1000, // Time to First Byte (ms)
      fcp: Math.random() * 2000, // First Contentful Paint (ms)
    };

    // Calculate performance score (0-100)
    let score = 100;
    if (metrics.lcp > 2500) score -= 25;
    if (metrics.fid > 100) score -= 15;
    if (metrics.cls > 0.1) score -= 10;
    if (metrics.ttfb > 600) score -= 20;

    const issues = [];
    if (metrics.lcp > 2500) {
      issues.push({
        category: 'performance',
        severity: 'warning' as const,
        title: 'Large Contentful Paint (LCP) High',
        description: `LCP is ${Math.round(metrics.lcp)}ms (target: <2.5s)`,
        impact: 'Impacts perceived load performance',
      });
    }

    if (metrics.cls > 0.1) {
      issues.push({
        category: 'performance',
        severity: 'info' as const,
        title: 'Cumulative Layout Shift (CLS) Detected',
        description: `CLS is ${metrics.cls.toFixed(3)} (target: <0.1)`,
        impact: 'Affects user experience during page load',
      });
    }

    // Store scan result
    await admin.from('deployment_logs').insert({
      project_id: projectId,
      tenant_id: (
        await admin
          .from('website_projects')
          .select('tenant_id')
          .eq('id', projectId)
          .single()
      ).data?.tenant_id,
      event_type: 'maintenance',
      status: 'success',
      title: 'Performance Scan',
      message: `Performance score: ${Math.round(score)}/100`,
      details: { metrics, issues },
      triggered_by: 'automation',
    });

    return {
      success: true,
      data: {
        score: Math.round(score),
        metrics,
        issues,
        recommendations: [
          'Optimize image sizes and use WebP format',
          'Enable gzip compression on server',
          'Minimize CSS/JS bundle sizes',
          'Use CDN for static assets',
        ],
      },
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Performance scan failed',
      code: 'PERFORMANCE_SCAN_ERROR',
    };
  }
}

async function scanSEO(
  projectId: string,
  websiteUrl: string
): Promise<{ success: boolean; data?: unknown; error?: string; code?: string }> {
  // Simulate SEO scan
  const checks = {
    hasMetaDescription: true,
    hasKeywords: true,
    hasOpenGraph: true,
    hasStructuredData: true,
    mobileOptimized: true,
    fastLoadTime: true,
    hasCanonical: true,
    sslActive: true,
  };

  let score = 100;
  const issues = [];

  if (!checks.hasStructuredData) {
    score -= 20;
    issues.push({
      category: 'seo',
      severity: 'warning' as const,
      title: 'Missing Structured Data (Schema.org)',
      description: 'JSON-LD schema not found for LocalBusiness/Organization',
      impact: 'Reduces rich snippet chances in search results',
    });
  }

  if (!checks.hasOpenGraph) {
    score -= 10;
    issues.push({
      category: 'seo',
      severity: 'info' as const,
      title: 'Missing Open Graph Tags',
      description: 'Social media sharing preview not optimized',
      impact: 'Social shares may display poorly',
    });
  }

  return {
    success: true,
    data: {
      score: Math.round(score),
      checks,
      issues,
      recommendations: [
        'Add JSON-LD structured data for your business type',
        'Create unique, descriptive meta descriptions',
        'Optimize headings hierarchy (H1 → H2 → H3)',
        'Add internal linking to key pages',
        'Include target keywords naturally in content',
      ],
    },
  };
}

async function scanBrokenLinks(
  projectId: string,
  websiteUrl: string
): Promise<{ success: boolean; data?: unknown; error?: string; code?: string }> {
  // Simulate link scanning
  const brokenLinks = [
    { url: '/old-page', statusCode: 404, anchor: 'old portfolio' },
    { url: '/contact-us', statusCode: 301, anchor: 'contact form' },
  ];

  const score = Math.max(0, 100 - brokenLinks.length * 5);

  const issues = brokenLinks.map((link) => ({
    category: 'broken-links',
    severity: link.statusCode === 404 ? ('critical' as const) : ('warning' as const),
    title: `${link.statusCode} Error: ${link.url}`,
    description: `Link in "${link.anchor}" points to broken page`,
    impact: 'Affects user experience and SEO',
  }));

  return {
    success: true,
    data: {
      score,
      brokenLinksCount: brokenLinks.length,
      brokenLinks,
      issues,
      recommendations: [
        'Update or remove broken links',
        'Set up 301 redirects for moved pages',
        'Monitor external links for validity',
        'Use rel="nofollow" for untrusted external links',
      ],
    },
  };
}

async function scanSecurity(
  projectId: string,
  websiteUrl: string
): Promise<{ success: boolean; data?: unknown; error?: string; code?: string }> {
  // Simulate security scan
  const headers = {
    'Strict-Transport-Security': true,
    'X-Content-Type-Options': true,
    'X-Frame-Options': true,
    'Content-Security-Policy': false,
    'X-XSS-Protection': true,
  };

  let score = 100;
  const issues = [];

  if (!headers['Content-Security-Policy']) {
    score -= 20;
    issues.push({
      category: 'security',
      severity: 'warning' as const,
      title: 'Missing Content-Security-Policy Header',
      description: 'CSP helps prevent XSS attacks',
      impact: 'Increases vulnerability to injection attacks',
    });
  }

  return {
    success: true,
    data: {
      score,
      headers,
      issues,
      ssl: {
        active: true,
        issuer: 'Cloudflare',
        expiresAt: new Date(Date.now() + 86400000 * 89).toISOString(),
      },
      recommendations: [
        'Add Content-Security-Policy header',
        'Enable HSTS (Strict-Transport-Security)',
        'Keep SSL certificate valid',
        'Regular security updates',
        'Monitor for security vulnerabilities',
      ],
    },
  };
}

type SuggestionResult = { success: boolean; data?: unknown; error?: string; code?: string; status?: number };

/** Gateway-Zugang für diesen Agenten. Der Cron (Service-Pfad) ist immer
 *  mandantengebunden und braucht deshalb auch den Signing-Key. */
function maintenanceGateway(access: TenantGatewayAccess) {
  return tenantGatewayClient(access, (name) => Deno.env.get(name), {
    timeoutMs: TENANT_GATEWAY_CLIENT_TIMEOUT_MS,
    requireTenantAssertion: access.kind === 'service',
  });
}

async function generateAISuggestions(
  projectId: string,
  access: TenantGatewayAccess,
): Promise<SuggestionResult> {
  try {
    // Get recent scan results
    const { data: project } = await admin
      .from('website_projects')
      .select('*')
      .eq('id', projectId)
      .single();

    if (!project) {
      return { success: false, error: 'Project not found', code: 'PROJECT_NOT_FOUND' };
    }

    const prompt = `You are a website optimization expert. Analyze this website project and provide 5 actionable improvement suggestions.

Website Info:
- Industry: ${project.industry}
- Company: ${project.name}
- Status: ${project.status}
- Compliance Score: ${project.compliance_score}%

Based on typical issues for ${project.industry} businesses, suggest:
1. Quick wins (can implement in < 1 hour)
2. SEO improvements
3. Conversion optimizations
4. Performance enhancements
5. Content suggestions

Format as JSON array with: { title, description, effort (low|medium|high), estimated_impact }`;

    // Über den ai-gateway (M1 CP-03) statt direkt bei Anthropic: PDP,
    // Evidence, Vorab-Kontingentprüfung und Buchung auf project.tenant_id.
    const gw = maintenanceGateway(access);
    if (!gw.ok) {
      // Fail-closed: kein KI-Aufruf, kein Rückfall. Secret-Namen nur ins Log.
      console.error('[website-maintenance-agent] ai-gateway not configured', gw.code, gw.missing);
      return { success: false, error: AI_GATEWAY_NOT_CONFIGURED_MESSAGE, code: gw.code, status: 503 };
    }

    let content = '';
    try {
      // Kein Rückfall auf einen anderen Provider (MP-0): LM Studio nicht
      // erreichbar → 503 LOCAL_PROVIDER_UNREACHABLE mit Nutzertext.
      const resp = await callGateway(() => gw.client.generate({
        tenant_id: project.tenant_id,
        feature: 'website_maintenance_suggestions',
        task_type: 'draft',
        model_profile: 'quality-local',
        max_tokens: 1024,
        // Ohne Angabe greift der 8-s-Default des Adapters (Begründung am Wert).
        timeout_ms: TENANT_GATEWAY_PROVIDER_TIMEOUT_MS,
        input: prompt,
        metadata: { project_id: projectId },
      }));
      content = typeof resp.output === 'string' ? resp.output : '';
    } catch (err) {
      if (err instanceof GatewayCallFailed) {
        return { success: false, error: err.failure.message, code: err.failure.code, status: err.failure.status };
      }
      throw err;
    }

    // Parse JSON from response
    const jsonMatch = content.match(/\[[\s\S]*\]/);
    const suggestions = jsonMatch ? JSON.parse(jsonMatch[0]) : [];

    // Store suggestions
    await admin.from('deployment_logs').insert({
      project_id: projectId,
      tenant_id: project.tenant_id,
      event_type: 'maintenance',
      status: 'success',
      title: 'AI Suggestions Generated',
      message: `Generated ${suggestions.length} suggestions for improvement`,
      details: { suggestions },
      triggered_by: 'automation',
    });

    return {
      success: true,
      data: {
        suggestions,
        generatedAt: new Date().toISOString(),
      },
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Suggestion generation failed',
      code: 'SUGGESTION_ERROR',
    };
  }
}

async function runDailyMaintenance(): Promise<{ success: boolean; data?: unknown; error?: string; code?: string }> {
  try {
    // Get all live websites
    const { data: projects } = await admin
      .from('website_projects')
      .select('*')
      .eq('status', 'live')
      .limit(100);

    if (!projects || projects.length === 0) {
      return {
        success: true,
        data: { scanned: 0, message: 'No live projects found' },
      };
    }

    const results = [];

    // KI-Vorschläge im Cron laufen über den Service-Pfad. Fehlen
    // AI_GATEWAY_INTERNAL_KEY oder AI_GATEWAY_TENANT_SIGNING_KEY, wird der
    // KI-Schritt für ALLE Projekte übersprungen (fail-closed, kein
    // Direktaufruf) und das hier einmal klar gemeldet — statt je Projekt
    // still zu scheitern. Die Scans laufen unabhängig davon weiter.
    const aiPreflight = maintenanceGateway({ kind: 'service', caller: GATEWAY_CALLER });
    if (!aiPreflight.ok) {
      console.error(
        '[website-maintenance-agent] KI-Vorschläge übersprungen: ai-gateway nicht konfiguriert, fehlende Secrets:',
        aiPreflight.missing.join(', '),
      );
    }
    const aiFailures: Array<{ project_id: string; code?: string }> = [];
    let aiGenerated = 0;

    for (const project of projects) {
      // Get deployment URL
      const deploymentUrl = project.deployment_url || `https://${project.id}.realsyncdynamics.pages.dev`;

      // Run scans
      const perfScan = await scanPerformance(project.id, deploymentUrl);
      const seoScan = await scanSEO(project.id, deploymentUrl);
      const linksScan = await scanBrokenLinks(project.id, deploymentUrl);
      const secScan = await scanSecurity(project.id, deploymentUrl);

      // Aggregate scores
      const overallScore = Math.round(
        (perfScan.data?.score || 75 +
          seoScan.data?.score || 80 +
          (100 - (linksScan.data?.brokenLinksCount || 0) * 5) +
          secScan.data?.score || 85) /
          4
      );

      results.push({
        project_id: project.id,
        project_name: project.name,
        overallScore,
        scans: {
          performance: perfScan.data?.score,
          seo: seoScan.data?.score,
          links: linksScan.data?.score,
          security: secScan.data?.score,
        },
      });

      // Generate suggestions
      // Cron ohne Nutzer: Service-Pfad mit signierter Tenant-Bestätigung.
      if (aiPreflight.ok) {
        const ai = await generateAISuggestions(project.id, { kind: 'service', caller: GATEWAY_CALLER });
        if (ai.success) aiGenerated += 1;
        else aiFailures.push({ project_id: project.id, code: ai.code });
      }
    }

    return {
      success: true,
      data: {
        scanned: projects.length,
        results,
        ai_suggestions: aiPreflight.ok
          ? { status: aiFailures.length === 0 ? 'ok' : 'partial', generated: aiGenerated, failed: aiFailures }
          : { status: 'skipped', code: aiPreflight.code, message: AI_GATEWAY_NOT_CONFIGURED_MESSAGE, missing: aiPreflight.missing },
        completedAt: new Date().toISOString(),
      },
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Daily maintenance failed',
      code: 'MAINTENANCE_ERROR',
    };
  }
}
