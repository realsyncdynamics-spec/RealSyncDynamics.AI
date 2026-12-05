// website-operations-agent — AI-powered website creation orchestrator
// Generates professional websites from industry + company info via ai-gateway (EU-lokaler Provider, M1 CP-03)
//
// POST /functions/v1/website-operations-agent
// Body: { tenant_id, industry, company_name, description?, services?, images?, style_preferences?, existing_html? }
//
// Workflow:
//   1. Validate input + match template
//   2. AI: Generate website structure (hero, sections, content)
//   3. AI: Generate HTML/CSS/SEO
//   4. Compliance: DSGVO + EU AI Act checks
//   5. Create website_projects entry
//   6. Return generated website + preview URL

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { corsHeaders, handleOptions, jsonResponse, jsonError } from '../_shared/gateway.ts';
import { withErrorHandling, generateRequestId, logOperation } from '../_shared/middleware.ts';
import { requireAuthAndTenant } from '../_shared/auth.ts';
import { type AiGatewayEdgeClient } from '../_shared/aiGateway/edgeClient.ts';
import { USER_MAX_TOKENS_CAP } from '../_shared/aiGateway/access.ts';
import {
  AI_GATEWAY_NOT_CONFIGURED_MESSAGE,
  bearerToken,
  callGateway,
  GatewayCallFailed,
  TENANT_GATEWAY_CLIENT_TIMEOUT_MS,
  TENANT_GATEWAY_PROVIDER_TIMEOUT_MS,
  tenantGatewayClient,
} from '../_shared/aiGateway/tenantGateway.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SRK = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const admin = createClient(SUPABASE_URL, SRK, { auth: { persistSession: false } });

interface WebsiteGenerationRequest {
  tenant_id: string;
  industry: string;
  company_name: string;
  description?: string;
  services?: string[];
  images?: string[];
  contact_email?: string;
  contact_phone?: string;
  style_preferences?: {
    colors?: { primary?: string; secondary?: string };
    layout?: 'modern' | 'traditional' | 'minimal' | 'bold';
  };
  existing_html?: string;
}

interface GeneratedWebsite {
  /** Der persistierte Projektdatensatz — Quelle fuer die Oberflaeche. */
  project: Record<string, unknown> | null;
  project_id: string;
  html: string;
  css: string;
  sections: string[];
  seo_metadata: Record<string, unknown>;
  compliance_status: string;
  preview_url: string;
}

Deno.serve(async (req) => {
  const preflight = handleOptions(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return jsonError(405, 'BAD_REQUEST', 'POST only');
  }

  try {
    const body: WebsiteGenerationRequest = await req.json();

    // Validation
    if (!body.industry || !body.company_name) {
      return jsonError(400, 'INVALID_INPUT', 'industry, company_name required');
    }

    // 1. Wer ruft, und darf er fuer diesen Mandanten?
    //
    // Vorher stand hier nur eine Existenzpruefung ("verify tenant exists"):
    // jede existierende tenant_id aus dem Body wurde akzeptiert. Da diese
    // Function mit dem Default `verify_jwt = true` laeuft und der Anon-Key ein
    // gueltiges JWT ist, das im Frontend-Bundle liegt, konnte damit jeder
    // einen fremden Mandanten benennen — Provider-Kosten auf Betreiberrechnung
    // und `website_projects`-Zeilen unter fremdem Mandanten inklusive.
    //
    // `requireAuthAndTenant` ist der gemeinsame Resolver aus _shared/auth.ts,
    // den u. a. website-domain-manager schon nutzt. Existenz wird dabei nicht
    // mehr separat geprueft: eine Mitgliedschaft setzt den Mandanten voraus,
    // und ein 403 statt 404 verraet nebenbei nicht, welche Mandanten es gibt.
    //
    // Reihenfolge ist Absicht: Diese Pruefung steht vor der ersten
    // Datenbankabfrage, vor dem ersten Write und vor dem Provider-Aufruf.
    const auth = await requireAuthAndTenant(req, body.tenant_id);
    if (auth instanceof Response) return auth;
    const tenantId = auth.tenantId;

    // KI nur über den ai-gateway (M1 CP-03): Nutzer-JWT durchreichen, der
    // Gateway prüft Mitgliedschaft, PDP, Kontingent und schreibt Evidence.
    // Vor dem Projekt-Insert prüfen, damit ohne Gateway kein Entwurf entsteht.
    const gw = tenantGatewayClient(
      { kind: 'user', authToken: bearerToken(req.headers) },
      (name) => Deno.env.get(name),
      { timeoutMs: TENANT_GATEWAY_CLIENT_TIMEOUT_MS },
    );
    if (!gw.ok) {
      // Fehlende Secrets nur ins Log (Namen, keine Werte).
      console.error('[website-operations-agent] ai-gateway not available', gw.code, gw.missing);
      return jsonError(503, gw.code, AI_GATEWAY_NOT_CONFIGURED_MESSAGE);
    }

    // 2. Create website project entry
    const { data: project, error: projectErr } = await admin
      .from('website_projects')
      .insert({
        tenant_id: tenantId,
        name: body.company_name,
        industry: body.industry,
        description: body.description || null,
        status: 'draft',
        company_info: {
          name: body.company_name,
          description: body.description || '',
          contact_email: body.contact_email,
          contact_phone: body.contact_phone,
          images: body.images || [],
        },
        services: body.services?.map((s) => ({ name: s, description: '', icon: 'star' })) || [],
        configuration: {
          theme: body.style_preferences?.layout || 'modern',
          colors: body.style_preferences?.colors || {},
        },
      })
      .select('*')
      .single();

    if (projectErr || !project) {
      return jsonError(500, 'DB_INSERT', 'failed to create project');
    }

    // 3. Generate website using AI
    const website = await generateWebsiteWithAI(body, project.id, tenantId, gw.client);

    if (website.success === false) {
      // Fail closed. Vorher lief der Ablauf hier weiter, und zwar bis zum Ende:
      // Schritt 4 pruefte die Compliance gegen `website.html || ''`, Schritt 5
      // schrieb das Projekt mit `generated_html: undefined` auf
      // `status: 'preview'`, Schritt 6 legte ein Deployment-Log mit
      // `status: 'success'` und dem Titel "Website Generated" an. Der Aufrufer
      // bekam 200 mit leerem HTML. Ein ausgefallener Provider war damit von
      // einem geglueckten Lauf weder an der Antwort noch am Log zu
      // unterscheiden.
      await admin.from('deployment_logs').insert({
        project_id: project.id,
        tenant_id: tenantId,
        event_type: 'build',
        status: 'warning',
        title: 'AI Generation Warning',
        message: website.error,
        triggered_by: 'automation',
      });

      // Fehler des Gateway-Aufrufs (402 Kontingent, 403 Policy, 503
      // LOCAL_PROVIDER_UNREACHABLE, 504 Timeout) behalten Status und Code;
      // unvollständige/ungültige Ausgabe → 502 AI_OUTPUT_INCOMPLETE;
      // sonst wie bisher 502.
      const status = website.gatewayStatus ?? 502;
      return jsonError(status, website.gatewayCode ?? 'PROVIDER_UNAVAILABLE', website.error || 'ai generation failed');
    }

    // 4. Run compliance checks
    const complianceResult = await runComplianceChecks(
      website.html || '',
      project.id,
      tenantId,
      website.aiDisclosures || []
    );

    // 5. Store generated content — der Rueckgabewert ist der persistierte
    // Stand, nicht das, was wir zu schreiben glaubten. Die Oberflaeche zeigt
    // damit die Zeile, die auch nach einem Reload in der Datenbank steht.
    const { data: persisted, error: persistError } = await admin
      .from('website_projects')
      .update({
        status: 'preview',
        configuration: {
          ...project.configuration,
          generated_html: website.html,
          generated_css: website.css,
          sections: website.sections,
          seo_metadata: website.seo,
          ai_disclosures: website.aiDisclosures,
        },
        compliance_score: complianceResult.score,
        compliance_findings: complianceResult.findings,
      })
      .eq('id', project.id)
      .select('id, name, industry, status, compliance_score, preview_url, deployment_url, last_deployed_at, created_at')
      .single();

    // Scheitert das Speichern, ist nichts gebaut, was der Nutzer wiederfindet:
    // kein Erfolgs-Log, keine 200. Der Provider-Aufruf ist zu diesem Zeitpunkt
    // bereits bezahlt; das sagt die Fehlermeldung, damit ein Retry bewusst
    // passiert und nicht als stiller Doppelbezug.
    if (persistError || !persisted) {
      console.error('[website-operations-agent] persist failed', persistError);
      await admin.from('deployment_logs').insert({
        project_id: project.id,
        tenant_id: tenantId,
        event_type: 'build',
        status: 'failed',
        title: 'Website Generation Not Saved',
        message: 'Generated content could not be persisted',
        details: { error: persistError?.message ?? 'no row returned' },
        triggered_by: 'automation',
      });
      return jsonError(
        500,
        'DB_UPDATE',
        'website generated but could not be saved; the project remains a draft',
      );
    }

    // 6. Log deployment event
    await admin.from('deployment_logs').insert({
      project_id: project.id,
      tenant_id: tenantId,
      event_type: 'build',
      status: 'success',
      title: 'Website Generated',
      message: `Generated website for ${body.company_name}`,
      details: {
        sections: website.sections,
        compliance_score: complianceResult.score,
      },
      triggered_by: 'automation',
    });

    const response: GeneratedWebsite = {
      project: persisted,
      project_id: project.id,
      html: website.html || '',
      css: website.css || '',
      sections: website.sections,
      seo_metadata: website.seo,
      compliance_status: complianceResult.score >= 75 ? 'compliant' : 'review_needed',
      preview_url: `https://${project.id}.preview.realsyncdynamics.pages.dev`,
    };

    // `jsonResponse(body, status)` — Body zuerst. Der Dreher liess
    // `new Response(..., { status: <Objekt> })` werfen; der Erfolgsfall
    // landete im catch und antwortete 500, nachdem Projekt, Provider-Aufruf
    // und Erfolgs-Log bereits geschrieben waren. `jsonError` nimmt den
    // Status zuerst — daher die Verwechslung.
    return jsonResponse(response, 200);
  } catch (err) {
    console.error('Error in website-operations-agent:', err);
    return jsonError(500, 'INTERNAL_ERROR', err instanceof Error ? err.message : 'Unknown error');
  }
});

// ============================================================================
// AI Website Generation via ai-gateway
// ============================================================================

// Erfolg ist ein Literal: html/css existieren nur im Erfolgszweig, error nur
// im Fehlerzweig. Nach `website.success === false` mit Ausstieg ist
// `website` fuer den Rest des Handlers als Erfolg eingeengt.
type AIGenerationResult =
  | {
      success: true;
      html: string;
      css: string;
      sections: string[];
      seo: Record<string, unknown>;
      aiDisclosures: string[];
    }
  | {
      success: false;
      sections: string[];
      seo: Record<string, unknown>;
      aiDisclosures: string[];
      error: string;
      /** Status/Code einer Gateway-Ablehnung (4xx/5xx), sonst undefined. */
      gatewayStatus?: number;
      gatewayCode?: string;
    };

async function generateWebsiteWithAI(
  req: WebsiteGenerationRequest,
  projectId: string,
  tenantId: string,
  ai: AiGatewayEdgeClient,
): Promise<AIGenerationResult> {
  const industryTemplates: Record<string, string> = {
    'tattoo-studio': 'professional portfolio with gallery, artist profiles, and booking CTA',
    'handwerker': 'service showcase with project gallery and contact form',
    'dienstleister': 'service-focused with process explanation and testimonials',
    'einzelunternehmer': 'personal brand site with about section and services list',
  };

  const template = industryTemplates[req.industry] || 'professional business website';

  const prompt = `You are a professional web designer creating a website for a ${req.industry} business.

Company Details:
- Name: ${req.company_name}
- Description: ${req.description || 'Not provided'}
- Services: ${req.services?.join(', ') || 'Not specified'}
- Contact: ${req.contact_email || 'Not provided'}

Template Style: ${template}

Generate a complete, modern, mobile-responsive website. Return ONLY valid JSON (no markdown, no code blocks) with this exact structure:

{
  "html": "<html>...</html>",
  "css": "<style>...</style>",
  "sections": ["hero", "services", "about", ...],
  "seo": {
    "title": "...",
    "description": "...",
    "keywords": ["keyword1", "keyword2"]
  },
  "ai_disclosure": "This website was generated with AI assistance by RealSyncDynamics.AI"
}

Requirements:
1. HTML must be complete, valid, and self-contained
2. Include proper DSGVO placeholders (Privacy Policy, Impressum)
3. Add cookie consent banner code
4. Use semantic HTML5
5. Responsive design (mobile-first)
6. Accessibility (WCAG 2.1 AA)
7. CSS must be embedded in <style> tag
8. No external dependencies except fonts
9. Include JSON-LD schema for SEO
10. Include OG meta tags

Return ONLY the JSON object, nothing else.`;

  try {
    // Über den ai-gateway (M1 CP-03) statt direkt bei Anthropic.
    // max_tokens: Der Nutzerpfad klemmt serverseitig auf USER_MAX_TOKENS_CAP
    // (2048). Das höhere Limit (4096) gibt es nur für den App-Builder
    // (Feature app_builder_code + Entitlement siteos.builder) und den
    // Service-Pfad — beides wäre hier eine Umgehung. Deshalb fordern wir
    // ehrlich 2048 an; eine abgeschnittene Antwort ist kein gültiges JSON und
    // endet unten als 502 AI_OUTPUT_INCOMPLETE statt als halbe Website.
    // Höheres Limit für website_generation: Entscheidung D3 (PR #2523).
    const resp = await callGateway(() => ai.generate({
      tenant_id: tenantId,
      feature: 'website_generation',
      task_type: 'draft',
      model_profile: 'quality-local',
      max_tokens: USER_MAX_TOKENS_CAP,
      timeout_ms: TENANT_GATEWAY_PROVIDER_TIMEOUT_MS,
      input: prompt,
      metadata: { project_id: projectId },
    }));
    const content = typeof resp.output === 'string' ? resp.output : '';

    if (!content) {
      return {
        success: false,
        sections: [],
        seo: {},
        aiDisclosures: [],
        error: 'No content from ai-gateway',
      };
    }

    // Parse JSON response. Abgeschnittene Ausgabe (max_tokens erreicht) oder
    // fehlendes html → klare Ablehnung statt einer kaputten Website.
    const generated = parseGeneratedWebsite(content);
    if (!generated) {
      return {
        success: false,
        sections: [],
        seo: {},
        aiDisclosures: [],
        error: 'Die KI-Antwort war unvollständig oder kein gültiges JSON (mögliche Ursache: Ausgabegrenze von '
          + `${USER_MAX_TOKENS_CAP} Tokens erreicht). Es wurde keine Website erzeugt.`,
        gatewayStatus: 502,
        gatewayCode: 'AI_OUTPUT_INCOMPLETE',
      };
    }

    return {
      success: true,
      html: generated.html,
      css: generated.css,
      sections: generated.sections.length > 0 ? generated.sections : ['hero', 'services', 'contact'],
      seo: generated.seo,
      aiDisclosures: [generated.ai_disclosure],
    };
  } catch (err) {
    console.error('AI generation error:', err);
    return {
      success: false,
      sections: ['hero', 'services', 'contact'],
      seo: {},
      aiDisclosures: [],
      error: err instanceof Error ? err.message : 'Unknown error',
      ...(err instanceof GatewayCallFailed
        ? { gatewayStatus: err.failure.status, gatewayCode: err.failure.code }
        : {}),
    };
  }
}

interface AiWebsiteJson {
  html: string;
  css: string;
  sections: string[];
  seo: Record<string, unknown>;
  ai_disclosure: string;
}

/** null bei ungültigem/abgeschnittenem JSON oder fehlendem html. */
function parseGeneratedWebsite(content: string): AiWebsiteJson | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const g = parsed as Partial<AiWebsiteJson>;
  if (typeof g.html !== 'string' || g.html.trim() === '') return null;
  return {
    html: g.html,
    css: typeof g.css === 'string' ? g.css : '',
    sections: Array.isArray(g.sections) ? g.sections : [],
    seo: g.seo && typeof g.seo === 'object' ? g.seo : {},
    ai_disclosure: typeof g.ai_disclosure === 'string' ? g.ai_disclosure : '',
  };
}

// ============================================================================
// Compliance Checking (DSGVO + EU AI Act)
// ============================================================================

interface ComplianceResult {
  score: number;
  findings: Array<{
    category: string;
    severity: 'critical' | 'warning' | 'info';
    title: string;
    description: string;
  }>;
}

async function runComplianceChecks(
  html: string,
  projectId: string,
  tenantId: string,
  aiDisclosures: string[]
): Promise<ComplianceResult> {
  const findings: ComplianceResult['findings'] = [];
  let score = 100;

  // 1. Check for cookie consent
  if (!html.includes('cookie') && !html.includes('consent')) {
    findings.push({
      category: 'cookies',
      severity: 'critical',
      title: 'Cookie Consent Missing',
      description: 'Website must have cookie consent banner for DSGVO compliance',
    });
    score -= 20;
  }

  // 2. Check for privacy policy
  if (!html.includes('datenschutz') && !html.includes('privacy')) {
    findings.push({
      category: 'legal_pages',
      severity: 'critical',
      title: 'Privacy Policy Missing',
      description: 'Datenschutzerklärung (Privacy Policy) is required by DSGVO',
    });
    score -= 15;
  }

  // 3. Check for Impressum (legal requirement for German businesses)
  if (!html.includes('impressum') && !html.includes('legal')) {
    findings.push({
      category: 'legal_pages',
      severity: 'critical',
      title: 'Impressum Missing',
      description: 'German businesses must have Impressum (legal notice)',
    });
    score -= 15;
  }

  // 4. AI Disclosure
  if (!aiDisclosures.length) {
    findings.push({
      category: 'ai_disclosure',
      severity: 'warning',
      title: 'No AI Disclosure',
      description: 'EU AI Act requires disclosure that website was generated with AI',
    });
    score -= 10;
  }

  // 5. Tracking/Analytics
  if (html.includes('google-analytics') || html.includes('ga.js')) {
    findings.push({
      category: 'tracking',
      severity: 'warning',
      title: 'Analytics Tracking',
      description: 'External analytics require explicit consent under DSGVO',
    });
    score -= 5;
  }

  // 6. External resources
  const externalCount = (html.match(/https?:\/\/(?!realsyncdynamics)/gi) || []).length;
  if (externalCount > 5) {
    findings.push({
      category: 'external_resources',
      severity: 'info',
      title: `${externalCount} External Resources`,
      description: 'Many external resources may impact performance and privacy',
    });
    score -= 5;
  }

  // Store compliance report
  await admin.from('website_compliance_reports').insert({
    project_id: projectId,
    tenant_id: tenantId,
    report_type: 'full',
    overall_score: Math.max(0, score),
    dsgvo_score: Math.max(0, score - (findings.filter((f) => f.category !== 'ai_disclosure').length * 5)),
    eu_ai_act_score: aiDisclosures.length ? 85 : 50,
    findings: findings,
    status: score >= 75 ? 'compliant' : 'review_needed',
  });

  return {
    score: Math.max(0, score),
    findings,
  };
}
