// site-inbox — Datenzugriff (service_role). Nur hier wird supabase-js
// berührt; handler.ts kennt ausschließlich das Interface `SiteInboxRepo`.

export interface ResolvedSite {
  binding_id: string;
  tenant_id: string;
  website_project_id: string;
  deployment_url: string | null;
}

export interface NewInquiry {
  tenant_id: string;
  website_project_id: string;
  binding_id: string;
  form_ref: string;
  form_kind: 'contact-form' | 'booking';
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  message: string | null;
  preferred_slot: string | null;
  extra_fields: Record<string, string>;
  consent_at: string | null;
  consent_text: string | null;
  nonce: string | null;
  turnstile_verified: boolean;
}

export type InsertInquiryResult =
  | { ok: true; id: string }
  | { ok: false; reason: 'duplicate'; id: string }
  | { ok: false; reason: 'error'; message: string };

export interface SiteInboxRepo {
  /** public.resolve_site_inbox — fail-closed, null wenn nicht aktiv/live. */
  resolveSite(siteRef: string): Promise<ResolvedSite | null>;
  /**
   * Blueprint der zuletzt veröffentlichten Version des Projekts
   * (status = 'deployed', höchste Version), gebunden an den Mandanten.
   */
  loadPublishedBlueprint(tenantId: string, websiteProjectId: string): Promise<unknown | null>;
  /** Anfragen dieses Bindings seit `sinceIso` (DB-Rate-Limit). */
  countRecent(bindingId: string, sinceIso: string): Promise<number>;
  /** INSERT; bei 23505 auf (binding_id, nonce) die vorhandene Zeile. */
  insertInquiry(i: NewInquiry): Promise<InsertInquiryResult>;
}

// Minimaler Typ für den Supabase-Client, damit repo.ts ohne jsr-Import bleibt
// und vitest die Datei laden kann. index.ts übergibt den echten Client.
// deno-lint-ignore no-explicit-any
export type AdminClient = any;

export function createSupabaseRepo(admin: AdminClient): SiteInboxRepo {
  return {
    async resolveSite(siteRef) {
      const { data, error } = await admin.rpc('resolve_site_inbox', { p_site_ref: siteRef });
      if (error) throw new Error(`resolve_site_inbox: ${error.message}`);
      const row = Array.isArray(data) ? data[0] : data;
      if (!row || !row.tenant_id || !row.website_project_id || !row.binding_id) return null;
      return {
        binding_id: String(row.binding_id),
        tenant_id: String(row.tenant_id),
        website_project_id: String(row.website_project_id),
        deployment_url: typeof row.deployment_url === 'string' ? row.deployment_url : null,
      };
    },

    async loadPublishedBlueprint(tenantId, websiteProjectId) {
      const { data, error } = await admin
        .from('siteos_blueprints')
        .select('blueprint')
        .eq('tenant_id', tenantId)
        .eq('project_id', websiteProjectId)
        .eq('status', 'deployed')
        .order('version', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(`blueprint: ${error.message}`);
      return data?.blueprint ?? null;
    },

    async countRecent(bindingId, sinceIso) {
      const { count, error } = await admin
        .from('site_inquiries')
        .select('id', { count: 'exact', head: true })
        .eq('binding_id', bindingId)
        .gte('created_at', sinceIso);
      if (error) throw new Error(`count: ${error.message}`);
      return count ?? 0;
    },

    async insertInquiry(i) {
      const { data, error } = await admin
        .from('site_inquiries')
        .insert(i)
        .select('id')
        .single();
      if (!error && data?.id) return { ok: true, id: String(data.id) };
      if (error?.code === '23505' && i.nonce) {
        const { data: existing } = await admin
          .from('site_inquiries')
          .select('id')
          .eq('binding_id', i.binding_id)
          .eq('nonce', i.nonce)
          .maybeSingle();
        if (existing?.id) return { ok: false, reason: 'duplicate', id: String(existing.id) };
      }
      return { ok: false, reason: 'error', message: error?.message ?? 'insert failed' };
    },
  };
}
