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
// Löschkonzept (P1-09): 20261207191500_site_inquiry_retention.sql — Frist je
// Eingang (nur Owner/Admin, DB-CHECK), delete_after serverseitig, Löschungen
// im Prüfpfad (runtime_events) ohne Inhalte; Zeitplan 20261207191600.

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
  // retention_days null: Spalte noch nicht vorhanden (Migration 20261207191500
  // nicht angewendet) — dann gilt der DB-Default 180 Tage, Wahl nicht möglich.
  binding: { id: string; enabled: boolean; retention_days: number | null } | null;
}

export interface SiteInquiryRetentionStatus {
  /** true nur, wenn der pg_cron-Job serverseitig registriert und aktiv ist. */
  autoPurgeScheduled: boolean;
  schedule: string | null;
  lastRunStatus: string | null;
  lastRunAt: string | null;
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

const EXPORT_PAGE_SIZE = 1000;

/**
 * Alle lesbaren Anfragen des Mandanten für den Export (seitenweise).
 * RLS begrenzt auf Mitglieder des Mandanten; `ip_hash` ist nicht lesbar.
 */
export async function listAllSiteInquiries(tenantId: string): Promise<SiteInquiry[]> {
  const sb = getSupabase();
  const all: SiteInquiry[] = [];
  for (let from = 0; ; from += EXPORT_PAGE_SIZE) {
    const { data, error } = await sb
      .from('site_inquiries')
      .select(INQUIRY_COLUMNS)
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, from + EXPORT_PAGE_SIZE - 1);
    if (error) throw new Error(`listAllSiteInquiries: ${error.message}`);
    const page = (data ?? []) as SiteInquiry[];
    all.push(...page);
    if (page.length < EXPORT_PAGE_SIZE) return all;
  }
}

/**
 * Ob der tägliche Löschlauf serverseitig eingeplant ist. Bei Fehlern (z. B.
 * Migration noch nicht angewendet) gilt: nicht eingeplant — die Oberfläche
 * behauptet „automatisch“ nur bei positivem Befund.
 */
export async function getSiteInquiryRetentionStatus(): Promise<SiteInquiryRetentionStatus> {
  const off: SiteInquiryRetentionStatus = { autoPurgeScheduled: false, schedule: null, lastRunStatus: null, lastRunAt: null };
  try {
    const sb = getSupabase();
    const { data, error } = await sb.rpc('site_inquiry_retention_status');
    if (error) return off;
    const row = (Array.isArray(data) ? data[0] : data) as
      | { auto_purge_scheduled?: boolean; schedule?: string | null; last_run_status?: string | null; last_run_at?: string | null }
      | undefined;
    if (!row || row.auto_purge_scheduled !== true) return off;
    return {
      autoPurgeScheduled: true,
      schedule: row.schedule ?? null,
      lastRunStatus: row.last_run_status ?? null,
      lastRunAt: row.last_run_at ?? null,
    };
  } catch {
    return off;
  }
}

/**
 * Setzt die Aufbewahrungsfrist eines Eingangs. Erlaubte Werte und die
 * Berechtigung (nur Owner/Admin) prüft die Datenbank; trifft RLS nicht, wird
 * nichts geändert — das melden wir als Fehler.
 */
export async function setSiteInboxRetention(tenantId: string, bindingId: string, days: number): Promise<void> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('site_inbox_bindings')
    .update({ retention_days: days })
    .eq('id', bindingId)
    .eq('tenant_id', tenantId)
    .select('id');
  if (error) throw new Error(`setSiteInboxRetention: ${error.message}`);
  if (!data || data.length === 0) throw new Error('setSiteInboxRetention: keine Berechtigung oder Eingang nicht gefunden');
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
  const [projects, bindingsWithRetention] = await Promise.all([
    sb.from('website_projects').select('id, name, status').eq('tenant_id', tenantId).order('created_at', { ascending: false }),
    sb.from('site_inbox_bindings').select('id, website_project_id, enabled, retention_days').eq('tenant_id', tenantId),
  ]);
  if (projects.error) throw new Error(`listSiteInboxProjects: ${projects.error.message}`);
  let bindings: { data: unknown[] | null; error: { message: string } | null } = bindingsWithRetention;
  if (bindings.error && /retention_days/.test(bindings.error.message)) {
    // Rückfall, solange die Fristen-Migration fehlt.
    bindings = await sb.from('site_inbox_bindings').select('id, website_project_id, enabled').eq('tenant_id', tenantId);
  }
  if (bindings.error) throw new Error(`listSiteInboxBindings: ${bindings.error.message}`);
  const byProject = new Map<string, { id: string; enabled: boolean; retention_days: number | null }>();
  for (const b of (bindings.data ?? []) as Array<{ id: string; website_project_id: string; enabled: boolean; retention_days?: number }>) {
    byProject.set(b.website_project_id, { id: b.id, enabled: b.enabled, retention_days: b.retention_days ?? null });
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
