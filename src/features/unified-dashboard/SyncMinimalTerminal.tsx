import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Terminal as TerminalIcon, Trash2 } from 'lucide-react';
import { sha256Hex } from '../../lib/provenance';
import type { UnifiedCapabilityId } from './unifiedCatalog';
import type { LiveWorkspaceInventory } from './useLiveWorkspaceBridge';

export interface TerminalLogLine {
  id: string;
  kind: 'sys' | 'cmd' | 'out' | 'ok' | 'gold';
  text: string;
}

interface SyncMinimalTerminalProps {
  inventory?: LiveWorkspaceInventory;
  externalLogs?: readonly string[];
  onLaunchTask: (capId: UnifiedCapabilityId, prompt: string) => void;
  onOpenInBrowser?: (target: string) => void;
}

const CORE_ROUTES_TABLE = [
  '/app/dashboard    Unified Grok · Browser · Terminal',
  '/build            SYNC Pages & App Builder Studio',
  '/app/siteos       Gespeicherte Mandanten-Websites',
  '/app/bots         KI-Bots, Empfang & WhatsApp',
  '/app/bots/inbox    Zentraler Anfragen- & Termin-Posteingang',
  '/app/workflows    Workflows, Gmail & Automationen',
  '/app/automations  Self-Service KI-Skills',
  '/audit            Öffentlicher DSGVO- & Security-Scan',
  '/app/provenance   CreatorSeal SHA-256 Herkunftsnachweis',
  '/app/compliance   Governance OS & EU AI Act',
  '/app/documents    DSGVO-Generator (DSE · AVV · VVT · TOM)',
  '/app/activation   4-Schritte Governance Activation',
  '/finance          Finanzen & Steuerbelege',
  '/operations       Warenwirtschaft & Lager',
];

export function SyncMinimalTerminal({
  inventory,
  externalLogs = [],
  onLaunchTask,
  onOpenInBrowser,
}: SyncMinimalTerminalProps) {
  const navigate = useNavigate();
  const [lines, setLines] = useState<TerminalLogLine[]>([
    {
      id: 'boot-1',
      kind: 'gold',
      text: 'REALSYNC OS · MINIMAL TERMINAL · INTELLIGENCE IN SYNC',
    },
    {
      id: 'boot-2',
      kind: 'sys',
      text: "Tippe 'help' für Befehle, 'build <idee>' für Web/App oder 'grok <auftrag>' für KI-Ausführung.",
    },
  ]);
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [histCursor, setHistCursor] = useState(-1);

  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastExternalSig = useRef<string>('');

  // Stream live Grok/Stage telemetry into the terminal without duplicates
  useEffect(() => {
    if (externalLogs.length === 0) return;
    const sig = externalLogs.join('|');
    if (sig === lastExternalSig.current) return;
    lastExternalSig.current = sig;

    setLines((prev) => [
      ...prev.slice(-80),
      ...externalLogs.map((msg, idx) => ({
        id: `ext-${Date.now()}-${idx}`,
        kind: (msg.startsWith('✓') ? 'ok' : 'sys') as TerminalLogLine['kind'],
        text: msg,
      })),
    ]);
  }, [externalLogs]);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }, [lines]);

  const append = (newLines: Omit<TerminalLogLine, 'id'>[]) => {
    const stamp = Date.now();
    setLines((prev) => [
      ...prev.slice(-100),
      ...newLines.map((l, i) => ({ ...l, id: `ln-${stamp}-${i}` })),
    ]);
  };

  const runCommand = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;

    setHistory((prev) => [trimmed, ...prev.slice(0, 39)]);
    setHistCursor(-1);
    append([{ kind: 'cmd', text: `sync@realsync:~$ ${trimmed}` }]);

    const spaceIdx = trimmed.indexOf(' ');
    const cmd = (spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)).toLowerCase();
    const arg = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx + 1).trim();

    switch (cmd) {
      case 'help':
        append([
          { kind: 'gold', text: 'Verfügbare Befehle:' },
          { kind: 'out', text: '  build <beschreibung>   Website / Landingpage per siteos-core bauen' },
          { kind: 'out', text: '  app <beschreibung>     Web-Anwendung / Portal entwerfen' },
          { kind: 'out', text: '  grok <auftrag>         Beliebigen KI-Auftrag auf der Ebene starten' },
          { kind: 'out', text: '  hash <text>            Lokalen Web-Crypto SHA-256 Digest berechnen' },
          { kind: 'out', text: '  scan <domain>          DSGVO- & Security-Check öffnen (/audit)' },
          { kind: 'out', text: '  open <pfad|url>        Route öffnen oder URL im Browser laden' },
          { kind: 'out', text: '  status                 Mandanten- & Systemstatus anzeigen' },
          { kind: 'out', text: '  sites | bots | flows   Gespeicherte Einträge des Mandanten listen' },
          { kind: 'out', text: '  routes                 Wichtige RealSync-Routen anzeigen' },
          { kind: 'out', text: '  clear                  Terminal leeren' },
        ]);
        return;

      case 'clear':
        setLines([]);
        return;

      case 'status': {
        const tenant = inventory?.hasTenant
          ? `${inventory.tenantName ?? inventory.tenantId} (aktiv)`
          : 'Nicht angemeldet (Gast-Modus)';
        append([
          { kind: 'gold', text: 'REALSYNC WORKSPACE STATUS' },
          { kind: 'out', text: `  Mandant      : ${tenant}` },
          {
            kind: 'out',
            text: `  Activation   : ${inventory?.activationComplete ? 'Aktiviert' : '/app/activation bereit'}`,
          },
          {
            kind: 'out',
            text: `  SYNC Pages   : ${inventory?.hasTenant ? `${inventory.sites.length} Projekt(e)` : 'Bereit unter /build'}`,
          },
          {
            kind: 'out',
            text: `  KI-Bots      : ${inventory?.hasTenant ? `${inventory.bots.length} Bot(s) · Inbox: ${inventory.inboxConversationCount ?? 0}` : 'Bereit unter /app/bots'}`,
          },
          {
            kind: 'out',
            text: `  Workflows    : ${inventory?.hasTenant ? `${inventory.workflows.length} Workflow(s)` : 'Bereit unter /app/workflows'}`,
          },
          {
            kind: 'out',
            text: `  DSGVO-Docs   : ${inventory?.hasTenant && inventory.generatedDocCount !== null ? `${inventory.generatedDocCount} Dokument(e)` : 'Bereit unter /app/documents'}`,
          },
        ]);
        return;
      }

      case 'routes':
        append([
          { kind: 'gold', text: 'REALSYNC ROUTEN:' },
          ...CORE_ROUTES_TABLE.map((r) => ({ kind: 'out' as const, text: `  ${r}` })),
        ]);
        return;

      case 'sites':
        if (!inventory?.hasTenant || inventory.sites.length === 0) {
          append([{ kind: 'sys', text: 'Keine gespeicherten Sites im aktiven Kontext. Nutze: build <beschreibung>' }]);
          return;
        }
        append(
          inventory.sites.map((s) => ({
            kind: 'out' as const,
            text: `  • ${s.name}  (/builder/${s.slug})`,
          })),
        );
        return;

      case 'bots':
        if (!inventory?.hasTenant || inventory.bots.length === 0) {
          append([{ kind: 'sys', text: 'Keine Bots im aktiven Kontext. Öffne /app/bots mit: open /app/bots' }]);
          return;
        }
        append(
          inventory.bots.map((b) => ({
            kind: 'out' as const,
            text: `  • ${b.name}  (/app/bots/${b.id})`,
          })),
        );
        return;

      case 'flows':
      case 'workflows':
        if (!inventory?.hasTenant || inventory.workflows.length === 0) {
          append([{ kind: 'sys', text: 'Keine Workflows gespeichert. Öffne /app/workflows mit: open /app/workflows' }]);
          return;
        }
        append(
          inventory.workflows.map((w) => ({
            kind: 'out' as const,
            text: `  • ${w.title}  [${w.is_active ? 'aktiv' : 'entwurf'} · runs: ${w.run_count}]`,
          })),
        );
        return;

      case 'hash': {
        if (!arg) {
          append([{ kind: 'sys', text: 'Syntax: hash <text>' }]);
          return;
        }
        const digest = await sha256Hex(new TextEncoder().encode(arg));
        append([
          { kind: 'ok', text: `✓ SHA-256 (Web Crypto): ${digest}` },
        ]);
        return;
      }

      case 'scan': {
        if (!arg) {
          append([{ kind: 'sys', text: 'Syntax: scan <domain>  (z.B. scan realsyncdynamicsai.de)' }]);
          return;
        }
        const cleanDomain = arg.replace(/^https?:\/\//i, '').split('/')[0]!;
        append([{ kind: 'ok', text: `✓ Öffne Website-Check für ${cleanDomain} …` }]);
        navigate(`/audit?domain=${encodeURIComponent(cleanDomain)}`);
        return;
      }

      case 'open': {
        if (!arg) {
          append([{ kind: 'sys', text: 'Syntax: open <pfad|url>  (z.B. open /app/bots)' }]);
          return;
        }
        if (arg.startsWith('/')) {
          append([{ kind: 'ok', text: `✓ Navigiere zu ${arg} …` }]);
          navigate(arg);
          return;
        }
        if (onOpenInBrowser) {
          append([{ kind: 'ok', text: `✓ Lade ${arg} im Dashboard-Browser …` }]);
          onOpenInBrowser(arg);
          return;
        }
        navigate(`/audit?domain=${encodeURIComponent(arg)}`);
        return;
      }

      case 'build': {
        const prompt = arg || 'Moderne dunkle Landingpage für ein Technologie-Unternehmen in Thüringen mit Kontaktformular.';
        append([{ kind: 'ok', text: `✓ Starte siteos-core Synthese: „${prompt}“` }]);
        onLaunchTask('landingpage', prompt);
        return;
      }

      case 'app': {
        const prompt = arg || 'Web-Anwendung für Kundenportal mit Auftragsstatus und Terminwunsch im dunklen Design.';
        append([{ kind: 'ok', text: `✓ Starte App-Entwurf: „${prompt}“` }]);
        onLaunchTask('app', prompt);
        return;
      }

      case 'grok': {
        if (!arg) {
          append([{ kind: 'sys', text: 'Syntax: grok <auftrag>' }]);
          return;
        }
        const lower = arg.toLowerCase();
        const cap: UnifiedCapabilityId = lower.includes('gmail') || lower.includes('mail')
          ? 'auto-gmail'
          : lower.includes('bot') || lower.includes('voice') || lower.includes('empfang')
          ? 'auto-voice'
          : lower.includes('pitch')
          ? 'pitchdeck'
          : lower.includes('flyer')
          ? 'flyer'
          : lower.includes('video')
          ? 'video'
          : lower.includes('bild')
          ? 'image'
          : lower.includes('app')
          ? 'app'
          : 'landingpage';
        append([{ kind: 'ok', text: `✓ Übergebe an Grok [${cap}]: „${arg}“` }]);
        onLaunchTask(cap, arg);
        return;
      }

      default:
        // Treat free-form natural language directly as a Grok command!
        if (trimmed.split(/\s+/).length >= 3) {
          append([{ kind: 'ok', text: `✓ Direkter KI-Auftrag erkannt — starte Umsetzung …` }]);
          onLaunchTask('landingpage', trimmed);
          return;
        }
        append([
          {
            kind: 'sys',
            text: `Unbekannter Befehl '${cmd}'. Tippe 'help' für alle Befehle oder formuliere einen ganzen Satz für Grok.`,
          },
        ]);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    const current = input;
    setInput('');
    void runCommand(current);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length === 0) return;
      const next = Math.min(history.length - 1, histCursor + 1);
      setHistCursor(next);
      setInput(history[next] ?? '');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (histCursor <= 0) {
        setHistCursor(-1);
        setInput('');
      } else {
        const next = histCursor - 1;
        setHistCursor(next);
        setInput(history[next] ?? '');
      }
    }
  };

  return (
    <div
      className="rsu-term"
      data-testid="sync-minimal-terminal"
      onClick={() => inputRef.current?.focus()}
    >
      <div className="rsu-term-bar">
        <div className="rsu-term-title">
          <i className="rsu-term-dot" />
          <TerminalIcon size={13} />
          <span>sync@realsync-os:~</span>
        </div>
        <div className="rsu-term-quick">
          {(['status', 'routes', 'help'] as const).map((q) => (
            <button
              key={q}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void runCommand(q);
              }}
            >
              {q}
            </button>
          ))}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setLines([]);
            }}
            title="Terminal leeren"
            aria-label="Terminal leeren"
          >
            <Trash2 size={12} />
          </button>
        </div>
      </div>

      <div className="rsu-term-body" role="log" aria-live="polite">
        {lines.map((ln) => (
          <div key={ln.id} className={`rsu-term-line rsu-term-line--${ln.kind}`}>
            {ln.text}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <form className="rsu-term-form" onSubmit={handleSubmit}>
        <span className="rsu-term-prompt">sync@realsync:~$</span>
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Befehl oder KI-Auftrag eingeben (help, status, build …)"
          aria-label="Terminal-Befehl eingeben"
          spellCheck={false}
          autoComplete="off"
        />
      </form>
    </div>
  );
}
