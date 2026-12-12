import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HistoryPanel, type ChainRow } from '@/src/features/siteos/workspace/panels';

const sha = (c: string) => c.repeat(64);
const chain: ChainRow[] = [
  { id: 'v1', version: 1, content_sha256: sha('a'), prev_hash: null, status: 'draft', origin_model: 'model-x', created_at: '2026-12-01T10:00:00Z' },
  { id: 'v2', version: 2, content_sha256: sha('b'), prev_hash: sha('a'), status: 'draft', origin_model: null, created_at: '2026-12-02T10:00:00Z' },
  { id: 'v3', version: 3, content_sha256: sha('c'), prev_hash: sha('b'), status: 'draft', origin_model: null, created_at: '2026-12-03T10:00:00Z' },
];

describe('HistoryPanel — Version wiederherstellen', () => {
  it('bleibt ohne Callback rein lesend', () => {
    render(<HistoryPanel chain={chain} currentId="v3" />);
    expect(screen.queryByRole('button', { name: /wiederherstellen/i })).toBeNull();
  });

  it('bietet Wiederherstellen nur für ältere Versionen an und meldet die gewählte Zeile', () => {
    const onRestore = vi.fn();
    render(<HistoryPanel chain={chain} currentId="v3" onRestore={onRestore} />);
    expect(screen.getByRole('button', { name: 'Version 1 wiederherstellen' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Version 2 wiederherstellen' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Version 3 wiederherstellen' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Version 1 wiederherstellen' }));
    expect(onRestore).toHaveBeenCalledWith(chain[0]);
  });

  it('sperrt die Schaltflächen bei ungespeicherten Änderungen und nennt den Grund', () => {
    const onRestore = vi.fn();
    render(
      <HistoryPanel chain={chain} currentId="v3" onRestore={onRestore} restoreBlockedReason="Erst speichern oder Änderungen verwerfen." />,
    );
    const button = screen.getByRole('button', { name: 'Version 1 wiederherstellen' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText('Erst speichern oder Änderungen verwerfen.')).toBeTruthy();
    fireEvent.click(button);
    expect(onRestore).not.toHaveBeenCalled();
  });

  it('sperrt während einer laufenden Wiederherstellung und zeigt den Fortschritt', () => {
    render(<HistoryPanel chain={chain} currentId="v3" onRestore={vi.fn()} restoringVersion={2} />);
    expect(screen.getByText('Wird wiederhergestellt …')).toBeTruthy();
    for (const name of ['Version 1 wiederherstellen', 'Version 2 wiederherstellen']) {
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true);
    }
  });
});
