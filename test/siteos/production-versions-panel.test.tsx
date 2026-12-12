/**
 * P1-04 — Liste der Production-Versionen mit „Zur Version zurückkehren".
 * Geprüft: echte Lade-/Fehlerzustände, Bestätigung vor dem Aufruf,
 * Doppelklick-Sperre und Rechteanzeige aus der Serverantwort.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const api = {
  listProductionVersions: vi.fn(),
  rollbackProductionVersion: vi.fn(),
};
vi.mock('../../src/features/siteos/siteOsApi', () => ({
  listProductionVersions: (...a: unknown[]) => api.listProductionVersions(...a),
  rollbackProductionVersion: (...a: unknown[]) => api.rollbackProductionVersion(...a),
}));

import { ProductionVersionsPanel } from '../../src/features/siteos/workspace/ProductionVersionsPanel';

const SHA_OLD = 'a'.repeat(64);
const SHA_NEW = 'b'.repeat(64);

function history(canRollback: boolean, current = 'dep-new') {
  return {
    kind: 'ok',
    data: {
      ok: true,
      project_id: 'p1',
      current_deployment_id: current,
      can_rollback: canRollback,
      versions: [
        { deployment_id: 'dep-new', artifact_sha256: SHA_NEW, blueprint_version: 2, deployed_at: '2026-12-02T10:00:00Z', activated_at: '2026-12-02T10:00:00Z', trigger: 'publish', current: current === 'dep-new' },
        { deployment_id: 'dep-old', artifact_sha256: SHA_OLD, blueprint_version: 1, deployed_at: '2026-12-01T10:00:00Z', activated_at: '2026-12-01T10:00:00Z', trigger: 'publish', current: current === 'dep-old' },
      ],
    },
  };
}

beforeEach(() => {
  api.listProductionVersions.mockReset();
  api.rollbackProductionVersion.mockReset();
});

describe('ProductionVersionsPanel', () => {
  it('zeigt Laden und danach die Versionen mit Live-Markierung', async () => {
    api.listProductionVersions.mockResolvedValue(history(true));
    render(<ProductionVersionsPanel tenantId="t1" blueprintId="bp1" confirm={() => true} />);
    expect(screen.getByText(/Versionen werden geladen/)).toBeInTheDocument();
    expect(await screen.findByText('Version v2')).toBeInTheDocument();
    expect(screen.getByText('live')).toBeInTheDocument();
    // Nur die nicht-aktuelle Version bietet die Rückkehr an.
    expect(screen.getAllByRole('button', { name: /Zur Version zurückkehren/ })).toHaveLength(1);
  });

  it('zeigt einen echten Fehlerzustand mit erneutem Laden', async () => {
    api.listProductionVersions.mockResolvedValueOnce({ kind: 'error', status: 503, code: 'X', message: 'nicht erreichbar' });
    api.listProductionVersions.mockResolvedValueOnce(history(true));
    render(<ProductionVersionsPanel tenantId="t1" blueprintId="bp1" confirm={() => true} />);
    expect(await screen.findByText(/nicht erreichbar/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Erneut laden' }));
    expect(await screen.findByText('Version v1')).toBeInTheDocument();
  });

  it('ohne Rückkehrrecht kein Knopf', async () => {
    api.listProductionVersions.mockResolvedValue(history(false));
    render(<ProductionVersionsPanel tenantId="t1" blueprintId="bp1" confirm={() => true} />);
    await screen.findByText('Version v1');
    expect(screen.queryByRole('button', { name: /Zur Version zurückkehren/ })).toBeNull();
    expect(screen.getByText(/nur Inhaber und Admins/)).toBeInTheDocument();
  });

  it('ruft den Server erst nach Bestätigung und nur einmal bei Doppelklick', async () => {
    api.listProductionVersions.mockResolvedValue(history(true));
    let release: (v: unknown) => void = () => {};
    api.rollbackProductionVersion.mockImplementation(() => new Promise((r) => { release = r; }));
    const confirm = vi.fn(() => true);
    const onRolledBack = vi.fn();
    render(<ProductionVersionsPanel tenantId="t1" blueprintId="bp1" confirm={confirm} onRolledBack={onRolledBack} />);
    const button = await screen.findByRole('button', { name: /Zur Version zurückkehren/ });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(api.rollbackProductionVersion).toHaveBeenCalledTimes(1);
    expect(api.rollbackProductionVersion).toHaveBeenCalledWith({
      tenant_id: 't1', blueprint_id: 'bp1', target_deployment_id: 'dep-old', confirm_rollback: true,
    });
    expect(await screen.findByText(/Wird zurückgesetzt/)).toBeInTheDocument();
    release({
      kind: 'ok',
      data: {
        ok: true,
        already_current: false,
        production: { deployment_id: 'dep-old', previous_deployment_id: 'dep-new', artifact_sha256: SHA_OLD, blueprint_version: 1, url: null, activated_at: '2026-12-07T12:00:00Z', recording_complete: true, recording_warnings: [] },
      },
    });
    expect(await screen.findByText(/Version v1 ist wieder live/)).toBeInTheDocument();
    expect(onRolledBack).toHaveBeenCalledTimes(1);
  });

  it('ohne Bestätigung kein Serveraufruf', async () => {
    api.listProductionVersions.mockResolvedValue(history(true));
    render(<ProductionVersionsPanel tenantId="t1" blueprintId="bp1" confirm={() => false} />);
    fireEvent.click(await screen.findByRole('button', { name: /Zur Version zurückkehren/ }));
    expect(api.rollbackProductionVersion).not.toHaveBeenCalled();
  });

  it('meldet Serverfehler sichtbar', async () => {
    api.listProductionVersions.mockResolvedValue(history(true));
    api.rollbackProductionVersion.mockResolvedValue({ kind: 'error', status: 409, code: 'ROLLBACK_TARGET_UNGOVERNED', message: 'nicht freigegeben' });
    render(<ProductionVersionsPanel tenantId="t1" blueprintId="bp1" confirm={() => true} />);
    fireEvent.click(await screen.findByRole('button', { name: /Zur Version zurückkehren/ }));
    await waitFor(() => expect(screen.getByText(/Zurücksetzen fehlgeschlagen: nicht freigegeben/)).toBeInTheDocument());
  });
});
