import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncMascotOptions } from '../../src/components/visual/sync-mascot/syncMascotScene';

// three/WebGL läuft nicht in jsdom: die Szene wird durch eine Attrappe ersetzt.
const scene = vi.hoisted(() => ({
  options: null as SyncMascotOptions | null,
  wave: vi.fn(() => true),
  dispose: vi.fn(),
}));

vi.mock('../../src/components/visual/sync-mascot/syncMascotScene', () => ({
  mountSyncMascot: (_canvas: HTMLCanvasElement, options: SyncMascotOptions) => {
    scene.options = options;
    return { wave: scene.wave, dispose: scene.dispose };
  },
}));

import KiBotsLanding from '../../src/pages/products/KiBotsLanding';
import { DEMO_STEPS, KI_BOTS } from '../../src/components/landing/products/kiBotsContent';
import { STAGE_SCENES } from '../../src/components/landing/products/stageScenes';
import { IMPLEMENTATION_ITEMS } from '../../src/product/implementation-status';

async function renderPage(activate3D = true) {
  const view = render(
    <MemoryRouter>
      <KiBotsLanding />
    </MemoryRouter>,
  );
  if (activate3D) {
    fireEvent.click(screen.getByRole('button', { name: '3D-Ansicht starten' }));
    await waitFor(() => expect(scene.options).not.toBeNull());
  }
  return view;
}

describe('KiBotsLanding (/ki-bots, Entwurf)', () => {
  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => {
    scene.options = null;
    scene.wave.mockClear();
    scene.dispose.mockClear();
  });

  it('lädt die 3D-Bühne erst nach ausdrücklichem Start', async () => {
    await renderPage(false);
    expect(scene.options).toBeNull();
    expect(screen.getByAltText('SYNC, der RealSync-Roboter')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '3D-Ansicht starten' }));
    await waitFor(() => expect(scene.options).not.toBeNull());
    expect(scene.options?.src).toBe('/models/sync-mascot.glb');
  });

  it('zeigt Kernbotschaft und Hauptaktion unverändert', async () => {
    await renderPage();
    expect(screen.getByTestId('ki-bots-heading')).toHaveTextContent(KI_BOTS.h1[0]);
    expect(screen.getByTestId('ki-bots-primary')).toHaveTextContent(KI_BOTS.primaryCta);
    expect(screen.getByTestId('ki-bots-primary')).toHaveAttribute('href', '#ablauf');
    expect(scene.options?.src).toBe('/models/sync-mascot.glb');
  });

  it('inszeniert SYNC als Empfang mit Chat-Karte neben der Figur', async () => {
    await renderPage();
    const stage = screen.getByTestId('pl-stage');
    expect(stage).toHaveAttribute('data-variant', 'empfang');
    expect(within(stage).getByTestId('pl-stage-prop')).toHaveTextContent(DEMO_STEPS[0]!.text);
    expect(scene.options?.orbit).toEqual(STAGE_SCENES.empfang.orbit);
  });

  it('nimmt die Status-Badges aus der Registry statt fester Angaben', async () => {
    await renderPage();
    const label = (id: string) => {
      const s = IMPLEMENTATION_ITEMS.find((i) => i.id === id)?.status;
      return s === 'live' ? 'Live' : s === 'preview' ? 'Preview' : 'In Vorbereitung';
    };
    const status = screen.getByTestId('ki-bots-status');
    expect(status).toHaveTextContent(`Chat ${label('channel-bots')}`);
    expect(status).toHaveTextContent(`Telefon ${label('voice-telephony')}`);
  });

  it('spielt den simulierten Ablauf Schritt für Schritt ab und lässt SYNC beim Start winken', async () => {
    await renderPage();
    act(() => scene.options!.onLoad());
    const demo = screen.getByTestId('ki-bots-demo');
    const start = within(demo).getByRole('button', { name: 'Ablauf starten' });

    fireEvent.click(start);
    expect(scene.wave).toHaveBeenCalledTimes(1);
    expect(within(demo).getByText(DEMO_STEPS[0]!.text)).toBeInTheDocument();

    const next = within(demo).getByRole('button', { name: 'Nächster Schritt' });
    for (let i = 1; i < DEMO_STEPS.length; i++) fireEvent.click(next);
    expect(within(demo).getByText(DEMO_STEPS[DEMO_STEPS.length - 1]!.text)).toBeInTheDocument();
    expect(next).toBeDisabled();
    expect(scene.wave).toHaveBeenCalledTimes(1);

    fireEvent.click(within(demo).getByRole('button', { name: 'Von vorn' }));
    expect(within(demo).getByText('Noch keine Nachricht. Starten Sie den Ablauf.')).toBeInTheDocument();
  });

  it('zeigt die Warteliste und den Status des Telefon-Checkouts', async () => {
    await renderPage();
    expect(screen.getByTestId('ki-bots-status-note')).toHaveTextContent('Telefon-Checkout');
    expect(screen.getByTestId('ki-bots-waitlist-pricing')).toHaveAttribute('href', KI_BOTS.waitlistHref);
    expect(document.querySelector('a[href^="/checkout"]')).toBeNull();
  });

  it('führt zu Warteliste und Chat-Assistent mit eigener Quelle', async () => {
    await renderPage();
    expect(screen.getByTestId('ki-bots-waitlist')).toHaveAttribute('href', '/warteliste?interest=bots&source=ki-bots');
    expect(screen.getByTestId('ki-bots-try')).toHaveAttribute('href', '/chatbot/start?source=ki-bots');
  });

  it('räumt die Szene beim Unmount auf', async () => {
    const view = await renderPage();
    view.unmount();
    expect(scene.dispose).toHaveBeenCalledTimes(1);
  });

  it('behält nach einem 3D-Fehler das Standbild und ermöglicht einen neuen Versuch', async () => {
    await renderPage();
    act(() => scene.options!.onError());
    expect(screen.getByAltText('SYNC, der RealSync-Roboter')).toBeVisible();
    expect(scene.dispose).toHaveBeenCalledTimes(1);
    scene.options = null;
    fireEvent.click(screen.getByRole('button', { name: '3D-Ansicht erneut starten' }));
    await waitFor(() => expect(scene.options).not.toBeNull());
  });

  it('bietet ohne IntersectionObserver alle sechs Player ohne automatisches Laden an', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    await renderPage();
    const players = [...document.querySelectorAll('audio')];
    expect(players).toHaveLength(6);
    expect(players.every((audio) => audio.preload === 'none' && audio.controls && !audio.autoplay)).toBe(true);
    expect(players.map((audio) => audio.querySelector('source')?.getAttribute('src'))).toEqual([
      '/audio/ki-bots/handwerk.mp3', '/audio/ki-bots/gastronomie.mp3', '/audio/ki-bots/kfz.mp3',
      '/audio/ki-bots/metzgerei.mp3', '/audio/ki-bots/hausverwaltung.mp3', '/audio/ki-bots/praxis.mp3',
    ]);
  });

  it('aktiviert nur sichtbare Player und räumt die Observer auf', async () => {
    const observers: Array<{ callback: IntersectionObserverCallback; disconnect: ReturnType<typeof vi.fn> }> = [];
    const observe = vi.fn();
    vi.stubGlobal('IntersectionObserver', vi.fn(function (callback: IntersectionObserverCallback, options: IntersectionObserverInit) {
      expect(options).toEqual({ rootMargin: '150px', threshold: 0.1 });
      const instance = { callback, observe, disconnect: vi.fn() };
      observers.push(instance);
      return instance;
    }));
    const view = await renderPage();
    expect(observers).toHaveLength(6);
    expect(document.querySelectorAll('audio')).toHaveLength(0);
    expect(screen.getAllByRole('button', { name: /Hörbeispiel für .* laden/ })).toHaveLength(6);
    act(() => observers[0]!.callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
    expect(document.querySelectorAll('audio')).toHaveLength(1);
    expect(screen.getByLabelText('Hörbeispiel Handwerk, Stimme castor')).toHaveAttribute('preload', 'none');
    expect(observers[0]!.disconnect).toHaveBeenCalled();
    view.unmount();
    expect(observers.every((observer) => observer.disconnect.mock.calls.length > 0)).toBe(true);
  });

  it('lässt den Player unabhängig vom Observer per Tastatur laden und fokussiert ihn', async () => {
    vi.stubGlobal('IntersectionObserver', vi.fn(function () { return { observe: vi.fn(), disconnect: vi.fn() }; }));
    await renderPage();
    const load = screen.getByRole('button', { name: 'Hörbeispiel für Handwerk laden' });
    load.focus();
    fireEvent.click(load);
    expect(screen.getByLabelText('Hörbeispiel Handwerk, Stimme castor')).toHaveFocus();
    expect(document.querySelectorAll('audio')).toHaveLength(1);
  });
});
