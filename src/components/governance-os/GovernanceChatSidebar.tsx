// GovernanceChatSidebar — RealSyncDynamicsAI command workspace
//
// UX model: xAI-style single assistant surface, adapted to the existing
// RealSyncDynamicsAI Dark/Gold/Cream OS chrome. The assistant is the
// primary command surface; product-specific actions are exposed through a
// compact + menu instead of competing primary CTAs.
//
// Ehrlichkeit (2026-09-25):
//   - Kein Beispiel-„Verlauf" mehr: Die fünf Konversationen dort waren fest
//     eingetragen und ließen sich nicht öffnen.
//     Einen echten Verlauf gibt es in dieser Fläche noch nicht.
//   - Kein „EU-lokal"-Badge: Der Tenant-Chat (`governance-agent`, op 'chat')
//     läuft über Anthropic und routet durch die USA (412, bis bestätigt).
//   - Server-/Netzwerkfehler: ehrliche Meldung + „Erneut versuchen"; der
//     US-Routing-Hinweis wird angezeigt statt die Nachricht still zu
//     verwerfen.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Bot,
  X,
  Plus,
  ChevronDown,
  ChevronRight,
  Send,
  Sparkles,
  Globe2,
  MessageCircle,
  Phone,
  Scan,
  ShieldCheck,
} from 'lucide-react';
import { ChatMessageView } from '../../features/governance/AgentWidget/ChatMessageView';
import { getSupabase } from '../../lib/supabase';
import type { ChatProvider } from '../../features/governance/AgentWidget/agentApi';
import { useAgentChat } from '../../features/governance/AgentWidget/useAgentChat';
import { AssistantFallbackLinks, AssistantRetry, UsRoutingBanner } from '../../features/governance/AgentWidget/AssistantNotices';
import { useTenant } from '../../core/access/TenantProvider';
import { GOVERNANCE_AGENTS, type GovernanceAgentId } from './governanceAgents';

export interface GovernanceChatSidebarProps {
  open: boolean;
  onClose: () => void;
  /**
   * Vorbefüllter Text (z. B. aus „Session starten“); wird nicht automatisch
   * gesendet. `agent` wählt den Agenten vor (Agenten-Eingabe der Übersicht).
   */
  prefill?: { id: number; text: string; agent?: GovernanceAgentId } | null;
  /**
   * Eingebettet im SYNC-Panel (AP-WS2): ohne eigenen Rahmen, Schließen und
   * eingeklappten Streifen — das übernimmt das Panel.
   */
  embedded?: boolean;
}


interface ContextEntry {
  label: string;
  quickActions: string[];
}

const CONTEXT_MAP: Record<string, ContextEntry> = {
  '/app/studio': { label: 'Studio', quickActions: ['Risiken öffnen', 'Nachweise öffnen', 'Websites öffnen'] },
  '/app/websites': { label: 'Websites', quickActions: ['Website analysieren', 'Neue Website erstellen', 'Cookies prüfen', 'Tracker anzeigen'] },
  '/app/ai-systems': { label: 'KI-Systeme', quickActions: ['Risikoklasse prüfen', 'Pflichten anzeigen', 'Dokumentieren'] },
  '/app/datasets': { label: 'Daten-Governance', quickActions: ['Art-10-Lücken prüfen', 'Bias dokumentieren', 'Datensatz anlegen'] },
  '/app/evidence': { label: 'Evidence Vault', quickActions: ['Snapshot erstellen', 'Lücken anzeigen', 'Export vorbereiten'] },
  '/app/risks': { label: 'Risiken', quickActions: ['Risiken priorisieren', 'Maßnahmen erstellen', 'Triage'] },
  '/app/monitoring': { label: 'Monitoring', quickActions: ['Drift prüfen', 'Events zusammenfassen', 'Alert konfigurieren'] },
  '/app/vendors': { label: 'Vendors', quickActions: ['DPA prüfen', 'Drittland prüfen', 'SCC Nachweis'] },
  '/app/agents': { label: 'Enterprise Skills', quickActions: ['Agent starten', 'Workflow verknüpfen'] },
  '/app/documents': { label: 'Dokumente', quickActions: ['Datenschutzerklärung', 'AVV erstellen', 'TOM', 'VVZ'] },
  '/app/audit': { label: 'Audit Export', quickActions: ['Report erstellen', 'Export starten', 'Behörde'] },
};

function getContext(pathname: string): ContextEntry {
  if (CONTEXT_MAP[pathname]) return CONTEXT_MAP[pathname];
  for (const key of Object.keys(CONTEXT_MAP)) {
    if (pathname.startsWith(key)) return CONTEXT_MAP[key];
  }
  return { label: 'Governance OS', quickActions: ['Neue Website erstellen', 'DSGVO-Status', 'Risiken prüfen', 'Evidence öffnen'] };
}

const COMMAND_ACTIONS = [
  { label: 'Neue Website erstellen', description: 'Bestehende URL analysieren und neue Website generieren', icon: Globe2, to: '/build' },
  { label: 'Website prüfen', description: 'DSGVO, AI Act, Security und SEO analysieren', icon: Scan, to: '/scan/start' },
  { label: 'AI Chatbot erstellen', description: 'Website-Assistent konfigurieren', icon: MessageCircle, to: '/chatbot/start' },
  { label: 'AI Telefonbot erstellen', description: 'Voice Agent konfigurieren', icon: Phone, to: '/phonebot/start' },
] as const;

export function GovernanceChatSidebar({ open, onClose, prefill = null, embedded = false }: GovernanceChatSidebarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { activeTenantId } = useTenant();
  const [provider, setProvider] = useState<ChatProvider>('anthropic');
  const setupVersion = useRef(0);
  const [setup, setSetup] = useState('');
  const [checking, setChecking] = useState(false);
  useEffect(() => { setupVersion.current++; setSetup(''); setChecking(false); }, [provider, activeTenantId]);
  async function checkSetup() {
    const version = setupVersion.current;
    setChecking(true);
    try {
      const { data, error } = await getSupabase().functions.invoke('governance-agent', {
        body: { op: 'chat_setup', tenant_id: activeTenantId, provider },
      });
      if (version !== setupVersion.current) return;
      if (error || !data?.state) throw new Error();
      setSetup(data.state === 'configured' ? 'Schlüssel hinterlegt. Teste jetzt eine kurze Frage. Guthaben und Modellzugriff wurden noch nicht geprüft.'
        : data.state === 'disabled' ? 'Für diesen Arbeitsbereich noch nicht freigeschaltet.' : 'API-Schlüssel fehlt.');
    } catch {
      if (version === setupVersion.current) setSetup('Prüfung nicht möglich. Prüfe Anmeldung und Serverversion.');
    } finally { if (version === setupVersion.current) setChecking(false); }
  }
  const [selectedAgent, setSelectedAgent] = useState<GovernanceAgentId>('dsgvo');
  const [agentDropdownOpen, setAgentDropdownOpen] = useState(false);
  const [commandMenuOpen, setCommandMenuOpen] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const {
    messages, isLoading, send, retry, canRetry, reset, bottomRef, usRoutingRequired, acknowledgeUsRouting,
  } = useAgentChat(activeTenantId ?? null, { agent: selectedAgent, provider });
  const hasTenant = Boolean(activeTenantId);
  const context = getContext(location.pathname);
  const currentAgent = GOVERNANCE_AGENTS.find((a) => a.id === selectedAgent) ?? GOVERNANCE_AGENTS[0];

  useEffect(() => {
    if (!prefill) return;
    if (prefill.agent) setSelectedAgent(prefill.agent);
    setInputValue(prefill.text);
    textareaRef.current?.focus();
  }, [prefill]);

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInputValue(e.target.value);
    const ta = e.target;
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, 120) + 'px';
  };

  const handleSend = useCallback(() => {
    const text = inputValue.trim();
    if (!text || isLoading || usRoutingRequired || !hasTenant) return;
    void send(text);
    setInputValue('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
  }, [hasTenant, inputValue, isLoading, usRoutingRequired, send]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleQuickAction = (action: string) => {
    if (action === 'Risiken öffnen') return navigate('/app/risks');
    if (action === 'Nachweise öffnen') return navigate('/app/evidence');
    if (action === 'Websites öffnen') return navigate('/app/websites');
    if (action === 'Neue Website erstellen') {
      navigate('/build');
      return;
    }
    if (action === 'Website analysieren') {
      navigate('/scan/start');
      return;
    }
    if (action === 'Evidence öffnen') {
      navigate('/app/evidence');
      return;
    }
    if (!hasTenant) return;
    void send(action);
  };

  if (!open && embedded) return null;
  if (!open) {
    return (
      <div className="hidden lg:flex w-8 shrink-0 flex-col items-center justify-center bg-obsidian-900 border-l border-titanium-900">
        <button onClick={onClose} className="flex flex-col items-center gap-1 py-4 text-titanium-600 hover:text-titanium-200 transition-colors" aria-label="RealSync AI öffnen">
          <ChevronRight className="h-4 w-4" />
          <span className="font-mono text-[9px] uppercase tracking-widest text-titanium-600" style={{ writingMode: 'vertical-rl', textOrientation: 'mixed' }}>AI</span>
        </button>
      </div>
    );
  }

  return (
    <aside
      className={
        embedded
          ? 'flex flex-1 min-h-0 flex-col bg-obsidian-900 overflow-hidden'
          : 'hidden lg:flex w-[380px] shrink-0 flex-col bg-obsidian-900 border-l border-titanium-900 h-full overflow-hidden'
      }
      aria-label={embedded ? 'SYNC Assistent' : undefined}
    >
      <div className={`${embedded ? 'h-10' : 'h-12'} shrink-0 flex items-center justify-between px-4 border-b border-titanium-900`}>
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[var(--color-rs-cyan)]" />
          <span className="font-mono text-xs font-semibold tracking-widest text-titanium-100 uppercase">{embedded ? 'Assistent' : 'RealSync AI'}</span>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={() => setCommandMenuOpen((v) => !v)} className="p-1.5 text-titanium-500 hover:text-[var(--color-rs-cyan)] hover:bg-obsidian-800 transition-colors" aria-label="Werkzeuge öffnen" title="Werkzeuge">
            <Plus className="h-4 w-4" />
          </button>
          <button disabled={isLoading} onClick={() => void reset()} className="p-1.5 text-titanium-500 hover:text-titanium-200 hover:bg-obsidian-800 transition-colors" aria-label="Neue Konversation" title="Neue Konversation">
            <Bot className="h-4 w-4" />
          </button>
          {!embedded && (
            <button onClick={onClose} className="p-1.5 text-titanium-500 hover:text-titanium-200 hover:bg-obsidian-800 transition-colors" aria-label="Schließen">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className="shrink-0 border-b border-white/10 px-4 py-2 text-xs text-titanium-200">
        <label className="flex items-center justify-between gap-2">KI-Anbieter
          <select className="bg-obsidian-900 px-2 py-1 border border-white/20" value={provider}
            disabled={isLoading || checking} onChange={e => setProvider(e.target.value as ChatProvider)}>
            <option value="anthropic">Anthropic · Claude</option>
            <option value="openai">OpenAI · GPT</option>
            <option value="mistral">Mistral AI</option>
          </select>
        </label>
        <details className="mt-2 max-h-[24vh] overflow-auto leading-relaxed">
          <summary className="cursor-pointer text-amber-200">Einrichtung und Verbindung prüfen</summary>
          <p>Wähle den Anbieter und prüfe den Zugang. Jeder Anbieter hat seinen eigenen Verlauf. Beim Wechsel wird keine Nachricht weitergeleitet.</p>
          <button type="button" className="my-2 border border-white/30 px-3 py-1" disabled={!hasTenant || checking}
            onClick={() => void checkSetup()}>{checking ? 'Prüfe …' : 'Zugang prüfen'}</button>
          <p role="status">{setup}</p>
          <p>Für die Administration in Supabase unter Edge Functions → Secrets den Schlüssel <code>{provider.toUpperCase()}_API_KEY</code> hinterlegen. {provider !== 'anthropic' && <>Die ID des Arbeitsbereichs in <code>AGENT_{provider.toUpperCase()}_TENANTS</code> eintragen (mehrere IDs mit Komma trennen). </>}Keine Schlüssel in den Chat eingeben.</p>
          <p>Wähle den DSGVO-Agenten und frage „Welche Risiken sind offen?“ Vergleiche die Antwort mit der Risikoübersicht.</p>
        </details>
      </div>

      {commandMenuOpen && (
        <div className="shrink-0 border-b border-titanium-900 bg-obsidian-950 p-2">
          <div className="px-2 py-1 font-mono text-[9px] uppercase tracking-widest text-titanium-600">Create & Run</div>
          <div className="grid gap-1 mt-1">
            {COMMAND_ACTIONS.map(({ label, description, icon: Icon, to }) => (
              <button key={label} onClick={() => navigate(to)} className="flex items-center gap-3 rounded-lg px-2.5 py-2.5 text-left hover:bg-obsidian-800 transition-colors">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-[var(--color-rs-cyan)]/10 border border-[var(--color-rs-cyan)]/20"><Icon className="h-4 w-4 text-[var(--color-rs-cyan)]" /></span>
                <span className="min-w-0"><span className="block text-xs font-medium text-titanium-100">{label}</span><span className="block text-[10px] text-titanium-600 truncate">{description}</span></span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="relative shrink-0 border-b border-titanium-900">
        <button onClick={() => setAgentDropdownOpen((v) => !v)} className="w-full h-9 flex items-center justify-between px-4 text-xs text-titanium-200 hover:bg-obsidian-800 transition-colors">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--color-rs-cyan)]" />
            <span className="font-mono">{currentAgent.label}</span>
          </div>
          <ChevronDown className="h-3.5 w-3.5 text-titanium-500" />
        </button>
        {agentDropdownOpen && (
          <div className="absolute top-full left-0 right-0 z-50 bg-obsidian-950 border border-titanium-900 shadow-xl max-h-64 overflow-y-auto">
            {GOVERNANCE_AGENTS.map((agent) => (
              <button key={agent.id} onClick={() => { setSelectedAgent(agent.id); setAgentDropdownOpen(false); }} className={`w-full flex items-center gap-2 px-4 py-2 text-xs text-left transition-colors hover:bg-obsidian-800 ${agent.id === selectedAgent ? 'text-[var(--color-rs-cyan)] bg-obsidian-800' : 'text-titanium-200'}`}>
                <Bot className="h-3 w-3 shrink-0 text-titanium-500" /><span className="font-mono">{agent.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {usRoutingRequired && <UsRoutingBanner provider={provider} onAck={() => void acknowledgeUsRouting()} />}

      {!hasTenant && (
        <div className="shrink-0 border-b border-titanium-900 px-4 py-2.5 text-[11px] text-titanium-400" data-testid="assistant-no-tenant">
          Wähle zuerst deinen Arbeitsbereich aus.
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 min-h-0">
        {messages.map((msg) => <ChatMessageView key={msg.id} message={msg} />)}
        {canRetry && <AssistantRetry onRetry={() => void retry()} />}
        {canRetry && <AssistantFallbackLinks />}
        {isLoading && (
          <div className="flex items-start gap-2">
            <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center bg-[var(--color-rs-cyan)] text-[10px] font-bold text-[#1a1917] font-mono">RS</div>
            <div className="border border-white/10 bg-white/5 px-3 py-2"><div className="flex h-4 items-center gap-1">{[0, 1, 2].map((i) => <span key={i} className="h-1.5 w-1.5 animate-bounce bg-[var(--color-rs-cyan)]" style={{ animationDelay: `${i * 150}ms` }} />)}</div></div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="shrink-0 border-t border-titanium-900 px-4 py-2.5 bg-obsidian-950">
        <div className="flex items-center gap-2 mb-2">
          <span className="font-mono text-[9px] uppercase tracking-widest text-titanium-600">Kontext</span>
          <span className="bg-obsidian-800 border border-titanium-800 px-2 py-0.5 text-[10px] font-mono text-[var(--color-rs-cyan)]">{context.label}</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {context.quickActions.map((action) => (
            <button key={action} onClick={() => handleQuickAction(action)} className="px-2.5 py-1 text-[10px] font-mono text-titanium-300 bg-obsidian-800 border border-titanium-800 hover:border-[var(--color-rs-cyan)]/60 hover:text-[var(--color-rs-cyan)] transition-colors">{action}</button>
          ))}
        </div>
      </div>

      <div className="shrink-0 border-t border-titanium-900 px-4 pt-3 pb-3 bg-obsidian-950">
        <div className="rounded-2xl border border-titanium-800 bg-obsidian-900 focus-within:border-[var(--color-rs-cyan)]/60 focus-within:ring-1 focus-within:ring-[var(--color-rs-cyan)]/20 transition-colors overflow-hidden">
          <textarea ref={textareaRef} value={inputValue} onChange={handleInputChange} onKeyDown={handleKeyDown} placeholder="Was möchtest du zu Datenschutz oder Risiken wissen?" rows={2} className="w-full min-h-[54px] max-h-[120px] resize-none bg-transparent px-3.5 pt-3 text-sm text-titanium-100 placeholder-titanium-600 outline-none font-mono" />
          <div className="flex items-center justify-between px-2 pb-2">
            <button onClick={() => setCommandMenuOpen((v) => !v)} className="grid h-8 w-8 place-items-center rounded-full text-titanium-500 hover:text-[var(--color-rs-cyan)] hover:bg-obsidian-800 transition-colors" aria-label="Tools hinzufügen" title="Tools"><Plus className="h-4 w-4" /></button>
            <div className="flex items-center gap-1.5"><button onClick={handleSend} disabled={!inputValue.trim() || isLoading || usRoutingRequired || !hasTenant} className="grid h-8 w-8 place-items-center rounded-full bg-[var(--color-rs-primary)] text-obsidian-950 hover:bg-[var(--color-rs-primary-hover)] disabled:opacity-30 disabled:cursor-not-allowed transition-colors" aria-label="Senden"><Send className="h-3.5 w-3.5" /></button></div>
          </div>
        </div>
        <p className="mt-1.5 text-center font-mono text-[9px] text-titanium-600">↵ senden · keine Rechtsberatung</p>
      </div>
    </aside>
  );
}
