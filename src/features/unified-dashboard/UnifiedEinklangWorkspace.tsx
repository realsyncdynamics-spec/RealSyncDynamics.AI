import { useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  Globe,
  Plus,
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
        extractProjectName(prompt, effectiveTenantLabel ?? `Sync.AI · ${cap.shortLabel}`),
      revision: (previous?.revision ?? 0) + 1,
    }));
    setPromptText('');
    setToolsOpen(false);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (promptText.trim()) launchOnPlane(selectedId, promptText);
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
      {/* ULTRA-MINIMAL TOP BAR: Sync.AI | [ Grok · Browser · Terminal ] | Actions */}
      <header className="rsu-min-topbar">
        <Link
          to={embedded ? '/app/dashboard' : '/'}
          className="rsu-min-brand"
          onClick={resetToCleanHome}
        >
          <RealSyncOrbitalMark size={24} />
          <span>Sync.AI</span>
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
            <span>Erstellen</span>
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
              title="Neuer Start"
            >
              <Plus size={13} />
              <span>Neu</span>
            </button>
          )}
          <Link to="/app/bots" className="rsu-min-btn">
            <Bot size={13} />
            <span>Meine Bots</span>
          </Link>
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
              <span>{inventory.hasTenant ? 'Workspace' : 'Login'}</span>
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
          /* PURE GROK HERO: NUR DAS FOTOREALISTISCHE WEISSE LOCH + Sync.AI */
          <section className="rsu-grok-home" aria-label="Sync.AI Startebene">
            <div className="rsu-grok-center">
              <PhotorealOrbitalHero3D isExecuting={stageExecuting} compact={embedded} />

              <h1 className="rsu-sync-wordmark">
                Sync<span>.AI</span>
              </h1>

              <form className="rsu-grok-pill" onSubmit={handleSubmit}>
                <RealSyncOrbitalMark size={22} />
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
                  placeholder="Beschreibe dein Projekt …"
                  aria-label="Was möchten Sie mit RealSync bauen oder automatisieren?"
                />

                <button
                  type="submit"
                  disabled={!promptText.trim()}
                  className="rsu-grok-go"
                  aria-label="Auftrag starten"
                  title="Starten"
                >
                  <ArrowRight size={16} />
                </button>
              </form>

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

              {embedded && (
                <div className="rsu-quiet-pills" aria-label="Vorlagen und Integrationen">
                  <select
                    className="rsu-grok-select"
                    style={{ maxWidth: 'min(18rem, 75vw)' }}
                    aria-label="Vorlage für den Auftrag übernehmen"
                    value=""
                    onChange={(event) => {
                      if (!event.target.value) return;
                      const template = selectedCapability.starterPrompts[Number(event.target.value)];
                      if (!template) return;
                      setPromptText(template);
                      inputRef.current?.focus();
                    }}
                  >
                    <option value="" disabled>Vorlagen für {selectedCapability.shortLabel}</option>
                    {selectedCapability.starterPrompts.map((prompt, index) => (
                      <option key={index} value={index}>{prompt}</option>
                    ))}
                  </select>
                  <Link className="rsu-status-pill" to="/app/connectors">Integrationen <ArrowUpRight size={12} /></Link>
                  <Link className="rsu-status-pill" to="/app/voice">Voice-Sitzungen <ArrowUpRight size={12} /></Link>
                </div>
              )}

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
