import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../../lib/useAuth';
import { useOptionalTenant } from '../../../core/access/TenantProvider';
import './SalesDesk.css';

// Personalization only. AppGate, route entitlements and server RLS remain authoritative.
const owner =
  'f8abde6060e9d91e5535ac26defe8924c0fdfffe93487a460076d4801c4f6e03';
export function useAgencyIdentity() {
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
  const [checked, done] = useState('');
  useEffect(() => {
    let alive = true;
    set('');
    done('');
    if (pair && globalThis.crypto?.subtle)
      void crypto.subtle
        .digest('SHA-256', new TextEncoder().encode(pair))
        .then((hash) => {
          const hex = Array.from(new Uint8Array(hash), (n) =>
            n.toString(16).padStart(2, '0'),
          ).join('');
          if (alive && hex === owner) set(pair);
        })
        .catch(() => {})
        .finally(() => {
          if (alive) done(pair);
        });
    return () => {
      alive = false;
    };
  }, [pair]);
  return {
    scope: pair && pair === match ? id : null,
    pending: Boolean(
      tenant?.loading ||
      (pair && globalThis.crypto?.subtle && checked !== pair),
    ),
  };
}

export const sections = [
  'Kunden & Aufträge',
  'Webseiten',
  'Medien',
  'Rechnungen',
  'Zahlungen',
  'Leadsmaker',
  'Werbeaktionen',
  'Chatbot',
  'Telefonbot',
  'Technik',
  'Domains',
  'Belege',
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
  'domains',
  'belege',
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
export const groups: [string, number[]][] = [
  ['Marketing', [6, 2]],
  ['Leads & Kunden', [0, 5]],
  ['Produktion', [1, 10, 7, 8]],
  ['Buchhaltung', [3, 4, 11]],
  ['Technik', [9]],
];
export function ToolLinks({ social = false }: { social?: boolean }) {
  return (
    <div className="agency-links">
      {(social ? tools.slice(4) : tools.slice(0, 4)).map(([name, url]) => (
        <a key={url} href={url} target="_blank" rel="noopener noreferrer">
          {name} ↗
        </a>
      ))}
    </div>
  );
}
export function AgencyNav({ mobile = false }: { mobile?: boolean }) {
  const { hash } = useLocation();

  return (
    <nav
      className={mobile ? 'agency-rail agency-menu' : 'agency-rail'}
      aria-label="Mein Unternehmen"
    >
      <Link
        to="#studio"
        aria-current={!hash || hash === '#studio' ? 'page' : undefined}
      >
        ✦　Sync.AI
      </Link>
      <small>Agenturbüro</small>
      {groups.map(([name, ids]) => (
        <Link
          key={name}
          to={'#' + anchors[ids[0]]}
          aria-current={
            ids.some((i) => hash === '#' + anchors[i]) ? 'page' : undefined
          }
        >
          {name}
        </Link>
      ))}
    </nav>
  );
}
export function useAgencyAccess() {
  const tenant = useOptionalTenant();
  const ready = tenant && !tenant.loading && !tenant.error;
  const bots = ready && tenant.hasFeature('bots.enabled');
  const chat = Boolean(bots && tenant.hasFeature('bots.chat'));
  const voice = Boolean(bots && tenant.hasFeature('bots.voice'));
  return {
    chat,
    voice,
    automations: Boolean(ready && tenant.hasFeature('ai.tool.automations')),
    canOpen: (id: number) => (id === 7 ? chat : id === 8 ? voice : true),
  };
}
