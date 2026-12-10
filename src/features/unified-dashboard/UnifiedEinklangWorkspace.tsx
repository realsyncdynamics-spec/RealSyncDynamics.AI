import { useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  Globe,
  LayoutGrid,
  Plus,
  Shield,
  SlidersHorizontal,
  Terminal as TerminalIcon,
} from 'lucide-react';
import {
  CANONICAL_PLATFORM_PROGRAMS,
  EVERYDAY_AUTOMATION_PRESETS,
  extractProjectName,
  resolveRegistryStatus,
  STRATEGIC_SYNC_PRODUCTS,
  UNIFIED_CAPABILITIES,
  type UnifiedCapabilityId,
} from './unifiedCatalog';
import { CapabilityIcon, RealSyncOrbitalMark } from './RealSyncOrbitalMark';
import { PhotorealOrbitalHero3D } from './PhotorealOrbitalHero3D';
import { UnifiedCentralStage } from './UnifiedCentralStage';
import { MinimalBrowserSurface } from './MinimalBrowserSurface';
import { SyncMinimalTerminal } from './SyncMinimalTerminal';
import { useLiveWorkspaceBridge } from './useLiveWorkspaceBridge';
import { WorkspaceSidePanel } from '../../components/governance-os/WorkspaceSidePanel';
import '../../styles/unified-einklang-dashboard.css';
import '../../styles/workspace-layout.css';

interface UnifiedEinklangWorkspaceProps {
  embedded?: boolean;
  tenantLabel?: string | null;
  initialCapability?: UnifiedCapabilityId;
  headerActions?: ReactNode;
}

type DashboardMode = 'grok' | 'browser' | 'terminal';

const QUICK_GROK_PILLS: readonly { id: UnifiedCapabilityId; label: string }[] = [
  { id: 'landingpage', label: 'Webseite' },
  { id: 'app', label: 'App' },
  { id: 'image', label: 'Bilder' },
  { id: 'video', label: 'Video' },
  { id: 'pitchdeck', label: 'Pitchdeck' },
  { id: 'flyer', label: 'Flyer' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'auto-gmail', label: 'Gmail-Auto' },
  { id: 'auto-social', label: 'Social-Auto' },
  { id: 'auto-voice', label: 'Voice-Bot' },
  { id: 'creatorseal', label: 'CreatorSeal' },
];

export function UnifiedEinklangWorkspace({
  embedded = false,
  tenantLabel = null,
  initialCapability = 'landingpage',
  headerActions,
}: UnifiedEinklangWorkspaceProps) {
  const bridge = useLiveWorkspaceBridge();
  const { inventory } = bridge;
  const effectiveTenantLabel = tenantLabel ?? inventory.tenantName;

  const [mode, setMode] = useState<DashboardMode>('grok');
  const [browserTarget, setBrowserTarget] = useState<string>('');
  const [selectedId, setSelectedId] = useState<UnifiedCapabilityId>(initialCapability);
  const [promptText, setPromptText] = useState('');
  const [toolsOpen, setToolsOpen] = useState(false);
  const [stageExecuting, setStageExecuting] = useState(false);
  const [stage, setStage] = useState<{
    capabilityId: UnifiedCapabilityId;
    prompt: string;
    projectName: string;
    revision: number;
  } | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);

  const selectedCapability = useMemo(
    () => UNIFIED_CAPABILITIES.find((cap) => cap.id === selectedId) ?? UNIFIED_CAPABILITIES[0]!,
    [selectedId],
  );
  const stageCapability =
    UNIFIED_CAPABILITIES.find((cap) => cap.id === stage?.capabilityId) ?? selectedCapability;

  const govStatus = resolveRegistryStatus('governance-runtime-core');
  const voiceStatus = resolveRegistryStatus('channel-bots');
  const builderStatus = resolveRegistryStatus('web-builder');

  function launchOnPlane(
    capabilityId: UnifiedCapabilityId,
    customPrompt?: string,
    explicitTitle?: string,
  ) {
    const cap =
      UNIFIED_CAPABILITIES.find((item) => item.id === capabilityId) ?? UNIFIED_CAPABILITIES[0]!;
    const prompt = (customPrompt ?? promptText).trim() || cap.starterPrompts[0]!;
    setSelectedId(cap.id);
    setStageExecuting(true);
    setMode('grok');
    setStage((previous) => ({
      capabilityId: cap.id,
      prompt,
      projectName:
        explicitTitle ??
        extractProjectName(prompt, effectiveTenantLabel ?? `RealSync · ${cap.shortLabel}`),
      revision: (previous?.revision ?? 0) + 1,
    }));
    setPromptText('');
    setToolsOpen(false);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    launchOnPlane(selectedId, promptText);
  }

  function resetToCleanHome() {
    setStage(null);
    setStageExecuting(false);
    setMode('grok');
  }

  return (
    <div
      className={`rsu-root ${embedded ? 'rsu-root--embedded' : 'rsu-root--standalone'}`}
      data-testid="unified-einklang-workspace"
    >
      {/* ULTRA-MINIMAL TOP BAR: Brand | [ Grok · Browser · Terminal ] | Actions */}
      <header className="rsu-min-topbar">
        <Link to={embedded ? '/app/dashboard' : '/'} className="rsu-min-brand" onClick={resetToCleanHome}>
          <RealSyncOrbitalMark size={26} />
          <span>realsyncdynamicsai.de</span>
        </Link>

        <nav className="rsu-top-modes" role="tablist" aria-label="Arbeitsmodus">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'grok'}
            className={mode === 'grok' ? 'active' : ''}
            onClick={() => setMode('grok')}
          >
            <RealSyncOrbitalMark size={14} />
            <span>Grok</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'browser'}
            className={mode === 'browser' ? 'active' : ''}
            onClick={() => setMode('browser')}
          >
            <Globe size={13} />
            <span>Browser</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'terminal'}
            className={mode === 'terminal' ? 'active' : ''}
            onClick={() => setMode('terminal')}
          >
            <TerminalIcon size={13} />
            <span>Terminal</span>
          </button>
        </nav>

        <div className="rsu-min-right">
          {headerActions}
          {(stage !== null || mode !== 'grok') && (
            <button
              type="button"
              className="rsu-min-btn"
              onClick={resetToCleanHome}
              title="Zurück zur ruhigen Startebene"
            >
              <Plus size={13} />
              <span>Neu</span>
            </button>
          )}
          <button
            type="button"
            className="rsu-min-btn"
            onClick={() => setToolsOpen(true)}
            aria-haspopup="dialog"
          >
            <SlidersHorizontal size={13} />
            <span>Module</span>
          </button>
          {!embedded && (
            <Link
              to={inventory.hasTenant ? '/app/dashboard' : '/welcome?next=%2Fapp%2Fdashboard'}
              className="rsu-login-pill"
            >
              <span>{inventory.hasTenant ? effectiveTenantLabel ?? 'Workspace' : 'Login'}</span>
              <ArrowUpRight size={12} />
            </Link>
          )}
        </div>
      </header>

      {/* MAIN MINIMALIST VIEWPORT */}
      <main className="rsu-min-main">
        {stage !== null ? (
          <UnifiedCentralStage
            capability={stageCapability}
            projectName={stage.projectName}
            prompt={stage.prompt}
            runRevision={stage.revision}
            initialPane={mode === 'terminal' ? 'terminal' : 'browser'}
            bridge={bridge}
            onExecutingChange={setStageExecuting}
            onSelectCapabilityWithPrompt={(id, nextPrompt) => launchOnPlane(id, nextPrompt)}
          />
        ) : mode === 'browser' ? (
          <MinimalBrowserSurface
            initialTarget={browserTarget}
            inventory={inventory}
            embeddedInShell={embedded}
            onLaunchTask={(capId, nextPrompt, title) => launchOnPlane(capId, nextPrompt, title)}
            onRunLiveScan={bridge.runLiveSiteScan}
            onExecuteAgentRun={bridge.executeSiteAgentRun}
          />
        ) : mode === 'terminal' ? (
          <div className="rsu-standalone-term-wrap">
            <SyncMinimalTerminal
              inventory={inventory}
              onLaunchTask={(capId, nextPrompt) => launchOnPlane(capId, nextPrompt)}
              onOpenInBrowser={(target) => {
                setBrowserTarget(target);
                setMode('browser');
              }}
            />
          </div>
        ) : (
          /* CLEAN GROK HOME SCREEN — 1:1 USER'S ORBITAL DESIGN */
          <section className="rsu-grok-home" aria-label="Grok Startebene">
            <div className="rsu-grok-center">
              <p className="rsu-eyebrow">
                {effectiveTenantLabel
                  ? `REALSYNC · ${effectiveTenantLabel.toUpperCase()} · INTELLIGENCE IN SYNC`
                  : 'REALSYNC · INTELLIGENCE IN SYNC'}
              </p>

              <PhotorealOrbitalHero3D isExecuting={stageExecuting} compact={embedded} />

              <h1 className="rsu-grok-h1">
                Ein System.
                <br />
                Alles im Einklang.
              </h1>
              <p className="rsu-grok-sub">KI steuern. Anfragen verbinden. Digital wachsen.</p>

              {/* THE GROK PILL INPUT BAR */}
              <form className="rsu-grok-pill" onSubmit={handleSubmit}>
                <RealSyncOrbitalMark size={24} />
                <span className="rsu-grok-sep" aria-hidden="true" />
                <select
                  className="rsu-grok-select"
                  value={selectedId}
                  aria-label="Werkzeug auswählen"
                  onChange={(e) => {
                    setSelectedId(e.target.value as UnifiedCapabilityId);
                    inputRef.current?.focus();
                  }}
                >
                  {UNIFIED_CAPABILITIES.map((cap) => (
                    <option key={cap.id} value={cap.id}>
                      {cap.shortLabel}
                    </option>
                  ))}
                </select>

                <input
                  ref={inputRef}
                  type="text"
                  value={promptText}
                  onChange={(e) => setPromptText(e.target.value)}
                  placeholder="Was möchten Sie mit RealSync bewegen?"
                  aria-label="Was möchten Sie mit RealSync bauen oder automatisieren?"
                />

                <button
                  type="submit"
                  className="rsu-grok-go"
                  aria-label="Auftrag starten"
                  title="Starten"
                >
                  <ArrowRight size={16} />
                </button>
              </form>

              {/* ONE QUIET ROW OF TINY GROK QUICK-PILLS ("klein drunter") */}
              <div className="rsu-quiet-pills" aria-label="Schnellwahl">
                {QUICK_GROK_PILLS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={selectedId === item.id ? 'active' : ''}
                    onClick={() => {
                      setSelectedId(item.id);
                      inputRef.current?.focus();
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {/* 3 QUIET REGISTRY-BACKED SYSTEM PILLS FROM SCREENSHOT */}
              <div className="rsu-status-trio">
                <Link to="/app/compliance" className="rsu-status-pill">
                  <Shield size={12} />
                  <span>Governance OS{govStatus ? ` · ${govStatus.label}` : ''}</span>
                </Link>
                <Link to="/app/bots" className="rsu-status-pill">
                  <AudioLines size={12} />
                  <span>Voice Agent{voiceStatus ? ` · ${voiceStatus.label}` : ''}</span>
                </Link>
                <Link to="/build" className="rsu-status-pill">
                  <LayoutGrid size={12} />
                  <span>Builder{builderStatus ? ` · ${builderStatus.label}` : ''}</span>
                </Link>
                {inventory.funnel.domain && (
                  <button
                    type="button"
                    className="rsu-status-pill rsu-status-pill--gold"
                    onClick={() =>
                      launchOnPlane(
                        'landingpage',
                        `Moderne Website & Landingpage für ${inventory.funnel.domain} mit klaren Leistungen und Kontaktformular.`,
                        inventory.funnel.domain ?? undefined,
                      )
                    }
                  >
                    <Globe size={12} />
                    <span>{inventory.funnel.domain} bauen →</span>
                  </button>
                )}
              </div>

              {inventory.hasTenant && inventory.sites.length > 0 && (
                <div className="rsu-quiet-pills" aria-label="Gespeicherte Websites">
                  {inventory.sites.slice(0, 4).map((site) => (
                    <Link
                      key={site.slug}
                      to={`/builder/${encodeURIComponent(site.slug)}`}
                      className="rsu-status-pill"
                    >
                      <Globe size={11} />
                      <span>
                        {site.name} · v{site.version}
                      </span>
                      <ArrowUpRight size={11} />
                    </Link>
                  ))}
                </div>
              )}
            </div>

            {/* BOTTOM 3-COLUMN SIGNATURE FROM SCREENSHOT */}
            <footer className="rsu-min-footer">
              <div className="rsu-min-cols">
                <Link to="/app/compliance" className="rsu-min-col">
                  <Shield size={20} strokeWidth={1.4} />
                  <div>
                    <strong>Governance OS</strong>
                    <span>KI unter Ihrer Kontrolle.</span>
                  </div>
                </Link>
                <Link to="/app/bots" className="rsu-min-col">
                  <AudioLines size={20} strokeWidth={1.4} />
                  <div>
                    <strong>Meine Bots &amp; Voice</strong>
                    <span>Verbindungen, die bleiben.</span>
                  </div>
                </Link>
                <Link to="/build" className="rsu-min-col">
                  <LayoutGrid size={20} strokeWidth={1.4} />
                  <div>
                    <strong>Landingpage Builder</strong>
                    <span>Ihr Auftritt. Auf den Punkt.</span>
                  </div>
                </Link>
              </div>

              <div className="rsu-min-origin">
                <i />
                <span>Made in Thüringen. Für den Mittelstand.</span>
                <i />
              </div>
            </footer>
          </section>
        )}
      </main>

      {/* ON-DEMAND DRAWER: All 9 SYNC Products, 12 Automations & All Platform Routes */}
      <WorkspaceSidePanel
        open={toolsOpen}
        onClose={() => setToolsOpen(false)}
        title="Module & Vorlagen"
      >
        <p>Direktzugriff auf alle Werkzeuge, Automatisierungen und gebauten Programme.</p>

        <details open>
          <summary>9 SYNC-Produkte (P1 → P0)</summary>
          <div className="sync-tool-list">
            {STRATEGIC_SYNC_PRODUCTS.map((prod) => {
              const st = resolveRegistryStatus(prod.registryId);
              return (
                <div key={prod.id}>
                  <button
                    type="button"
                    style={{ width: '100%' }}
                    onClick={() =>
                      launchOnPlane(prod.planeCapability, prod.planeStarterPrompt, prod.name)
                    }
                  >
                    {prod.priority} · {prod.name}
                    {st ? ` (${st.label})` : ''}
                  </button>
                  <Link to={prod.primaryRoute}>{prod.primaryRouteLabel} →</Link>
                </div>
              );
            })}
          </div>
        </details>

        {(['build', 'media', 'automation'] as const).map((category) => (
          <details key={category}>
            <summary>
              {{
                build: 'Webseiten & Apps',
                media: 'Bilder, Video, Pitch, Flyer & CreatorSeal',
                automation: 'Gmail, Social & Empfangs-Bots',
              }[category]}
            </summary>
            <div className="sync-tool-list">
              {UNIFIED_CAPABILITIES.filter((cap) => cap.category === category).map((cap) => (
                <button
                  key={cap.id}
                  type="button"
                  style={{ width: '100%' }}
                  onClick={() => launchOnPlane(cap.id, cap.starterPrompts[0])}
                >
                  <CapabilityIcon name={cap.icon} size={14} /> {cap.label}
                </button>
              ))}
            </div>
          </details>
        ))}

        <details id="rsu-everyday-automations">
          <summary>12 Alltags-Automatisierungen</summary>
          <div className="sync-tool-list">
            {EVERYDAY_AUTOMATION_PRESETS.map((preset) => (
              <div key={preset.id}>
                <button
                  type="button"
                  style={{ width: '100%' }}
                  onClick={() =>
                    launchOnPlane(preset.capabilityId, preset.prompt, preset.title)
                  }
                >
                  {preset.title}
                </button>
                <Link to={preset.directRoute}>{preset.directRouteLabel} →</Link>
              </div>
            ))}
          </div>
        </details>

        <details id="rsu-platform-programs">
          <summary>Alle Plattform-Routen &amp; Onboarding</summary>
          <div className="sync-tool-list">
            {CANONICAL_PLATFORM_PROGRAMS.map((program) => (
              <div key={program.id}>
                <Link to={program.primaryRoute}>
                  {program.name}
                  {program.registryId
                    ? ` · ${resolveRegistryStatus(program.registryId)?.label ?? ''}`
                    : ''}
                </Link>
                <div className="sync-tool-list">
                  {program.subRoutes.map((route) => (
                    <Link key={route.to} to={route.to}>
                      {route.label}
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </details>
      </WorkspaceSidePanel>
    </div>
  );
}

export default UnifiedEinklangWorkspace;
