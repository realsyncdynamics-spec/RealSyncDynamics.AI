// Anfragen-Eingang einer SiteOS-Seite (P1-01, `site_inbox_bindings`).
//
// Existiert für das Website-Projekt ein Binding, bekommt das Artefakt den
// Endpoint `site-inbox`, die `site_ref` und — falls TURNSTILE_SITE_KEY
// gesetzt ist — den Turnstile-Container. Auch bei `enabled = false`: Der
// Endpoint entscheidet fail-closed, Einschalten braucht dann keine
// Neuveröffentlichung. Ohne Binding (oder solange die Migration nicht
// angewendet ist: Abfragefehler) bleibt das Artefakt byte-identisch.
//
// Bewertung (publish-gate), Preview und Produktion bauen das Artefakt je neu
// und vergleichen Hashes (G6). Alle drei müssen deshalb denselben Helfer mit
// denselben Eingaben rufen.
//
// Herkunft: `backup/m9-inbox-pre-split-20261103` (siteos/inbox-binding.ts).

import type { InboxFormOptions } from '../../../packages/siteos-core/src/index.ts';

// deno-lint-ignore no-explicit-any
type AdminClient = any;

export interface InboxEnv {
  supabaseUrl: string;
  turnstileSiteKey: string;
}

export function readInboxEnv(): InboxEnv {
  return {
    supabaseUrl: Deno.env.get('SUPABASE_URL') ?? '',
    turnstileSiteKey: Deno.env.get('TURNSTILE_SITE_KEY') ?? '',
  };
}

export async function loadInboxOptions(
  admin: AdminClient,
  tenantId: string,
  projectId: string | null | undefined,
  env: InboxEnv = readInboxEnv(),
): Promise<InboxFormOptions | undefined> {
  if (!projectId) return undefined;

  const { data: binding, error } = await admin
    .from('site_inbox_bindings')
    .select('site_ref')
    .eq('tenant_id', tenantId)
    .eq('website_project_id', projectId)
    .maybeSingle();
  if (error) return undefined;
  const siteRef = typeof binding?.site_ref === 'string' ? binding.site_ref : '';
  if (!/^[A-Za-z0-9_-]{24}$/.test(siteRef)) return undefined;

  const base = env.supabaseUrl.replace(/\/+$/, '');
  if (!base) return undefined;
  const options: InboxFormOptions = { siteRef, endpoint: `${base}/functions/v1/site-inbox` };
  if (env.turnstileSiteKey) options.turnstileSiteKey = env.turnstileSiteKey;
  return options;
}
