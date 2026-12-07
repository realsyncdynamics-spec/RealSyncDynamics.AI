// website-domain-manager — Datenzugriff (service_role). Nur hier wird
// supabase-js beruehrt; handler.ts kennt ausschliesslich `DomainRepo`.
//
// Schreibrechte: Seit Migration 20261207170000 duerfen nur Server-Rollen
// (service_role/postgres/supabase_admin) Zeilen in public.website_domains
// anlegen, aendern oder loeschen. Mandantenmitglieder lesen per RLS.

export interface DomainRow {
  id: string;
  project_id: string;
  tenant_id: string;
  domain: string;
  domain_type: 'subdomain' | 'custom';
  cloudflare_status: string | null;
  ssl_status: string | null;
  cloudflare_pages_project: string | null;
  cloudflare_domain_id: string | null;
  dns_validated_at: string | null;
  connected_at: string | null;
  last_checked_at: string | null;
  status_message: string | null;
}

export interface ProjectRef {
  id: string;
  tenant_id: string;
  /**
   * Cloudflare-Pages-Projekt aus `configuration.siteos_cloudflare_project_name`
   * — gesetzt nur von siteos/publish-preview (service_role), fuer Mitglieder
   * durch den Trigger aus Migration 20261207153000 gesperrt.
   */
  pages_project_name: string | null;
}

export interface NewDomainRow {
  project_id: string;
  tenant_id: string;
  domain: string;
  cloudflare_pages_project: string;
}

export type DomainPatch = Partial<Pick<DomainRow,
  | 'cloudflare_status'
  | 'ssl_status'
  | 'cloudflare_domain_id'
  | 'dns_validated_at'
  | 'connected_at'
  | 'last_checked_at'
  | 'status_message'
  | 'cloudflare_pages_project'
>>;

export interface DomainRepo {
  getProject(projectId: string): Promise<ProjectRef | null>;
  /** Rolle des Nutzers im Mandanten oder null (kein Mitglied). */
  getMembershipRole(tenantId: string, userId: string): Promise<string | null>;
  /** Mandantenuebergreifend — `domain` ist UNIQUE. */
  findDomain(domain: string): Promise<DomainRow | null>;
  /** conflict = Domain bereits vergeben (UNIQUE-Verletzung). */
  insertDomain(row: NewDomainRow): Promise<{ ok: true; row: DomainRow } | { ok: false; conflict: boolean }>;
  updateDomain(id: string, patch: DomainPatch): Promise<void>;
  deleteDomain(id: string): Promise<void>;
}

const DOMAIN_COLUMNS =
  'id, project_id, tenant_id, domain, domain_type, cloudflare_status, ssl_status, cloudflare_pages_project, cloudflare_domain_id, dns_validated_at, connected_at, last_checked_at, status_message';

// Minimaler Typ, damit repo.ts ohne jsr-Import bleibt (vitest-importierbar).
// deno-lint-ignore no-explicit-any
export type AdminClient = any;

export function pagesProjectFromConfiguration(configuration: unknown): string | null {
  if (!configuration || typeof configuration !== 'object' || Array.isArray(configuration)) return null;
  const v = (configuration as Record<string, unknown>).siteos_cloudflare_project_name;
  return typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,57}$/.test(v) ? v : null;
}

export function createSupabaseDomainRepo(admin: AdminClient): DomainRepo {
  return {
    async getProject(projectId) {
      const { data, error } = await admin
        .from('website_projects')
        .select('id, tenant_id, configuration')
        .eq('id', projectId)
        .maybeSingle();
      if (error) throw new Error(`website_projects: ${error.message}`);
      if (!data) return null;
      return {
        id: String(data.id),
        tenant_id: String(data.tenant_id),
        pages_project_name: pagesProjectFromConfiguration(data.configuration),
      };
    },

    async getMembershipRole(tenantId, userId) {
      const { data, error } = await admin
        .from('memberships')
        .select('role')
        .eq('tenant_id', tenantId)
        .eq('user_id', userId)
        .maybeSingle();
      if (error) throw new Error(`memberships: ${error.message}`);
      return data && typeof data.role === 'string' ? data.role : null;
    },

    async findDomain(domain) {
      const { data, error } = await admin
        .from('website_domains')
        .select(DOMAIN_COLUMNS)
        .eq('domain', domain)
        .maybeSingle();
      if (error) throw new Error(`website_domains: ${error.message}`);
      return (data as DomainRow | null) ?? null;
    },

    async insertDomain(row) {
      const { data, error } = await admin
        .from('website_domains')
        .insert({
          project_id: row.project_id,
          tenant_id: row.tenant_id,
          domain: row.domain,
          domain_type: 'custom',
          cloudflare_status: 'pending',
          ssl_status: 'pending',
          cloudflare_pages_project: row.cloudflare_pages_project,
          is_active: true,
          is_primary: false,
        })
        .select(DOMAIN_COLUMNS)
        .single();
      if (error || !data) return { ok: false, conflict: error?.code === '23505' };
      return { ok: true, row: data as DomainRow };
    },

    async updateDomain(id, patch) {
      const { error } = await admin.from('website_domains').update(patch).eq('id', id);
      if (error) throw new Error(`website_domains: ${error.message}`);
    },

    async deleteDomain(id) {
      const { error } = await admin.from('website_domains').delete().eq('id', id);
      if (error) throw new Error(`website_domains: ${error.message}`);
    },
  };
}
