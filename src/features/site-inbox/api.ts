// Datenschicht der Anfragen-Inbox (P1-01, SYNC Pages).
//
// Lesen läuft direkt über PostgREST; RLS erzwingt die Mandantentrennung
// (`is_tenant_member`). Anfragen werden ausschließlich von der öffentlichen
// Edge Function `site-inbox` (service_role) geschrieben — hier gelesen und,
// nur von Owner/Admin (RLS `site_inquiries admin-delete`), einzeln gelöscht.
// Bindings anlegen/schalten dürfen laut RLS nur Owner/Admin; `site_ref`
// erzeugt der DB-Trigger, nie der Client.
//
// Migration: supabase/migrations/20261207150500_site_inbox.sql.

import { getSupabase } from '../../lib/supabase';

export interface SiteInquiry {
  id: string;
  website_project_id: string;
  form_kind: 'contact-form' | 'booking';
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  message: string | null;
  preferred_slot: string | null;
  extra_fields: Record<string, string>;
  consent_at: string | null;
  created_at: string;
  delete_after: string;
}

export interface SiteInboxProject {
  id: string;
  name: string;
  status: string;
  binding: { id: string; enabled: boolean } | null;
}

/**
 * Art der Anfrage für die Liste. Preisrechner-Anfragen (MA-01) liegen als
 * `contact-form` in derselben Tabelle; erkennbar am serverseitig berechneten
 * `richtpreis` (site-inbox schreibt ihn nur für `price-calculator`-Blöcke).
 */
export function inquiryKindLabel(q: Pick<SiteInquiry, 'form_kind' | 'extra_fields'>): string {
  if (q.form_kind === 'booking') return 'Terminwunsch';
  if (q.extra_fields && typeof q.extra_fields.richtpreis === 'string') return 'Preisanfrage';
  return 'Kontakt';
}

const INQUIRY_COLUMNS =
  'id, website_project_id, form_kind, contact_name, contact_email, contact_phone, message, preferred_slot, extra_fields, consent_at, created_at, delete_after';

export async function listSiteInquiries(tenantId: string, limit = 100): Promise<SiteInquiry[]> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('site_inquiries')
    .select(INQUIRY_COLUMNS)
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(`listSiteInquiries: ${error.message}`);
  return (data ?? []) as SiteInquiry[];
}

/**
 * Löscht eine einzelne Anfrage (DSGVO Art. 17). RLS lässt das nur Owner/Admin
 * des Mandanten zu; trifft die Policy nicht, wird nichts gelöscht — das
 * melden wir als Fehler statt als Erfolg.
 */
export async function deleteSiteInquiry(tenantId: string, inquiryId: string): Promise<void> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('site_inquiries')
    .delete()
    .eq('id', inquiryId)
    .eq('tenant_id', tenantId)
    .select('id');
  if (error) throw new Error(`deleteSiteInquiry: ${error.message}`);
  if (!data || data.length === 0) throw new Error('deleteSiteInquiry: keine Berechtigung oder Anfrage nicht gefunden');
}

export async function listSiteInboxProjects(tenantId: string): Promise<SiteInboxProject[]> {
  const sb = getSupabase();
  const [projects, bindings] = await Promise.all([
    sb.from('website_projects').select('id, name, status').eq('tenant_id', tenantId).order('created_at', { ascending: false }),
    sb.from('site_inbox_bindings').select('id, website_project_id, enabled').eq('tenant_id', tenantId),
  ]);
  if (projects.error) throw new Error(`listSiteInboxProjects: ${projects.error.message}`);
  if (bindings.error) throw new Error(`listSiteInboxBindings: ${bindings.error.message}`);
  const byProject = new Map<string, { id: string; enabled: boolean }>();
  for (const b of (bindings.data ?? []) as Array<{ id: string; website_project_id: string; enabled: boolean }>) {
    byProject.set(b.website_project_id, { id: b.id, enabled: b.enabled });
  }
  return ((projects.data ?? []) as Array<{ id: string; name: string; status: string }>).map((p) => ({
    id: p.id,
    name: p.name,
    status: p.status,
    binding: byProject.get(p.id) ?? null,
  }));
}

/** Legt das Binding an (deaktiviert ist der DB-Default) oder schaltet es. */
export async function setSiteInboxEnabled(
  tenantId: string,
  project: SiteInboxProject,
  enabled: boolean,
): Promise<void> {
  const sb = getSupabase();
  if (!project.binding) {
    const { error } = await sb
      .from('site_inbox_bindings')
      .insert({ tenant_id: tenantId, website_project_id: project.id, enabled });
    if (error) throw new Error(`setSiteInboxEnabled: ${error.message}`);
    return;
  }
  const { error } = await sb
    .from('site_inbox_bindings')
    .update({ enabled })
    .eq('id', project.binding.id)
    .eq('tenant_id', tenantId);
  if (error) throw new Error(`setSiteInboxEnabled: ${error.message}`);
}
