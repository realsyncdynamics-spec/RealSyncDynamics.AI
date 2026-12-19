// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { VoiceBetaPreview } from '../../src/features/workspace/VoiceBetaPreview';

function setup(local: boolean) {
  const synth = {
    speak: vi.fn(), cancel: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    getVoices: () => [
      { name: 'Cloud', voiceURI: 'remote', lang: 'de-DE', localService: false },
      { name: 'English', voiceURI: 'en', lang: 'en-US', localService: true },
      ...(local ? [{ name: 'Deutsch', voiceURI: 'de', lang: 'de-DE', localService: true }] : []),
    ],
  };
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', class {
    text: string;
    constructor(text: string) { this.text = text; }
  });
  return synth;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Voice-Hörprobe', () => {
  it('spielt die aktuelle Begrüßung nur auf ausdrücklichen Klick und nur lokal', () => {
    const synth = setup(true);
    const { unmount } = render(<MemoryRouter><VoiceBetaPreview /></MemoryRouter>);
    expect(screen.getAllByRole('option')).toHaveLength(1);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Willkommen!' } });
    expect(synth.speak).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Anhören' }));
    expect(synth.speak).toHaveBeenCalledWith(expect.objectContaining({
      text: 'Willkommen!', voice: expect.objectContaining({ localService: true, lang: 'de-DE' }),
    }));
    unmount();
    expect(synth.cancel).toHaveBeenCalledOnce();
  });

  it('weicht bei fehlender lokaler Stimme nicht auf die Cloud aus', () => {
    const synth = setup(false);
    render(<VoiceBetaPreview text="Guten Tag" />);
    const button = screen.getByRole('button', { name: 'Anhören' });
    expect(button.hasAttribute('disabled')).toBe(true);
    fireEvent.click(button);
    expect(synth.speak).not.toHaveBeenCalled();
  });
});
