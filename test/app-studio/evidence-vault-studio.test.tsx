/**
 * Evidence Vault im App Studio (ADR 0012, Phase 3).
 *
 * Geprüft wird:
 *   - Zeitleiste aus dem Sitzungs-Workspace, ehrlicher Leer- und Fehlerzustand
 *   - Snapshot nur mit lokal berechnetem Hash; Mandant aus der Sitzung
 *   - Fehler aus dem Vault (Plan, Zugriff) werden verständlich angezeigt
 *   - Integritätsprüfung mit der echten Kettenprüfung: gültige Kette grün,
 *     manipulierter Snapshot rot
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../../src/lib/supabase', () => ({ getSupabase: () => ({}) }));

import { serializeSnapshotForHash, type SnapshotRecord } from '../../packages/evidence-chain/src/index';
import { sha256Hex } from '../../src/lib/provenance';
import { EvidenceVaultStudio, type EvidenceVaultStudioProps } from '../../src/features/app-studio/apps/EvidenceVaultStudio';
import { EVIDENCE_VAULT_APP } from '../../src/features/app-studio/registry';
import type { TimelineEntry } from '../../src/features/evidence-vault/evidenceVaultApi';

type Api = NonNullable<EvidenceVaultStudioProps['api']>;

const entry: TimelineEntry = {
  id: 't1', subject_ref: 'dsfa/telefon', label: 'DSFA', version: 1, content_sha256: 'a'.repeat(64),
  event_hash: 'b'.repeat(64), retention_class: '7y', retained_until: null, created_at: '2026-12-01T10:00:00Z',
  on_hold: true,
};

async function validChain(): Promise<SnapshotRecord[]> {
  const base = {
    subject_ref: 'dsfa/telefon', version: 1, content_sha256: 'c'.repeat(64), retention_class: '7y',
    prev_hash: null, event_hash: '', event_timestamp: '2026-12-01T10:00:00.000Z',
  } as SnapshotRecord;
  const hash = await sha256Hex(new TextEncoder().encode(serializeSnapshotForHash(base)));
  return [{ ...base, event_hash: hash }];
}

function renderStudio(over: Partial<Api> = {}) {
  const api: Api = {
    createSnapshot: vi.fn<Api['createSnapshot']>(async () => ({
      kind: 'ok',
      data: { ok: true, id: 's1', subject_ref: 'dsfa/telefon', version: 2, event_hash: 'd'.repeat(64), retained_until: null, signed: true },
    })),
    listTimeline: vi.fn<Api['listTimeline']>(async () => [entry]),
    listSnapshotsForVerification: vi.fn<Api['listSnapshotsForVerification']>(async () => validChain()),
    ...over,
  };
  render(
    <MemoryRouter>
      <EvidenceVaultStudio header={<div />} tenantId="tenant-session" api={api} />
    </MemoryRouter>,
  );
  return api;
}

describe('Evidence-Vault-Manifest', () => {
  it('verlangt evidence.advanced wie /app/evidence-vault', () => {
    expect(EVIDENCE_VAULT_APP.entitlements).toEqual(['evidence.advanced']);
  });
});

describe('EvidenceVaultStudio', () => {
  it('zeigt die Zeitleiste des Sitzungs-Workspace mit Legal Hold', async () => {
    const api = renderStudio();
    expect(await screen.findByTestId('studio-evidence-timeline')).toHaveTextContent('dsfa/telefon · v1');
    expect(screen.getByText('Legal Hold')).toBeInTheDocument();
    expect(api.listTimeline).toHaveBeenCalledWith('tenant-session');
  });

  it('sagt ehrlich, wenn die Zeitleiste fehlt', async () => {
    renderStudio({ listTimeline: async () => { throw new Error('permission denied'); } });
    expect(await screen.findByTestId('studio-evidence-empty')).toHaveTextContent('permission denied');
  });

  it('legt einen Snapshot erst mit lokalem Hash an, mit dem Sitzungs-Mandanten', async () => {
    const api = renderStudio();
    const button = screen.getByRole('button', { name: /Snapshot anlegen/ });
    expect(button).toBeDisabled();
    const file = new File(['Inhalt der DSFA'], 'dsfa.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText(/Datei/), { target: { files: [file] } });
    const expected = await sha256Hex(new TextEncoder().encode('Inhalt der DSFA'));
    expect(await screen.findByTestId('studio-evidence-digest')).toHaveTextContent(expected);
    fireEvent.change(screen.getByLabelText('Gegenstand'), { target: { value: 'dsfa/telefon' } });
    fireEvent.click(button);
    expect(await screen.findByRole('status')).toHaveTextContent('Snapshot v2 angelegt (signiert)');
    expect(api.createSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({ tenant_id: 'tenant-session', subject_ref: 'dsfa/telefon', content_sha256: expected, retention_class: '7y' }),
    );
  });

  it('übersetzt eine Plan-Ablehnung verständlich', async () => {
    renderStudio({ createSnapshot: async () => ({ kind: 'payment_required', message: '402' }) });
    fireEvent.change(screen.getByLabelText(/Datei/), { target: { files: [new File(['x'], 'x.txt')] } });
    await screen.findByTestId('studio-evidence-digest');
    fireEvent.change(screen.getByLabelText('Gegenstand'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: /Snapshot anlegen/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('im aktuellen Plan nicht enthalten');
  });

  it('bestätigt eine gültige Kette mit der echten Prüfung', async () => {
    renderStudio();
    fireEvent.click(screen.getByRole('button', { name: /Integrität prüfen/ }));
    const result = await screen.findByTestId('studio-evidence-verify');
    expect(result).toHaveTextContent('1 kryptografisch geprüft');
    expect(result).not.toHaveTextContent('Snapshot wurde verändert');
  });

  it('meldet einen manipulierten Snapshot', async () => {
    renderStudio({
      listSnapshotsForVerification: async () => {
        const [snapshot] = await validChain();
        return [{ ...snapshot!, content_sha256: 'e'.repeat(64) }];
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /Integrität prüfen/ }));
    await waitFor(() => expect(screen.getByTestId('studio-evidence-verify')).toHaveTextContent('Snapshot wurde verändert'));
  });
});
