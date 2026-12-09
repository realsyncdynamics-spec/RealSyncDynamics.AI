import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Bot, CalendarClock, Inbox, PanelRight, Sparkles } from 'lucide-react';
import {
  CANONICAL_PLATFORM_PROGRAMS, EVERYDAY_AUTOMATION_PRESETS, extractProjectName,
  resolveRegistryStatus, UNIFIED_CAPABILITIES, type UnifiedCapabilityId,
} from './unifiedCatalog';
import { CapabilityIcon } from './RealSyncOrbitalMark';
import { UnifiedCentralStage } from './UnifiedCentralStage';
import { WorkspaceSidePanel } from '../../components/governance-os/WorkspaceSidePanel';
import '../../styles/unified-einklang-dashboard.css';
import '../../styles/workspace-layout.css';

interface UnifiedEinklangWorkspaceProps { embedded?: boolean; tenantLabel?: string | null; }

export function UnifiedEinklangWorkspace({ embedded = false, tenantLabel = null }: UnifiedEinklangWorkspaceProps) {
  const [selectedId, setSelectedId] = useState<UnifiedCapabilityId>('landingpage');
  const [promptText, setPromptText] = useState('');
  const [toolsOpen, setToolsOpen] = useState(false);
  const [stage, setStage] = useState<{ capabilityId: UnifiedCapabilityId; prompt: string; projectName: string; revision: number } | null>(null);
  const stageAnchor = useRef<HTMLDivElement>(null);
  const selectedCapability = useMemo(() => UNIFIED_CAPABILITIES.find((cap) => cap.id === selectedId) ?? UNIFIED_CAPABILITIES[0]!, [selectedId]);
  const stageCapability = UNIFIED_CAPABILITIES.find((cap) => cap.id === stage?.capabilityId) ?? selectedCapability;

  function launchOnPlane(capabilityId: UnifiedCapabilityId, customPrompt?: string, explicitTitle?: string) {
    const cap = UNIFIED_CAPABILITIES.find((item) => item.id === capabilityId) ?? UNIFIED_CAPABILITIES[0]!;
    const prompt = (customPrompt ?? promptText).trim() || cap.starterPrompts[0]!;
    setSelectedId(cap.id);
    setStage((previous) => ({ capabilityId: cap.id, prompt, projectName: explicitTitle ?? extractProjectName(prompt, tenantLabel ?? `RealSync · ${cap.shortLabel}`), revision: (previous?.revision ?? 0) + 1 }));
    setPromptText('');
    setToolsOpen(false);
    window.setTimeout(() => stageAnchor.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' }), 60);
  }

  function handleSubmit(event: FormEvent) { event.preventDefault(); if (promptText.trim()) launchOnPlane(selectedId); }

  return <div className={`sync-workspace rsu-root ${embedded ? 'rsu-root--embedded' : 'rsu-root--standalone'}`} data-testid="unified-einklang-workspace">
    <header className="sync-page-head">
      {embedded ? <div><small className="sync-eyebrow">{tenantLabel ?? 'SYNC & AI'} · ARBEITSBEREICH</small>
        <h1>Was steht heute an?</h1>
        <p>Ihr Betrieb im Blick. Ein Arbeitsbereich für die nächste Aufgabe.</p>
      </div> : <Link to="/app/dashboard" className="sync-studio-brand">SYNC &amp; AI <span>STUDIO</span></Link>}
      <button type="button" className="sync-button" onClick={() => setToolsOpen(true)} aria-haspopup="dialog"><PanelRight size={16} /> Werkzeuge & Vorlagen</button>
    </header>

    {!embedded && <section className="sync-studio-hero" aria-label="Sync & AI Studio">
      <img className="sync-studio-hero__image" src="/images/studio-orbit-photoreal-v1.webp"
        width={1774} height={887} alt="" aria-hidden="true" fetchPriority="high" decoding="async" />
      <div className="sync-studio-hero__copy">
        <small className="sync-eyebrow">INTELLIGENCE IN SYNC</small>
        <h1>Ein System.<br />Alles im Einklang.</h1>
        <p>KI steuern. Anfragen verbinden. Digital wachsen.</p>
      </div>
    </section>}

    <nav className="sync-launch-links" aria-label="Tagesbetrieb">
      <Link to="/app/bots"><Bot size={21} /><strong>Meine Bots</strong><span>Aufgaben, Kanäle und Bearbeitungsstand</span></Link>
      <Link to="/app/bots/inbox?tab=appointments"><CalendarClock size={21} /><strong>Termine & Absagen</strong><span>Anfragen prüfen und Lücken nachbesetzen</span></Link>
      <Link to="/app/bots/inbox"><Inbox size={21} /><strong>Posteingang</strong><span>Gespräche, Rückfragen und Bestellungen</span></Link>
    </nav>

    <section aria-label="Arbeitsfläche">
      <div className="sync-section-head"><h2>{stage ? 'Ihre aktuelle Aufgabe' : 'Eine neue Aufgabe beginnen'}</h2><small className="sync-eyebrow">{stage ? 'VORSCHAU' : 'ERSTELLEN & AUTOMATISIEREN'}</small></div>
      <form className="sync-composer" onSubmit={handleSubmit}>
        <select className="sync-input" value={selectedId} aria-label="Werkzeug auswählen" onChange={(event) => setSelectedId(event.target.value as UnifiedCapabilityId)}>
          {UNIFIED_CAPABILITIES.map((cap) => <option key={cap.id} value={cap.id}>{cap.shortLabel}</option>)}
        </select>
        <input className="sync-input" value={promptText} onChange={(event) => setPromptText(event.target.value)} placeholder={selectedCapability.placeholder}
          aria-label="Was möchten Sie mit RealSync bauen oder automatisieren?" />
        <button type="submit" className="sync-button sync-button--primary" disabled={!promptText.trim()}><ArrowRight size={16} /> Vorschau öffnen</button>
      </form>
      {!stage && <p>Wählen Sie ein Werkzeug und beschreiben Sie Ihre Aufgabe. Vorlagen und alle Programme finden Sie rechts.</p>}
      {stage && <div ref={stageAnchor} className="rsu-stage-anchor">
        <UnifiedCentralStage capability={stageCapability} projectName={stage.projectName} prompt={stage.prompt} runRevision={stage.revision}
          onSelectCapabilityWithPrompt={(id, prompt) => launchOnPlane(id, prompt)} />
      </div>}
    </section>

    <WorkspaceSidePanel open={toolsOpen} onClose={() => setToolsOpen(false)} title="Werkzeuge & Vorlagen">
      <p>Eine Vorlage auswählen und auf der Arbeitsfläche öffnen. Alle bisherigen Programme und Abläufe bleiben hier erreichbar.</p>
      {(['build', 'media', 'automation', 'platform'] as const).map((category) => <details key={category} open={category === 'build'}>
        <summary>{{ build: 'Apps & Webseiten', media: 'Bilder, Video, Pitch & Print', automation: 'Automatisierungen & Bots', platform: 'Plattform' }[category]}</summary>
        <div className="sync-tool-list">{UNIFIED_CAPABILITIES.filter((cap) => cap.category === category).map((cap) => <div key={cap.id}>
          <button type="button" style={{ width: '100%' }} onClick={() => { setSelectedId(cap.id); setToolsOpen(false); }}><CapabilityIcon name={cap.icon} size={14} /> {cap.label}</button>
          <div className="sync-tool-list">{cap.starterPrompts.map((prompt) => <button type="button" key={prompt} onClick={() => launchOnPlane(cap.id, prompt)}><Sparkles size={12} /> {prompt}</button>)}</div>
        </div>)}</div>
      </details>)}
      <details id="rsu-everyday-automations"><summary>Alle 12 Alltags-Abläufe</summary>
        <div className="sync-tool-list">{EVERYDAY_AUTOMATION_PRESETS.map((preset) => <div key={preset.id}>
          <h3>{preset.title}</h3><p>{preset.subtitle}</p><small>{preset.groupLabel} · {preset.frequency}</small>
          <p>Auslöser: {preset.trigger}<br />Vorbereitung: {preset.aiExecution}</p>
          <button type="button" onClick={() => launchOnPlane(preset.capabilityId, preset.prompt, preset.title)}>Vorschau öffnen</button>
          <Link to={preset.directRoute}>{preset.directRouteLabel} →</Link>
        </div>)}</div>
      </details>
      <details id="rsu-platform-programs"><summary>Alle Programme</summary>
        <div className="sync-tool-list">{CANONICAL_PLATFORM_PROGRAMS.map((program) => <div key={program.id}>
          <Link to={program.primaryRoute}>{program.name}{program.registryId ? ` · ${resolveRegistryStatus(program.registryId)?.label ?? 'Status offen'}` : ''}</Link>
          <div className="sync-tool-list">{program.subRoutes.map((route) => <Link key={route.to} to={route.to}>{route.label}</Link>)}</div>
        </div>)}</div>
      </details>
    </WorkspaceSidePanel>
  </div>;
}

export default UnifiedEinklangWorkspace;
