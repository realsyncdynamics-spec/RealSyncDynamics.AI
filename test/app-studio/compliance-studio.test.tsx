/**
 * Compliance im App Studio und das gemeinsame Berichtsmodul.
 *
 * Geprüft wird:
 *   - buildComplianceReport: Daten des Mandanten, deterministische Reihenfolge,
 *     Hash über die exakten Bytes, Dateiname, kryptografische Report-ID
 *   - Studio: Mandant aus der Sitzung, Vorschau vor dem Download, Download erst auf Klick,
 *     Fehler sichtbar ohne erfundenen Bericht
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const gov = {
  fetchTenantAssets: vi.fn(),
  fetchTenantPolicies: vi.fn(),
  fetchTenantEvents: vi.fn(),
  fetchTenantEvidence: vi.fn(),
  fetchFrameworkControls: vi.fn(),
  fetchTenantMappings: vi.fn(),
};
vi.mock('../../src/features/governance/governanceApi', () => ({
  fetchTenantAssets: (...a: unknown[]) => gov.fetchTenantAssets(...a),
  fetchTenantPolicies: (...a: unknown[]) => gov.fetchTenantPolicies(...a),
  fetchTenantEvents: (...a: unknown[]) => gov.fetchTenantEvents(...a),
  fetchTenantEvidence: (...a: unknown[]) => gov.fetchTenantEvidence(...a),
  fetchFrameworkControls: (...a: unknown[]) => gov.fetchFrameworkControls(...a),
  fetchTenantMappings: (...a: unknown[]) => gov.fetchTenantMappings(...a),
}));
const approvalsQuery: unknown[][] = [];
vi.mock('../../src/lib/supabase', () => ({
  getSupabase: () => ({
    from: () => {
      const chain = {
        select: (...a: unknown[]) => (approvalsQuery.push(['select', ...a]), chain),
        eq: (...a: unknown[]) => {
          approvalsQuery.push(['eq', ...a]);
          return approvalsQuery.filter((q) => q[0] === 'eq').length === 2 ? Promise.resolve({ count: 2 }) : chain;
        },
      };
      return chain;
    },
  }),
}));

import { buildComplianceReport, sha256Hex } from '../../src/features/governance/complianceReport';
import { ComplianceStudio, type ComplianceStudioProps } from '../../src/features/app-studio/apps/ComplianceStudio';
import { COMPLIANCE_APP } from '../../src/features/app-studio/registry';

beforeEach(() => {
  approvalsQuery.length = 0;
  gov.fetchTenantAssets.mockReset().mockResolvedValue([{ id: 'b' }, { id: 'a' }]);
  gov.fetchTenantPolicies.mockReset().mockResolvedValue([]);
  gov.fetchTenantEvents.mockReset().mockResolvedValue([
    { id: 'e2', risk_level: 'high', policy_action: 'block' },
    { id: 'e1', risk_level: 'low', policy_action: null },
  ]);
  gov.fetchTenantEvidence.mockReset().mockResolvedValue([]);
  gov.fetchFrameworkControls.mockReset().mockResolvedValue([]);
  gov.fetchTenantMappings.mockReset().mockResolvedValue([]);
});

describe('buildComplianceReport', () => {
  it('liest den Mandanten, sortiert deterministisch und hasht die exakten Bytes', async () => {
    const built = await buildComplianceReport('tenant-session-1234');
    expect(gov.fetchTenantAssets).toHaveBeenCalledWith('tenant-session-1234');
    expect(approvalsQuery).toContainEqual(['eq', 'tenant_id', 'tenant-session-1234']);
    expect(built.report.assets.map((a) => a.id)).toEqual(['a', 'b']);
    expect(built.report.summary.events_by_risk).toEqual({ high: 1, low: 1 });
    expect(built.report.summary.events_by_action).toEqual({ block: 1 });
    expect(built.report.summary.approvals_pending).toBe(2);
    expect(built.hash).toBe(await sha256Hex(built.jsonText));
    expect(built.filename).toMatch(/^rsd-governance-report-tenant-s-\d{4}-\d{2}-\d{2}-[0-9a-f]{8}\.json$/);
    expect(built.report.report_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('erzeugt bei jedem Export eine neue Report-ID und damit einen eigenen Hash', async () => {
    const a = await buildComplianceReport('t');
    const b = await buildComplianceReport('t');
    expect(a.report.report_id).not.toBe(b.report.report_id);
    expect(a.hash).not.toBe(b.hash);
  });
});

describe('ComplianceStudio', () => {
  function renderStudio(props: Partial<ComplianceStudioProps> = {}) {
    const download = vi.fn();
    render(
      <MemoryRouter>
        <ComplianceStudio header={<div />} tenantId="tenant-session" download={download} {...props} />
      </MemoryRouter>,
    );
    return { download };
  }

  it('verlangt reports.export wie die Vollansicht', () => {
    expect(COMPLIANCE_APP.entitlements).toEqual(['reports.export']);
  });

  it('zeigt die Vorschau und lädt erst auf Klick herunter', async () => {
    const { download } = renderStudio();
    fireEvent.click(screen.getByRole('button', { name: /Snapshot erzeugen/ }));
    const report = await screen.findByTestId('studio-compliance-report');
    expect(report).toHaveTextContent('Freigaben offen');
    expect(gov.fetchTenantAssets).toHaveBeenCalledWith('tenant-session');
    expect(download).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /herunterladen/ }));
    expect(download).toHaveBeenCalledTimes(1);
    expect(String(download.mock.calls[0]?.[0])).toMatch(/\.json$/);
  });

  it('zeigt einen Fehler ohne erfundenen Bericht', async () => {
    renderStudio({ build: async () => { throw new Error('RLS verweigert'); } });
    fireEvent.click(screen.getByRole('button', { name: /Snapshot erzeugen/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('RLS verweigert');
    expect(screen.getByTestId('studio-preview-empty')).toBeInTheDocument();
  });
});
