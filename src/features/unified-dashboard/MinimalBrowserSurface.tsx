import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Globe,
  Home,
  Radar,
  RotateCw,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { AgentRunRow } from '../siteos/siteOsApi';
import type { UnifiedCapabilityId } from './unifiedCatalog';
import type { LiveWorkspaceInventory } from './useLiveWorkspaceBridge';

interface MinimalBrowserSurfaceProps {
  initialTarget?: string;
  inventory?: LiveWorkspaceInventory;
  embeddedInShell?: boolean;
  onLaunchTask: (capId: UnifiedCapabilityId, prompt: string, title?: string) => void;
  onRunLiveScan?: (
    url: string,
  ) => Promise<{ ok: true; health: number; findingsCount: number } | { ok: false; message: string }>;
  onExecuteAgentRun?: (
    run: AgentRunRow,
  ) => Promise<{ ok: true; note: string } | { ok: false; message: string }>;
}

const SPEED_DIAL = [
  { label: 'Web & App Builder', sub: '/build', to: '/build' },
  { label: 'KI-Bots & Empfang', sub: '/app/bots', to: '/app/bots' },
  { label: 'Posteingang & Termine', sub: '/app/bots/inbox', to: '/app/bots/inbox' },
  { label: 'Workflows & Gmail', sub: '/app/workflows', to: '/app/workflows' },
  { label: 'Website-Scan', sub: '/audit', to: '/audit' },
  { label: 'CreatorSeal SHA-256', sub: '/app/provenance', to: '/app/provenance' },
  { label: 'Governance OS', sub: '/app/compliance', to: '/app/compliance' },
  { label: 'DSGVO-Dokumente', sub: '/app/documents', to: '/app/documents' },
] as const;

export function MinimalBrowserSurface({
  initialTarget = '',
  inventory,
  embeddedInShell = false,
  onLaunchTask,
  onRunLiveScan,
  onExecuteAgentRun,
}: MinimalBrowserSurfaceProps) {
  const navigate = useNavigate();
  const [address, setAddress] = useState(
    initialTarget || inventory?.funnel.domain || 'realsync://start',
  );
  const [activeDomain, setActiveDomain] = useState<string | null>(
    initialTarget || inventory?.funnel.domain || null,
  );
  const [scanBusy, setScanBusy] = useState(false);
  const [scanFeedback, setScanFeedback] = useState<string | null>(null);
  const [runBusyId, setRunBusyId] = useState<string | null>(null);

  const openAgentRuns =
    inventory?.siteAgentRuns?.filter(
      (r) => r.status === 'queued' || r.status === 'awaiting_approval',
    ) ?? [];

  const handleOmniSubmit = (e: FormEvent) => {
    e.preventDefault();
    setScanFeedback(null);
    const raw = address.trim();
    if (!raw || raw === 'realsync://start') {
      setActiveDomain(null);
      setAddress('realsync://start');
      return;
    }

    if (raw.startsWith('/')) {
      navigate(raw);
      return;
    }

    const looksLikeUrl =
      /^https?:\/\//i.test(raw) || (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(raw) && !raw.includes(' '));
    if (looksLikeUrl) {
      const normalizedUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      const host = normalizedUrl.replace(/^https?:\/\//i, '').split('/')[0]!;
      setActiveDomain(host);
      setAddress(normalizedUrl);
      return;
    }

    onLaunchTask('landingpage', raw);
  };

  return (
    <div className="rsu-browser" data-testid="minimal-browser-surface">
      <div className="rsu-browser-bar">
        <div className="rsu-browser-nav">
          <button
            type="button"
            className="rsu-bicon"
            onClick={() => {
              setActiveDomain(null);
              setScanFeedback(null);
              setAddress('realsync://start');
            }}
            title="Browser-Start"
            aria-label="Browser-Start"
          >
            <Home size={13} />
          </button>
          <button
            type="button"
            className="rsu-bicon"
            onClick={() => setAddress((a) => a)}
            title="Aktualisieren"
            aria-label="Aktualisieren"
          >
            <RotateCw size={13} />
          </button>
        </div>

        <form className="rsu-omnibox" onSubmit={handleOmniSubmit}>
          <Globe size={13} className="rsu-omni-icon" />
          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            onFocus={(e) => {
              if (e.currentTarget.value === 'realsync://start') {
                e.currentTarget.select();
              }
            }}
            placeholder="Domain, /pfad oder KI-Auftrag eingeben …"
            aria-label="Browser-Adresse oder KI-Befehl"
            spellCheck={false}
          />
          <button type="submit" aria-label="Öffnen">
            <ArrowRight size={13} />
          </button>
        </form>

        <Link to="/build?kind=website" className="rsu-baction">
          <span>Studio</span>
          <ArrowUpRight size={12} />
        </Link>
      </div>

      <div className="rsu-browser-canvas">
        {activeDomain ? (
          <div className="rsu-browser-target">
            <span className="rsu-mono">DOMAIN IM FOKUS</span>
            <h3>{activeDomain}</h3>
            <p>
              Wählen Sie, wie RealSync <strong>{activeDomain}</strong> verarbeiten soll:
            </p>
            <div className="rsu-browser-target-btns">
              <button
                type="button"
                className="rsu-bpill rsu-bpill--primary"
                onClick={() =>
                  onLaunchTask(
                    'landingpage',
                    `Moderne, schnelle und DSGVO-orientierte Website für ${activeDomain} mit klaren Leistungen und Kontaktformular.`,
                    activeDomain,
                  )
                }
              >
                <Sparkles size={13} />
                <span>Mit Grok live im Browser neu bauen</span>
              </button>

              {inventory?.hasTenant && onRunLiveScan && (
                <button
                  type="button"
                  className="rsu-bpill"
                  disabled={scanBusy}
                  onClick={async () => {
                    setScanBusy(true);
                    setScanFeedback(null);
                    const targetUrl = /^https?:\/\//i.test(address)
                      ? address
                      : `https://${activeDomain}`;
                    const res = await onRunLiveScan(targetUrl);
                    setScanBusy(false);
                    setScanFeedback(
                      res.ok
                        ? `✓ Live-Scan gespeichert: Health ${res.health}/100 · ${res.findingsCount} Befund(e)`
                        : res.message,
                    );
                  }}
                >
                  <Radar size={13} />
                  <span>{scanBusy ? 'Scanne …' : 'Live-Scan im Workspace'}</span>
                </button>
              )}

              <Link
                to={`/audit?domain=${encodeURIComponent(activeDomain)}`}
                className="rsu-bpill"
              >
                <ShieldCheck size={13} />
                <span>Öffentlicher Check (/audit)</span>
              </Link>

              {embeddedInShell ? (
                <button
                  type="button"
                  className="rsu-bpill"
                  onClick={() => {
                    const url = /^https?:\/\//i.test(address)
                      ? address
                      : `https://${activeDomain}`;
                    window.dispatchEvent(
                      new CustomEvent('realsync:browser-open', { detail: { url } }),
                    );
                  }}
                >
                  <Globe size={13} />
                  <span>Live-URL in Shell öffnen</span>
                </button>
              ) : (
                <Link
                  to={`/app/siteos/modernize?domain=${encodeURIComponent(activeDomain)}`}
                  className="rsu-bpill"
                >
                  <ArrowUpRight size={13} />
                  <span>Modernisieren</span>
                </Link>
              )}
            </div>

            {scanFeedback && <p className="rsu-mono">{scanFeedback}</p>}
          </div>
        ) : (
          <div className="rsu-browser-home">
            <div className="rsu-browser-hero">
              <Search size={18} strokeWidth={1.5} />
              <h3>Minimal Browser</h3>
              <p>Domain prüfen, internes Modul öffnen oder direkt einen Web-Auftrag tippen.</p>
            </div>

            <div className="rsu-speed-dial">
              {SPEED_DIAL.map((item) => (
                <Link key={item.to} to={item.to} className="rsu-dial-tile">
                  <strong>{item.label}</strong>
                  <span>{item.sub}</span>
                </Link>
              ))}
            </div>

            {inventory?.hasTenant && inventory.sites.length > 0 && (
              <div className="rsu-browser-sites">
                <span className="rsu-mono">GESPEICHERTE WEBSITES ({inventory.sites.length})</span>
                <div className="rsu-browser-sites-list">
                  {inventory.sites.slice(0, 6).map((s) => (
                    <span key={s.slug} className="rsu-saved-pair">
                      <Link
                        to={`/builder/${encodeURIComponent(s.slug)}`}
                        className="rsu-bpill"
                      >
                        <span>
                          {s.name} · v{s.version}
                          {s.health !== null ? ` (${s.health})` : ''}
                        </span>
                        <ArrowUpRight size={11} />
                      </Link>
                      <Link
                        to={`/builder/${encodeURIComponent(s.slug)}/code`}
                        className="rsu-bpill"
                      >
                        <span>Code</span>
                      </Link>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {inventory?.hasTenant && openAgentRuns.length > 0 && onExecuteAgentRun && (
              <div className="rsu-browser-sites">
                <span className="rsu-mono">WARTENDE SITE-AGENTEN ({openAgentRuns.length})</span>
                <div className="rsu-browser-sites-list">
                  {openAgentRuns.slice(0, 3).map((run) => (
                    <button
                      key={run.id}
                      type="button"
                      className="rsu-bpill"
                      disabled={runBusyId !== null}
                      onClick={async () => {
                        setRunBusyId(run.id);
                        const res = await onExecuteAgentRun(run);
                        setRunBusyId(null);
                        setScanFeedback(res.ok ? res.note : res.message);
                      }}
                    >
                      <span>
                        {run.agent} ·{' '}
                        {run.status === 'awaiting_approval' ? 'Freigeben & starten' : 'Starten'}
                      </span>
                    </button>
                  ))}
                </div>
                {scanFeedback && <p className="rsu-mono">{scanFeedback}</p>}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
