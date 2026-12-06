/**
 * App Builder im App Studio (ADR 0012, Phase 3).
 *
 * Geprüft wird, was die Fläche verspricht:
 *   - Riskante Aufträge und fehlende Freigabe schließen das Gate: kein Modellaufruf
 *   - Ein erlaubter Auftrag geht mit dem Sitzungs-Mandanten an das Gateway
 *   - Gateway-Fehler werden angezeigt, nichts wird geschrieben
 *   - Speichern/Laden über die Projektspeicherung mit dem Sitzungs-Mandanten;
 *     ist der Endpunkt nicht erreichbar, wird nichts vorgetäuscht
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

import { AppBuilderStudio, type AppBuilderStudioProps } from '../../src/features/app-studio/apps/AppBuilderStudio';
import { APP_BUILDER_APP, getStudioApp } from '../../src/features/app-studio/registry';

type Persist = NonNullable<AppBuilderStudioProps['persist']>;

const SAVED = {
  id: 'p-1', tenantId: 'tenant-session', createdBy: 'user-1', slug: 'termine', title: 'Termine',
  files: { 'index.html': '<h1>Gespeichert</h1>' }, merkle: 'm', audit: [], messages: [], version: 3,
  prevHash: null, status: 'draft' as const, createdAt: '', updatedAt: '',
};

function makePersist(over: Partial<Persist> = {}): Persist {
  return {
    listBuilderProjects: vi.fn<Persist['listBuilderProjects']>(async () => ({
      kind: 'ok',
      data: [{ id: 'p-1', slug: 'termine', title: 'Termine', updatedAt: '', fileCount: 1, merkle: 'm', version: 3 }],
    })),
    loadBuilderProject: vi.fn<Persist['loadBuilderProject']>(async () => ({ kind: 'ok', data: SAVED })),
    saveBuilderProject: vi.fn<Persist['saveBuilderProject']>(async () => ({ kind: 'ok', data: { ...SAVED, version: 4 } })),
    ...over,
  };
}

function renderStudio(entitled = true, persist: Persist = makePersist()) {
  render(
    <MemoryRouter>
      <AppBuilderStudio header={<div data-testid="hdr" />} tenantId="tenant-session" entitled={entitled} persist={persist} />
    </MemoryRouter>,
  );
  return persist;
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
  it('zeigt einen ehrlichen Leerzustand und den Hinweis zur Speicherung', async () => {
    const persist = renderStudio();
    expect(screen.getByTestId('studio-preview-empty')).toBeInTheDocument();
    expect(screen.getByTestId('studio-appbuilder-persistence')).toHaveTextContent('erst mit „Speichern“');
    await waitFor(() => expect(persist.listBuilderProjects).toHaveBeenCalledWith('tenant-session'));
    expect(screen.getByRole('button', { name: /Speichern/ })).toBeDisabled();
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

  it('speichert das Ergebnis als Version mit dem Sitzungs-Mandanten', async () => {
    gatewayReply = {
      ok: true,
      text: '<boltArtifact title="t"><boltAction type="file" filePath="index.html"><h1>Hallo</h1></boltAction></boltArtifact>',
    };
    const persist = renderStudio();
    submit('Einfache Terminanfrage-Seite für einen Malerbetrieb.');
    await screen.findByText(/Datei-Aktion/);
    fireEvent.change(screen.getByLabelText('Projektname'), { target: { value: 'Termine Maler' } });
    fireEvent.click(screen.getByRole('button', { name: /Speichern/ }));
    expect(await screen.findByTestId('studio-appbuilder-persist-note')).toHaveTextContent('Version 4 gespeichert');
    expect(persist.saveBuilderProject).toHaveBeenCalledWith(
      'tenant-session',
      expect.objectContaining({
        slug: 'termine-maler',
        title: 'Termine Maler',
        files: { 'index.html': expect.stringContaining('<h1>Hallo</h1>') },
      }),
    );
  });

  it('lädt ein gespeichertes Projekt in die Vorschau', async () => {
    const persist = renderStudio();
    const select = await screen.findByLabelText(/Projekt$/);
    await waitFor(() => expect(screen.getByRole('option', { name: 'Termine · v3' })).toBeInTheDocument());
    fireEvent.change(select, { target: { value: 'p-1' } });
    expect(await screen.findByTestId('studio-appbuilder-persist-note')).toHaveTextContent('Version 3 geladen');
    expect(persist.loadBuilderProject).toHaveBeenCalledWith('tenant-session', 'p-1');
    expect(screen.getByTestId('studio-appbuilder-frame')).toBeInTheDocument();
  });

  it('sagt ehrlich, wenn die Speicherung nicht erreichbar ist, und sperrt Speichern', async () => {
    renderStudio(
      true,
      makePersist({
        listBuilderProjects: async () => ({ kind: 'error', status: 404, code: 'UNKNOWN_ENDPOINT', message: 'Endpunkt nicht ausgerollt' }),
      }),
    );
    expect(await screen.findByTestId('studio-appbuilder-persist-note')).toHaveTextContent('Endpunkt nicht ausgerollt');
    expect(screen.getByTestId('studio-appbuilder-persistence')).toHaveTextContent('nur für diese Sitzung');
    expect(screen.getByRole('button', { name: /Speichern/ })).toBeDisabled();
  });
});
