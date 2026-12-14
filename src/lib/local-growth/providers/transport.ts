// HTTP-Transport für Provider-Adapter — `fetch`-kompatibel und INJIZIERT.
//
// Der Adapter ruft nie das globale `fetch` selbst auf. Die Edge Function (S-3)
// übergibt `fetch`, Tests übergeben einen Mock-Transport.

export interface TransportRequestInit {
  method: 'POST';
  headers: Record<string, string>;
  body: string;
  signal: AbortSignal;
}

export interface TransportResponse {
  status: number;
  json(): Promise<unknown>;
}

/** Teilmenge von `typeof fetch`; `globalThis.fetch` ist zuweisbar. */
export type HttpTransport = (url: string, init: TransportRequestInit) => Promise<TransportResponse>;

export interface RetryPolicy {
  /** Zeitlimit je Versuch in ms (AbortController). */
  timeoutMs: number;
  /** Zusätzliche Versuche nach dem ersten (nur bei 429, 5xx, Netzfehler). */
  maxRetries: number;
  /** Basis für exponentiellen Backoff in ms (base, 2·base, 4·base …). */
  backoffBaseMs: number;
}

export type AttemptOutcome =
  | { kind: 'response'; status: number; body: unknown; bodyParsed: boolean }
  | { kind: 'timeout' }
  | { kind: 'network'; message: string };

/** Wiederholbar: 429, 5xx, Netzfehler. Nie: 4xx-Validierungsfehler, Timeout (Request evtl. verarbeitet und berechnet). */
export function isRetryable(outcome: AttemptOutcome): boolean {
  if (outcome.kind === 'network') return true;
  if (outcome.kind === 'timeout') return false;
  return outcome.status === 429 || outcome.status >= 500;
}

export function backoffDelayMs(policy: RetryPolicy, retryIndex: number): number {
  return policy.backoffBaseMs * 2 ** retryIndex;
}

/** Ein einzelner Versuch mit Zeitlimit. Wirft nie; Fehler werden als Ergebnis geliefert. */
export async function attemptRequest(
  transport: HttpTransport,
  url: string,
  init: Omit<TransportRequestInit, 'signal'>,
  timeoutMs: number,
): Promise<AttemptOutcome> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const res = await transport(url, { ...init, signal: controller.signal });
    let body: unknown = null;
    let bodyParsed = true;
    try {
      body = await res.json();
    } catch {
      bodyParsed = false;
    }
    if (timedOut) return { kind: 'timeout' };
    return { kind: 'response', status: res.status, body, bodyParsed };
  } catch (err) {
    if (timedOut) return { kind: 'timeout' };
    // Fehlermeldung ohne Request-Details (keine Header/Zugangsdaten).
    const message = err instanceof Error ? err.name : 'Unbekannter Netzfehler';
    return { kind: 'network', message };
  } finally {
    clearTimeout(timer);
  }
}

/** Einfache Drossel: Mindestabstand zwischen Request-Starts (serialisiert). */
export class RequestThrottle {
  private lastStart: number | null = null;
  private chain: Promise<void> = Promise.resolve();

  constructor(
    private readonly minIntervalMs: number,
    private readonly now: () => number,
    private readonly sleep: (ms: number) => Promise<void>,
  ) {}

  acquire(): Promise<void> {
    const next = this.chain.then(async () => {
      if (this.lastStart !== null && this.minIntervalMs > 0) {
        const wait = this.lastStart + this.minIntervalMs - this.now();
        if (wait > 0) await this.sleep(wait);
      }
      this.lastStart = this.now();
    });
    this.chain = next.catch(() => undefined);
    return next;
  }
}

export const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
