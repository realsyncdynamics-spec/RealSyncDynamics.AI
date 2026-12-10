import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Globe,
  LayoutGrid,
  PanelLeft,
  Shield,
  Sparkles,
  Wand2,
  Zap,
} from 'lucide-react';
import {
  CANONICAL_PLATFORM_PROGRAMS,
  EVERYDAY_AUTOMATION_PRESETS,
  extractProjectName,
  resolveRegistryStatus,
  STRATEGIC_SYNC_PRODUCTS,
  UNIFIED_CAPABILITIES,
  type UnifiedCapabilityId,
  type UnifiedCategory,
} from './unifiedCatalog';
import { CapabilityIcon, RealSyncOrbitalMark } from './RealSyncOrbitalMark';
import { PhotorealOrbitalHero3D } from './PhotorealOrbitalHero3D';
import { UnifiedCentralStage } from './UnifiedCentralStage';
import { useLiveWorkspaceBridge } from './useLiveWorkspaceBridge';
import '../../styles/unified-einklang-dashboard.css';

interface UnifiedEinklangWorkspaceProps {
  /** `true` wenn innerhalb der GovernanceBrowserShell unter /app/dashboard eingebettet. */
  embedded?: boolean;
  tenantLabel?: string | null;
}

export function UnifiedEinklangWorkspace({
  embedded = false,
  tenantLabel = null,
}: UnifiedEinklangWorkspaceProps) {
  const bridge = useLiveWorkspaceBridge();
  const { inventory } = bridge;
  const effectiveTenantLabel = tenantLabel ?? inventory.tenantName;

  const [category, setCategory] = useState<UnifiedCategory>('all');
  const [selectedId, setSelectedId] = useState<UnifiedCapabilityId>('landingpage');
  const [promptText, setPromptText] = useState('');
  const [railOpen, setRailOpen] = useState(false);
  const [autoGroup, setAutoGroup] = useState<'all' | 'gmail' | 'social' | 'voice' | 'backoffice'>('all');
  const [stageExecuting, setStageExecuting] = useState(true);

  // Active execution state on the Central AI Plane
  const [stageCapabilityId, setStageCapabilityId] = useState<UnifiedCapabilityId>('landingpage');
  const [stagePrompt, setStagePrompt] = useState<string>(
    UNIFIED_CAPABILITIES[0]!.starterPrompts[0]!,
  );
  const [stageProjectName, setStageProjectName] = useState<string>('RealSync Mittelstand');
  const [runRevision, setRunRevision] = useState<number>(1);
  const [starterCursor, setStarterCursor] = useState<number>(0);

  const stageAnchorRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selectedCapability = useMemo(
    () => UNIFIED_CAPABILITIES.find((c) => c.id === selectedId) ?? UNIFIED_CAPABILITIES[0]!,
    [selectedId],
  );

  const stageCapability = useMemo(
    () => UNIFIED_CAPABILITIES.find((c) => c.id === stageCapabilityId) ?? UNIFIED_CAPABILITIES[0]!,
    [stageCapabilityId],
  );

  const visibleCapabilities = useMemo(
    () =>
      category === 'all'
        ? UNIFIED_CAPABILITIES
        : UNIFIED_CAPABILITIES.filter((c) => c.category === category),
    [category],
  );

  const filteredAutomations = useMemo(
    () =>
      autoGroup === 'all'
        ? EVERYDAY_AUTOMATION_PRESETS
        : EVERYDAY_AUTOMATION_PRESETS.filter((a) => a.group === autoGroup),
    [autoGroup],
  );

  // Registry-backed honest status labels for the 3 signature system pills
  const govStatus = resolveRegistryStatus('governance-runtime-core');
  const voiceStatus = resolveRegistryStatus('channel-bots');
  const builderStatus = resolveRegistryStatus('web-builder');

  const launchOnPlane = (capId: UnifiedCapabilityId, customPrompt?: string, explicitTitle?: string) => {
    const cap = UNIFIED_CAPABILITIES.find((c) => c.id === capId) ?? UNIFIED_CAPABILITIES[0]!;
    const finalPrompt = (customPrompt ?? promptText).trim() || cap.starterPrompts[0]!;
    const derivedName =
      explicitTitle ??
      extractProjectName(
        finalPrompt,
        effectiveTenantLabel ? effectiveTenantLabel : `RealSync · ${cap.shortLabel}`,
      );

    setSelectedId(cap.id);
    setStageCapabilityId(cap.id);
    setStagePrompt(finalPrompt);
    setStageProjectName(derivedName);
    setRunRevision((r) => r + 1);
    setPromptText('');

    window.setTimeout(() => {
      stageAnchorRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  };

  const handleMainSubmit = (e: FormEvent) => {
    e.preventDefault();
    launchOnPlane(selectedId, promptText);
  };

  const cycleExampleIdea = () => {
    const list = selectedCapability.starterPrompts;
    const idx = starterCursor % list.length;
    setPromptText(list[idx]!);
    setStarterCursor((c) => c + 1);
    inputRef.current?.focus();
  };

  const scrollToId = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div
      className={`rsu-root ${embedded ? 'rsu-root--embedded' : 'rsu-root--standalone'}`}
      data-testid="unified-einklang-workspace"
    >
      {!embedded && <div className="rsu-backdrop" aria-hidden="true" />}

      {/* Top Navigation Bar in Standalone Mode (Matches realsyncdynamicsai.de Screenshot) */}
      {!embedded && (
        <header className="rsu-topbar">
          <div className="rsu-topbar-left">
            <button
              type="button"
              className="rsu-rail-btn"
              onClick={() => setRailOpen((v) => !v)}
              aria-label="Programmleiste umschalten"
              title="Was möchten Sie bauen? (Seitenleiste)"
            >
              <PanelLeft size={16} />
            </button>
            <Link to="/" className="rsu-brand">
              <RealSyncOrbitalMark size={32} />
              <span>realsyncdynamicsai.de</span>
            </Link>
          </div>

          <nav className="rsu-topnav" aria-label="Dashboard-Navigation">
            <button
              type="button"
              onClick={() => stageAnchorRef.current?.scrollIntoView?.({ behavior: 'smooth' })}
            >
              System
            </button>
            <button type="button" onClick={() => scrollToId('rsu-sync-3d-products')}>
              Produkte
            </button>
            <button type="button" onClick={() => scrollToId('rsu-everyday-automations')}>
              Automatisierungen
            </button>
            <button type="button" onClick={() => scrollToId('rsu-platform-programs')}>
              Alle Programme
            </button>
            {inventory.hasTenant ? (
              <Link to="/app/dashboard" className="rsu-top-pill">
                <span>{effectiveTenantLabel ?? 'Mandanten-Dashboard'}</span>
                <ArrowUpRight size={13} />
              </Link>
            ) : (
              <Link to="/welcome?next=%2Fapp%2Fdashboard" className="rsu-top-pill">
                <span>Login</span>
                <ArrowUpRight size={13} />
              </Link>
            )}
          </nav>
        </header>
      )}

      <div className="rsu-shell">
        {/* Left Collapsible Program & Creation Rail ("an der Seite") */}
        {!embedded && (
          <aside
            className={`rsu-siderail ${railOpen ? 'open' : 'closed'}`}
            aria-label="Alle RealSync Werkzeuge & Programme"
          >
            <div className="rsu-siderail-head">
              <button
                type="button"
                className="rsu-rail-btn"
                onClick={() => setRailOpen((v) => !v)}
                aria-label={railOpen ? 'Leiste einklappen' : 'Leiste ausklappen'}
              >
                {railOpen ? <ChevronLeft size={15} /> : <ChevronRight size={15} />}
              </button>
              {railOpen && <span className="rsu-mono">WAS MÖCHTEN SIE BAUEN?</span>}
            </div>

            <div className="rsu-siderail-body">
              {(
                [
                  { cat: 'build', title: 'APPS & WEBSEITEN' },
                  { cat: 'media', title: 'MEDIEN, PITCH & PRINT' },
                  { cat: 'automation', title: 'AUTOMATISIERUNGEN' },
                ] as const
              ).map((grp) => (
                <div key={grp.cat} className="rsu-rail-sec">
                  {railOpen && <small className="rsu-rail-sec-title">{grp.title}</small>}
                  {UNIFIED_CAPABILITIES.filter((c) => c.category === grp.cat).map((cap) => (
                    <button
                      key={cap.id}
                      type="button"
                      className={`rsu-rail-link ${selectedId === cap.id ? 'active' : ''}`}
                      onClick={() => launchOnPlane(cap.id, cap.starterPrompts[0])}
                      title={cap.label}
                    >
                      <CapabilityIcon name={cap.icon} size={15} />
                      {railOpen && <span>{cap.shortLabel}</span>}
                    </button>
                  ))}
                </div>
              ))}

              {railOpen && (
                <div className="rsu-rail-sec">
                  <small className="rsu-rail-sec-title">DIREKT-PROGRAMME IM REPO</small>
                  {CANONICAL_PLATFORM_PROGRAMS.map((prog) => (
                    <Link key={prog.id} to={prog.primaryRoute} className="rsu-rail-prog">
                      <span>{prog.name}</span>
                      <ArrowUpRight size={11} />
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}

        {/* Main Unified Dashboard Content */}
        <div className="rsu-content">
          {/* HERO & COMMAND LAUNCHER ("Ein System. Alles im Einklang.") */}
          <section className="rsu-hero">
            <p className="rsu-eyebrow">
              {effectiveTenantLabel
                ? `REALSYNC · ${effectiveTenantLabel.toUpperCase()} · INTELLIGENCE IN SYNC`
                : 'REALSYNC · INTELLIGENCE IN SYNC'}
            </p>

            <PhotorealOrbitalHero3D isExecuting={stageExecuting} compact={embedded} />

            <div className="rsu-hero-text">
              <h1>
                Ein System.
                <br />
                Alles im Einklang.
              </h1>
              <p>KI steuern. Anfragen verbinden. Digital wachsen.</p>
            </div>

            {/* Central Rounded Pill Prompt Input (1:1 Screenshot Design) */}
            <form className="rsu-command-bar" onSubmit={handleMainSubmit}>
              <div className="rsu-cmd-prefix">
                <RealSyncOrbitalMark size={26} />
                <span className="rsu-cmd-sep" aria-hidden="true" />
                <span className="rsu-cmd-mode">
                  <CapabilityIcon name={selectedCapability.icon} size={13} />
                  <span>{selectedCapability.shortLabel}</span>
                </span>
              </div>

              <input
                ref={inputRef}
                type="text"
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                placeholder={`Was möchten Sie mit RealSync bewegen? (${selectedCapability.shortLabel}: ${selectedCapability.placeholder.slice(0, 54)}…)`}
                aria-label="Was möchten Sie mit RealSync bauen oder automatisieren?"
              />

              <button
                type="button"
                className="rsu-idea-btn"
                onClick={cycleExampleIdea}
                title="Beispiel-Aufgabe einfügen"
              >
                <Wand2 size={13} />
                <span>Beispiel</span>
              </button>

              <button
                type="submit"
                className="rsu-go-circle"
                aria-label="Auf meiner KI-Ebene starten"
                title="Jetzt auf der mittleren KI-Ebene umsetzen"
              >
                <ArrowRight size={17} />
              </button>
            </form>

            {/* COMPACT GROK / CROCO QUICK-SELECTOR ("Klein drunter: Was möchten Sie bauen / machen?") */}
            <div className="rsu-picker" id="rsu-quick-picker">
              <div className="rsu-picker-top">
                <span className="rsu-picker-label">Was möchten Sie bauen oder automatisieren?</span>
                <div className="rsu-cat-filter" role="tablist" aria-label="Fähigkeits-Gruppen">
                  {(
                    [
                      { id: 'all', label: 'Alles' },
                      { id: 'build', label: 'Apps & Webseiten' },
                      { id: 'media', label: 'Bilder, Videos, Pitch & Print' },
                      { id: 'automation', label: 'Gmail & Automatisierungen' },
                      { id: 'platform', label: 'Alle Programme' },
                    ] as const
                  ).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={category === c.id ? 'active' : ''}
                      onClick={() => setCategory(c.id)}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rsu-chips-row">
                {visibleCapabilities.map((cap) => {
                  const active = cap.id === selectedId;
                  return (
                    <button
                      key={cap.id}
                      type="button"
                      className={`rsu-chip ${active ? 'selected' : ''}`}
                      onClick={() => {
                        setSelectedId(cap.id);
                        if (cap.id === 'platform-hub') {
                          launchOnPlane('platform-hub', cap.starterPrompts[0]);
                        }
                      }}
                    >
                      <CapabilityIcon name={cap.icon} size={13} />
                      <span>{cap.shortLabel}</span>
                    </button>
                  );
                })}
              </div>

              {/* 1-Click Starter Prompts for Immediate Live Execution */}
              {selectedCapability.id !== 'platform-hub' && (
                <div className="rsu-starters">
                  <span className="rsu-starters-hint">
                    <Sparkles size={11} /> 1-Klick-Direktstart für {selectedCapability.label}:
                  </span>
                  <div className="rsu-starters-row">
                    {selectedCapability.starterPrompts.map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        className="rsu-starter-btn"
                        onClick={() => launchOnPlane(selectedCapability.id, sp)}
                      >
                        <span>{sp}</span>
                        <ArrowRight size={11} />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* 3 Registry-Backed System Pills from Screenshot */}
            <div className="rsu-sys-pills">
              <button
                type="button"
                className="rsu-sys-pill"
                onClick={() => launchOnPlane('platform-hub')}
              >
                <Shield size={13} />
                <span>
                  Governance OS{govStatus ? ` · ${govStatus.label}` : ''}
                </span>
              </button>
              <button
                type="button"
                className="rsu-sys-pill"
                onClick={() => launchOnPlane('auto-voice')}
              >
                <AudioLines size={13} />
                <span>
                  SYNC Voice & Bots{voiceStatus ? ` · ${voiceStatus.label}` : ''}
                </span>
              </button>
              <button
                type="button"
                className="rsu-sys-pill"
                onClick={() => launchOnPlane('landingpage')}
              >
                <LayoutGrid size={13} />
                <span>
                  Builder & Studio{builderStatus ? ` · ${builderStatus.label}` : ''}
                </span>
              </button>
            </div>

            {/* LANDING / AUDIT SCAN-HANDOFF + ONBOARDING & LIVE WORKSPACE STRIP */}
            <div className="rsu-onboarding-strip" data-testid="unified-onboarding-strip">
              {inventory.funnel.domain && (
                <div className="rsu-funnel-banner">
                  <div className="rsu-funnel-info">
                    <Globe size={14} />
                    <span>
                      Übernommene Domain aus Website-Check: <strong>{inventory.funnel.domain}</strong>
                    </span>
                  </div>
                  <div className="rsu-funnel-actions">
                    <button
                      type="button"
                      className="rsu-launch-pill"
                      onClick={() =>
                        launchOnPlane(
                          'landingpage',
                          `Moderne, DSGVO-orientierte Website & Landingpage für ${inventory.funnel.domain} mit klaren Leistungen, Vertrauenssignalen und Direkt-Kontaktformular.`,
                          inventory.funnel.domain ?? undefined,
                        )
                      }
                    >
                      <Sparkles size={12} />
                      <span>Für {inventory.funnel.domain} auf KI-Ebene bauen</span>
                    </button>
                    <Link
                      to={`/app/siteos/modernize?domain=${encodeURIComponent(inventory.funnel.domain)}`}
                      className="rsu-route-chip"
                    >
                      <span>Modernisieren</span>
                      <ArrowUpRight size={11} />
                    </Link>
                    <Link to="/app/activation" className="rsu-route-chip">
                      <span>In Activation übernehmen</span>
                      <ArrowUpRight size={11} />
                    </Link>
                  </div>
                </div>
              )}

              <div className="rsu-journey-bar" aria-label="Onboarding und verbundene Module">
                <Link to="/audit" className="rsu-journey-step">
                  <span className="rsu-mono">01 · CHECK</span>
                  <strong>Website-Scan (/audit)</strong>
                </Link>
                <Link to="/app/activation" className="rsu-journey-step">
                  <span className="rsu-mono">
                    02 · ONBOARDING {inventory.activationComplete ? '· AKTIV' : ''}
                  </span>
                  <strong>
                    {inventory.activationComplete && <CheckCircle2 size={12} />}
                    Governance Activation
                  </strong>
                </Link>
                <Link to="/app/start" className="rsu-journey-step">
                  <span className="rsu-mono">
                    03 · EINRICHTUNG
                    {inventory.guidePercent !== null ? ` · ${inventory.guidePercent}%` : ''}
                  </span>
                  <strong>Workspace-Guide (/app/start)</strong>
                </Link>
                <Link to="/app/siteos" className="rsu-journey-step">
                  <span className="rsu-mono">P1 · SYNC PAGES</span>
                  <strong>
                    {inventory.hasTenant ? `${inventory.sites.length} Projekte` : 'SiteOS & Editor'}
                  </strong>
                </Link>
                <Link to="/app/bots" className="rsu-journey-step">
                  <span className="rsu-mono">P2 · SYNC VOICE & BOTS</span>
                  <strong>
                    {inventory.hasTenant ? `${inventory.bots.length} Bots & Inbox` : 'Empfang & Inbox'}
                  </strong>
                </Link>
                <Link to="/app/workflows" className="rsu-journey-step">
                  <span className="rsu-mono">P3 · WORKFLOWS</span>
                  <strong>
                    {inventory.hasTenant ? `${inventory.workflows.length} Abläufe` : 'Automationen'}
                  </strong>
                </Link>
                <Link to="/app/documents" className="rsu-journey-step">
                  <span className="rsu-mono">P0 · DSGVO-DOCS</span>
                  <strong>
                    {inventory.hasTenant && inventory.generatedDocCount !== null
                      ? `${inventory.generatedDocCount} Dokumente`
                      : 'DSE · AVV · VVT · TOM'}
                  </strong>
                </Link>
              </div>
            </div>
          </section>

          {/* CENTRAL LIVE AI EXECUTION PLANE ("Meine Ebene in der Mitte") */}
          <div ref={stageAnchorRef} className="rsu-stage-anchor">
            <UnifiedCentralStage
              capability={stageCapability}
              projectName={stageProjectName}
              prompt={stagePrompt}
              runRevision={runRevision}
              bridge={bridge}
              onExecutingChange={setStageExecuting}
              onSelectCapabilityWithPrompt={(capId, nextPrompt) =>
                launchOnPlane(capId, nextPrompt)
              }
            />
          </div>

          {/* 9 STRATEGIC SYNC PRODUCTS WITH PHOTOREALISTIC 3D RENDERS (K6 PRIORITY ORDER) */}
          <section id="rsu-sync-3d-products" className="rsu-section">
            <div className="rsu-sec-head">
              <div>
                <span className="rsu-mono">STRATEGISCHE PRODUKTARCHITEKTUR · P1 → P2 → P3 → P4 → P0</span>
                <h2>Alle 9 SYNC-Produkte — direkt verknüpft mit Ihrer KI-Ebene & den gebauten Modulen.</h2>
                <p>
                  Geordnet nach Ihrem Produktfokus: von <strong>SYNC Pages (P1)</strong> und <strong>SYNC Voice & Bots (P2)</strong> über App Builder, Workflows und CreatorSeal bis zur verpflichtenden Kontrollschicht <strong>Governance OS (P0)</strong>.
                </p>
              </div>
            </div>

            <div className="rsu-strategic-grid">
              {STRATEGIC_SYNC_PRODUCTS.map((prod) => {
                const st = resolveRegistryStatus(prod.registryId);
                const noteSt = resolveRegistryStatus(prod.noteRegistryId);
                return (
                  <article key={prod.id} className="rsu-prod3d-card">
                    <div className="rsu-prod3d-visual">
                      <img src={prod.artSrc} alt={prod.name} loading="lazy" />
                      <div className="rsu-prod3d-badges">
                        <span className={`rsu-prio-tag prio-${prod.priority.toLowerCase()}`}>
                          {prod.priority}
                        </span>
                        {st && <span className={`rsu-st-badge st-${st.status}`}>{st.label}</span>}
                        {noteSt && (
                          <span className={`rsu-st-badge st-${noteSt.status}`}>
                            Telefonie: {noteSt.label}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="rsu-prod3d-body">
                      <h3>{prod.name}</h3>
                      <p>{prod.role}</p>

                      <div className="rsu-prod3d-modules">
                        {prod.builtModules.map((m) => (
                          <Link key={prod.id + m.to} to={m.to} className="rsu-route-chip">
                            <span>{m.label}</span>
                            <ArrowUpRight size={11} />
                          </Link>
                        ))}
                      </div>

                      <div className="rsu-prod3d-foot">
                        <Link to={prod.primaryRoute} className="rsu-link-inline">
                          {prod.primaryRouteLabel} →
                        </Link>
                        <button
                          type="button"
                          className="rsu-launch-pill"
                          onClick={() =>
                            launchOnPlane(prod.planeCapability, prod.planeStarterPrompt, prod.name)
                          }
                        >
                          <Sparkles size={12} />
                          <span>Auf KI-Ebene starten</span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* 12 EVERYDAY BUSINESS AUTOMATIONS ("Bevor man etwas jeden Tag selber macht...") */}
          <section id="rsu-everyday-automations" className="rsu-section">
            <div className="rsu-sec-head">
              <div>
                <span className="rsu-mono">ALLTAGS-ENTLASTUNG FÜR UNTERNEHMEN</span>
                <h2>Was Sie sonst jeden Tag selbst machen — bereitet die KI automatisch vor.</h2>
                <p>
                  Von Gmail-Vorsortierung und Steuerbelegen über Social-Media-Planung bis zum digitalen Kundenempfang: direkt auf Ihrer Ebene testen oder im jeweiligen Modul öffnen.
                </p>
              </div>
              <div className="rsu-filter-pills">
                {(
                  [
                    { id: 'all', label: 'Alle 12 Abläufe' },
                    { id: 'gmail', label: 'Gmail & E-Mail' },
                    { id: 'social', label: 'Social Media' },
                    { id: 'voice', label: 'Empfang & Kanäle' },
                    { id: 'backoffice', label: 'Belege, Lager & Briefing' },
                  ] as const
                ).map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className={autoGroup === g.id ? 'active' : ''}
                    onClick={() => setAutoGroup(g.id)}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rsu-presets-grid">
              {filteredAutomations.map((preset) => (
                <article key={preset.id} className="rsu-preset-card">
                  <div className="rsu-row-between">
                    <span className="rsu-mono">{preset.groupLabel}</span>
                    <span className="rsu-freq-tag">
                      <Zap size={11} /> {preset.frequency}
                    </span>
                  </div>
                  <h3>{preset.title}</h3>
                  <p className="rsu-preset-sub">{preset.subtitle}</p>
                  <div className="rsu-preset-steps">
                    <div>
                      <small>Auslöser</small>
                      <span>{preset.trigger}</span>
                    </div>
                    <div>
                      <small>KI-Vorbereitung</small>
                      <span>{preset.aiExecution}</span>
                    </div>
                  </div>
                  <div className="rsu-preset-foot">
                    <Link to={preset.directRoute} className="rsu-link-inline">
                      {preset.directRouteLabel} →
                    </Link>
                    <button
                      type="button"
                      className="rsu-launch-pill"
                      onClick={() =>
                        launchOnPlane(preset.capabilityId, preset.prompt, preset.title)
                      }
                    >
                      <Sparkles size={12} />
                      <span>Auf Ebene zeigen</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>

          {/* ALL 12 CANONICAL REALSYNC REPOSITORY PROGRAMS */}
          <section id="rsu-platform-programs" className="rsu-section">
            <div className="rsu-sec-head">
              <div>
                <span className="rsu-mono">VOLLSTÄNDIGER PLATTFORM-KATALOG · REALSYNCDYNAMICS.AI</span>
                <h2>Alles, was RealSync anbietet — gebündelt über dieses Dashboard.</h2>
                <p>
                  Jedes Modul Ihres Systems ist von hier aus mit einem Klick erreichbar; Statusanzeigen stammen direkt aus der zentralen Produkt-Registry.
                </p>
              </div>
            </div>

            <div className="rsu-hub-grid">
              {CANONICAL_PLATFORM_PROGRAMS.map((prog) => {
                const st = resolveRegistryStatus(prog.registryId);
                return (
                  <article key={prog.id} className="rsu-hub-card">
                    <div className="rsu-row-between">
                      <span className="rsu-mono">{prog.group}</span>
                      {st && <span className={`rsu-st-badge st-${st.status}`}>{st.label}</span>}
                    </div>
                    <strong>{prog.name}</strong>
                    <p>{prog.summary}</p>
                    <div className="rsu-subroutes">
                      <Link to={prog.primaryRoute} className="rsu-route-primary">
                        Programm öffnen <ArrowUpRight size={12} />
                      </Link>
                      {prog.subRoutes.map((sr) => (
                        <Link key={prog.id + sr.to + sr.label} to={sr.to} className="rsu-route-chip">
                          {sr.label}
                        </Link>
                      ))}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* BOTTOM 3-COLUMN ARCHITECTURE & THÜRINGEN SIGNATURE (1:1 Screenshot Match) */}
          <footer className="rsu-footer-arch">
            <div className="rsu-divider" />
            <div className="rsu-three-cols">
              <Link to="/app/compliance" className="rsu-arch-item">
                <Shield size={23} strokeWidth={1.5} />
                <div>
                  <strong>Governance OS</strong>
                  <p>KI unter Ihrer Kontrolle.</p>
                </div>
              </Link>
              <Link to="/app/bots" className="rsu-arch-item">
                <AudioLines size={23} strokeWidth={1.5} />
                <div>
                  <strong>Voice Agent & Bots</strong>
                  <p>Verbindungen, die bleiben.</p>
                </div>
              </Link>
              <Link to="/build" className="rsu-arch-item">
                <LayoutGrid size={23} strokeWidth={1.5} />
                <div>
                  <strong>Landingpage & App Builder</strong>
                  <p>Ihr Auftritt. Auf den Punkt.</p>
                </div>
              </Link>
            </div>

            <div className="rsu-origin">
              <span className="rsu-dash" />
              <span>Made in Thüringen. Für den Mittelstand.</span>
              <span className="rsu-dash" />
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}

export default UnifiedEinklangWorkspace;
