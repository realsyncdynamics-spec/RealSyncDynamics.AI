import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  CANONICAL_PLATFORM_PROGRAMS,
  EVERYDAY_AUTOMATION_PRESETS,
  resolveRegistryStatus,
  UNIFIED_CAPABILITIES,
} from '../../../src/features/unified-dashboard/unifiedCatalog';
import DefaultWorkspace, { UnifiedEinklangWorkspace } from '../../../src/features/unified-dashboard/UnifiedEinklangWorkspace';

const APP_SRC = readFileSync('src/App.tsx', 'utf8');
const CSS_SRC = readFileSync('src/styles/unified-einklang-dashboard.css', 'utf8');

function routeRegisteredInApp(rawHref: string): boolean {
  const cleanPath = rawHref.split('?')[0]!.split('#')[0]!;
  if (cleanPath.startsWith('/builder/')) {
    return APP_SRC.includes('path="/builder/:slug"') && APP_SRC.includes('path="/builder/:slug/code"');
  }
  const escaped = cleanPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`path="${escaped}"`).test(APP_SRC);
}

describe('Unified Einklang Dashboard — Katalog, Routen & Farbregel', () => {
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

  it('liest jeden gesetzten registryId ehrlich aus implementation-status.ts auf', () => {
    for (const cap of UNIFIED_CAPABILITIES) {
      if (cap.registryId) {
        expect(resolveRegistryStatus(cap.registryId), `Unbekannte registryId ${cap.registryId}`).not.toBeNull();
      }
    }
    for (const prog of CANONICAL_PLATFORM_PROGRAMS) {
      if (prog.registryId) {
        expect(resolveRegistryStatus(prog.registryId), `Unbekannte registryId ${prog.registryId}`).not.toBeNull();
      }
    }
  });

  it('hält die Farbregel „kein Blau/Cyan“ im Dashboard-Stylesheet ein', () => {
    expect(CSS_SRC).not.toMatch(/#00b8d4|#0ea5e9|#3b82f6|#2563eb|#06b6d4|cyan/i);
  });

  it('hält die Arbeitsfläche zunächst frei und öffnet erst die gewählte Aufgabe', async () => {
    render(<MemoryRouter><UnifiedEinklangWorkspace /></MemoryRouter>);
    expect(screen.getByText(/Alles im Einklang\./i)).toBeTruthy();
    expect(screen.queryByTestId('unified-einklang-stage')).toBeNull();
    expect(screen.getByRole('link', { name: /Meine Bots/i })).toHaveAttribute('href', '/app/bots');
    fireEvent.change(screen.getByLabelText('Werkzeug auswählen'), { target: { value: 'auto-gmail' } });
    const promptInput = screen.getByLabelText(/Was möchten Sie mit RealSync bauen oder automatisieren\?/i);
    fireEvent.change(promptInput, { target: { value: 'Gmail-Workflow für Bäckerei Hofmann mit Antwortentwurf und Freigabe' } });
    fireEvent.submit(promptInput.closest('form')!);
    await waitFor(() => expect(screen.getByTestId('unified-einklang-stage')).toBeTruthy());
  });
});
