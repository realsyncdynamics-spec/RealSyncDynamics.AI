// site-inbox — Cloudflare-Turnstile-Prüfung (Siteverify).
//
// Fail-closed: Ohne Secret wird die Einreichung abgelehnt (der Handler
// antwortet 503 und schreibt nichts). Netz- oder Antwortfehler zählen als
// „nicht bestanden“. Der Token wird nie gespeichert oder geloggt.

export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export interface TurnstileResult {
  success: boolean;
  /** Fehlercodes von Cloudflare oder lokal (`network-error`, `bad-response`). */
  errorCodes: string[];
  hostname: string | null;
}

export type TurnstileVerifier = (token: string, remoteIp: string, idempotencyKey: string | null) => Promise<TurnstileResult>;

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export function createTurnstileVerifier(secret: string, fetchImpl: FetchLike = fetch): TurnstileVerifier {
  return async (token, remoteIp, idempotencyKey) => {
    if (!secret) return { success: false, errorCodes: ['missing-input-secret'], hostname: null };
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
      return { success: false, errorCodes: ['network-error'], hostname: null };
    }
    if (!res.ok) return { success: false, errorCodes: [`http-${res.status}`], hostname: null };
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      return { success: false, errorCodes: ['bad-response'], hostname: null };
    }
    const b = (body ?? {}) as { success?: unknown; 'error-codes'?: unknown; hostname?: unknown };
    return {
      success: b.success === true,
      errorCodes: Array.isArray(b['error-codes']) ? b['error-codes'].filter((c): c is string => typeof c === 'string') : [],
      hostname: typeof b.hostname === 'string' ? b.hostname : null,
    };
  };
}
