// site-inbox — Cloudflare-Turnstile-Prüfung (Siteverify).
//
// Fail-closed: Ohne Secret wird die Einreichung abgelehnt (der Handler
// antwortet 503 und schreibt nichts). Netz- oder Antwortfehler zählen als
// „nicht bestanden“. Der Token wird nie gespeichert oder geloggt.

export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
/**
 * Action des Widgets — identisch zu `INBOX_TURNSTILE_ACTION` im Renderer
 * (`data-action="site-inbox"`). Ein Token, das für eine andere Action
 * (z. B. den Audit-Copilot) gelöst wurde, gilt hier nicht.
 */
export const SITE_INBOX_TURNSTILE_ACTION = 'site-inbox';

export interface TurnstileResult {
  success: boolean;
  /** Fehlercodes von Cloudflare oder lokal (`network-error`, `bad-response`). */
  errorCodes: string[];
  hostname: string | null;
  /** Action, für die das Widget gelöst wurde (`data-action`). */
  action: string | null;
}

export type TurnstileVerifier = (token: string, remoteIp: string, idempotencyKey: string | null) => Promise<TurnstileResult>;

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export function createTurnstileVerifier(secret: string, fetchImpl: FetchLike = fetch): TurnstileVerifier {
  return async (token, remoteIp, idempotencyKey) => {
    if (!secret) return { success: false, errorCodes: ['missing-input-secret'], hostname: null, action: null };
    const form = new URLSearchParams();
    form.set('secret', secret);
    form.set('response', token);
    if (remoteIp && remoteIp !== 'unknown') form.set('remoteip', remoteIp);
    if (idempotencyKey) form.set('idempotency_key', idempotencyKey);

    let res: Response;
    try {
      res = await fetchImpl(TURNSTILE_VERIFY_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      return { success: false, errorCodes: ['network-error'], hostname: null, action: null };
    }
    if (!res.ok) return { success: false, errorCodes: [`http-${res.status}`], hostname: null, action: null };
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      return { success: false, errorCodes: ['bad-response'], hostname: null, action: null };
    }
    const b = (body ?? {}) as { success?: unknown; 'error-codes'?: unknown; hostname?: unknown; action?: unknown };
    return {
      success: b.success === true,
      errorCodes: Array.isArray(b['error-codes']) ? b['error-codes'].filter((c): c is string => typeof c === 'string') : [],
      hostname: typeof b.hostname === 'string' ? b.hostname : null,
      action: typeof b.action === 'string' ? b.action : null,
    };
  };
}

/** Gültiger, kleingeschriebener Hostname (ohne Port, Pfad, Wildcard). */
const HOSTNAME = /^(?=.{1,253}$)(?:(?!-)[a-z0-9-]{1,63}(?<!-)\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

/**
 * Bereinigt die serverseitig gelesene Liste verifizierter Kundendomains
 * (public.site_verified_custom_domains): kleingeschrieben, nur gültige
 * Hostnamen, keine Duplikate. Alles andere fällt weg (fail-closed).
 */
export function normalizeVerifiedDomains(domains: readonly unknown[] | null | undefined): string[] {
  const out: string[] = [];
  for (const d of domains ?? []) {
    if (typeof d !== 'string') continue;
    const host = d.trim().toLowerCase();
    if (HOSTNAME.test(host) && !out.includes(host)) out.push(host);
  }
  return out;
}

/**
 * Hostnamen, auf denen das Widget für diese Seite gelöst sein darf — allein
 * aus serverseitig gespeicherten Werten abgeleitet:
 *   • der Hostname der `deployment_url` selbst;
 *   • ist das eine Cloudflare-Pages-Deployment-URL
 *     (`<deployment>.<projekt>.pages.dev`), zusätzlich der Produktions-Alias
 *     desselben Pages-Projekts (`<projekt>.pages.dev`);
 *   • die von Cloudflare VERIFIZIERTEN Kundendomains des Projekts
 *     (P1-03, `verifiedDomains`, per service_role aus website_domains).
 * Keine `deployment_url` oder kein https → leere Liste (fail-closed), auch
 * wenn verifizierte Domains vorliegen.
 */
export function expectedTurnstileHostnames(
  deploymentUrl: string | null,
  verifiedDomains: readonly string[] = [],
): string[] {
  if (!deploymentUrl) return [];
  let host: string;
  try {
    const url = new URL(deploymentUrl);
    if (url.protocol !== 'https:') return [];
    host = url.hostname.toLowerCase();
  } catch {
    return [];
  }
  if (!host) return [];
  const out = [host];
  const labels = host.split('.');
  // <deployment>.<projekt>.pages.dev → <projekt>.pages.dev
  if (labels.length === 4 && labels[2] === 'pages' && labels[3] === 'dev' && labels[0] && labels[1]) {
    out.push(labels.slice(1).join('.'));
  }
  for (const d of normalizeVerifiedDomains(verifiedDomains)) {
    if (!out.includes(d)) out.push(d);
  }
  return out;
}

export type TurnstileBindingCheck = { ok: true } | { ok: false; reason: 'hostname' | 'action' };

/**
 * Bindet ein bestandenes Siteverify-Ergebnis an Seite und Zweck:
 * Hostname muss zur `deployment_url` der aufgelösten Seite oder zu einer
 * verifizierten Kundendomain des Projekts passen und die Action muss
 * `site-inbox` sein. Fehlt einer der Werte → abgelehnt.
 */
export function checkTurnstileBinding(
  result: TurnstileResult,
  deploymentUrl: string | null,
  verifiedDomains: readonly string[] = [],
): TurnstileBindingCheck {
  if (result.action !== SITE_INBOX_TURNSTILE_ACTION) return { ok: false, reason: 'action' };
  const host = (result.hostname ?? '').trim().toLowerCase();
  if (!host || !expectedTurnstileHostnames(deploymentUrl, verifiedDomains).includes(host)) {
    return { ok: false, reason: 'hostname' };
  }
  return { ok: true };
}
