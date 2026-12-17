import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  CANONICAL_PLATFORM_PROGRAMS,
  EVERYDAY_AUTOMATION_PRESETS,
  resolveRegistryStatus,
  STRATEGIC_SYNC_PRODUCTS,
  UNIFIED_CAPABILITIES,
} from '../../../src/features/unified-dashboard/unifiedCatalog';
import DefaultWorkspace, {
  UnifiedEinklangWorkspace,
} from '../../../src/features/unified-dashboard/UnifiedEinklangWorkspace';

const APP_SRC = readFileSync('src/App.tsx', 'utf8');
const CSS_SRC = readFileSync('src/styles/unified-einklang-dashboard.css', 'utf8');
const HERO3D_SRC = readFileSync('src/features/unified-dashboard/PhotorealOrbitalHero3D.tsx', 'utf8');
const TERM_SRC = readFileSync('src/features/unified-dashboard/SyncMinimalTerminal.tsx', 'utf8');
const BROWSER_SRC = readFileSync('src/features/unified-dashboard/MinimalBrowserSurface.tsx', 'utf8');
const SITEOS_VIEW_SRC = readFileSync('src/features/siteos/SiteOsDashboardView.tsx', 'utf8');

function routeRegisteredInApp(rawHref: string): boolean {
  const cleanPath = rawHref.split('?')[0]!.split('#')[0]!;
  if (cleanPath.startsWith('/builder/')) {
    return APP_SRC.includes('path="/builder/:slug"') && APP_SRC.includes('path="/builder/:slug/code"');
  }
  const escaped = cleanPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`path="${escaped}"`).test(APP_SRC);
}

describe('Minimalist Grok · Browser · Terminal Dashboard', () => {
  it('stellt den Einstieg für die lazy geladenen Studio-Routen bereit', () => {
    expect(DefaultWorkspace).toBe(UnifiedEinklangWorkspace);
  });

  it('verlinkt ausschließlich auf echte, in src/App.tsx registrierte Routen', () => {
    for (const cap of UNIFIED_CAPABILITIES) {
      for (const rt of cap.routes) {
        expect(routeRegisteredInApp(rt.to), `${cap.id} → ${rt.to} fehlt in App.tsx`).toBe(true);
      }
    }
    for (const preset of EVERYDAY_AUTOMATION_PRESETS) {
      expect(
        routeRegisteredInApp(preset.directRoute),
        `${preset.id} → ${preset.directRoute} fehlt in App.tsx`,
      ).toBe(true);
    }
    for (const prod of STRATEGIC_SYNC_PRODUCTS) {
      expect(
        routeRegisteredInApp(prod.primaryRoute),
        `${prod.id} → ${prod.primaryRoute} fehlt in App.tsx`,
      ).toBe(true);
      for (const mod of prod.builtModules) {
        expect(
          routeRegisteredInApp(mod.to),
          `${prod.id} builtModule → ${mod.to} fehlt in App.tsx`,
        ).toBe(true);
      }
    }
    for (const prog of CANONICAL_PLATFORM_PROGRAMS) {
      expect(
        routeRegisteredInApp(prog.primaryRoute),
        `${prog.id} → ${prog.primaryRoute} fehlt in App.tsx`,
      ).toBe(true);
      for (const sub of prog.subRoutes) {
        expect(
          routeRegisteredInApp(sub.to),
          `${prog.id} subRoute → ${sub.to} fehlt in App.tsx`,
        ).toBe(true);
      }
    }
  });

  it('referenziert für alle 9 strategischen SYNC-Produkte existierende Assets in public/', () => {
    expect(STRATEGIC_SYNC_PRODUCTS.length).toBe(9);
    for (const prod of STRATEGIC_SYNC_PRODUCTS) {
      expect(
        existsSync(`public${prod.artSrc}`),
        `3D-Produkt-Asset fehlt: public${prod.artSrc}`,
      ).toBe(true);
    }
  });

  it('löst jeden gesetzten registryId ehrlich aus implementation-status.ts auf', () => {
    for (const cap of UNIFIED_CAPABILITIES) {
      if (cap.registryId) {
        expect(resolveRegistryStatus(cap.registryId), `Unbekannte registryId ${cap.registryId}`).not.toBeNull();
      }
    }
    for (const prod of STRATEGIC_SYNC_PRODUCTS) {
      if (prod.registryId) {
        expect(resolveRegistryStatus(prod.registryId), `Unbekannte registryId ${prod.registryId}`).not.toBeNull();
      }
      if (prod.noteRegistryId) {
        expect(
          resolveRegistryStatus(prod.noteRegistryId),
          `Unbekannte noteRegistryId ${prod.noteRegistryId}`,
        ).not.toBeNull();
      }
    }
    for (const prog of CANONICAL_PLATFORM_PROGRAMS) {
      if (prog.registryId) {
        expect(resolveRegistryStatus(prog.registryId), `Unbekannte registryId ${prog.registryId}`).not.toBeNull();
      }
    }
  });

  it('hält die Farbregel „kein Blau/Cyan“ sowie „kein Math.random()“ in allen Dashboard-Flächen ein', () => {
    const forbiddenBlue = /#00b8d4|#0ea5e9|#3b82f6|#2563eb|#06b6d4|0x00b8d4|0x3b82f6|cyan/i;
    expect(CSS_SRC).not.toMatch(forbiddenBlue);
    expect(HERO3D_SRC).not.toMatch(forbiddenBlue);
    expect(TERM_SRC).not.toMatch(forbiddenBlue);
    expect(BROWSER_SRC).not.toMatch(forbiddenBlue);
    expect(HERO3D_SRC).not.toContain('Math.random(');
    expect(TERM_SRC).not.toContain('Math.random(');
    expect(SITEOS_VIEW_SRC).not.toMatch(forbiddenBlue);
    expect(SITEOS_VIEW_SRC).toContain('UnifiedEinklangWorkspace');
    expect(SITEOS_VIEW_SRC).not.toContain('Websites mit eingebauter Governance');
  });

  it('startet minimalistisch im Grok-Orbital-Design und öffnet bei Eingabe den Grok + Browser/Terminal Split', async () => {
    render(
      <MemoryRouter>
        <UnifiedEinklangWorkspace />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Sync.AI');
    expect(screen.getByTestId('photoreal-orbital-hero-3d')).toBeTruthy();
    expect(screen.queryByText(/Alles im Einklang/i)).toBeNull();
    expect(screen.queryByTestId('unified-einklang-stage')).toBeNull();
    expect(screen.getByRole('link', { name: /Meine Bots/i })).toHaveAttribute('href', '/app/bots');

    fireEvent.change(screen.getByLabelText('Werkzeug auswählen'), {
      target: { value: 'auto-gmail' },
    });
    const promptInput = screen.getByLabelText(/Was möchten Sie mit RealSync bauen oder automatisieren\?/i);
    fireEvent.change(promptInput, {
      target: { value: 'Gmail-Workflow für Bäckerei Hofmann mit Antwortentwurf und Freigabe' },
    });
    fireEvent.submit(promptInput.closest('form')!);

    await waitFor(() => {
      expect(screen.getByTestId('unified-einklang-stage')).toBeTruthy();
      expect(screen.getByText(/Gmail Posteingang/i)).toBeTruthy();
    });
  }, 15000);

  it('wechselt nahtlos zwischen Grok, Minimal-Browser und interaktivem SYNC-Terminal (inkl. Web-Crypto SHA-256)', async () => {
    render(
      <MemoryRouter>
        <UnifiedEinklangWorkspace />
      </MemoryRouter>,
    );

    // 1. Wechsel in den Minimal-Browser
    fireEvent.click(screen.getByRole('tab', { name: /Browser/i }));
    expect(screen.getByTestId('minimal-browser-surface')).toBeTruthy();

    // 2. Wechsel in das Minimal-Terminal und Ausführung eines echten SHA-256 Befehls
    fireEvent.click(screen.getByRole('tab', { name: /Terminal/i }));
    expect(screen.getByTestId('sync-minimal-terminal')).toBeTruthy();

    const termInput = screen.getByLabelText('Terminal-Befehl eingeben');
    fireEvent.change(termInput, { target: { value: 'hash realsync' } });
    fireEvent.submit(termInput.closest('form')!);

    await waitFor(() => {
      expect(screen.getByText(/SHA-256 \(Web Crypto\):/i)).toBeTruthy();
    });
  }, 15000);
});

describe('Vorlagen im eingebetteten Studio', () => {
  it('übernimmt eine Videovorlage zur Bearbeitung und verlinkt geschützte Bereiche', () => {
    const view = render(<MemoryRouter><UnifiedEinklangWorkspace embedded initialCapability="video" /></MemoryRouter>);
    const video = UNIFIED_CAPABILITIES.find((cap) => cap.id === 'video')!;
    const select = view.getByLabelText('Vorlage für den Auftrag übernehmen');
    const input = view.getByLabelText('Was möchten Sie mit RealSync bauen oder automatisieren?') as HTMLInputElement;
    fireEvent.change(select, { target: { value: '0' } });
    expect(input.value).toBe(video.starterPrompts[0]);
    expect(document.activeElement).toBe(input);
    expect(view.getByRole('link', { name: 'Integrationen' }).getAttribute('href')).toBe('/app/connectors');
    expect(view.getByRole('link', { name: 'Voice-Sitzungen' }).getAttribute('href')).toBe('/app/voice');
  });
});
