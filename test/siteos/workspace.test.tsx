import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useParams, Link } from 'react-router-dom';
import { analyzeBlueprint, applyPageOperations, applySiteDesignTemplate, buildSiteFromPrompt, canonicalHash, type SiteBlueprint } from '../../packages/siteos-core/src/index';
import { pageToPuckData, type PuckPageData } from '../../src/features/siteos/editor/blueprintPuckAdapter';

/**
 * Der App Builder Workspace (`/builder/:slug`), Phase 2 PR A — die Shell.
 *
 * Geprüft wird die Schnittstelle zum Server und die Wahrheit der Kopfzeile:
 * Was geladen wird, was beim Speichern geschickt wird, und dass „gespeichert"
 * nur dasteht, wenn der Server eine Version angelegt hat. Puck selbst ist
 * durch einen Stellvertreter ersetzt, der dieselben Props bedient.
 */
const api = {
  loadLatestBlueprint: vi.fn(),
  editSite: vi.fn(),
  evaluatePublish: vi.fn(),
  bindSiteProject: vi.fn(),
  deployPublishPreview: vi.fn(),
  deployPublishProduction: vi.fn(),
  listBlueprintChain: vi.fn(),
  listEvaluations: vi.fn(),
  listCustodyEvents: vi.fn(),
  listAgentRuns: vi.fn(),
  listProductionVersions: vi.fn(),
  rollbackProductionVersion: vi.fn(),
};
vi.mock('../../src/features/siteos/siteOsApi', () => ({
  loadLatestBlueprint: (...a: unknown[]) => api.loadLatestBlueprint(...a),
  editSite: (...a: unknown[]) => api.editSite(...a),
  evaluatePublish: (...a: unknown[]) => api.evaluatePublish(...a),
  bindSiteProject: (...a: unknown[]) => api.bindSiteProject(...a),
  deployPublishPreview: (...a: unknown[]) => api.deployPublishPreview(...a),
  deployPublishProduction: (...a: unknown[]) => api.deployPublishProduction(...a),
  listBlueprintChain: (...a: unknown[]) => api.listBlueprintChain(...a),
  listEvaluations: (...a: unknown[]) => api.listEvaluations(...a),
  listCustodyEvents: (...a: unknown[]) => api.listCustodyEvents(...a),
  listAgentRuns: (...a: unknown[]) => api.listAgentRuns(...a),
  listProductionVersions: (...a: unknown[]) => api.listProductionVersions(...a),
  rollbackProductionVersion: (...a: unknown[]) => api.rollbackProductionVersion(...a),
  errorMessage: (e: { message?: string }) => e.message ?? 'Fehler',
}));

let authenticated = true;
const entState = {
  tier: 'starter' as string,
  loading: false,
  features: {} as Record<string, boolean | number>,
};
vi.mock('../../src/features/supabase/SupabaseAuthContext', () => ({
  useSupabaseAuth: () => ({ isAuthenticated: authenticated }),
}));
vi.mock('../../src/core/billing/useEntitlements', () => ({
  useEntitlements: () => ({
    tier: entState.tier,
    loading: entState.loading,
    features: entState.features,
  }),
}));
vi.mock('../../src/core/access/TenantProvider', () => ({
  useTenant: () => ({ activeTenantId: 'tenant-1', loading: false }),
}));
vi.mock('../../src/features/billing/checkout', () => ({ createSiteOsCheckoutSession: vi.fn() }));
const previewFrame = vi.fn();
vi.mock('../../src/components/preview/SandboxedPreviewFrame', () => ({
  SandboxedPreviewFrame: (props: { html: string }) => { previewFrame(props); return null; },
}));

// Stellvertreter für Puck: rendert die Rahmen-Props des Workspace und bietet
// einen Knopf, der eine bearbeitete Seite meldet — wie Puck über `onChange`.
let editorProps: Record<string, unknown> | null = null;
vi.mock('../../src/features/siteos/editor/SiteOsBlockEditor', () => ({
  default: (props: Record<string, unknown>) => {
    editorProps = props;
    const stored = props.storedBlueprint as SiteBlueprint;
    const change = props.onPageDataChange as (path: string, data: PuckPageData) => void;
    const renderLeft = props.renderLeft as (parts: { outline: React.ReactNode; components: React.ReactNode }) => React.ReactNode;
    const renderRight = props.renderRight as (parts: { fields: React.ReactNode }) => React.ReactNode;
    return (
      <div data-testid="editor" data-revision={String(props.revision)} data-page={String(props.pagePath)} data-pane={String(props.mobilePane)}>
        <div data-testid="left">{renderLeft({ outline: <div>stub:outline</div>, components: <div>stub:components</div> })}</div>
        <button onClick={() => {
          const data = pageToPuckData(stored.pages[0]);
          const hero = data.content.find((c) => c.type === 'hero')!;
          hero.props = { ...hero.props, headline: 'Praxis Dr. Muster' };
          change('/', data);
        }}>stub:edit-hero</button>
        {props.canvasHeader as React.ReactNode}
        <div data-testid="right">{renderRight({ fields: <div>stub:fields</div> })}</div>
      </div>
    );
  },
}));

const { default: AppBuilderWorkspacePage } = await import('../../src/features/siteos/workspace/AppBuilderWorkspacePage');

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="location">{loc.pathname}{loc.search}</div>;
}

function CodePageStub() {
  const { slug = '' } = useParams<{ slug: string }>();
  const loc = useLocation();
  return (
    <div>
      <div data-testid="location">{loc.pathname}{loc.search}</div>
      <Link to={`/builder/${slug}${loc.search}`} data-testid="back-to-puck">
        Zurück zu SiteOS / Puck
      </Link>
    </div>
  );
}

async function sample() {
  const { blueprint } = await buildSiteFromPrompt('Erstelle eine Website für einen Zahnarzt in Hamburg.', {
    locale: 'de', model: 'test-model', createdAt: '2026-09-06T00:00:00.000Z',
  });
  return { blueprint, sha256: await canonicalHash(blueprint) };
}

function storedRow(blueprint: SiteBlueprint, sha256: string, version = 1, projectId: string | null = null) {
  return {
    id: `bp-${version}`, project_id: projectId, version, blueprint, content_sha256: sha256, prev_hash: null,
    status: 'draft', origin_source: 'ai-builder', origin_model: 'test-model', created_at: '2026-09-06T00:00:00.000Z',
  };
}

function renderWorkspace(slug: string, search = '') {
  return render(
    <MemoryRouter initialEntries={[`/builder/${slug}${search}`]}>
      <Routes>
        <Route path="/builder/:slug/code" element={<CodePageStub />} />
        <Route path="/builder/:slug" element={<AppBuilderWorkspacePage />} />
        <Route path="/welcome" element={<LocationProbe />} />
        <Route path="/unified-entry/transformation" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  previewFrame.mockReset();
  editorProps = null;
  authenticated = true;
  entState.tier = 'starter';
  entState.loading = false;
  entState.features = {};
  window.history.replaceState({}, '', '/builder/x');
  api.listBlueprintChain.mockResolvedValue([]);
  api.listEvaluations.mockResolvedValue([]);
  api.listCustodyEvents.mockResolvedValue([]);
  api.listAgentRuns.mockResolvedValue([]);
  api.listProductionVersions.mockResolvedValue({
    kind: 'ok',
    data: { ok: true, project_id: '', current_deployment_id: null, can_rollback: false, versions: [] },
  });
  api.bindSiteProject.mockResolvedValue({
    kind: 'ok',
    data: {
      ok: true,
      created: true,
      project: { id: 'project-1', name: 'Praxis Dr. Muster', status: 'draft' },
      blueprint_id: 'bp-1',
      version: 1,
      audit_recorded: true,
    },
  });
});

describe('App Builder Workspace — Laden', () => {
  it('lädt die jüngste Version des Slugs im eigenen Mandanten und setzt den Editor darauf', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    expect(api.loadLatestBlueprint).toHaveBeenCalledWith('tenant-1', blueprint.slug);
    expect(editorProps?.storedBlueprint).toBe(blueprint);
    expect(screen.getByTestId('save-state').getAttribute('data-state')).toBe('saved');
    expect(screen.getByText(`Gespeichert · v1`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Speichern$/ })).toBeDisabled();
    // Die Seitenliste kommt aus dem Blueprint, nicht aus einer festen Liste.
    const nav = within(screen.getByTestId('left'));
    for (const page of blueprint.pages) {
      const row = nav.getAllByTestId('page-row').find(
        (candidate) => candidate.getAttribute('data-path') === page.path,
      );
      expect(row).toBeTruthy();
      expect(
        within(row!).getByRole('button', {
          pressed: page.path === blueprint.pages[0].path,
        }),
      ).toBeInTheDocument();
    }
  });

  it('meldet ein fehlendes Projekt als NOT_FOUND statt eine leere Shell zu zeigen', async () => {
    api.loadLatestBlueprint.mockResolvedValue(null);
    renderWorkspace('gibt-es-nicht');
    await waitFor(() => expect(screen.getByText('Projekt nicht gefunden')).toBeInTheDocument());
    expect(screen.queryByTestId('editor')).not.toBeInTheDocument();
    expect(api.editSite).not.toHaveBeenCalled();
  });

  it('lädt ohne siteos.builder keinen Blueprint und zeigt stattdessen das Upgrade-Panel', async () => {
    entState.tier = 'free';
    entState.features = {};
    renderWorkspace('praxis');
    await waitFor(() => expect(screen.getByTestId('builder-upgrade-panel')).toBeInTheDocument());
    expect(screen.getByTestId('builder-upgrade-panel')).toHaveAttribute('data-reason', 'no_entitlement');
    expect(api.loadLatestBlueprint).not.toHaveBeenCalled();
  });

  it('schickt nicht angemeldete Nutzer nach /welcome mit Rücksprung', async () => {
    authenticated = false;
    renderWorkspace('praxis');
    await waitFor(() => expect(screen.getByTestId('location').textContent).toMatch(/^\/welcome\?next=/));
    expect(api.loadLatestBlueprint).not.toHaveBeenCalled();
  });
});

describe('App Builder Workspace — Speichern', () => {
  it('schickt beim Speichern nur die Bearbeitung mit base_sha256 und zeigt danach die neue Version', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    api.editSite.mockResolvedValue({
      kind: 'ok',
      data: { ok: true, unchanged: false, blueprint_id: 'bp-2', slug: blueprint.slug, version: 2, content_sha256: 'b'.repeat(64), prev_hash: sha256, blueprint, findings: [], scores: {}, changes: [{ code: 'block.edited', path: '/', blockId: 'root--hero--1', kind: 'hero', summary: 'Hero bearbeitet.', complianceNote: null }], rejected: [] },
    });
    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());

    fireEvent.click(screen.getByText('stub:edit-hero'));
    await waitFor(() => expect(screen.getByTestId('save-state').getAttribute('data-state')).toBe('unsaved'));
    // Prüfen ist gesperrt, solange die gespeicherte Version nicht die gezeigte ist.
    expect(screen.getByRole('button', { name: /Prüfen/ })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /^Speichern$/ }));
    await waitFor(() => expect(api.editSite).toHaveBeenCalledTimes(1));
    const call = api.editSite.mock.calls[0][0] as { tenant_id: string; slug: string; base_sha256: string; edits: { path: string; blocks: { kind: string; content?: Record<string, unknown> }[] }[] };
    expect(call).toMatchObject({ tenant_id: 'tenant-1', slug: blueprint.slug, base_sha256: sha256 });
    const hero = call.edits[0].blocks.find((b) => b.kind === 'hero')!;
    expect(hero.content).toEqual({ headline: 'Praxis Dr. Muster' });
    for (const block of call.edits[0].blocks) {
      expect(block).not.toHaveProperty('aiGenerated');
      expect(block).not.toHaveProperty('processesPersonalData');
    }

    await waitFor(() => expect(screen.getByText('Gespeichert · v2')).toBeInTheDocument());
    expect(screen.getByTestId('editor').getAttribute('data-revision')).toBe('2');
    // Nach dem Speichern verfällt eine frühere Gate-Bewertung; Prüfen ist wieder möglich.
    expect(screen.getByRole('button', { name: /Prüfen/ })).toBeEnabled();
  });

  it('zeigt einen Fehlschlag als Fehlschlag und behält die Bearbeitung', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    api.editSite.mockResolvedValue({ kind: 'conflict', message: 'Der Entwurf wurde inzwischen an anderer Stelle geändert.' });
    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    fireEvent.click(screen.getByText('stub:edit-hero'));
    await waitFor(() => expect(screen.getByTestId('save-state').getAttribute('data-state')).toBe('unsaved'));
    fireEvent.click(screen.getByRole('button', { name: /^Speichern$/ }));
    await waitFor(() => expect(screen.getByTestId('save-state').getAttribute('data-state')).toBe('failed'));
    expect(screen.getByText(/an anderer Stelle geändert/)).toBeInTheDocument();
    const local = editorProps?.localBlueprint as SiteBlueprint;
    expect(local.pages[0].blocks.find((b) => b.kind === 'hero')?.content.headline).toBe('Praxis Dr. Muster');
  });

  it('behauptet nichts, wenn der Server keine Version angelegt hat', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    api.editSite.mockResolvedValue({ kind: 'ok', data: { ok: true, unchanged: true, slug: blueprint.slug, version: 1, content_sha256: sha256, blueprint, findings: [], scores: {}, changes: [], rejected: [] } });
    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    fireEvent.click(screen.getByText('stub:edit-hero'));
    await waitFor(() => expect(screen.getByTestId('save-state').getAttribute('data-state')).toBe('unsaved'));
    fireEvent.click(screen.getByRole('button', { name: /^Speichern$/ }));
    await waitFor(() => expect(api.editSite).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('tab', { name: 'Konsole' }));
    await waitFor(() => expect(screen.getByText(/keine neue Version angelegt/)).toBeInTheDocument());
    expect(screen.queryByText('Gespeichert · v2')).not.toBeInTheDocument();
  });
});

describe('App Builder Workspace — Prüfung, Vorschau, Leisten', () => {
  it('listet die Befunde der statischen Analyse der lokalen Fassung — keine erfundenen', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    const expected = analyzeBlueprint(blueprint);
    const tab = screen.getByRole('tab', { name: expected.length > 0 ? `Probleme (${expected.length})` : 'Probleme' });
    fireEvent.click(tab);
    for (const finding of expected.slice(0, 3)) {
      expect(screen.getAllByText(finding.code, { exact: false }).length).toBeGreaterThan(0);
    }
    expect(screen.getByText(/Noch keine Bewertung/)).toBeInTheDocument();
  });

  it('bewertet auf „Prüfen" die gespeicherte Version über das Publish Gate und zeigt das Ergebnis unverändert', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    api.evaluatePublish.mockResolvedValue({ kind: 'ok', data: { ok: true, evaluation: {
      status: 'blocked', evidence_complete: true, backend_preservation: 'preserve_all', policy_compliant: false,
      human_approval_required: false, publishable: false, evaluated_at: '2026-09-07T10:00:00.000Z', evaluation_id: 'eval-1234-abcd',
      artifact_sha256: 'c'.repeat(64), blockers: ['Impressum fehlt.'], warnings: [],
    } } });
    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Prüfen/ }));
    await waitFor(() => expect(api.evaluatePublish).toHaveBeenCalledWith({ tenant_id: 'tenant-1', blueprint_id: 'bp-1', base_url: undefined }));
    await waitFor(() => expect(screen.getByText('Impressum fehlt.')).toBeInTheDocument());
    expect(screen.getByText(/Nicht veröffentlichbar \(blocked\)/)).toBeInTheDocument();
  });

  it('stellt eine echte Cloudflare-Vorschau erst nach bestandenem Gate bereit', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    api.evaluatePublish.mockResolvedValue({ kind: 'ok', data: { ok: true, evaluation: {
      status: 'passed', evidence_complete: true, backend_preservation: 'preserve_all', policy_compliant: true,
      human_approval_required: false, publishable: true, evaluated_at: '2026-10-06T10:00:00.000Z', evaluation_id: 'eval-preview-1',
      artifact_sha256: 'c'.repeat(64), blockers: [], warnings: [],
    } } });
    api.deployPublishPreview.mockResolvedValue({
      kind: 'ok',
      data: {
        ok: true,
        preview: {
          url: 'https://preview-abc.example.pages.dev',
          deployment_id: 'dep-1',
          project_name: 'praxis-bp1',
          branch: 'preview-cccccccccccc',
          environment: 'preview',
          artifact_sha256: 'c'.repeat(64),
          evaluation_id: 'eval-preview-2',
          production: false,
        },
      },
    });

    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());

    const previewDeploy = screen.getByRole('button', { name: 'Cloudflare-Vorschau bereitstellen' });
    expect(previewDeploy).toBeDisabled();
    expect(previewDeploy.getAttribute('title')).toMatch(/Prüfen/);

    fireEvent.click(screen.getByRole('button', { name: /Prüfen/ }));
    await waitFor(() => expect(previewDeploy).toBeEnabled());
    fireEvent.click(previewDeploy);

    await waitFor(() => expect(api.deployPublishPreview).toHaveBeenCalledTimes(1));
    expect(api.bindSiteProject).toHaveBeenCalledWith({
      tenant_id: 'tenant-1',
      blueprint_id: 'bp-1',
    });
    expect(api.bindSiteProject.mock.invocationCallOrder[0]).toBeLessThan(
      api.deployPublishPreview.mock.invocationCallOrder[0],
    );
    expect(api.deployPublishPreview).toHaveBeenCalledWith({
      tenant_id: 'tenant-1',
      blueprint_id: 'bp-1',
      confirm_preview_deploy: true,
    });
    const link = await screen.findByRole('link', { name: 'Cloudflare-Vorschau öffnen' });
    expect(link).toHaveAttribute('href', 'https://preview-abc.example.pages.dev');
    expect(api.deployPublishPreview.mock.calls[0][0]).not.toHaveProperty('confirm_go');
    expect(api.deployPublishPreview.mock.calls[0][0]).not.toHaveProperty('artifact_sha256');
  });


  it('überspringt project-bind bei bereits gebundener Site', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256, 1, 'project-existing'));
    api.evaluatePublish.mockResolvedValue({ kind: 'ok', data: { ok: true, evaluation: {
      status: 'passed', evidence_complete: true, backend_preservation: 'preserve_all', policy_compliant: true,
      human_approval_required: false, publishable: true, evaluated_at: '2026-10-06T10:00:00.000Z', evaluation_id: 'eval-bound-1',
      artifact_sha256: 'd'.repeat(64), blockers: [], warnings: [],
    } } });
    api.deployPublishPreview.mockResolvedValue({
      kind: 'ok',
      data: {
        ok: true,
        preview: {
          url: 'https://preview-existing.example.pages.dev',
          deployment_id: 'dep-existing',
          project_name: 'praxis-existing',
          branch: 'preview-dddddddddddd',
          environment: 'preview',
          artifact_sha256: 'd'.repeat(64),
          evaluation_id: 'eval-bound-2',
          production: false,
        },
      },
    });

    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Prüfen/ }));
    const previewDeploy = screen.getByRole('button', { name: 'Cloudflare-Vorschau bereitstellen' });
    await waitFor(() => expect(previewDeploy).toBeEnabled());
    fireEvent.click(previewDeploy);

    await waitFor(() => expect(api.deployPublishPreview).toHaveBeenCalledTimes(1));
    expect(api.bindSiteProject).not.toHaveBeenCalled();
  });

  it('veröffentlicht erst nach realer Vorschau und ausdrücklicher Bestätigung live', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    api.evaluatePublish.mockResolvedValue({ kind: 'ok', data: { ok: true, evaluation: {
      status: 'passed', evidence_complete: true, backend_preservation: 'preserve_all', policy_compliant: true,
      human_approval_required: false, publishable: true, evaluated_at: '2026-10-06T10:00:00.000Z', evaluation_id: 'eval-preview-1',
      artifact_sha256: 'c'.repeat(64), blockers: [], warnings: [],
    } } });
    api.deployPublishPreview.mockResolvedValue({
      kind: 'ok',
      data: {
        ok: true,
        preview: {
          url: 'https://preview-abc.example.pages.dev',
          deployment_id: 'dep-1',
          project_name: 'praxis-bp1',
          branch: 'preview-cccccccccccc',
          environment: 'preview',
          artifact_sha256: 'c'.repeat(64),
          evaluation_id: 'eval-preview-2',
          production: false,
        },
      },
    });
    api.deployPublishProduction.mockResolvedValue({
      kind: 'ok',
      data: {
        ok: true,
        production: {
          url: 'https://praxis-bp1.pages.dev',
          deployment_id: 'dep-prod-1',
          project_name: 'praxis-bp1',
          branch: 'main',
          environment: 'production',
          artifact_sha256: 'c'.repeat(64),
          evaluation_id: 'eval-prod-1',
          preview_deployment_id: 'dep-1',
          deployed_at: '2026-10-06T10:05:00.000Z',
          production: true,
          recording_complete: true,
          recording_warnings: [],
        },
      },
    });
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);

    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Live veröffentlichen' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Prüfen/ }));
    const previewDeploy = screen.getByRole('button', { name: 'Cloudflare-Vorschau bereitstellen' });
    await waitFor(() => expect(previewDeploy).toBeEnabled());
    fireEvent.click(previewDeploy);

    const live = await screen.findByRole('button', { name: 'Live veröffentlichen' });
    fireEvent.click(live);

    await waitFor(() => expect(api.deployPublishProduction).toHaveBeenCalledTimes(1));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(api.deployPublishProduction).toHaveBeenCalledWith({
      tenant_id: 'tenant-1',
      blueprint_id: 'bp-1',
      confirm_preview: true,
      confirm_go: true,
    });
    const liveLink = await screen.findByRole('link', { name: 'Live-Seite öffnen' });
    expect(liveLink).toHaveAttribute('href', 'https://praxis-bp1.pages.dev');
    expect(api.deployPublishProduction.mock.calls[0][0]).not.toHaveProperty('files');
    expect(api.deployPublishProduction.mock.calls[0][0]).not.toHaveProperty('artifact_sha256');

    confirmSpy.mockRestore();
  });

  it('zeigt in der Vorschau das echte Dokument der lokalen Fassung', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    fireEvent.click(screen.getByText('stub:edit-hero'));
    fireEvent.click(screen.getAllByRole('button', { name: /Vorschau/ })[0]);
    await waitFor(() => expect(previewFrame).toHaveBeenCalled());
    const html = previewFrame.mock.calls.at(-1)?.[0].html as string;
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('Praxis Dr. Muster');
    expect(screen.queryByTestId('editor')).not.toBeInTheDocument();
  });

  it('bietet unterhalb von lg eine Bereichswahl und reicht sie an den Editor durch', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    const tabs = screen.getByRole('tablist', { name: 'Bereich' });
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Projekt', 'Editor', 'Assistent', 'Protokoll']);
    fireEvent.click(within(tabs).getByRole('tab', { name: 'Assistent' }));
    await waitFor(() => expect(screen.getByTestId('editor').getAttribute('data-pane')).toBe('right'));
  });

  it('führt den KI-Neubau über den Erstbau — mit Quelle und Anweisung, ohne LLM-Anbindung hier', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    renderWorkspace(blueprint.slug, '?source=https%3A%2F%2Fihre-firma.de%2F');
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('Anweisung an die KI'), { target: { value: 'Hero hochwertiger' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mit KI neu bauen' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/unified-entry/transformation?url=https%3A%2F%2Fihre-firma.de%2F&instruction=Hero%20hochwertiger'));
  });

  it('sperrt den KI-Neubau ohne bekannte Quelle, statt eine zu raten', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    expect(screen.getByLabelText('Anweisung an die KI')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Mit KI neu bauen' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Website fertig umsetzen/ })).not.toBeInTheDocument();
  });
});

describe('App Builder Workspace — rechte Spalte und Governance-Status (A-Nachtrag)', () => {
  function evaluationRow(over: Partial<{ blueprint_id: string; publishable: boolean; status: string; human_approval_required: boolean; approved_by: string | null; blockers: string[] }>) {
    return {
      id: 'ev-1', blueprint_id: 'bp-1', artifact_sha256: 'c'.repeat(64), blueprint_sha256: 'a'.repeat(64), status: 'blocked',
      publishable: false, human_approval_required: false, blockers: [], warnings: [], approved_by: null, approved_at: null,
      evaluated_at: '2026-09-07T10:00:00.000Z', ...over,
    };
  }

  it('führt rechts die vier Tabs Assistent · Eigenschaften · Probleme · Governance; unten bleiben Konsole und Verlauf', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    const right = within(screen.getByTestId('right'));
    const labels = right.getAllByRole('tab').map((t) => t.textContent?.replace(/ \(\d+\)$/, ''));
    expect(labels).toEqual(['Assistent', 'Eigenschaften', 'Probleme', 'Governance']);
    const bottom = within(screen.getByRole('tablist', { name: 'Leisten' }));
    expect(bottom.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Konsole', 'Verlauf']);
    // Der Assistent ist der Startzustand; die Puck-Felder liegen im Tab „Eigenschaften".
    expect(right.getByLabelText('Anweisung an die KI')).toBeInTheDocument();
    expect(right.queryByText('stub:fields')).not.toBeInTheDocument();
    fireEvent.click(right.getByRole('tab', { name: 'Eigenschaften' }));
    expect(right.getByText('stub:fields')).toBeInTheDocument();
    expect(right.getByText('Ausgewählter Baustein')).toBeInTheDocument();
    fireEvent.click(right.getByRole('tab', { name: 'Governance' }));
    expect(right.getByText(sha256)).toBeInTheDocument();
  });

  it('zeigt in der Kopfzeile „Keine Bewertung", solange keine Bewertung der gespeicherten Version vorliegt — nie „in Ordnung"', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    // Eine Bewertung einer **anderen** Version zählt nicht.
    api.listEvaluations.mockResolvedValue([evaluationRow({ blueprint_id: 'bp-0', publishable: true, status: 'passed' })]);
    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    await waitFor(() => expect(api.listEvaluations).toHaveBeenCalled());
    const chip = screen.getByTestId('governance-status');
    expect(chip.getAttribute('data-status')).toBe('none');
    expect(chip).toHaveAccessibleName('Governance: Keine Bewertung');
  });

  it('leitet den Status aus der jüngsten Bewertung der gespeicherten Version ab und öffnet per Klick den Governance-Tab', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    api.listBlueprintChain.mockResolvedValue([{ id: 'bp-1', version: 1, content_sha256: sha256, prev_hash: null, status: 'draft', origin_model: null, created_at: '2026-09-06T00:00:00.000Z' }]);
    api.listEvaluations.mockResolvedValue([
      evaluationRow({ blockers: ['Impressum fehlt.', 'Datenschutz fehlt.'] }),
      evaluationRow({ publishable: true, status: 'passed' }), // älter — zählt nicht
    ]);
    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('governance-status').getAttribute('data-status')).toBe('blocked'));
    const chip = screen.getByTestId('governance-status');
    expect(chip).toHaveAccessibleName('Governance: Blockiert (2)');
    fireEvent.click(chip);
    const right = within(screen.getByTestId('right'));
    expect(right.getByRole('tab', { name: 'Governance' }).getAttribute('aria-selected')).toBe('true');
    expect(right.getByText(/Publish-Bewertungen \(2\)/)).toBeInTheDocument();
  });

  it('unterscheidet Freigabe nötig von veröffentlichbar', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    api.listEvaluations.mockResolvedValue([evaluationRow({ status: 'pending', human_approval_required: true })]);
    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('governance-status').getAttribute('data-status')).toBe('approval'));
    expect(screen.getByTestId('governance-status')).toHaveAccessibleName('Governance: Freigabe nötig');
  });

  it('springt nach „Prüfen" in den Tab Probleme der rechten Spalte', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    api.evaluatePublish.mockResolvedValue({ kind: 'ok', data: { ok: true, evaluation: {
      status: 'passed', evidence_complete: true, backend_preservation: 'preserve_all', policy_compliant: true,
      human_approval_required: false, publishable: true, evaluated_at: '2026-09-07T10:00:00.000Z', evaluation_id: 'eval-9999-abcd',
      artifact_sha256: 'c'.repeat(64), blockers: [], warnings: [],
    } } });
    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Prüfen/ }));
    await waitFor(() => expect(screen.getByText('Veröffentlichbar')).toBeInTheDocument());
    const right = within(screen.getByTestId('right'));
    expect(right.getByRole('tab', { name: /^Probleme/ }).getAttribute('aria-selected')).toBe('true');
  });
});

describe('App Builder Workspace — ungespeicherte Änderungen', () => {
  it('warnt vor Browser-Verlassen und blockiert interne Navigation bis zur Bestätigung', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    const add = vi.spyOn(window, 'addEventListener');
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);

    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    expect(add.mock.calls.some(([type]) => type === 'beforeunload')).toBe(false);

    fireEvent.click(screen.getByText('stub:edit-hero'));
    await waitFor(() => expect(screen.getByTestId('save-state')).toHaveAttribute('data-state', 'unsaved'));
    await waitFor(() => expect(add.mock.calls.some(([type]) => type === 'beforeunload')).toBe(true));

    fireEvent.click(screen.getByRole('link', { name: 'Zur Übersicht' }));
    expect(confirmSpy).toHaveBeenCalledWith(expect.stringMatching(/ungespeicherte Änderungen/i));
    expect(screen.getByTestId('editor')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('open-code-builder'));
    expect(confirmSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('editor')).toBeInTheDocument();

    confirmSpy.mockReturnValue(true);
    fireEvent.click(screen.getByTestId('open-code-builder'));
    await waitFor(() =>
      expect(screen.getByTestId('location').textContent).toBe(`/builder/${blueprint.slug}/code`),
    );

    add.mockRestore();
    confirmSpy.mockRestore();
  });
});

describe('App Builder Workspace — Design-Persistenz', () => {
  it('macht die Template-Auswahl ungespeichert und sendet nur die Template-ID an siteos/edit', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    const themed = applySiteDesignTemplate(blueprint, 'dark-professional');
    api.editSite.mockResolvedValue({
      kind: 'ok',
      data: {
        ok: true,
        unchanged: false,
        blueprint_id: 'bp-2',
        slug: blueprint.slug,
        version: 2,
        content_sha256: 'd'.repeat(64),
        prev_hash: sha256,
        blueprint: themed,
        findings: [],
        scores: {},
        changes: [],
        theme_change: {
          template: 'dark-professional',
          summary: 'Design-Vorlage „Dark Professional“ übernommen.',
        },
        rejected: [],
      },
    });

    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Dark Professional' }));
    await waitFor(() =>
      expect(screen.getByTestId('save-state')).toHaveAttribute('data-state', 'unsaved'),
    );
    fireEvent.click(screen.getByRole('button', { name: /^Speichern$/ }));

    await waitFor(() => expect(api.editSite).toHaveBeenCalledTimes(1));
    const call = api.editSite.mock.calls[0][0] as Record<string, unknown>;
    expect(call.design_template).toBe('dark-professional');
    expect(call).not.toHaveProperty('theme');
    expect(call).not.toHaveProperty('blueprint');
    await waitFor(() =>
      expect(screen.getByTestId('save-state')).toHaveAttribute('data-state', 'saved'),
    );
  });
});

describe('App Builder Workspace — Seitenverwaltung', () => {
  it('zeigt nur die vom Core erlaubten Aktionen und schützt Rechtsseiten', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());

    const left = within(screen.getByTestId('left'));
    const legal = left.getAllByTestId('page-row').find(
      (row) => row.getAttribute('data-path') === '/impressum',
    );
    expect(legal).toBeTruthy();
    expect(within(legal!).getByLabelText('Rechtsseite, geschützt')).toBeInTheDocument();
    expect(within(legal!).queryByRole('button', { name: /umbenennen/i })).not.toBeInTheDocument();
    expect(within(legal!).queryByRole('button', { name: /duplizieren/i })).not.toBeInTheDocument();
    expect(within(legal!).queryByRole('button', { name: /löschen/i })).not.toBeInTheDocument();

    const home = left.getAllByTestId('page-row').find(
      (row) => row.getAttribute('data-path') === '/',
    );
    expect(home).toBeTruthy();
    expect(within(home!).getByRole('button', { name: /umbenennen/i })).toBeInTheDocument();
    expect(within(home!).getByRole('button', { name: /duplizieren/i })).toBeInTheDocument();
    expect(within(home!).queryByRole('button', { name: /löschen/i })).not.toBeInTheDocument();
  });

  it('legt eine Seite als Operation an und speichert offene Redaktion in derselben Version', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));

    const pageResult = applyPageOperations(blueprint, [
      { op: 'create', title: 'Wärmepumpen', slug: 'waermepumpen' },
    ]);
    api.editSite.mockResolvedValue({
      kind: 'ok',
      data: {
        ok: true,
        unchanged: false,
        blueprint_id: 'bp-2',
        slug: blueprint.slug,
        version: 2,
        content_sha256: 'b'.repeat(64),
        prev_hash: sha256,
        blueprint: pageResult.blueprint,
        findings: [],
        scores: {},
        changes: [
          {
            code: 'block.edited',
            path: '/',
            blockId: 'root--hero--1',
            kind: 'hero',
            summary: 'Hero bearbeitet.',
            complianceNote: null,
          },
          ...pageResult.changes,
        ],
        rejected: [],
      },
    });

    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    fireEvent.click(screen.getByText('stub:edit-hero'));

    const left = within(screen.getByTestId('left'));
    fireEvent.click(left.getByRole('button', { name: /Neue Seite/ }));
    fireEvent.change(left.getByLabelText('Titel der Seite'), {
      target: { value: 'Wärmepumpen' },
    });
    expect((left.getByLabelText('Slug der Seite') as HTMLInputElement).value).toBe(
      'waermepumpen',
    );
    fireEvent.click(left.getByRole('button', { name: 'Seite anlegen' }));

    await waitFor(() => expect(api.editSite).toHaveBeenCalledTimes(1));
    const call = api.editSite.mock.calls[0][0] as {
      edits?: unknown[];
      pages?: unknown[];
      base_sha256: string;
    };
    expect(call.pages).toEqual([
      { op: 'create', title: 'Wärmepumpen', slug: 'waermepumpen' },
    ]);
    expect(call.edits).toHaveLength(1);
    expect(call.base_sha256).toBe(sha256);
    await waitFor(() =>
      expect(screen.getByTestId('editor')).toHaveAttribute('data-page', '/waermepumpen'),
    );
  });
});

describe('App Builder Workspace — Code-Link ohne Puck-Regression', () => {
  it('öffnet Puck weiterhin unter /builder/:slug', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    expect(screen.queryByTestId('bolt-workbench')).not.toBeInTheDocument();
    expect(screen.getByTestId('open-code-builder')).toHaveAttribute(
      'href',
      `/builder/${blueprint.slug}/code`,
    );
  });

  it('navigiert über den Code-Link zu /builder/:slug/code und verlässt Puck', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('open-code-builder'));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe(`/builder/${blueprint.slug}/code`));
    expect(screen.queryByTestId('editor')).not.toBeInTheDocument();
  });

  it('kehrt vom Code-Builder zur Puck-Route zurück', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('open-code-builder'));
    await waitFor(() => expect(screen.getByTestId('back-to-puck')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('back-to-puck'));
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    expect(screen.getByTestId('open-code-builder')).toHaveAttribute(
      'href',
      `/builder/${blueprint.slug}/code`,
    );
  });

  it('hält Speichern, Laden und Publish-Gate nach der Code-Route unverändert', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    api.editSite.mockResolvedValue({
      kind: 'ok',
      data: {
        ok: true, unchanged: false, blueprint_id: 'bp-2', slug: blueprint.slug, version: 2,
        content_sha256: 'b'.repeat(64), prev_hash: sha256, blueprint, findings: [], scores: {},
        changes: [{ code: 'block.edited', path: '/', blockId: 'root--hero--1', kind: 'hero', summary: 'Hero bearbeitet.', complianceNote: null }],
        rejected: [],
      },
    });
    api.evaluatePublish.mockResolvedValue({
      kind: 'ok',
      data: {
        ok: true,
        evaluation: {
          status: 'blocked', evidence_complete: true, backend_preservation: 'preserve_all',
          policy_compliant: false, human_approval_required: false, publishable: false,
          evaluated_at: '2026-09-07T10:00:00.000Z', evaluation_id: 'eval-code-1',
          artifact_sha256: 'c'.repeat(64), blockers: ['Impressum fehlt.'], warnings: [],
        },
      },
    });
    renderWorkspace(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    fireEvent.click(screen.getByText('stub:edit-hero'));
    fireEvent.click(screen.getByRole('button', { name: /^Speichern$/ }));
    await waitFor(() => expect(api.editSite).toHaveBeenCalledTimes(1));
    // Nach Speichern erst freigeben — sonst klickt der Test auf disabled Prüfen (Race).
    await waitFor(() => expect(screen.getByRole('button', { name: /Prüfen/ })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: /Prüfen/ }));
    await waitFor(() => expect(api.evaluatePublish).toHaveBeenCalled());
    expect(screen.getByText('Impressum fehlt.')).toBeInTheDocument();
    const previewDeploy = screen.getByRole('button', { name: 'Cloudflare-Vorschau bereitstellen' });
    expect(previewDeploy).toBeDisabled();
    expect(previewDeploy.getAttribute('title')).toMatch(/blockiert/);
  });
});

describe('App Builder Workspace — Veröffentlichen ohne siteos.publish (M1 L3, Variante A)', () => {
  const LAUNCH_ONLY = { 'siteos.builder': 1, 'siteos.publish': 0, 'limit.sites': 1 };

  function renderWithCheckout(slug: string, search = '') {
    return render(
      <MemoryRouter initialEntries={[`/builder/${slug}${search}`]}>
        <Routes>
          <Route path="/builder/:slug" element={<><AppBuilderWorkspacePage /><LocationProbe /></>} />
          <Route path="/checkout/:planKey" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );
  }

  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('führt ohne Recht über einen Hinweis zum bestehenden Starter-Checkout und merkt den Rücksprung', async () => {
    entState.tier = 'free';
    entState.features = { ...LAUNCH_ONLY };
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    renderWithCheckout(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());

    expect(screen.queryByRole('button', { name: 'Cloudflare-Vorschau bereitstellen' })).toBeNull();
    expect(screen.queryByTestId('publish-upsell')).toBeNull();
    fireEvent.click(screen.getByTestId('publish-locked'));

    const notice = await screen.findByTestId('publish-upsell');
    expect(notice).toHaveAttribute('data-plan', 'starter');
    const cta = within(notice).getByTestId('publish-upsell-cta');
    expect(cta).toHaveTextContent('Starter-Abo abschließen, um zu veröffentlichen');
    expect(notice.textContent ?? '').not.toMatch(/Pilot|Demo|Call|Sales|Beratung|Termin|€/);

    fireEvent.click(cta);
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/checkout/starter?source=builder-publish&purchase=1'));
    const stored = JSON.parse(window.sessionStorage.getItem('rs.builder.publish-return') ?? '{}');
    expect(stored.path).toBe(`/builder/${blueprint.slug}`);
    expect(api.bindSiteProject).not.toHaveBeenCalled();
    expect(api.deployPublishPreview).not.toHaveBeenCalled();
  });

  it('zeigt bei Absage des Publish-Gates (siteos.publish fehlt) den Hinweis statt eines generischen Fehlers', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    api.evaluatePublish.mockResolvedValue({
      kind: 'forbidden', code: 'FORBIDDEN', message: 'feature siteos.publish is not available on this plan',
    });
    renderWithCheckout(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Cloudflare-Vorschau bereitstellen' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Prüfen/ }));
    const notice = await screen.findByTestId('publish-upsell');
    expect(notice).toHaveAttribute('data-server-denied', 'true');
    expect(notice).toHaveTextContent('Publish Gate hat die Anfrage abgelehnt');
    expect(screen.queryByRole('button', { name: 'Cloudflare-Vorschau bereitstellen' })).toBeNull();
    expect(screen.getByTestId('publish-locked')).toBeInTheDocument();
  });

  it('behandelt einen 403 aus anderem Grund nicht als Upsell', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    api.evaluatePublish.mockResolvedValue({ kind: 'forbidden', code: 'FORBIDDEN', message: 'not a member of this tenant' });
    renderWithCheckout(blueprint.slug);
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Prüfen/ }));
    await waitFor(() => expect(api.evaluatePublish).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('publish-upsell')).toBeNull();
    expect(screen.getByRole('button', { name: 'Cloudflare-Vorschau bereitstellen' })).toBeInTheDocument();
  });

  it('entfernt nach der Kauf-Rückkehr das Flag und bietet mit Recht den normalen Publish-Fluss', async () => {
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    renderWithCheckout(blueprint.slug, '?publish_checkout=done');
    await waitFor(() => expect(screen.getByTestId('editor')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(new RegExp(`^/builder/${blueprint.slug}$`)));
    expect(screen.queryByTestId('publish-upsell')).toBeNull();
    expect(screen.getByRole('button', { name: 'Cloudflare-Vorschau bereitstellen' })).toBeInTheDocument();
  });

  it('meldet nach der Kauf-Rückkehr ohne aktives Recht ehrlich „noch nicht freigeschaltet" und bietet Neuladen', async () => {
    entState.tier = 'free';
    entState.features = { ...LAUNCH_ONLY };
    const { blueprint, sha256 } = await sample();
    api.loadLatestBlueprint.mockResolvedValue(storedRow(blueprint, sha256));
    renderWithCheckout(blueprint.slug, '?publish_checkout=done');
    const notice = await screen.findByTestId('publish-upsell');
    expect(notice).toHaveTextContent('Veröffentlichen ist noch nicht freigeschaltet');
    expect(within(notice).getByTestId('publish-upsell-reload')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cloudflare-Vorschau bereitstellen' })).toBeNull();
  });
});
