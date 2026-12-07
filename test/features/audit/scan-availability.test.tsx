import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuditStepper } from '../../../src/components/audit/AuditStepper';
import { AuditResultView } from '../../../src/features/audit/AuditResultView';
import { AuditResultPage } from '../../../src/pages/AuditResultPage';
import { AuditShare } from '../../../src/pages/AuditShare';
import { AuditLanding } from '../../../src/pages/AuditLanding';
import { resetLangForTests } from '../../../src/i18n/useLang';
import { postEdgeFunction } from '../../../src/lib/edgeFunction';

vi.mock('../../../src/features/governance/AgentWidget/AgentWidget', () => ({ AgentWidget: () => null }));
vi.mock('../../../src/lib/edgeFunction', () => ({ postEdgeFunction: vi.fn() }));
vi.mock('../../../src/lib/pixels', () => ({ trackConversion: vi.fn() }));
vi.mock('../../../src/lib/marketingAnalytics', () => ({ trackMarketingEvent: vi.fn() }));

const failed = {
  audit_id: '594e76d9-98dd-4b22-b815-cbdb4e03a25c',
  share_token: '594e76d9-98dd-4b22-b815-cbdb4e03a25c',
  domain: 'sync-domain-check-20261207.invalid',
  score: 88,
  severity: 'high' as const,
  issues: [{ id: 'fetch_failed', severity: 'high' as const, title: 'Site nicht erreichbar', detail: 'DNS lookup failed' }],
  fetched: false, fetched_status: null, fetch_error: 'DNS lookup failed',
};

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); resetLangForTests();
  vi.mocked(postEdgeFunction).mockResolvedValue(failed);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify([failed]), { status: 200 })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

function expectUnavailable() {
  expect(screen.getAllByTestId('scan-unavailable').length).toBeGreaterThan(0);
  expect(document.body.textContent).not.toMatch(/88\s*\/\s*100|Saubere Site|Audit bestanden|keine kritischen DSGVO/);
  expect(screen.queryByTestId('audit-score-ring')).toBeNull();
}

describe('Domain-Checker: Fehlabruf ist keine Compliance-Bewertung', () => {
  it('lets visitors open the result without answering sales questions or sending a second scan', () => {
    const onRun = vi.fn(), onReveal = vi.fn();
    render(<MemoryRouter><AuditStepper initialDomain={failed.domain} running={false} report={failed} error={null} onRun={onRun} onReveal={onReveal} onReset={vi.fn()} /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText('E-Mail für den Bericht'), { target: { value: 'test@example.com' } });
    fireEvent.click(screen.getByTestId('audit-start'));
    fireEvent.click(screen.getByTestId('audit-skip-questions'));
    expect(onRun).toHaveBeenCalledTimes(1);
    expect(onReveal).toHaveBeenCalledTimes(1);
    expectUnavailable();
    expect(screen.queryByTestId('audit-plan-recommendation')).toBeNull();
  });

  it('suppresses scores, document generation and upsells in the full /audit report', async () => {
    render(<MemoryRouter><AuditLanding /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText('Hauptdomain'), { target: { value: failed.domain } });
    fireEvent.change(screen.getByLabelText('E-Mail für den Bericht'), { target: { value: 'test@example.com' } });
    fireEvent.click(screen.getByTestId('audit-start'));
    fireEvent.click(screen.getByTestId('audit-skip-questions'));
    await waitFor(expectUnavailable);
    expect(screen.queryByText('Ihr Ergebnis in einem Satz')).toBeNull();
    expect(screen.queryByText('DSGVO-Dokumente aus diesem Audit generieren')).toBeNull();
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('audit-report-email'))).toBe(false);
  });

  it('recognises persisted fetch_failed in /audit/result after a cold load', async () => {
    render(<MemoryRouter initialEntries={['/audit/result/' + failed.audit_id]}><Routes><Route path="/audit/result/:auditId" element={<AuditResultPage />} /></Routes></MemoryRouter>);
    await waitFor(expectUnavailable);
    expect(screen.queryByTestId('audit-next-steps')).toBeNull();
    expect(screen.getByRole('link', { name: 'Erneut prüfen' })).toHaveAttribute('href', '/audit?domain=' + failed.domain);
  });

  it('recognises persisted fetch_failed in the public share report', async () => {
    render(<MemoryRouter initialEntries={['/audit/share/' + failed.audit_id]}><Routes><Route path="/audit/share/:token" element={<AuditShare />} /></Routes></MemoryRouter>);
    await waitFor(expectUnavailable);
    expect(screen.queryByRole('link', { name: /Twitter/ })).toBeNull();
  });

  it('does not turn unverifiable legacy history into a score trend or confidence bonus', async () => {
    const audit = {
      ...failed, score: 73, severity: 'medium', issues: [], fetched: true,
      fetched_status: 200, fetch_error: null, coverage: 'full',
      created_at: '2026-12-07T12:00:00Z', previous_score: 88, previous_at: '2026-12-06T12:00:00Z',
      history: [
        { score: 88, severity: 'high', issue_count: 1, created_at: '2026-12-06T12:00:00Z' },
        { score: 73, severity: 'medium', issue_count: 0, created_at: '2026-12-07T12:00:00Z' },
      ],
    };
    vi.stubGlobal('fetch', vi.fn(async (url) => new Response(JSON.stringify(
      String(url).includes('tracker-db-version.json')
        ? { version: 'test', updated_at: '2026-12-07', sources: [] }
        : [audit],
    ), { status: 200 })));
    render(<MemoryRouter initialEntries={['/audit/share/' + audit.audit_id]}><Routes><Route path="/audit/share/:token" element={<AuditShare />} /></Routes></MemoryRouter>);
    await waitFor(() => expect(document.body.textContent).toMatch(/73\s*\/\s*100/));
    expect(document.body.textContent).not.toContain('88');
    expect(document.body.textContent).not.toContain('Verlauf');
    expect(screen.queryByTestId('scan-unavailable')).toBeNull();
  });

  it('does not score a limited JavaScript shell as a clean website', () => {
    render(<MemoryRouter><AuditResultView auditId={failed.audit_id} domain="example.com" score={100} findings={[]} coverage="limited" /></MemoryRouter>);
    expectUnavailable();
    expect(document.body.textContent).not.toMatch(/100\s*\/\s*100/);
  });

  it('preserves scores for successful scans', () => {
    render(<MemoryRouter><AuditResultView auditId={failed.audit_id} domain="example.com" score={73} findings={[]} coverage="full" /></MemoryRouter>);
    expect(screen.queryByTestId('scan-unavailable')).toBeNull();
    expect(document.body.textContent).toMatch(/73\s*\/\s*100/);
  });
});
