// website-domain-manager — Handler (kein Deno, kein jsr). Getestet in
// test/edge/website-domain-manager.test.ts gegen In-Memory-Repo und
// injizierten Cloudflare-Client.
//
// P1-03: Eigene Domain fuer SYNC-Pages-Kundenseiten.
//
// POST /functions/v1/website-domain-manager
// Authorization: Bearer <Nutzer-JWT>
// Body: { action, project_id, domain, retry? }
//
// Ablauf (fail-closed):
//   1. Nutzer aus dem JWT (auth.getUser), sonst 401.
//   2. Projekt per service_role laden; der Mandant kommt AUS DEM PROJEKT,
//      nie aus dem Body (ein mitgeschicktes tenant_id wird ignoriert).
//   3. Mitgliedschaft im Projekt-Mandanten; kein Mitglied → 404 (kein
//      Existenz-Orakel), Rolle nicht owner/admin → 403.
//   4. Ohne CLOUDFLARE_API_TOKEN/CLOUDFLARE_ACCOUNT_ID → 503, nichts geschrieben.
//   5. Pages-Projekt nur aus `configuration.siteos_cloudflare_project_name`
//      (serverseitig von siteos/publish-preview gesetzt).
//
// Aktionen:
//   connect-domain     Domain anlegen (DB-Zeile beansprucht die Domain,
//                      dann Cloudflare). Scheitert Cloudflare, wird die Zeile
//                      wieder entfernt.
//   refresh-status     Status bei Cloudflare abfragen und speichern
//                      (Aliasse: validate-domain, check-ssl). retry=true stoesst
//                      die Pruefung bei Cloudflare neu an.
//   disconnect-domain  Erst bei Cloudflare entfernen, dann die Zeile loeschen.
//                      Scheitert Cloudflare, bleibt die Zeile stehen.
//
// „Verifiziert“ heisst ausschliesslich: Cloudflare meldet die Domain als
// aktiv. Ein oeffentlicher DNS-Lookup setzt nie einen Status.

import { buildCorsHeaders, handleOptions, jsonError, jsonResponse, methodNotAllowed } from '../_shared/gateway.ts';
import { readCappedText } from '../_shared/readCappedBody.ts';
import { CloudflareDomainError, type CloudflareDomainsClient } from './cloudflare-domains.ts';
import {
  dnsInstructions,
  mapCloudflareDomain,
  normalizeDomain,
  validateCustomDomain,
  type CloudflarePagesDomain,
  type DnsInstructions,
} from './domains.ts';
import type { DomainPatch, DomainRepo, DomainRow, ProjectRef } from './repo.ts';

export const DOMAIN_ADMIN_ROLES: ReadonlySet<string> = new Set(['owner', 'admin']);
export const BODY_MAX_BYTES = 4 * 1024;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type DomainAction = 'connect-domain' | 'refresh-status' | 'disconnect-domain';

const ACTIONS: Record<string, DomainAction> = {
  'connect-domain': 'connect-domain',
  'refresh-status': 'refresh-status',
  'validate-domain': 'refresh-status',
  'check-ssl': 'refresh-status',
  'disconnect-domain': 'disconnect-domain',
};

export interface DomainManagerDeps {
  /** Nutzer-ID aus dem verifizierten JWT oder null. */
  authenticate(req: Request): Promise<string | null>;
  repo: DomainRepo;
  /** null = Token/Konto fehlen → 503 (fail-closed). */
  cloudflare: CloudflareDomainsClient | null;
  now?: () => Date;
}

const cors = buildCorsHeaders('POST, OPTIONS');

export interface PublicDomain {
  id: string;
  domain: string;
  domain_type: string;
  cloudflare_status: string | null;
  ssl_status: string | null;
  verified: boolean;
  status_message: string | null;
  connected_at: string | null;
  last_checked_at: string | null;
}

function toPublic(row: DomainRow): PublicDomain {
  return {
    id: row.id,
    domain: row.domain,
    domain_type: row.domain_type,
    cloudflare_status: row.cloudflare_status,
    ssl_status: row.ssl_status,
    verified: row.cloudflare_status === 'active' && !!row.dns_validated_at,
    status_message: row.status_message,
    connected_at: row.connected_at,
    last_checked_at: row.last_checked_at,
  };
}

/** Status-Felder aus einer Cloudflare-Antwort; Verifikation nur bei „active“. */
export function statusPatch(cf: CloudflarePagesDomain | null, prev: DomainRow, now: Date): DomainPatch {
  const iso = now.toISOString();
  if (!cf) {
    return {
      cloudflare_status: 'failed',
      ssl_status: 'failed',
      dns_validated_at: null,
      last_checked_at: iso,
      status_message: 'Domain ist bei Cloudflare nicht (mehr) am Pages-Projekt hinterlegt.',
    };
  }
  const m = mapCloudflareDomain(cf);
  return {
    cloudflare_status: m.cloudflare_status,
    ssl_status: m.ssl_status,
    cloudflare_domain_id: typeof cf.id === 'string' && cf.id ? cf.id.slice(0, 64) : prev.cloudflare_domain_id,
    // Verifikation kann verloren gehen (DNS geaendert) → dann wieder null.
    dns_validated_at: m.verified ? (prev.dns_validated_at ?? iso) : null,
    connected_at: m.verified ? (prev.connected_at ?? iso) : prev.connected_at,
    last_checked_at: iso,
    status_message: m.status_message,
  };
}

function cfFailure(e: unknown): Response {
  if (e instanceof CloudflareDomainError) {
    const status = e.status === 400 || e.status === 409 ? 409 : 502;
    return jsonError(status, 'CLOUDFLARE_ERROR', `Cloudflare: ${e.message}`, cors);
  }
  return jsonError(502, 'CLOUDFLARE_ERROR', 'Cloudflare-Anfrage fehlgeschlagen', cors);
}

export async function handleDomainManager(req: Request, deps: DomainManagerDeps): Promise<Response> {
  const preflight = handleOptions(req, cors);
  if (preflight) return preflight;
  if (req.method !== 'POST') return methodNotAllowed(cors);

  const raw = await readCappedText(req, BODY_MAX_BYTES);
  if (!raw.ok) return jsonError(413, 'BODY_TOO_LARGE', `max ${BODY_MAX_BYTES} bytes`, cors);
  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw.text || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonError(400, 'BAD_REQUEST', 'invalid json', cors);
  }

  const action = ACTIONS[String(body.action ?? '')];
  if (!action) return jsonError(400, 'INVALID_ACTION', 'unknown action', cors);
  const projectId = String(body.project_id ?? '').trim();
  if (!UUID.test(projectId)) return jsonError(400, 'INVALID_INPUT', 'project_id required', cors);

  // 1. Identitaet ausschliesslich aus dem JWT.
  const userId = await deps.authenticate(req);
  if (!userId) return jsonError(401, 'UNAUTHORIZED', 'invalid or missing token', cors);

  // 2. Mandant aus dem Projekt, nie aus dem Body.
  const project = await deps.repo.getProject(projectId);
  if (!project) return jsonError(404, 'PROJECT_NOT_FOUND', 'project not found', cors);

  // 3. Mitgliedschaft + Rolle im Projekt-Mandanten.
  const role = await deps.repo.getMembershipRole(project.tenant_id, userId);
  if (!role) return jsonError(404, 'PROJECT_NOT_FOUND', 'project not found', cors);
  if (!DOMAIN_ADMIN_ROLES.has(role)) {
    return jsonError(403, 'FORBIDDEN', 'Nur Owner oder Admin duerfen Domains verwalten.', cors);
  }

  // 4. Ohne Cloudflare-Zugang nichts vortaeuschen und nichts schreiben.
  if (!deps.cloudflare) {
    return jsonError(
      503,
      'CLOUDFLARE_NOT_CONFIGURED',
      'Eigene Domains sind noch nicht freigeschaltet: Cloudflare-Zugang fehlt serverseitig. Es wurde nichts gespeichert.',
      cors,
    );
  }

  const now = deps.now ? deps.now() : new Date();
  const ctx = { deps, cf: deps.cloudflare, project, now };

  try {
    switch (action) {
      case 'connect-domain':
        return await connect(ctx, body.domain);
      case 'refresh-status':
        return await refresh(ctx, body.domain, body.retry === true);
      case 'disconnect-domain':
        return await disconnect(ctx, body.domain);
    }
  } catch (e) {
    if (e instanceof CloudflareDomainError) return cfFailure(e);
    throw e;
  }
  return jsonError(400, 'INVALID_ACTION', 'unknown action', cors);
}

interface Ctx {
  deps: DomainManagerDeps;
  cf: CloudflareDomainsClient;
  project: ProjectRef;
  now: Date;
}

async function pagesTarget(cf: CloudflareDomainsClient, pagesProject: string): Promise<string> {
  return (await cf.getProjectSubdomain(pagesProject)) ?? `${pagesProject}.pages.dev`;
}

function respond(row: DomainRow, dns: DnsInstructions | null, status = 200): Response {
  return jsonResponse({ ok: true, success: true, data: { domain: toPublic(row), dns } }, status, cors);
}

async function connect(ctx: Ctx, rawDomain: unknown): Promise<Response> {
  const check = validateCustomDomain(rawDomain);
  if (!check.ok) return jsonError(400, check.code, check.message, cors);
  const domain = check.domain;

  const pagesProject = ctx.project.pages_project_name;
  if (!pagesProject) {
    return jsonError(
      409,
      'PAGES_PROJECT_REQUIRED',
      'Fuer dieses Projekt gibt es noch keine veroeffentlichte Vorschau. Erst veroeffentlichen, dann die Domain verbinden.',
      cors,
    );
  }
  const target = await ctx.cf.getProjectSubdomain(pagesProject);
  if (!target) {
    return jsonError(409, 'PAGES_PROJECT_MISSING', 'Das Cloudflare-Pages-Projekt dieser Seite existiert nicht mehr.', cors);
  }

  const existing = await ctx.deps.repo.findDomain(domain);
  if (existing && existing.project_id !== ctx.project.id) {
    // Keine Auskunft, wem die Domain gehoert.
    return jsonError(409, 'DOMAIN_ALREADY_EXISTS', 'Diese Domain ist bereits verbunden.', cors);
  }
  if (existing && existing.cloudflare_pages_project) {
    // Idempotent: erneutes Verbinden derselben Domain = Status pruefen.
    return await refresh(ctx, domain, false);
  }

  // Altzeile ohne Cloudflare-Anbindung (vor P1-03 angelegt): wiederverwenden.
  let row: DomainRow;
  let fresh = false;
  if (existing) {
    row = existing;
  } else {
    const inserted = await ctx.deps.repo.insertDomain({
      project_id: ctx.project.id,
      tenant_id: ctx.project.tenant_id,
      domain,
      cloudflare_pages_project: pagesProject,
    });
    if (!inserted.ok) {
      return inserted.conflict
        ? jsonError(409, 'DOMAIN_ALREADY_EXISTS', 'Diese Domain ist bereits verbunden.', cors)
        : jsonError(500, 'DB_ERROR', 'Domain konnte nicht gespeichert werden.', cors);
    }
    row = inserted.row;
    fresh = true;
  }

  let cfDomain: CloudflarePagesDomain;
  try {
    cfDomain = await ctx.cf.addDomain(pagesProject, domain);
  } catch (e) {
    // Bereits am selben Projekt hinterlegt (z. B. Wiederholung nach Abbruch)?
    const already = await ctx.cf.getDomain(pagesProject, domain).catch(() => null);
    if (!already) {
      if (fresh) await ctx.deps.repo.deleteDomain(row.id);
      return cfFailure(e);
    }
    cfDomain = already;
  }

  const patch: DomainPatch = { ...statusPatch(cfDomain, row, ctx.now), cloudflare_pages_project: pagesProject };
  await ctx.deps.repo.updateDomain(row.id, patch);
  const updated: DomainRow = { ...row, ...patch };
  const txt = cfDomain.validation_data?.method === 'txt'
    ? { name: cfDomain.validation_data.txt_name ?? null, value: cfDomain.validation_data.txt_value ?? null }
    : null;
  return respond(updated, dnsInstructions(domain, target, txt), 201);
}

async function ownRow(ctx: Ctx, rawDomain: unknown): Promise<DomainRow | null> {
  const domain = normalizeDomain(rawDomain);
  if (!domain) return null;
  const row = await ctx.deps.repo.findDomain(domain);
  // Fremde Zeilen sind fuer diesen Aufruf nicht vorhanden.
  if (!row || row.project_id !== ctx.project.id || row.tenant_id !== ctx.project.tenant_id) return null;
  return row;
}

async function refresh(ctx: Ctx, rawDomain: unknown, retry: boolean): Promise<Response> {
  const row = await ownRow(ctx, rawDomain);
  if (!row) return jsonError(404, 'DOMAIN_NOT_FOUND', 'domain not found', cors);
  const pagesProject = row.cloudflare_pages_project ?? ctx.project.pages_project_name;
  if (!pagesProject) {
    return jsonError(409, 'PAGES_PROJECT_REQUIRED', 'Kein Cloudflare-Pages-Projekt zugeordnet.', cors);
  }
  const cfDomain = retry
    ? await ctx.cf.retryDomain(pagesProject, row.domain)
    : await ctx.cf.getDomain(pagesProject, row.domain);
  const patch = statusPatch(cfDomain, row, ctx.now);
  await ctx.deps.repo.updateDomain(row.id, patch);
  const updated: DomainRow = { ...row, ...patch };
  const txt = cfDomain?.validation_data?.method === 'txt'
    ? { name: cfDomain.validation_data.txt_name ?? null, value: cfDomain.validation_data.txt_value ?? null }
    : null;
  return respond(updated, dnsInstructions(row.domain, await pagesTarget(ctx.cf, pagesProject), txt));
}

async function disconnect(ctx: Ctx, rawDomain: unknown): Promise<Response> {
  const row = await ownRow(ctx, rawDomain);
  if (!row) return jsonError(404, 'DOMAIN_NOT_FOUND', 'domain not found', cors);
  let removedAtCloudflare = false;
  if (row.cloudflare_pages_project) {
    // Erst Cloudflare, dann DB: scheitert Cloudflare, bleibt die Zeile als
    // Nachweis stehen (keine verwaiste Domain am Pages-Projekt).
    removedAtCloudflare = await ctx.cf.deleteDomain(row.cloudflare_pages_project, row.domain);
  }
  await ctx.deps.repo.deleteDomain(row.id);
  return jsonResponse(
    { ok: true, success: true, data: { domain: row.domain, status: 'removed', cloudflare_removed: removedAtCloudflare } },
    200,
    cors,
  );
}
