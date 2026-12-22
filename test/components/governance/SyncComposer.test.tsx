/**
 * SYNC-Eingabefeld: gibt den Text an den vorhandenen Assistenten weiter
 * (ASSISTANT_PROMPT_EVENT) — kein eigener Modellaufruf, kein leerer Versand.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SyncComposer } from '../../../src/components/governance-os/SyncComposer';
import { ASSISTANT_PROMPT_EVENT } from '../../../src/components/governance-os/assistantPrompt';

describe('SyncComposer', () => {
  it('leer → Senden gesperrt', () => {
    render(<SyncComposer />);
    expect(screen.getByTestId('sync-composer-send')).toBeDisabled();
  });

  it('Enter sendet den Text an den Assistenten und leert das Feld', () => {
    const seen = vi.fn();
    window.addEventListener(ASSISTANT_PROMPT_EVENT, (e) => seen((e as CustomEvent).detail));
    render(<SyncComposer />);
    const input = screen.getByLabelText('Was soll SYNC für dich tun?');
    fireEvent.change(input, { target: { value: '  Bau mir eine Landingpage  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(seen).toHaveBeenCalledWith({ prompt: 'Bau mir eine Landingpage' });
    expect(input).toHaveValue('');
  });

  it('Shift+Enter sendet nicht', () => {
    const seen = vi.fn();
    window.addEventListener(ASSISTANT_PROMPT_EVENT, seen);
    render(<SyncComposer />);
    const input = screen.getByLabelText('Was soll SYNC für dich tun?');
    fireEvent.change(input, { target: { value: 'Zeile 1' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(seen).not.toHaveBeenCalled();
  });
});
