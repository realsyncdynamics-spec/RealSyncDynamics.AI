/**
 * Permalink /audit/result/:id und geteilter Bericht /audit/share/:token:
 * Bei einer nicht ladbaren Seite weder Score noch Entwarnung.
 * Der Kalt-Load (`audit_share_get`) liefert kein `coverage` — Merkmal ist
 * allein der Befund `fetch_failed`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

vi.mock('../../../src/features/governance/AgentWidget/AgentWidget', () => ({
  AgentWidget: () => null,
}));
vi.mock('../../../src/lib/supabaseUrl', () => ({
  getSupabaseUrl: () => 'https://example.supabase.co',
  getSupabaseAnonKey: () => 'anon-test-key',
}));

import { AuditResultView } from '../../../src/features/audit/AuditResultView';
import { AuditShare } from '../../../src/pages/AuditShare';

const FAILED_ISSUE = {
  id: 'fetch_failed',
  severity: 'high' as const,
  title: 'Site nicht erreichbar',
  detail: 'Wir konnten Deine Seite nicht laden: dns error.',
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('AuditResultView — fehlgeschlagener Scan', () => {
  it('zeigt weder 88/100 noch „Sehr gut“, auch ohne coverage (Kalt-Load)', () => {
    render(
      <MemoryRouter>
        <AuditResultView auditId="00000000-0000-4000-8000-000000000001" domain="gibt-es-nicht-xyz.de" score={88} findings={[FAILED_ISSUE]} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('audit-result-unreachable')).toBeInTheDocument();
    expect(screen.getByText(/Scan fehlgeschlagen/)).toBeInTheDocument();
    expect(screen.queryByText('88')).not.toBeInTheDocument();
    expect(screen.queryByText(/Sehr gut/)).not.toBeInTheDocument();
    expect(screen.queryByText(/88\/100/)).not.toBeInTheDocument();
  });

  it('zeigt einen echten Score weiterhin an', () => {
    render(
      <MemoryRouter>
        <AuditResultView
          auditId="00000000-0000-4000-8000-000000000002"
          domain="muster.de"
          score={63}
          coverage="full"
          findings={[{ id: 'no_https', severity: 'critical', title: 'Keine HTTPS-Verschlüsselung' }]}
        />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId('audit-result-unreachable')).not.toBeInTheDocument();
    expect(screen.getAllByText('63').length).toBeGreaterThan(0);
  });
});

describe('AuditShare — geteilter Bericht eines fehlgeschlagenen Scans', () => {
  it('zeigt keinen Score und keine Teilen-Texte mit Punktzahl', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('audit_share_get')) {
        return new Response(JSON.stringify([{
          share_token: 't',
          domain: 'gibt-es-nicht-xyz.de',
          score: 88,
          severity: 'high',
          issues: [FAILED_ISSUE],
          created_at: '2026-12-07T01:00:00Z',
          previous_score: null,
          previous_at: null,
          history: null,
        }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('null', { status: 404 });
    }));
    render(
      <MemoryRouter initialEntries={['/audit/share/00000000-0000-4000-8000-000000000003']}>
        <Routes><Route path="/audit/share/:token" element={<AuditShare />} /></Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId('shared-audit-unreachable')).toBeInTheDocument();
    expect(screen.queryByText('88')).not.toBeInTheDocument();
    expect(screen.queryByText(/Sehr gut/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /LinkedIn/ })).not.toBeInTheDocument();
  });
});
