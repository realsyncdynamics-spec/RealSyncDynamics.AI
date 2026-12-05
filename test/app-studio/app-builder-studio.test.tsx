/**
 * App Builder im App Studio (ADR 0012, Phase 3).
 *
 * Geprüft wird, was die Fläche verspricht:
 *   - Riskante Aufträge und fehlende Freigabe schließen das Gate: kein Modellaufruf
 *   - Ein erlaubter Auftrag geht mit dem Sitzungs-Mandanten an das Gateway
 *   - Gateway-Fehler werden angezeigt, nichts wird geschrieben
 *   - Die Fläche sagt ehrlich, dass im Studio nichts gespeichert wird
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const gatewayCalls: Array<{ tenantId: string; prompt: string }> = [];
let gatewayReply: { ok: true; text: string } | { ok: false; error: string } = { ok: false, error: 'unset' };
vi.mock('../../src/features/app-builder/gateway', () => ({
  generateViaRealSyncGatewayStream: async (args: { tenantId: string; prompt: string }) => {
    gatewayCalls.push({ tenantId: args.tenantId, prompt: args.prompt });
    return gatewayReply;
  },
}));
vi.mock('../../src/features/supabase/SupabaseAuthContext', () => ({
  useSupabaseAuth: () => ({ isAuthenticated: true, user: { id: 'user-1' } }),
}));

import { AppBuilderStudio } from '../../src/features/app-studio/apps/AppBuilderStudio';
import { APP_BUILDER_APP, getStudioApp } from '../../src/features/app-studio/registry';

function renderStudio(entitled = true) {
  return render(
    <MemoryRouter>
      <AppBuilderStudio header={<div data-testid="hdr" />} tenantId="tenant-session" entitled={entitled} />
    </MemoryRouter>,
  );
}

function submit(text: string) {
  fireEvent.change(screen.getByLabelText('Auftrag an den App Builder'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Auftrag ausführen' }));
}

beforeEach(() => {
  gatewayCalls.length = 0;
  gatewayReply = { ok: false, error: 'unset' };
});

describe('App-Builder-Manifest', () => {
  it('ist registriert und nennt die Gateway-Engine', () => {
    expect(getStudioApp('app-builder')).toBe(APP_BUILDER_APP);
    expect(APP_BUILDER_APP.assistant.engine.kind).toBe('ai-gateway');
    expect(APP_BUILDER_APP.entitlements).toEqual(['siteos.builder']);
  });
});

describe('AppBuilderStudio', () => {
  it('zeigt einen ehrlichen Leerzustand und den Hinweis zur Speicherung', () => {
    renderStudio();
    expect(screen.getByTestId('studio-preview-empty')).toBeInTheDocument();
    expect(screen.getByTestId('studio-appbuilder-persistence')).toHaveTextContent('nicht gespeichert');
  });

  it('schließt das Gate bei einem Hochrisiko-Auftrag: kein Modellaufruf', async () => {
    renderStudio();
    submit('Baue eine Gesichtserkennung für den Eingang.');
    expect(await screen.findByText(/Gate geschlossen/)).toBeInTheDocument();
    expect(gatewayCalls).toHaveLength(0);
  });

  it('schließt das Gate ohne Freigabe: kein Modellaufruf', async () => {
    renderStudio(false);
    submit('Einfache Terminanfrage-Seite für einen Malerbetrieb.');
    expect(await screen.findByText(/Gate geschlossen/)).toBeInTheDocument();
    expect(gatewayCalls).toHaveLength(0);
  });

  it('schickt einen erlaubten Auftrag mit dem Sitzungs-Mandanten an das Gateway', async () => {
    gatewayReply = {
      ok: true,
      text: '<boltArtifact title="t"><boltAction type="file" filePath="index.html"><h1>Hallo</h1></boltAction></boltArtifact>',
    };
    renderStudio();
    submit('Einfache Terminanfrage-Seite für einen Malerbetrieb.');
    await waitFor(() => expect(gatewayCalls).toHaveLength(1));
    expect(gatewayCalls[0].tenantId).toBe('tenant-session');
    expect(await screen.findByText(/Datei-Aktion/)).toBeInTheDocument();
  });

  it('zeigt einen Gateway-Fehler und schreibt nichts', async () => {
    gatewayReply = { ok: false, error: 'Gateway nicht erreichbar' };
    renderStudio();
    submit('Einfache Terminanfrage-Seite für einen Malerbetrieb.');
    expect(await screen.findByRole('alert')).toHaveTextContent('Gateway nicht erreichbar');
    expect(screen.getByText(/nichts geschrieben/)).toBeInTheDocument();
    expect(screen.getByTestId('studio-preview-empty')).toBeInTheDocument();
  });
});
