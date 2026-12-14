import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Code2,
  Copy,
  Globe,
  Monitor,
  PanelLeft,
  RefreshCw,
  Save,
  Smartphone,
  Terminal as TerminalIcon,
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
import { RealSyncOrbitalMark } from './RealSyncOrbitalMark';
import {
  UnifiedMediaAndFlowPreviews,
  type PlaneThemeState,
} from './UnifiedMediaAndFlowPreviews';
import { SyncMinimalTerminal } from './SyncMinimalTerminal';
import type { useLiveWorkspaceBridge } from './useLiveWorkspaceBridge';

export interface StageChatEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

interface UnifiedCentralStageProps {
  capability: UnifiedCapability;
  projectName: string;
  prompt: string;
  runRevision: number;
  initialPane?: 'browser' | 'terminal' | 'code';
  onSelectCapabilityWithPrompt: (capId: UnifiedCapabilityId, nextPrompt: string) => void;
  bridge?: ReturnType<typeof useLiveWorkspaceBridge>;
  onExecutingChange?: (running: boolean) => void;
}

export function UnifiedCentralStage({
  capability,
  projectName,
  prompt,
  runRevision,
  initialPane = 'browser',
  onSelectCapabilityWithPrompt,
  bridge,
  onExecutingChange,
}: UnifiedCentralStageProps) {
  const navigate = useNavigate();
  const [pane, setPane] = useState<'browser' | 'terminal' | 'code'>(initialPane);
  const [grokSidebarOpen, setGrokSidebarOpen] = useState(true);
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [progress, setProgress] = useState(14);
  const [isExecuting, setIsExecuting] = useState(true);
  const [revisionCount, setRevisionCount] = useState(1);
  const [refineInput, setRefineInput] = useState('');
  const [savingSite, setSavingSite] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Real siteos-core state for 'build' capabilities
  const [blueprint, setBlueprint] = useState<SiteBlueprint | null>(null);
  const [scores, setScores] = useState<ScoreBreakdown | null>(null);
  const [findings, setFindings] = useState<RuntimeFinding[]>([]);
  const [sha256, setSha256] = useState<string>('');
  const [activePagePath, setActivePagePath] = useState<string>('/');

  const [themeState, setThemeState] = useState<PlaneThemeState>({
    accent: 'monochrome',
    aspectRatio: capability.id === 'instagram' ? '4:5' : '16:9',
    requireApproval: true,
    scheduleNote:
      capability.id === 'auto-scheduler'
        ? 'Täglich · 07:30'
        : capability.id === 'auto-social'
        ? 'Montag · 08:00'
        : 'Ereignisgesteuert',
  });

  const [chatLog, setChatLog] = useState<StageChatEntry[]>([]);

  const isBuildEngine = capability.category === 'build';
  const statusInfo = resolveRegistryStatus(capability.registryId);

  useEffect(() => {
    setPane(initialPane);
  }, [initialPane]);

  useEffect(() => {
    onExecutingChange?.(isExecuting);
  }, [isExecuting, onExecutingChange]);

  const runInitialSynthesis = useCallback(async () => {
    setIsExecuting(true);
    setProgress(16);
    setRevisionCount(1);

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
          ? 'Täglich · 07:30'
          : lower.includes('montag') || capability.id === 'auto-social'
          ? 'Montag · 08:00'
          : 'Ereignisgesteuert · OAuth',
    });

    setChatLog([
      { id: `u-init-${runRevision}`, role: 'user', text: prompt },
      {
        id: `a-init-${runRevision}`,
        role: 'assistant',
        text: isBuildEngine
          ? `Baue „${projectName}“ live im Browser …`
          : `Bereite „${capability.shortLabel}“ live vor …`,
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
  }, [capability.id, capability.shortLabel, isBuildEngine, projectName, prompt, runRevision]);

  useEffect(() => {
    void runInitialSynthesis();
  }, [runInitialSynthesis]);

  useEffect(() => {
    if (!isExecuting) return;
    const timer = window.setInterval(() => {
      setProgress((prev) => {
        const next = Math.min(100, prev + 8);
        if (next >= 100) setIsExecuting(false);
        return next;
      });
    }, 120);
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

  const applyLiveRefinement = async (instruction: string) => {
    const trimmed = instruction.trim();
    if (!trimmed) return;

    const nextRev = revisionCount + 1;
    setRevisionCount(nextRev);
    setProgress(52);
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
          ? `v${nextRev}: ${step.changes.join(' · ')}`
          : step.refusals.length > 0
          ? step.refusals.join(' ')
          : `v${nextRev} aktualisiert.`;

      setChatLog((prev) => [
        ...prev.slice(-6),
        { id: `u-${Date.now()}`, role: 'user', text: trimmed },
        { id: `a-${Date.now() + 1}`, role: 'assistant', text: feedback },
      ]);
      return;
    }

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
        ? 'Täglich · 07:30'
        : lower.includes('5-min')
        ? 'Alle 5 Min.'
        : lower.includes('montag')
        ? 'Montag · 08:00'
        : prev.scheduleNote,
      customNote: trimmed,
    }));

    setChatLog((prev) => [
      ...prev.slice(-6),
      { id: `u-${Date.now()}`, role: 'user', text: trimmed },
      { id: `a-${Date.now() + 1}`, role: 'assistant', text: `v${nextRev} übernommen.` },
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

  const previewSlug = useMemo(
    () =>
      projectName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || capability.id,
    [capability.id, projectName],
  );

  const terminalTelemetry = useMemo(() => {
    const logs = [`[grok] ${capability.shortLabel} · „${projectName}“ (v${revisionCount})`];
    if (isBuildEngine && scores) {
      logs.push(
        `✓ [siteos-core] Seiten: ${renderedPages.length} · Qualität: ${scores.health}/100 · Compliance: ${scores.compliance}/100`,
      );
      if (sha256) logs.push(`✓ [sha256] ${sha256}`);
    } else if (progress >= 100) {
      logs.push(`✓ [sync] Vorschau bereit auf realsync://${capability.id}/${previewSlug}`);
    }
    return logs;
  }, [capability.id, capability.shortLabel, isBuildEngine, previewSlug, progress, projectName, renderedPages.length, revisionCount, scores, sha256]);

  const codePayload = useMemo(() => {
    if (isBuildEngine && currentHtml) return currentHtml;
    return JSON.stringify(
      {
        capability: capability.id,
        project: projectName,
        version: revisionCount,
        prompt,
        theme: themeState,
        routes: capability.routes.map((r) => r.to),
      },
      null,
      2,
    );
  }, [capability.id, capability.routes, currentHtml, isBuildEngine, projectName, prompt, revisionCount, themeState]);

  return (
    <section
      className={`rsu-grok-studio ${grokSidebarOpen ? '' : 'rsu-grok-studio--full'}`}
      aria-label="Grok Browser & Terminal Arbeitsbereich"
      data-testid="unified-einklang-stage"
    >
      {/* 1px Live Progress Hairline */}
      <div className="rsu-hairline-progress">
        <div style={{ width: `${progress}%` }} />
      </div>

      <div className="rsu-grok-grid">
        {/* LEFT: MINIMALIST GROK CHAT STREAM */}
        {grokSidebarOpen && (
          <aside className="rsu-grok-thread" aria-label="Grok Konversation">
            <div className="rsu-grok-thread-head">
              <div className="rsu-grok-agent-tag">
                <RealSyncOrbitalMark size={18} spinning={isExecuting} />
                <span>Grok · {capability.shortLabel}</span>
              </div>
              <span className="rsu-mono">
                {isExecuting ? `${progress}%` : `v${revisionCount}`}
              </span>
            </div>

            <div className="rsu-grok-messages">
              {chatLog.map((entry) => (
                <div key={entry.id} className={`rsu-gmsg rsu-gmsg--${entry.role}`}>
                  <p>{entry.text}</p>
                </div>
              ))}
            </div>

            <div className="rsu-grok-refines">
              {capability.quickRefinements.slice(0, 3).map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => void applyLiveRefinement(chip)}
                >
                  {chip}
                </button>
              ))}
            </div>

            <form className="rsu-grok-mini-pill" onSubmit={handleRefineSubmit}>
              <input
                type="text"
                value={refineInput}
                onChange={(e) => setRefineInput(e.target.value)}
                placeholder="Anpassen oder nachfragen …"
                aria-label="Änderungswunsch an SYNC eingeben"
              />
              <button type="submit" aria-label="Änderung anwenden">
                <ArrowRight size={13} />
              </button>
            </form>
          </aside>
        )}

        {/* RIGHT: MINIMALIST BROWSER / TERMINAL / CODE WINDOW */}
        <div className="rsu-surface-pane">
          {/* Sleek 40px Browser / Terminal Chrome Bar */}
          <div className="rsu-chrome-bar">
            <div className="rsu-chrome-left">
              <button
                type="button"
                className="rsu-bicon"
                onClick={() => setGrokSidebarOpen((v) => !v)}
                title={grokSidebarOpen ? 'Grok-Spalte ausblenden' : 'Grok-Spalte einblenden'}
                aria-label="Grok-Spalte umschalten"
              >
                <PanelLeft size={13} />
              </button>
              <button
                type="button"
                className="rsu-bicon"
                onClick={() => {
                  setProgress(16);
                  setIsExecuting(true);
                }}
                title="Neu aufbauen"
                aria-label="Neu aufbauen"
              >
                <RefreshCw size={12} className={isExecuting ? 'rsu-spin-fast' : ''} />
              </button>
              <div className="rsu-url-pill">
                <i className={isExecuting ? 'running' : 'ready'} />
                <span>
                  realsync://{capability.id}/{previewSlug}
                  {activePagePath !== '/' ? activePagePath : ''}
                </span>
                {statusInfo && <em>{statusInfo.label}</em>}
              </div>
            </div>

            {/* Minimalist Segmented Switcher: Browser | Terminal | Code */}
            <div className="rsu-mode-tabs" role="tablist" aria-label="Ansicht wechseln">
              <button
                type="button"
                role="tab"
                aria-selected={pane === 'browser'}
                className={pane === 'browser' ? 'active' : ''}
                onClick={() => setPane('browser')}
              >
                <Globe size={12} /> Browser
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={pane === 'terminal'}
                className={pane === 'terminal' ? 'active' : ''}
                onClick={() => setPane('terminal')}
              >
                <TerminalIcon size={12} /> Terminal
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={pane === 'code'}
                className={pane === 'code' ? 'active' : ''}
                onClick={() => setPane('code')}
              >
                <Code2 size={12} /> Code
              </button>
            </div>

            <div className="rsu-chrome-right">
              {pane === 'browser' && isBuildEngine && (
                <div className="rsu-dev-switch">
                  <button
                    type="button"
                    className={device === 'desktop' ? 'active' : ''}
                    onClick={() => setDevice('desktop')}
                    title="Desktop"
                  >
                    <Monitor size={12} />
                  </button>
                  <button
                    type="button"
                    className={device === 'mobile' ? 'active' : ''}
                    onClick={() => setDevice('mobile')}
                    title="Mobil"
                  >
                    <Smartphone size={12} />
                  </button>
                </div>
              )}

              {isBuildEngine && bridge?.inventory.hasTenant && (
                <button
                  type="button"
                  className="rsu-baction"
                  disabled={savingSite}
                  onClick={async () => {
                    setSavingSite(true);
                    const res = await bridge.saveSiteToTenant(prompt);
                    setSavingSite(false);
                    if (res.ok) navigate(`/builder/${encodeURIComponent(res.slug)}`);
                  }}
                >
                  <Save size={12} />
                  <span>{savingSite ? '…' : 'Speichern'}</span>
                </button>
              )}

              <Link
                to={isBuildEngine ? buildStudioHandoffHref : capability.routes[0]?.to ?? '/app/modules'}
                className="rsu-baction rsu-baction--light"
              >
                <span>Öffnen</span>
                <ArrowUpRight size={12} />
              </Link>
            </div>
          </div>

          {/* Viewport Body */}
          <div className="rsu-surface-body">
            {pane === 'browser' && (
              <>
                {isBuildEngine ? (
                  <div className="rsu-live-browser-frame">
                    {(renderedPages.length > 1 || scores) && (
                      <div className="rsu-subbar">
                        <div className="rsu-subpages">
                          {renderedPages.map((pg) => (
                            <button
                              key={pg.path}
                              type="button"
                              className={activePagePath === pg.path ? 'active' : ''}
                              onClick={() => setActivePagePath(pg.path)}
                            >
                              {pg.path === '/' ? 'Start' : pg.path}
                            </button>
                          ))}
                        </div>
                        {scores && (
                          <span className="rsu-mono">
                            Qualität {scores.health} · Compliance {scores.compliance}
                          </span>
                        )}
                      </div>
                    )}
                    <div
                      className="rsu-sandbox-wrap"
                      style={{ maxWidth: device === 'mobile' ? '390px' : '100%' }}
                    >
                      {currentHtml ? (
                        <SandboxedPreviewFrame
                          html={currentHtml}
                          title={`Vorschau ${projectName}`}
                          isolation="static"
                          className="rsu-preview-iframe"
                        />
                      ) : (
                        <div className="rsu-loading-frame">Vorschau wird aufgebaut …</div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="rsu-clean-media-pad">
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
                      onGenerateImage={bridge?.generateStudioImage}
                    />
                  </div>
                )}
              </>
            )}

            {pane === 'terminal' && (
              <SyncMinimalTerminal
                inventory={bridge?.inventory}
                externalLogs={terminalTelemetry}
                onLaunchTask={(capId, nextPrompt) => {
                  onSelectCapabilityWithPrompt(capId, nextPrompt);
                  setPane('browser');
                }}
              />
            )}

            {pane === 'code' && (
              <div className="rsu-code-pane">
                <div className="rsu-code-head">
                  <span className="rsu-mono">
                    {isBuildEngine ? 'HTML / CSS OUTPUT' : 'SPEZIFIKATION (JSON)'}
                    {sha256 ? ` · SHA-256 ${sha256.slice(0, 16)}…` : ''}
                  </span>
                  <button
                    type="button"
                    className="rsu-baction"
                    onClick={() => {
                      void navigator.clipboard?.writeText(codePayload);
                      setCopiedCode(true);
                      window.setTimeout(() => setCopiedCode(false), 1600);
                    }}
                  >
                    {copiedCode ? <Check size={12} /> : <Copy size={12} />}
                    <span>{copiedCode ? 'Kopiert' : 'Kopieren'}</span>
                  </button>
                </div>
                <pre className="rsu-code-pre">
                  <code>{codePayload}</code>
                </pre>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
