/**
 * SYNC-Eingabefeld mit Modi (AP-GS-01): Chat gibt den Text an den vorhandenen
 * Assistenten weiter, Agent öffnet nur die Aktionen, Build öffnet /build mit
 * dem Text als Navigationszustand, Research ist gesperrt.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { SyncComposer } from '../../../src/components/governance-os/SyncComposer';
import {
  ASSISTANT_PROMPT_EVENT,
  SYNC_OPEN_SECTION_EVENT,
} from '../../../src/components/governance-os/assistantPrompt';

function BuildProbe() {
  const location = useLocation();
  return <pre data-testid="build-state">{JSON.stringify(location.state)}</pre>;
}

function renderComposer() {
  return render(
    <MemoryRouter initialEntries={['/app/dashboard']}>
      <Routes>
        <Route path="/app/dashboard" element={<SyncComposer />} />
        <Route path="/build" element={<BuildProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('SyncComposer', () => {
  it('startet im Chat-Modus; leer → Senden gesperrt', () => {
    renderComposer();
    expect(screen.getByTestId('sync-composer')).toHaveAttribute('data-mode', 'chat');
    expect(screen.getByTestId('sync-mode-chat')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('sync-composer-send')).toBeDisabled();
  });

  it('Chat: Enter sendet den Text an den Assistenten und leert das Feld', () => {
    const seen = vi.fn();
    const listener = (e: Event) => seen((e as CustomEvent).detail);
    window.addEventListener(ASSISTANT_PROMPT_EVENT, listener);
    renderComposer();
    const input = screen.getByLabelText('Was soll SYNC für dich tun?');
    fireEvent.change(input, { target: { value: '  Bau mir eine Landingpage  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(seen).toHaveBeenCalledWith({ prompt: 'Bau mir eine Landingpage' });
    expect(input).toHaveValue('');
    window.removeEventListener(ASSISTANT_PROMPT_EVENT, listener);
  });

  it('Shift+Enter sendet nicht', () => {
    const seen = vi.fn();
    window.addEventListener(ASSISTANT_PROMPT_EVENT, seen);
    renderComposer();
    const input = screen.getByLabelText('Was soll SYNC für dich tun?');
    fireEvent.change(input, { target: { value: 'Zeile 1' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(seen).not.toHaveBeenCalled();
    window.removeEventListener(ASSISTANT_PROMPT_EVENT, seen);
  });

  it('Research ist gesperrt und als „In Vorbereitung“ markiert', () => {
    renderComposer();
    const research = screen.getByTestId('sync-mode-research');
    expect(research).toBeDisabled();
    expect(research).toHaveTextContent('In Vorbereitung');
  });

  it('Agent: öffnet nur die Aktionen, gibt keinen Text weiter und lässt ihn stehen', () => {
    const prompts = vi.fn();
    const sections = vi.fn();
    const onSection = (e: Event) => sections((e as CustomEvent).detail);
    window.addEventListener(ASSISTANT_PROMPT_EVENT, prompts);
    window.addEventListener(SYNC_OPEN_SECTION_EVENT, onSection);
    renderComposer();
    fireEvent.click(screen.getByTestId('sync-mode-agent'));
    const input = screen.getByLabelText('Was soll SYNC für dich tun?');
    fireEvent.change(input, { target: { value: 'Begrüßung des Bots anpassen' } });
    fireEvent.click(screen.getByTestId('sync-composer-send'));
    expect(sections).toHaveBeenCalledWith({ section: 'actions' });
    expect(prompts).not.toHaveBeenCalled();
    expect(input).toHaveValue('Begrüßung des Bots anpassen');
    window.removeEventListener(ASSISTANT_PROMPT_EVENT, prompts);
    window.removeEventListener(SYNC_OPEN_SECTION_EVENT, onSection);
  });

  it('Build: öffnet /build mit dem Text im Navigationszustand, nicht in der URL', () => {
    renderComposer();
    fireEvent.click(screen.getByTestId('sync-mode-build'));
    const input = screen.getByLabelText('Was soll SYNC für dich tun?');
    fireEvent.change(input, { target: { value: 'Landingpage für Malerbetrieb' } });
    fireEvent.click(screen.getByTestId('sync-composer-send'));
    expect(JSON.parse(screen.getByTestId('build-state').textContent ?? 'null')).toEqual({
      syncBuildDraft: { source: 'sync-composer', text: 'Landingpage für Malerbetrieb' },
    });
  });

  it('Spracheingabe ist ohne Schalter nicht sichtbar', () => {
    renderComposer();
    expect(screen.queryByTestId('sync-composer-voice')).toBeNull();
  });
});
