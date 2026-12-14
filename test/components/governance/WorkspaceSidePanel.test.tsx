import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceSidePanel } from '../../../src/components/governance-os/WorkspaceSidePanel';

function Harness() {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  return <><button onClick={() => setOpen(true)}>Werkzeuge öffnen</button>
    <input aria-label="Arbeitsfläche" />
    <WorkspaceSidePanel dock open={open} onClose={() => setOpen(false)} title="Werkzeuge">
      <input aria-label="Entwurf" value={draft} onChange={(event) => setDraft(event.target.value)} />
    </WorkspaceSidePanel></>;
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); };
});
afterEach(() => vi.unstubAllGlobals());

describe('Seiten-OS — Desktop und schmale Bildschirme', () => {
  it('öffnet eine eigene Desktop-Spalte und gibt bei Escape den Fokus zurück', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Werkzeuge öffnen' });
    opener.focus(); fireEvent.click(opener);
    expect(screen.getByRole('complementary', { name: 'Werkzeuge' })).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Arbeitsfläche')).toBeEnabled();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Werkzeuge schließen' }), { key: 'Escape' });
    expect(screen.queryByRole('complementary', { name: 'Werkzeuge' })).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('nutzt auf schmalen Bildschirmen einen schließbaren modalen Dialog', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Werkzeuge öffnen' }));
    const dialog = screen.getByRole('dialog', { name: 'Werkzeuge' });
    expect(dialog).toBeVisible();
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('behält den Eingabetext beim Wechsel von Desktop zu Mobil', () => {
    let changed: (() => void) | undefined;
    const media = { matches: true,
      addEventListener: vi.fn((_type: string, listener: () => void) => { changed = listener; }),
      removeEventListener: vi.fn() };
    vi.stubGlobal('matchMedia', () => media);
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Werkzeuge öffnen' }));
    fireEvent.change(screen.getByLabelText('Entwurf'), { target: { value: 'Rückruf vorbereiten' } });
    act(() => { media.matches = false; changed?.(); });
    expect(screen.getByRole('dialog', { name: 'Werkzeuge' })).toBeVisible();
    expect(screen.getByLabelText('Entwurf')).toHaveValue('Rückruf vorbereiten');
  });
});
