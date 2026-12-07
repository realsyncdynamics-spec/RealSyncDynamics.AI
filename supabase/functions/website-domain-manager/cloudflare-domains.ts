// website-domain-manager — Cloudflare Pages Custom Domains API (Transport).
//
// Endpunkte (Cloudflare API v4, Konto-Ebene):
//   POST   /accounts/{account}/pages/projects/{project}/domains          { name }
//   GET    /accounts/{account}/pages/projects/{project}/domains/{domain}
//   PATCH  /accounts/{account}/pages/projects/{project}/domains/{domain} (Pruefung neu anstossen)
//   DELETE /accounts/{account}/pages/projects/{project}/domains/{domain}
//   GET    /accounts/{account}/pages/projects/{project}                  (subdomain = CNAME-Ziel)
//
// Benoetigtes Token-Recht: Account → Cloudflare Pages → Edit.
// Kein Deno, kein jsr: vitest-importierbar; `fetch` ist injizierbar.
// Der Token wird nie geloggt und nie in Fehlermeldungen uebernommen.

import type { CloudflarePagesDomain } from './domains.ts';

export const CF_API_BASE = 'https://api.cloudflare.com/client/v4';

export class CloudflareDomainError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'CloudflareDomainError';
    this.status = status;
    this.code = code;
  }
}

export interface CloudflareDomainsClient {
  /** Produktionsadresse des Pages-Projekts (`<projekt>.pages.dev`) oder null, wenn es nicht existiert. */
  getProjectSubdomain(projectName: string): Promise<string | null>;
  addDomain(projectName: string, domain: string): Promise<CloudflarePagesDomain>;
  /** null, wenn die Domain am Projekt nicht (mehr) existiert. */
  getDomain(projectName: string, domain: string): Promise<CloudflarePagesDomain | null>;
  retryDomain(projectName: string, domain: string): Promise<CloudflarePagesDomain | null>;
  /** true = entfernt, false = war nicht vorhanden. */
  deleteDomain(projectName: string, domain: string): Promise<boolean>;
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

interface Envelope<T> {
  success?: boolean;
  result?: T;
  errors?: Array<{ code?: number; message?: string }>;
}

/**
 * Liefert null, wenn Token oder Konto fehlen — der Aufrufer antwortet dann
 * fail-closed mit CLOUDFLARE_NOT_CONFIGURED und schreibt nichts.
 */
export function createCloudflareDomainsClient(
  accountId: string,
  apiToken: string,
  fetchImpl: FetchLike = fetch,
): CloudflareDomainsClient | null {
  if (!accountId || !apiToken) return null;
  const base = `${CF_API_BASE}/accounts/${encodeURIComponent(accountId)}/pages/projects`;

  async function request<T>(path: string, init: RequestInit, allowNotFound: boolean): Promise<T | null> {
    let res: Response;
    try {
      res = await fetchImpl(`${base}${path}`, {
        ...init,
        headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new CloudflareDomainError(502, 'CLOUDFLARE_UNREACHABLE', 'Cloudflare ist nicht erreichbar');
    }
    let body: Envelope<T> = {};
    try {
      body = (await res.json()) as Envelope<T>;
    } catch {
      body = {};
    }
    if (allowNotFound && res.status === 404) return null;
    if (!res.ok || body.success !== true) {
      const first = body.errors?.[0];
      throw new CloudflareDomainError(
        res.status || 502,
        first?.code ? `CLOUDFLARE_${first.code}` : 'CLOUDFLARE_API_ERROR',
        (first?.message || 'Cloudflare-Anfrage fehlgeschlagen').slice(0, 300),
      );
    }
    return (body.result ?? null) as T | null;
  }

  const p = (projectName: string) => `/${encodeURIComponent(projectName)}`;
  const d = (domain: string) => `/domains/${encodeURIComponent(domain)}`;

  return {
    async getProjectSubdomain(projectName) {
      const project = await request<{ subdomain?: string | null; name?: string }>(p(projectName), { method: 'GET' }, true);
      if (!project) return null;
      const sub = typeof project.subdomain === 'string' && project.subdomain ? project.subdomain : `${projectName}.pages.dev`;
      return sub.toLowerCase();
    },
    async addDomain(projectName, domain) {
      const r = await request<CloudflarePagesDomain>(`${p(projectName)}/domains`, {
        method: 'POST',
        body: JSON.stringify({ name: domain }),
      }, false);
      if (!r) throw new CloudflareDomainError(502, 'CLOUDFLARE_BAD_RESPONSE', 'Cloudflare lieferte keine Domain zurueck');
      return r;
    },
    async getDomain(projectName, domain) {
      return await request<CloudflarePagesDomain>(`${p(projectName)}${d(domain)}`, { method: 'GET' }, true);
    },
    async retryDomain(projectName, domain) {
      return await request<CloudflarePagesDomain>(`${p(projectName)}${d(domain)}`, { method: 'PATCH' }, true);
    },
    async deleteDomain(projectName, domain) {
      let res: Response;
      try {
        res = await fetchImpl(`${base}${p(projectName)}${d(domain)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${apiToken}` },
          signal: AbortSignal.timeout(10_000),
        });
      } catch {
        throw new CloudflareDomainError(502, 'CLOUDFLARE_UNREACHABLE', 'Cloudflare ist nicht erreichbar');
      }
      if (res.status === 404) return false;
      let body: Envelope<unknown> = {};
      try {
        body = (await res.json()) as Envelope<unknown>;
      } catch {
        body = {};
      }
      if (!res.ok || body.success !== true) {
        const first = body.errors?.[0];
        throw new CloudflareDomainError(
          res.status || 502,
          first?.code ? `CLOUDFLARE_${first.code}` : 'CLOUDFLARE_API_ERROR',
          (first?.message || 'Cloudflare-Anfrage fehlgeschlagen').slice(0, 300),
        );
      }
      return true;
    },
  };
}
