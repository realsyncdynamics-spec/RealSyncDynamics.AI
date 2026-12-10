import { WorkspaceSidePanel } from '../../components/governance-os/WorkspaceSidePanel';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Code2,
  Eye,
  Layers,
  Monitor,
  RefreshCw,
  Save,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tablet,
} from 'lucide-react';
import {
  analyzeBlueprint,
  buildSiteFromPrompt,
  canonicalHash,
  computeScores,
  refineBlueprint,
  renderSite,
  type RuntimeFinding,
  type ScoreBreakdown,
  type SiteBlueprint,
} from '../../../packages/siteos-core/src/index';
import { SandboxedPreviewFrame } from '../../components/preview/SandboxedPreviewFrame';
import {
  resolveRegistryStatus,
  type UnifiedCapability,
  type UnifiedCapabilityId,
} from './unifiedCatalog';
import { CapabilityIcon, RealSyncOrbitalMark } from './RealSyncOrbitalMark';
import {
  UnifiedMediaAndFlowPreviews,
  type PlaneThemeState,
} from './UnifiedMediaAndFlowPreviews';
import type { useLiveWorkspaceBridge } from './useLiveWorkspaceBridge';

export interface StageChatEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  time: string;
  badge?: string;
}

interface UnifiedCentralStageProps {
  capability: UnifiedCapability;
  projectName: string;
  prompt: string;
  runRevision: number;
  onSelectCapabilityWithPrompt: (capId: UnifiedCapabilityId, nextPrompt: string) => void;
  bridge?: ReturnType<typeof useLiveWorkspaceBridge>;
  onExecutingChange?: (running: boolean) => void;
}

type ViewportDevice = 'desktop' | 'tablet' | 'mobile';

const VIEWPORT_WIDTH: Record<ViewportDevice, string> = {
  desktop: '100%',
  tablet: '780px',
  mobile: '380px',
};

const LAYER_NAME: Record<string, string> = {
  studio: 'Kreations-Schicht',
  automation: 'Automations-Schicht',
  governance: 'Governance OS',
};

function currentStamp(): string {
  return new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}

export function UnifiedCentralStage({
  capability,
  projectName,
  prompt,
  runRevision,
  onSelectCapabilityWithPrompt,
  bridge,
  onExecutingChange,
}: UnifiedCentralStageProps) {
  const navigate = useNavigate();
  const [controlsOpen, setControlsOpen] = useState(false);
  const [tab, setTab] = useState<'live' | 'blueprint' | 'layers'>('live');
  const [device, setDevice] = useState<ViewportDevice>('desktop');
  const [progress, setProgress] = useState(12);
  const [isExecuting, setIsExecuting] = useState(true);
  const [revisionCount, setRevisionCount] = useState(1);
  const [refineInput, setRefineInput] = useState('');
  const [savingSite, setSavingSite] = useState(false);
  const [saveSiteError, setSaveSiteError] = useState<string | null>(null);

  useEffect(() => {
    onExecutingChange?.(isExecuting);
  }, [isExecuting, onExecutingChange]);

  // Real siteos-core state for 'build' capabilities (Landingpage, Website, App)
  const [blueprint, setBlueprint] = useState<SiteBlueprint | null>(null);
  const [scores, setScores] = useState<ScoreBreakdown | null>(null);
  const [findings, setFindings] = useState<RuntimeFinding[]>([]);
  const [sha256, setSha256] = useState<string>('');
  const [activePagePath, setActivePagePath] = useState<string>('/');

  // Shared theme/workflow modifiers for media & automation capabilities
  const [themeState, setThemeState] = useState<PlaneThemeState>({
    accent: 'monochrome',
    aspectRatio: capability.id === 'instagram' ? '4:5' : '16:9',
    requireApproval: true,
    scheduleNote:
      capability.id === 'auto-scheduler'
        ? 'Täglich · 07:30 Uhr'
        : capability.id === 'auto-social'
        ? 'Jeden Montag · 08:00'
        : 'Ereignisgesteuert',
  });

  const [chatLog, setChatLog] = useState<StageChatEntry[]>([]);

  const isBuildEngine = capability.category === 'build';
  const statusInfo = resolveRegistryStatus(capability.registryId);

  // Trigger live build whenever capability, prompt or runRevision changes
  const runInitialSynthesis = useCallback(async () => {
    setIsExecuting(true);
    setProgress(10);
    setRevisionCount(1);
    setTab('live');

    const lower = prompt.toLowerCase();
    setThemeState({
      accent: lower.includes('gold') ? 'gold' : lower.includes('cream') ? 'cream' : 'monochrome',
      aspectRatio:
        lower.includes('4:5') || capability.id === 'instagram'
          ? '4:5'
          : lower.includes('1:1')
          ? '1:1'
          : '16:9',
      requireApproval: !lower.includes('direkt-durchlauf'),
      scheduleNote:
        lower.includes('07:30') || capability.id === 'auto-scheduler'
          ? 'Täglich · 07:30 Uhr'
          : lower.includes('montag') || capability.id === 'auto-social'
          ? 'Jeden Montag · 08:00'
          : 'Ereignisgesteuert · OAuth',
    });

    setChatLog([
      {
        id: `u-init-${runRevision}`,
        role: 'user',
        text: prompt,
        time: currentStamp(),
      },
      {
        id: `a-init-${runRevision}`,
        role: 'assistant',
        text: isBuildEngine
          ? `Starte Live-Synthese über siteos-core für „${capability.label}“ …`
          : `Baue „${capability.label}“ live auf Ihrer mittleren Ebene auf …`,
        time: currentStamp(),
        badge: 'SYNC Engine',
      },
    ]);

    if (isBuildEngine) {
      try {
        const built = await buildSiteFromPrompt(prompt, {
          locale: 'de',
          enrichment: { name: projectName },
          model: null,
        });
        setBlueprint(built.blueprint);
        setFindings(built.findings);
        setScores(built.scores);
        setSha256(built.blueprintSha256);
        setActivePagePath('/');
      } catch {
        setBlueprint(null);
      }
    }
  }, [capability.id, capability.label, isBuildEngine, projectName, prompt, runRevision]);

  useEffect(() => {
    void runInitialSynthesis();
  }, [runInitialSynthesis]);

  // Smooth step-by-step live observation progress bar (0 -> 100)
  useEffect(() => {
    if (!isExecuting) return;
    const timer = window.setInterval(() => {
      setProgress((prev) => {
        const next = Math.min(100, prev + 6);
        if (next >= 100) {
          setIsExecuting(false);
        }
        return next;
      });
    }, 150);
    return () => window.clearInterval(timer);
  }, [isExecuting]);

  const renderedPages = useMemo(() => {
    if (!isBuildEngine || !blueprint) return [];
    try {
      return renderSite(blueprint, { presentation: 'showcase' });
    } catch {
      return [];
    }
  }, [blueprint, isBuildEngine]);

  const currentHtml = useMemo(() => {
    if (renderedPages.length === 0) return '';
    return (
      renderedPages.find((p) => p.path === activePagePath)?.html ??
      renderedPages[0]?.html ??
      ''
    );
  }, [activePagePath, renderedPages]);

  const activePhaseIdx = Math.min(
    capability.phases.length - 1,
    Math.floor((progress / 100) * capability.phases.length),
  );

  // Live conversational refinement right on the plane
  const applyLiveRefinement = async (instruction: string) => {
    const trimmed = instruction.trim();
    if (!trimmed) return;

    const nextRev = revisionCount + 1;
    setRevisionCount(nextRev);
    setProgress(48);
    setIsExecuting(true);

    if (isBuildEngine && blueprint) {
      const step = refineBlueprint(blueprint, trimmed);
      const nextBp = step.blueprint;
      const nextFindings = step.changes.length > 0 ? analyzeBlueprint(nextBp) : findings;
      const nextScores = computeScores(nextFindings);
      const nextHash = await canonicalHash(nextBp);

      setBlueprint(nextBp);
      setFindings(nextFindings);
      setScores(nextScores);
      setSha256(nextHash);

      const feedback =
        step.changes.length > 0
          ? `Live angepasst (v${nextRev}): ${step.changes.join(' · ')}`
          : step.refusals.length > 0
          ? step.refusals.join(' ')
          : `Anweisung für Entwurf v${nextRev} übernommen.`;

      setChatLog((prev) => [
        ...prev.slice(-4),
        { id: `u-${Date.now()}`, role: 'user', text: trimmed, time: currentStamp() },
        { id: `a-${Date.now() + 1}`, role: 'assistant', text: feedback, time: currentStamp(), badge: `v${nextRev}` },
      ]);
      return;
    }

    // Media & Automation live modifier update
    const lower = trimmed.toLowerCase();
    setThemeState((prev) => ({
      accent: lower.includes('gold')
        ? 'gold'
        : lower.includes('cream')
        ? 'cream'
        : lower.includes('monochrom') || lower.includes('weiß')
        ? 'monochrome'
        : prev.accent,
      aspectRatio: lower.includes('4:5')
        ? '4:5'
        : lower.includes('1:1')
        ? '1:1'
        : lower.includes('16:9')
        ? '16:9'
        : prev.aspectRatio,
      requireApproval: lower.includes('freigabe') ? true : prev.requireApproval,
      scheduleNote: lower.includes('07:30')
        ? 'Täglich · 07:30 Uhr'
        : lower.includes('5-min')
        ? 'Alle 5 Min. · OAuth'
        : lower.includes('montag')
        ? 'Jeden Montag · 08:00'
        : prev.scheduleNote,
      customNote: trimmed,
    }));

    setChatLog((prev) => [
      ...prev.slice(-4),
      { id: `u-${Date.now()}`, role: 'user', text: trimmed, time: currentStamp() },
      {
        id: `a-${Date.now() + 1}`,
        role: 'assistant',
        text: `Änderung live auf Ihrer Ebene angewendet (Revision v${nextRev}).`,
        time: currentStamp(),
        badge: `v${nextRev}`,
      },
    ]);
  };

  const handleRefineSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!refineInput.trim()) return;
    const text = refineInput;
    setRefineInput('');
    void applyLiveRefinement(text);
  };

  const buildStudioHandoffHref = useMemo(() => {
    const kind =
      capability.id === 'app'
        ? 'web_app'
        : capability.id === 'website'
        ? 'website'
        : 'landing';
    return `/build?kind=${kind}&prompt=${encodeURIComponent(prompt.slice(0, 380))}`;
  }, [capability.id, prompt]);

  return (
    <section
      className="rsu-plane"
      aria-label="Zentrale KI-Umsetzungsebene"
      data-testid="unified-einklang-stage"
    >
      {/* Top Progress Strip */}
      <div className="rsu-progress-rail">
        <div
          className={`rsu-progress-fill ${isExecuting ? 'active' : ''}`}
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* Stage Header */}
      <div className="rsu-plane-head">
        <div className="rsu-plane-title">
          <span className="rsu-cap-badge">
            <CapabilityIcon name={capability.icon} size={13} />
            <span>{capability.shortLabel}</span>
          </span>
          <h2>{projectName}</h2>
          {statusInfo && (
            <span className={`rsu-st-badge st-${statusInfo.status}`}>
              {statusInfo.label}
            </span>
          )}
          <span className={`rsu-exec-pill ${isExecuting ? 'running' : 'done'}`}>
            <i />
            {isExecuting ? `Vorschau wird aufgebaut · ${progress}%` : `Vorschau bereit · v${revisionCount}`}
          </span>
        </div>

        <div className="sync-actions">
          {isBuildEngine && bridge?.inventory.hasTenant && (
            <button
              type="button"
              className="sync-button"
              disabled={savingSite}
              onClick={async () => {
                setSaveSiteError(null);
                setSavingSite(true);
                const res = await bridge.saveSiteToTenant(prompt);
                setSavingSite(false);
                if (res.ok) {
                  navigate(`/builder/${encodeURIComponent(res.slug)}`);
                } else {
                  setSaveSiteError(res.message);
                }
              }}
            >
              <Save size={14} /> {savingSite ? 'Speichere …' : 'Im Workspace speichern & Editor'}
            </button>
          )}
          <button type="button" className="sync-button" onClick={() => setControlsOpen(true)}>Tools & Optionen</button>
          <Link className="sync-button sync-button--primary" to={isBuildEngine ? buildStudioHandoffHref : capability.routes[0]?.to ?? '/app/modules'}>Programm öffnen</Link>
        </div>
      </div>

      <WorkspaceSidePanel open={controlsOpen} onClose={() => setControlsOpen(false)} title="Aufgabe & Optionen">
        <div className="rsu-plane-actions">
          <div className="rsu-seg-btns" role="tablist" aria-label="Ebenen-Modus">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'live'}
              className={tab === 'live' ? 'active' : ''}
              onClick={() => { setTab('live'); setControlsOpen(false); }}
            >
              <Eye size={13} /> Live-Ebene
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'blueprint'}
              className={tab === 'blueprint' ? 'active' : ''}
              onClick={() => { setTab('blueprint'); setControlsOpen(false); }}
            >
              <Code2 size={13} /> Architektur
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'layers'}
              className={tab === 'layers' ? 'active' : ''}
              onClick={() => { setTab('layers'); setControlsOpen(false); }}
            >
              <Layers size={13} /> 3 Schichten
            </button>
          </div>

          {isBuildEngine && tab === 'live' && (
            <div className="rsu-seg-btns" aria-label="Geräte-Vorschau">
              <button
                type="button"
                className={device === 'desktop' ? 'active' : ''}
                onClick={() => setDevice('desktop')}
                title="Desktop"
              >
                <Monitor size={13} />
              </button>
              <button
                type="button"
                className={device === 'tablet' ? 'active' : ''}
                onClick={() => setDevice('tablet')}
                title="Tablet"
              >
                <Tablet size={13} />
              </button>
              <button
                type="button"
                className={device === 'mobile' ? 'active' : ''}
                onClick={() => setDevice('mobile')}
                title="Mobil"
              >
                <Smartphone size={13} />
              </button>
            </div>
          )}

          {capability.id === 'image' && tab === 'live' && (
            <div className="rsu-seg-btns" aria-label="Bildformat">
              {(['16:9', '4:5', '1:1'] as const).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  className={themeState.aspectRatio === ratio ? 'active' : ''}
                  onClick={() => setThemeState((p) => ({ ...p, aspectRatio: ratio }))}
                >
                  {ratio}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            className="rsu-icon-btn"
            onClick={() => {
              setProgress(10);
              setIsExecuting(true);
            }}
            title="Umsetzung erneut abspielen"
          >
            <RefreshCw size={13} className={isExecuting ? 'rsu-spin-fast' : ''} />
          </button>

          {isBuildEngine ? (
            <Link to={buildStudioHandoffHref} className="rsu-cream-cta">
              <span>Im Build Studio öffnen</span>
              <ArrowUpRight size={13} />
            </Link>
          ) : capability.routes[0] ? (
            <Link to={capability.routes[0].to} className="rsu-cream-cta">
              <span>{capability.routes[0].label}</span>
              <ArrowUpRight size={13} />
            </Link>
          ) : null}
        </div>
        <aside className="rsu-copilot">
          <div className="rsu-copilot-top">
            <RealSyncOrbitalMark size={22} spinning={isExecuting} />
            <div>
              <strong>SYNC · KI auf Ihrer Ebene</strong>
              <small>Direkt eingeben & Umsetzung beobachten</small>
            </div>
          </div>

          {/* Live Step-by-Step Feed */}
          <div className="rsu-phases-list">
            {capability.phases.map((ph, idx) => {
              const done = idx < activePhaseIdx || progress >= 100;
              const current = isExecuting && idx === activePhaseIdx;
              return (
                <div
                  key={ph.step}
                  className={`rsu-phase-row ${done ? 'done' : ''} ${current ? 'current' : ''}`}
                >
                  <span className="rsu-phase-dot">
                    {done ? <CheckCircle2 size={13} /> : ph.step}
                  </span>
                  <div className="rsu-phase-text">
                    <div className="rsu-row-between">
                      <strong>{ph.title}</strong>
                      <em className={`rsu-layer-tag tag-${ph.layer}`}>
                        {LAYER_NAME[ph.layer]}
                      </em>
                    </div>
                    <p>{ph.detail}</p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Chat messages */}
          <div className="rsu-chat-stream">
            {chatLog.slice(-2).map((entry) => (
              <div key={entry.id} className={`rsu-msg rsu-msg--${entry.role}`}>
                <div className="rsu-msg-head">
                  <span>{entry.role === 'user' ? 'Ihre Eingabe' : 'SYNC'}</span>
                  {entry.badge && <em>{entry.badge}</em>}
                  <small>{entry.time}</small>
                </div>
                <p>{entry.text}</p>
              </div>
            ))}
          </div>

          {/* Quick 1-click refinement chips */}
          <div className="rsu-quick-chips">
            {capability.quickRefinements.map((chip) => (
              <button
                key={chip}
                type="button"
                className="rsu-quick-chip"
                onClick={() => void applyLiveRefinement(chip)}
              >
                <Sparkles size={11} />
                <span>{chip}</span>
              </button>
            ))}
          </div>

          {/* Direct AI input on the plane */}
          <form className="rsu-plane-input" onSubmit={handleRefineSubmit}>
            <input
              type="text"
              value={refineInput}
              onChange={(e) => setRefineInput(e.target.value)}
              placeholder="Direkt auf der Ebene ändern (z.B. „Nimm #e4cfa2 als Akzentfarbe“) …"
              aria-label="Änderungswunsch an SYNC eingeben"
            />
            <button type="submit" aria-label="Änderung anwenden">
              <ArrowRight size={14} />
            </button>
          </form>
        </aside>
      </WorkspaceSidePanel>

      {/* The active result occupies the workspace; controls stay in the drawer. */}
      <div className="rsu-plane-split">
        <div className="rsu-viewport">
          {tab === 'live' && (
            <>
              {isBuildEngine ? (
                <div className="rsu-siteos-live">
                  {/* Multi-page navigation + real siteos-core quality scores */}
                  <div className="rsu-siteos-bar">
                    <div className="rsu-page-pills">
                      {renderedPages.map((pg) => (
                        <button
                          key={pg.path}
                          type="button"
                          className={activePagePath === pg.path ? 'active' : ''}
                          onClick={() => setActivePagePath(pg.path)}
                        >
                          {pg.path === '/' ? 'Startseite (/)' : pg.path}
                        </button>
                      ))}
                    </div>
                    {scores && (
                      <div className="rsu-score-chips">
                        <span className="rsu-mono">
                          Qualität: <strong>{scores.health}/100</strong>
                        </span>
                        <span className="rsu-mono">
                          Compliance: <strong>{scores.compliance}/100</strong>
                        </span>
                        <span className="rsu-mono">
                          Befunde: <strong>{findings.length}</strong>
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Real isolated SandboxedPreviewFrame */}
                  <div
                    className="rsu-iframe-shell"
                    style={{
                      maxWidth: VIEWPORT_WIDTH[device],
                      opacity: progress < 30 ? 0.55 : 1,
                    }}
                  >
                    {currentHtml ? (
                      <SandboxedPreviewFrame
                        html={currentHtml}
                        title={`Live-Vorschau ${projectName}`}
                        isolation="static"
                        className="rsu-preview-iframe"
                      />
                    ) : (
                      <div className="rsu-loading-frame">
                        <span>siteos-core baut Vorschau auf …</span>
                      </div>
                    )}
                  </div>

                  {saveSiteError && (
                    <div className="rsu-live-feedback">
                      <span>{saveSiteError}</span>
                      <Link to="/app/siteos" className="rsu-route-primary">
                        SiteOS öffnen (/app/siteos) <ArrowUpRight size={12} />
                      </Link>
                    </div>
                  )}

                  {bridge?.inventory.hasTenant && bridge.inventory.sites.length > 0 && (
                    <div className="rsu-saved-strip">
                      <span className="rsu-mono">
                        GESPEICHERTE SITEOS-PROJEKTE IM MANDANTEN ({bridge.inventory.sites.length})
                      </span>
                      <div className="rsu-saved-pills">
                        {bridge.inventory.sites.slice(0, 4).map((s) => (
                          <span key={s.id} className="rsu-saved-pair">
                            <Link
                              to={`/builder/${encodeURIComponent(s.slug)}`}
                              className="rsu-route-chip"
                            >
                              <span>{s.name} (Editor)</span>
                              <ArrowUpRight size={11} />
                            </Link>
                            <Link
                              to={`/builder/${encodeURIComponent(s.slug)}/code`}
                              className="rsu-route-chip"
                            >
                              <span>Code</span>
                            </Link>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Direct routes bar */}
                  <div className="rsu-routes-strip">
                    {capability.routes.map((rt) => (
                      <Link key={rt.to} to={rt.to} className="rsu-route-chip">
                        <span>{rt.label}</span>
                        <ArrowUpRight size={12} />
                      </Link>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rsu-nonbuild-wrap">
                  <UnifiedMediaAndFlowPreviews
                    capabilityId={capability.id}
                    projectName={projectName}
                    prompt={prompt}
                    progress={progress}
                    themeState={themeState}
                    onHandOffToCapability={onSelectCapabilityWithPrompt}
                    inventory={bridge?.inventory}
                    onCreateBot={bridge?.createBotInTenant}
                    onCreateWorkflow={bridge?.createWorkflowInTenant}
                    onHashAndRegister={bridge?.hashAndRegisterAsset}
                  />
                  <div className="rsu-routes-strip">
                    {capability.routes.map((rt) => (
                      <Link key={rt.to} to={rt.to} className="rsu-route-chip">
                        <span>{rt.label}</span>
                        <ArrowUpRight size={12} />
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {tab === 'blueprint' && (
            <div className="rsu-blueprint-view">
              <div className="rsu-row-between rsu-bp-head">
                <span className="rsu-mono">
                  {isBuildEngine ? 'siteos-core · SiteBlueprint JSON' : `${capability.id} · Ablauf-Spezifikation`}
                </span>
                {sha256 && <span className="rsu-mono">SHA-256: {sha256.slice(0, 18)}…</span>}
              </div>
              <pre>
                <code>
                  {isBuildEngine && blueprint
                    ? JSON.stringify(
                        {
                          name: blueprint.name,
                          industry: blueprint.industry,
                          locale: blueprint.locales.default,
                          version: revisionCount,
                          pages: renderedPages.map((p) => p.path),
                          scores,
                        },
                        null,
                        2,
                      )
                    : JSON.stringify(
                        {
                          capability: capability.id,
                          label: capability.label,
                          project: projectName,
                          prompt,
                          theme: themeState,
                          connectedRoutes: capability.routes.map((r) => r.to),
                        },
                        null,
                        2,
                      )}
                </code>
              </pre>
            </div>
          )}

          {tab === 'layers' && (
            <div className="rsu-layers-grid">
              <div className="rsu-layer-box">
                <div className="rsu-row-between">
                  <span className="rsu-mono">SCHICHT 01 · BAUEN & MEDIEN</span>
                  <span className="rsu-mono">Revision v{revisionCount}</span>
                </div>
                <strong>SYNC Pages, App Builder & Creative Studio</strong>
                <p>
                  Erzeugt Websites und Anwendungen deterministisch über <code>packages/siteos-core</code> sowie Präsentationen, Print-Layouts, Bilder und Video-Storyboards direkt auf Ihrer mittleren Ebene.
                </p>
              </div>
              <div className="rsu-layer-box">
                <div className="rsu-row-between">
                  <span className="rsu-mono">SCHICHT 02 · WORKFLOWS & BOTS</span>
                  <span className="rsu-mono">{themeState.scheduleNote}</span>
                </div>
                <strong>Gmail, Social Media, SYNC Voice & Betriebs-Abläufe</strong>
                <p>
                  Verbindet E-Mail-Organisation, Zeitpläne (<code>/app/scheduler</code>), Self-Service-Skills (<code>/app/automations</code>), KI-Bots (<code>/app/bots</code>), Finanzen (<code>/finance</code>) und Lager (<code>/operations</code>).
                </p>
              </div>
              <div className="rsu-layer-box">
                <div className="rsu-row-between">
                  <span className="rsu-mono">SCHICHT 03 · GOVERNANCE OS (P0)</span>
                  <span className="rsu-mono">Mandanten-RLS</span>
                </div>
                <strong><ShieldCheck size={15} /> Verpflichtende Kontrollschicht im Hintergrund</strong>
                <p>
                  Jede Fläche nutzt dieselbe Zugriffs-, Freigabe- und Nachweisschicht: <code>/app/approvals</code>, <code>/app/ai-systems</code>, <code>/app/provenance</code> und <code>/app/evidence</code>.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
