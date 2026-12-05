/**
 * Compliance-Snapshot eines Mandanten — eine Quelle für `/app/compliance`
 * (ComplianceReportView) und das App Studio.
 *
 * Liest Assets, Policies, Events, Evidence, Framework-Controls und Mappings
 * über tenant-RLS, sortiert deterministisch, serialisiert als JSON und
 * berechnet den SHA-256 der Bytes. Der Hash belegt die Unversehrtheit genau
 * dieser Datei; Report-ID und Zeitstempel gehören dazu, ein neuer Export hat
 * daher einen eigenen Hash.
 */
import {
  fetchTenantEvents, fetchTenantAssets, fetchTenantPolicies,
  fetchTenantEvidence, fetchFrameworkControls, fetchTenantMappings,
  type DbGovernanceAsset, type DbGovernancePolicy, type DbGovernanceEvent,
  type DbGovernanceEvidence, type DbFrameworkControl, type DbAssetControlMapping,
} from './governanceApi';
import { getSupabase } from '../../lib/supabase';

export interface ComplianceReport {
  report_id: string;
  tenant_id: string;
  generated_at: string;
  generator: string;
  summary: {
    assets_total: number;
    policies_total: number;
    events_total: number;
    evidence_total: number;
    mappings_total: number;
    framework_controls_total: number;
    events_by_risk: Record<string, number>;
    events_by_action: Record<string, number>;
    approvals_pending: number;
  };
  assets: DbGovernanceAsset[];
  policies: DbGovernancePolicy[];
  events: DbGovernanceEvent[];
  evidence: DbGovernanceEvidence[];
  mappings: DbAssetControlMapping[];
  framework_controls: DbFrameworkControl[];
}

export interface BuiltComplianceReport {
  report: ComplianceReport;
  jsonText: string;
  hash: string;
  filename: string;
}

export async function buildComplianceReport(tenantId: string): Promise<BuiltComplianceReport> {
  const sb = getSupabase();
  const [
    assets, policies, events, evidence, controls, mappings,
    { count: pendingApprovalsCount },
  ] = await Promise.all([
    fetchTenantAssets(tenantId),
    fetchTenantPolicies(tenantId),
    fetchTenantEvents(tenantId, 5000),
    fetchTenantEvidence(tenantId, 5000),
    fetchFrameworkControls(),
    fetchTenantMappings(tenantId),
    sb.from('governance_approvals')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId).eq('status', 'pending'),
  ]);

  // Deterministische Reihenfolge: gleicher Datenstand → gleiche Anordnung.
  const sortById = <T extends { id: string }>(a: T, b: T) => a.id.localeCompare(b.id);
  const assetsSorted = [...assets].sort(sortById);
  const policiesSorted = [...policies].sort(sortById);
  const eventsSorted = [...events].sort(sortById);
  const evidenceSorted = [...evidence].sort(sortById);
  const controlsSorted = [...controls].sort(sortById);
  const mappingsSorted = [...mappings].sort(sortById);

  const eventsByRisk: Record<string, number> = {};
  const eventsByAction: Record<string, number> = {};
  for (const e of eventsSorted) {
    eventsByRisk[e.risk_level] = (eventsByRisk[e.risk_level] ?? 0) + 1;
    if (e.policy_action) eventsByAction[e.policy_action] = (eventsByAction[e.policy_action] ?? 0) + 1;
  }

  const report: ComplianceReport = {
    report_id: reportId(),
    tenant_id: tenantId,
    generated_at: new Date().toISOString(),
    generator: 'RealSyncDynamics.AI Governance Runtime',
    summary: {
      assets_total: assetsSorted.length,
      policies_total: policiesSorted.length,
      events_total: eventsSorted.length,
      evidence_total: evidenceSorted.length,
      mappings_total: mappingsSorted.length,
      framework_controls_total: controlsSorted.length,
      events_by_risk: eventsByRisk,
      events_by_action: eventsByAction,
      approvals_pending: pendingApprovalsCount ?? 0,
    },
    assets: assetsSorted,
    policies: policiesSorted,
    events: eventsSorted,
    evidence: evidenceSorted,
    mappings: mappingsSorted,
    framework_controls: controlsSorted,
  };

  const jsonText = JSON.stringify(report, null, 2);
  const hash = await sha256Hex(jsonText);
  const date = report.generated_at.slice(0, 10);
  const filename = `rsd-governance-report-${tenantId.slice(0, 8)}-${date}-${hash.slice(0, 8)}.json`;
  return { report, jsonText, hash, filename };
}

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  let out = '';
  for (const b of new Uint8Array(buf)) out += b.toString(16).padStart(2, '0');
  return out;
}

export function downloadJson(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** UUIDv4 aus dem kryptografischen Zufall des Browsers (kein Math.random). */
function reportId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
