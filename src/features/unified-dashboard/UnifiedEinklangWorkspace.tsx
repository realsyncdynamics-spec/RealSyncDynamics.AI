import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  CalendarClock,
  CheckCircle2,
  Globe,
  Inbox,
  PanelRight,
  Sparkles,
  X,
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
import { CapabilityIcon } from './RealSyncOrbitalMark';
import { PhotorealOrbitalHero3D } from './PhotorealOrbitalHero3D';
import { UnifiedCentralStage } from './UnifiedCentralStage';
import { useLiveWorkspaceBridge } from './useLiveWorkspaceBridge';
import { WorkspaceSidePanel } from '../../components/governance-os/WorkspaceSidePanel';
import '../../styles/unified-einklang-dashboard.css';
import '../../styles/workspace-layout.css';

interface UnifiedEinklangWorkspaceProps {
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

  const [selectedId, setSelectedId] = useState<UnifiedCapabilityId>('landingpage');
  const [promptText, setPromptText] = useState('');
  const [toolsOpen, setToolsOpen] = useState(false);
  const [stageExecuting, setStageExecuting] = useState(false);
  const [stage, setStage] = useState<{
    capabilityId: UnifiedCapabilityId;
    prompt: string;
    projectName: string;
    revision: number;
  } | null>(null);

  const stageAnchor = useRef<HTMLDivElement>(null);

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
    window.setTimeout(
      () => stageAnchor.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' }),
      60,
    );
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (promptText.trim()) {
      launchOnPlane(selectedId);
    }
  }

  return (
    <div
      className={`sync-workspace rsu-root ${embedded ? 'rsu-root--embedded' : 'rsu-root--standalone'}`}
      data-testid="unified-einklang-workspace"
    >
      <header className="sync-page-head">
        {embedded ? (
          <div className="sync-embedded-head-wrap">
            <div>
              <small className="sync-eyebrow">
                {effectiveTenantLabel ?? 'SYNC & AI'} · ARBEITSBEREICH
              </small>
              <h1>Was steht heute an?</h1>
              <p>Ihr Betrieb im Blick. Ein Arbeitsbereich für die nächste Aufgabe.</p>
            </div>
            <div className="sync-embedded-hero3d">
              <PhotorealOrbitalHero3D isExecuting={stageExecuting} compact />
            </div>
          </div>
        ) : (
          <Link to="/app/dashboard" className="sync-studio-brand">
            SYNC &amp; AI <span>STUDIO · REALSYNCDYNAMICSAI.DE</span>
          </Link>
        )}
        <div className="sync-actions">
          {!embedded && !inventory.hasTenant && (
            <Link to="/welcome?next=%2Fapp%2Fdashboard" className="sync-button">
              Login <ArrowUpRight size={14} />
            </Link>
          )}
          <button
            type="button"
            className="sync-button"
            onClick={() => setToolsOpen(true)}
            aria-haspopup="dialog"
          >
            <PanelRight size={16} /> Werkzeuge &amp; Vorlagen
          </button>
        </div>
      </header>

      {!embedded && (
        <section className="sync-studio-hero" aria-label="Sync & AI Studio">
          <img
            className="sync-studio-hero__image"
            src="/images/studio-orbit-photoreal-v1.webp"
            width={1774}
            height={887}
            alt=""
            aria-hidden="true"
            fetchPriority="high"
            decoding="async"
          />
          <div className="sync-studio-hero__3d">
            <PhotorealOrbitalHero3D isExecuting={stageExecuting} />
          </div>
          <div className="sync-studio-hero__copy">
            <small className="sync-eyebrow">
              {effectiveTenantLabel
                ? `REALSYNC · ${effectiveTenantLabel.toUpperCase()} · INTELLIGENCE IN SYNC`
                : 'REALSYNC · INTELLIGENCE IN SYNC'}
            </small>
            <h1>
              Ein System.
              <br />
              Alles im Einklang.
            </h1>
            <p>KI steuern. Anfragen verbinden. Digital wachsen.</p>
          </div>
        </section>
      )}

      <nav className="sync-launch-links" aria-label="Tagesbetrieb">
        <Link to="/app/bots">
          <Bot size={21} />
          <strong>Meine Bots</strong>
          <span>
            {inventory.hasTenant && inventory.bots.length > 0
              ? `${inventory.bots.length} aktiv im Mandanten · Aufgaben & Kanäle`
              : 'Aufgaben, Kanäle und Bearbeitungsstand'}
          </span>
        </Link>
        <Link to="/app/bots/inbox?tab=appointments">
          <CalendarClock size={21} />
          <strong>Termine &amp; Absagen</strong>
          <span>Anfragen prüfen und Lücken nachbesetzen</span>
        </Link>
        <Link to="/app/bots/inbox">
          <Inbox size={21} />
          <strong>Posteingang</strong>
          <span>
            {inventory.hasTenant && inventory.inboxConversationCount !== null
              ? `${inventory.inboxConversationCount} Gespräche · Rückfragen & Bestellungen`
              : 'Gespräche, Rückfragen und Bestellungen'}
          </span>
        </Link>
      </nav>

      {/* ZENTRALE ARBEITSFLÄCHE ("Meine Ebene in der Mitte" + Schnellwahl "klein drunter") */}
      <section aria-label="Arbeitsfläche" className="sync-workplane-sec">
        <div className="sync-section-head">
          <h2>{stage ? 'Ihre aktuelle Aufgabe auf der KI-Ebene' : 'Was möchten Sie bauen oder automatisieren?'}</h2>
          <div className="sync-actions">
            <small className="sync-eyebrow">
              {stage ? 'LIVE-EBENE AKTIV' : 'ERSTELLEN & AUTOMATISIEREN'}
            </small>
            {stage && (
              <button
                type="button"
                className="sync-button"
                onClick={() => {
                  setStage(null);
                  setStageExecuting(false);
                }}
              >
                <X size={14} /> Ebene schließen
              </button>
            )}
          </div>
        </div>

        <form className="sync-composer" onSubmit={handleSubmit}>
          <select
            className="sync-input"
            value={selectedId}
            aria-label="Werkzeug auswählen"
            onChange={(event) => setSelectedId(event.target.value as UnifiedCapabilityId)}
          >
            {UNIFIED_CAPABILITIES.map((cap) => (
              <option key={cap.id} value={cap.id}>
                {cap.shortLabel}
              </option>
            ))}
          </select>
          <input
            className="sync-input"
            value={promptText}
            onChange={(event) => setPromptText(event.target.value)}
            placeholder={selectedCapability.placeholder}
            aria-label="Was möchten Sie mit RealSync bauen oder automatisieren?"
          />
          <button
            type="submit"
            className="sync-button sync-button--primary"
            disabled={!promptText.trim()}
          >
            <ArrowRight size={16} /> Vorschau öffnen
          </button>
        </form>

        {/* Schnellauswahl „klein drunter“ (wie bei Grok/Croco) + 1-Klick-Direktstart */}
        <div className="rsu-quick-inline" aria-label="Schnellauswahl Fähigkeiten">
          <div className="rsu-chips-row rsu-chips-row--left">
            {UNIFIED_CAPABILITIES.map((cap) => (
              <button
                key={cap.id}
                type="button"
                className={`rsu-chip ${cap.id === selectedId ? 'selected' : ''}`}
                onClick={() => setSelectedId(cap.id)}
              >
                <CapabilityIcon name={cap.icon} size={13} />
                <span>{cap.shortLabel}</span>
              </button>
            ))}
          </div>

          <div className="rsu-starters-row rsu-starters-row--left">
            {selectedCapability.starterPrompts.slice(0, 2).map((sp) => (
              <button
                key={sp}
                type="button"
                className="rsu-starter-btn"
                onClick={() => launchOnPlane(selectedCapability.id, sp)}
              >
                <Sparkles size={11} />
                <span>{sp}</span>
                <ArrowRight size={11} />
              </button>
            ))}
          </div>
        </div>

        {!stage && (
          <p className="sync-calm-hint">
            Wählen Sie oben oder über die Schnellwahl-Chips aus, was Sie umsetzen möchten — oder starten Sie mit einem Klick ein Beispiel direkt auf Ihrer Ebene. Alle Vorlagen und Programme finden Sie auch rechts im Seiten-OS.
          </p>
        )}

        {stage && (
          <div ref={stageAnchor} className="rsu-stage-anchor">
            <UnifiedCentralStage
              capability={stageCapability}
              projectName={stage.projectName}
              prompt={stage.prompt}
              runRevision={stage.revision}
              bridge={bridge}
              onExecutingChange={setStageExecuting}
              onSelectCapabilityWithPrompt={(id, prompt) => launchOnPlane(id, prompt)}
            />
          </div>
        )}
      </section>

      {/* LANDING / AUDIT SCAN-HANDOFF + ONBOARDING & VERBUNDENE MODULE */}
      <section
        className="rsu-onboarding-strip"
        data-testid="unified-onboarding-strip"
        aria-label="Onboarding und verbundene Module"
      >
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

        <div className="rsu-journey-bar">
          <Link to="/audit" className="rsu-journey-step">
            <span className="rsu-mono">01 · CHECK</span>
            <strong>Website-Scan (/audit)</strong>
          </Link>
          <Link to="/app/activation" className="rsu-journey-step">
            <span className="rsu-mono">
              02 · ONBOARDING{inventory.activationComplete ? ' · AKTIV' : ''}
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
            <span className="rsu-mono">P2 · SYNC VOICE &amp; BOTS</span>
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
      </section>

      {/* ALLE 9 STRATEGISCHEN SYNC-PRODUKTE MIT FOTOREALISTISCHEN 3D-RENDERS (K6: P1 → P0) */}
      <section id="rsu-sync-3d-products" className="rsu-section rsu-section--compact">
        <div className="sync-section-head">
          <div>
            <small className="sync-eyebrow">PRODUKTARCHITEKTUR · P1 → P2 → P3 → P4 → P0</small>
            <h2>Alle 9 SYNC-Produkte &amp; gebauten Module im Direktzugriff</h2>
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

      <WorkspaceSidePanel
        open={toolsOpen}
        onClose={() => setToolsOpen(false)}
        title="Werkzeuge & Vorlagen"
      >
        <p>
          Eine Vorlage auswählen und auf der Arbeitsfläche öffnen. Alle bisherigen Programme und
          Abläufe bleiben hier erreichbar.
        </p>
        {(['build', 'media', 'automation', 'platform'] as const).map((category) => (
          <details key={category} open={category === 'build'}>
            <summary>
              {{
                build: 'Apps & Webseiten',
                media: 'Bilder, Video, Pitch, Print & CreatorSeal',
                automation: 'Automatisierungen & Bots',
                platform: 'Plattform',
              }[category]}
            </summary>
            <div className="sync-tool-list">
              {UNIFIED_CAPABILITIES.filter((cap) => cap.category === category).map((cap) => (
                <div key={cap.id}>
                  <button
                    type="button"
                    style={{ width: '100%' }}
                    onClick={() => {
                      setSelectedId(cap.id);
                      setToolsOpen(false);
                    }}
                  >
                    <CapabilityIcon name={cap.icon} size={14} /> {cap.label}
                  </button>
                  <div className="sync-tool-list">
                    {cap.starterPrompts.map((prompt) => (
                      <button
                        type="button"
                        key={prompt}
                        onClick={() => launchOnPlane(cap.id, prompt)}
                      >
                        <Sparkles size={12} /> {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </details>
        ))}
        <details id="rsu-everyday-automations">
          <summary>Alle 12 Alltags-Abläufe</summary>
          <div className="sync-tool-list">
            {EVERYDAY_AUTOMATION_PRESETS.map((preset) => (
              <div key={preset.id}>
                <h3>{preset.title}</h3>
                <p>{preset.subtitle}</p>
                <small>
                  {preset.groupLabel} · {preset.frequency}
                </small>
                <p>
                  Auslöser: {preset.trigger}
                  <br />
                  Vorbereitung: {preset.aiExecution}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    launchOnPlane(preset.capabilityId, preset.prompt, preset.title)
                  }
                >
                  Vorschau öffnen
                </button>
                <Link to={preset.directRoute}>{preset.directRouteLabel} →</Link>
              </div>
            ))}
          </div>
        </details>
        <details id="rsu-platform-programs">
          <summary>Alle Programme &amp; Onboarding</summary>
          <div className="sync-tool-list">
            {CANONICAL_PLATFORM_PROGRAMS.map((program) => (
              <div key={program.id}>
                <Link to={program.primaryRoute}>
                  {program.name}
                  {program.registryId
                    ? ` · ${resolveRegistryStatus(program.registryId)?.label ?? 'Status offen'}`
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
