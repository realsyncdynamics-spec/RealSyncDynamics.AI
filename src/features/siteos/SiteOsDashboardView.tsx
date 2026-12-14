import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { AuthGate } from '../kodee/connections/AuthGate';
import { UnifiedEinklangWorkspace } from '../unified-dashboard/UnifiedEinklangWorkspace';

/**
 * /app/siteos — Integriert in das minimalistische Grok · Browser · Terminal Studio (#050506).
 *
 * Websites, Landingpages und Apps werden direkt über Grok, den Minimal-Browser
 * (inkl. gespeicherter Mandanten-Sites, Live-Scan & Agentenläufen) und das
 * SYNC-Terminal gesteuert. Kanonische Übergänge zu /build?kind=website und
 * /app/siteos/modernize bleiben erhalten.
 */
export function SiteOsDashboardView() {
  return (
    <AuthGate>
      {() => (
        <UnifiedEinklangWorkspace
          embedded
          initialCapability="website"
          headerActions={
            <>
              <Link to="/build?kind=website" className="rsu-min-btn">
                <span>Build Studio</span>
                <ArrowUpRight size={12} />
              </Link>
              <Link
                to="/app/siteos/modernize"
                data-testid="fmt-modernize-entry"
                className="rsu-min-btn"
              >
                <span>Modernisieren</span>
                <ArrowUpRight size={12} />
              </Link>
            </>
          }
        />
      )}
    </AuthGate>
  );
}
