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

/**
 * Siteverify erwartet `idempotency_key` als UUID. Nur ein Schlüssel in diesem
 * Format wird mitgeschickt; jeder andere bleibt weg (die Idempotenz der
 * Einreichung sichert die Datenbank über binding_id + nonce unabhängig davon).
 */
export const TURNSTILE_IDEMPOTENCY_KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
    if (idempotencyKey && TURNSTILE_IDEMPOTENCY_KEY_RE.test(idempotencyKey)) form.set('idempotency_key', idempotencyKey);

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

/**
 * Hostnamen, auf denen das Widget für diese Seite gelöst sein darf — allein
 * aus der in der DB hinterlegten `deployment_url` abgeleitet:
 *   • der Hostname der `deployment_url` selbst;
 *   • ist das eine Cloudflare-Pages-Deployment-URL
 *     (`<deployment>.<projekt>.pages.dev`), zusätzlich der Produktions-Alias
 *     desselben Pages-Projekts (`<projekt>.pages.dev`).
 * Keine `deployment_url` oder kein https → leere Liste (fail-closed).
 */
export function expectedTurnstileHostnames(deploymentUrl: string | null): string[] {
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
  return out;
}

export type TurnstileBindingCheck = { ok: true } | { ok: false; reason: 'hostname' | 'action' };

/**
 * Bindet ein bestandenes Siteverify-Ergebnis an Seite und Zweck:
 * Hostname muss zur `deployment_url` der aufgelösten Seite passen und die
 * Action muss `site-inbox` sein. Fehlt einer der Werte → abgelehnt.
 */
export function checkTurnstileBinding(result: TurnstileResult, deploymentUrl: string | null): TurnstileBindingCheck {
  if (result.action !== SITE_INBOX_TURNSTILE_ACTION) return { ok: false, reason: 'action' };
  const host = (result.hostname ?? '').trim().toLowerCase();
  if (!host || !expectedTurnstileHostnames(deploymentUrl).includes(host)) return { ok: false, reason: 'hostname' };
  return { ok: true };
}
