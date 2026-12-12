// site-inbox — Datenzugriff (service_role). Nur hier wird supabase-js
// berührt; handler.ts kennt ausschließlich das Interface `SiteInboxRepo`.

export interface ResolvedSite {
  binding_id: string;
  tenant_id: string;
  website_project_id: string;
  deployment_url: string | null;
}

/**
 * Eingabe für public.submit_site_inquiry. Bewusst ohne tenant_id und
 * website_project_id: die RPC leitet beide aus dem Binding ab.
 */
export interface NewInquiry {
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
  /** Gesalzener IP-Hash (hex, 64) oder null — nie Klartext. */
  ip_hash: string | null;
}

/**
 * Ergebnis von public.submit_site_inquiry (Zählen + Einfügen atomar).
 * Mandant und Projekt bestimmt die RPC selbst aus dem Binding.
 */
export type SubmitInquiryResult =
  | { status: 'created'; id: string }
  | { status: 'duplicate'; id: string }
  | { status: 'not_found' }
  | { status: 'rate_limited'; scope: 'binding' | 'ip' }
  | { status: 'error'; message: string };

export interface SiteInboxRepo {
  /** public.resolve_site_inbox — fail-closed, null wenn nicht aktiv/live. */
  resolveSite(siteRef: string): Promise<ResolvedSite | null>;
  /**
   * Blueprint der zuletzt veröffentlichten Version des Projekts
   * (status = 'deployed', höchste Version), gebunden an den Mandanten.
   */
  loadPublishedBlueprint(tenantId: string, websiteProjectId: string): Promise<unknown | null>;
  /**
   * public.site_verified_custom_domains — von Cloudflare verifizierte
   * Kundendomains des Projekts (P1-03). Nur service_role; Status ist für
   * Mandantenmitglieder nicht schreibbar (Migration 20261207170000).
   */
  verifiedDomains(websiteProjectId: string): Promise<string[]>;
  /**
   * public.submit_site_inquiry — Rate-Limit je Binding und je IP-Hash,
   * Idempotenz über nonce und INSERT in EINER Transaktion (Advisory-Lock).
   */
  submitInquiry(i: NewInquiry): Promise<SubmitInquiryResult>;
}

/** Bildet eine Zeile der RPC auf das Ergebnis ab (fail-closed: Unbekanntes → error). */
export function mapSubmitRow(row: unknown): SubmitInquiryResult {
  const r = (row ?? {}) as { outcome?: unknown; inquiry_id?: unknown };
  const id = typeof r.inquiry_id === 'string' && r.inquiry_id ? r.inquiry_id : null;
  switch (r.outcome) {
    case 'created': return id ? { status: 'created', id } : { status: 'error', message: 'missing id' };
    case 'duplicate': return id ? { status: 'duplicate', id } : { status: 'error', message: 'missing id' };
    case 'not_found': return { status: 'not_found' };
    case 'rate_limited_binding': return { status: 'rate_limited', scope: 'binding' };
    case 'rate_limited_ip': return { status: 'rate_limited', scope: 'ip' };
    default: return { status: 'error', message: 'unexpected outcome' };
  }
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

    async verifiedDomains(websiteProjectId) {
      const { data, error } = await admin.rpc('site_verified_custom_domains', { p_website_project_id: websiteProjectId });
      if (error) throw new Error(`site_verified_custom_domains: ${error.message}`);
      const rows: unknown[] = Array.isArray(data) ? data : [];
      return rows
        .map((r) => (r && typeof r === 'object' ? (r as { domain?: unknown }).domain : r))
        .filter((d): d is string => typeof d === 'string');
    },

    async submitInquiry(i) {
      const { data, error } = await admin.rpc('submit_site_inquiry', {
        p_binding_id: i.binding_id,
        p_ip_hash: i.ip_hash,
        p_form_ref: i.form_ref,
        p_form_kind: i.form_kind,
        p_contact_name: i.contact_name,
        p_contact_email: i.contact_email,
        p_contact_phone: i.contact_phone,
        p_message: i.message,
        p_preferred_slot: i.preferred_slot,
        p_extra_fields: i.extra_fields,
        p_consent_at: i.consent_at,
        p_consent_text: i.consent_text,
        p_nonce: i.nonce,
        p_turnstile_verified: i.turnstile_verified,
      });
      if (error) return { status: 'error', message: error.message ?? 'submit failed' };
      return mapSubmitRow(Array.isArray(data) ? data[0] : data);
    },
  };
}
