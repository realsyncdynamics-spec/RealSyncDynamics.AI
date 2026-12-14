/**
 * AP-GS-02: Studio-Kachel „Bilder“ nutzt den vorhandenen Gateway-Weg
 * (`op: 'generate_image'`) nur, wenn der Gastgeber einen Generator übergibt.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  UnifiedMediaAndFlowPreviews,
  type PlaneThemeState,
} from '../../../src/features/unified-dashboard/UnifiedMediaAndFlowPreviews';
import {
  dataUriBytes,
  studioImageAlt,
  studioImagePrompt,
  studioImageRatio,
} from '../../../src/features/unified-dashboard/studioImage';

const theme = (aspectRatio: PlaneThemeState['aspectRatio']): PlaneThemeState => ({
  accent: 'gold',
  aspectRatio,
  requireApproval: true,
  scheduleNote: '',
});

function renderImage(aspectRatio: PlaneThemeState['aspectRatio'], onGenerateImage?: Parameters<typeof UnifiedMediaAndFlowPreviews>[0]['onGenerateImage']) {
  return render(
    <MemoryRouter>
      <UnifiedMediaAndFlowPreviews
        capabilityId="image"
        projectName="Malerei Muster"
        prompt="Ruhiges Key-Visual für einen Malerbetrieb"
        progress={100}
        themeState={theme(aspectRatio)}
        onHandOffToCapability={() => {}}
        onGenerateImage={onGenerateImage}
      />
    </MemoryRouter>,
  );
}

describe('studioImage helpers', () => {
  it('Format: 16:9 und 1:1 ja, 4:5 nein', () => {
    expect(studioImageRatio('16:9')).toBe('16:9');
    expect(studioImageRatio('1:1')).toBe('1:1');
    expect(studioImageRatio('4:5')).toBeNull();
  });

  it('Prompt: strukturierter Prompt bis 1000 Zeichen, sonst Eingabe gekürzt, zu kurz → null', () => {
    expect(studioImagePrompt('kurz', 'Master-Prompt')).toBe('Master-Prompt');
    expect(studioImagePrompt('Eingabe', 'x'.repeat(1001))).toBe('Eingabe');
    expect(studioImagePrompt('y'.repeat(1200), 'x'.repeat(1001))).toHaveLength(1000);
    expect(studioImagePrompt('ab', 'x'.repeat(1001))).toBeNull();
  });

  it('Alt-Text und Data-URI', () => {
    expect(studioImageAlt('  ')).toBe('Marken-Visual für Projekt');
    expect(Array.from(dataUriBytes('data:image/jpeg;base64,AAEC') ?? [])).toEqual([0, 1, 2]);
    expect(dataUriBytes('https://example.com/x.jpg')).toBeNull();
  });
});

describe('Studio-Kachel Bilder', () => {
  it('ohne Generator: keine Erzeugung angeboten (Schalter aus)', () => {
    renderImage('16:9');
    expect(screen.queryByTestId('studio-image-generate')).toBeNull();
  });

  it('4:5: Knopf gesperrt, kein Aufruf', () => {
    const gen = vi.fn();
    renderImage('4:5', gen);
    expect(screen.getByTestId('studio-image-generate-btn')).toBeDisabled();
    expect(gen).not.toHaveBeenCalled();
  });

  it('16:9: erzeugt über den Generator und zeigt KI-Kennzeichnung', async () => {
    const gen = vi.fn().mockResolvedValue({
      kind: 'ok',
      media: {
        kind: 'generated',
        src: 'data:image/jpeg;base64,AAEC',
        sha256: 'a'.repeat(64),
        width: 1024,
        height: 576,
        alt: 'Marken-Visual für Malerei Muster',
        ratio: '16:9',
        provenance: {},
      },
    });
    renderImage('16:9', gen);
    fireEvent.click(screen.getByTestId('studio-image-generate-btn'));
    await waitFor(() => expect(screen.getByTestId('studio-image-result')).toBeInTheDocument());
    expect(gen).toHaveBeenCalledWith(expect.objectContaining({ ratio: '16:9', alt: 'Marken-Visual für Malerei Muster' }));
    expect(screen.getByText(/KI-generiertes Bild/)).toBeInTheDocument();
  });

  it('Fehler des Gateways wird angezeigt, kein Bild', async () => {
    const gen = vi.fn().mockResolvedValue({ kind: 'error', code: 'ENTITLEMENT', message: 'Nicht im Tarif enthalten.' });
    renderImage('1:1', gen);
    fireEvent.click(screen.getByTestId('studio-image-generate-btn'));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Nicht im Tarif enthalten.'));
    expect(screen.queryByTestId('studio-image-result')).toBeNull();
  });
});
