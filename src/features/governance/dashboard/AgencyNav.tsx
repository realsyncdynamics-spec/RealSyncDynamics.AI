import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../../lib/useAuth';
import { useOptionalTenant } from '../../../core/access/TenantProvider';
import './SalesDesk.css';

// Personalization only. AppGate, route entitlements and server RLS remain authoritative.
const owner =
  'f8abde6060e9d91e5535ac26defe8924c0fdfffe93487a460076d4801c4f6e03';
export function useAgencyScope() {
  const { user } = useAuth(),
    tenant = useOptionalTenant(),
    { pathname } = useLocation();
  const id = tenant?.activeTenantId;
  const pair =
    pathname === '/app/dashboard' &&
    user?.id &&
    id &&
    !tenant?.loading &&
    !tenant?.error &&
    tenant?.tenants.some((t) => t.tenantId === id && t.role === 'owner')
      ? user.id + ':' + id
      : '';
  const [match, set] = useState('');
  useEffect(() => {
    let alive = true;
    set('');
    if (pair && globalThis.crypto?.subtle)
      void crypto.subtle
        .digest('SHA-256', new TextEncoder().encode(pair))
        .then((hash) => {
          const hex = Array.from(new Uint8Array(hash), (n) =>
            n.toString(16).padStart(2, '0'),
          ).join('');
          if (alive && hex === owner) set(pair);
        })
        .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pair]);
  return pair && pair === match ? id : null;
}
export const sections = [
  'Kunden & Aufträge',
  'Webseiten',
  'Medien',
  'Rechnungen',
  'Steuer',
  'Leadsmaker',
  'Werbeaktionen',
  'Chatbot',
  'Telefonbot',
  'Technik',
];
export const anchors = [
  'kunden',
  'seiten',
  'medien',
  'rechnungen',
  'steuer',
  'leads',
  'werbung',
  'chatbot',
  'telefonbot',
  'technik',
];
const channel = 'UCK4ex1XKpUWRRY6aV80OOCQ';
export const tools = [
  ['Supabase', 'https://supabase.com/dashboard/project/ebljyceifhnlzhjfyxup'],
  ['GitHub', 'https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI'],
  ['Hostinger', 'https://hpanel.hostinger.com/'],
  ['Cloudflare', 'https://dash.cloudflare.com/'],
  ['YouTube Studio', 'https://studio.youtube.com/channel/' + channel],
  ['Mein Kanal', 'https://www.youtube.com/channel/' + channel],
  ['Metricool', 'https://app.metricool.com/'],
];
export function ToolLinks() {
  return (
    <div className="agency-links">
      {tools.map(([name, url]) => (
        <a key={url} href={url} target="_blank" rel="noopener noreferrer">
          {name} ↗
        </a>
      ))}
    </div>
  );
}
export function AgencyNav() {
  const { hash } = useLocation();
  const group = (title: string, indices: number[]) => (
    <>
      <small>{title}</small>
      {indices.map((i) => (
        <Link
          aria-current={hash === '#' + anchors[i] ? 'page' : undefined}
          key={i}
          to={'#' + anchors[i]}
        >
          {sections[i]}
        </Link>
      ))}
    </>
  );
  return (
    <nav className="agency-rail" aria-label="Mein Unternehmen">
      <Link
        to="#studio"
        aria-current={!hash || hash === '#studio' ? 'page' : undefined}
      >
        ✦　Sync.AI
      </Link>
      {group('Vertrieb', [5, 0, 1])}
      {group('Produktion', [2, 6, 7, 8])}
      <Link to="/app/bots/inbox">Posteingang</Link>
      <Link to="/app/automations">Automatisierungen</Link>
      {group('Buchhaltung', [3, 4])}
      <Link to="/finance/documents">Belege</Link>
      <small>Technik</small>
      <ToolLinks />
      <Link to="/app/evidence">Nachweise</Link>
    </nav>
  );
}
