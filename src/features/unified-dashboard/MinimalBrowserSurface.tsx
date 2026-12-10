import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Globe,
  Home,
  RotateCw,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { UnifiedCapabilityId } from './unifiedCatalog';
import type { LiveWorkspaceInventory } from './useLiveWorkspaceBridge';

interface MinimalBrowserSurfaceProps {
  initialTarget?: string;
  inventory?: LiveWorkspaceInventory;
  embeddedInShell?: boolean;
  onLaunchTask: (capId: UnifiedCapabilityId, prompt: string, title?: string) => void;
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
}: MinimalBrowserSurfaceProps) {
  const navigate = useNavigate();
  const [address, setAddress] = useState(
    initialTarget || inventory?.funnel.domain || 'realsync://start',
  );
  const [activeDomain, setActiveDomain] = useState<string | null>(
    initialTarget || inventory?.funnel.domain || null,
  );

  const handleOmniSubmit = (e: FormEvent) => {
    e.preventDefault();
    const raw = address.trim();
    if (!raw || raw === 'realsync://start') {
      setActiveDomain(null);
      setAddress('realsync://start');
      return;
    }

    // 1. Internal route
    if (raw.startsWith('/')) {
      navigate(raw);
      return;
    }

    // 2. Domain or URL
    const looksLikeUrl =
      /^https?:\/\//i.test(raw) || (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(raw) && !raw.includes(' '));
    if (looksLikeUrl) {
      const normalizedUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      const host = normalizedUrl.replace(/^https?:\/\//i, '').split('/')[0]!;
      setActiveDomain(host);
      setAddress(normalizedUrl);
      return;
    }

    // 3. Omnibox AI prompt -> build directly with Grok inside the Browser!
    onLaunchTask('landingpage', raw);
  };

  return (
    <div className="rsu-browser" data-testid="minimal-browser-surface">
      {/* Minimalist 40px Browser Chrome */}
      <div className="rsu-browser-bar">
        <div className="rsu-browser-nav">
          <button
            type="button"
            className="rsu-bicon"
            onClick={() => {
              setActiveDomain(null);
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

        <Link to="/build" className="rsu-baction">
          <span>Studio</span>
          <ArrowUpRight size={12} />
        </Link>
      </div>

      {/* Minimalist Browser Canvas */}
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

              <Link
                to={`/audit?domain=${encodeURIComponent(activeDomain)}`}
                className="rsu-bpill"
              >
                <ShieldCheck size={13} />
                <span>DSGVO- &amp; Security-Scan (/audit)</span>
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
                <span className="rsu-mono">IHRE PROJEKTE ({inventory.sites.length})</span>
                <div className="rsu-browser-sites-list">
                  {inventory.sites.slice(0, 4).map((s) => (
                    <Link
                      key={s.slug}
                      to={`/builder/${encodeURIComponent(s.slug)}`}
                      className="rsu-bpill"
                    >
                      <span>{s.name}</span>
                      <ArrowUpRight size={11} />
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
