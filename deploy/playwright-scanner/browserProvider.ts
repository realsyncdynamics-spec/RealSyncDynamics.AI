// Browserprovider des Executors (SYNC Browser, AP-02).
//
// `local`:       Chromium auf diesem Server (bisheriges Verhalten, Standard).
// `browserless`: Je Sitzung ein eigener Remote-Browser bei Browserless,
//                verbunden per CDP. Nur dieser Provider kann eine Live-Ansicht
//                (Viewer-Link) für die Einbettung im Dashboard erzeugen.
//
// Fail-closed: Ist `BROWSER_PROVIDER=browserless` gesetzt, aber Token oder Host
// fehlen oder der Host ist nicht freigegeben, startet keine Sitzung. Es gibt
// keinen stillen Rückfall auf `local` — sonst liefe eine Sitzung unbemerkt an
// einem anderen Ort als konfiguriert.
//
// Geheimnisse: Token und Viewer-Links werden nie geloggt und nie in
// Fehlermeldungen übernommen. Ein interaktiver Viewer-Link ist ein
// Zugangsdatum (Browserless-Doku „Embedding live URL“).

import { chromium, type Browser, type Page } from 'playwright';

export type BrowserProviderConfig =
  | { kind: 'local' }
  | { kind: 'browserless'; host: string; token: string };

/**
 * Freigegebene Browserless-Hosts. Nur die europäischen Standorte London und
 * Amsterdam; San Francisco ist bewusst nicht enthalten. Ob Browserless dort
 * vollständig in der EU verarbeitet, ist vor Produktivnutzung vertraglich zu
 * prüfen (AP-06 Datenflussübersicht).
 */
export const BROWSERLESS_ALLOWED_HOSTS: readonly string[] = [
  'production-ams.browserless.io',
  'production-lon.browserless.io',
];

/** Obergrenze für die Gültigkeit eines Viewer-Links. */
export const MAX_LIVE_VIEW_TIMEOUT_MS = 15 * 60 * 1000;

export class BrowserProviderError extends Error {}

export function parseProviderConfig(env: Record<string, string | undefined>): BrowserProviderConfig {
  const kind = (env.BROWSER_PROVIDER ?? 'local').trim().toLowerCase();
  if (kind === '' || kind === 'local') return { kind: 'local' };
  if (kind !== 'browserless') throw new BrowserProviderError('BROWSER_PROVIDER_UNKNOWN');

  const token = (env.BROWSERLESS_TOKEN ?? '').trim();
  const host = (env.BROWSERLESS_HOST ?? '').trim().toLowerCase();
  if (!token) throw new BrowserProviderError('BROWSER_PROVIDER_MISCONFIGURED');
  if (!BROWSERLESS_ALLOWED_HOSTS.includes(host)) throw new BrowserProviderError('BROWSER_PROVIDER_HOST_NOT_ALLOWED');
  return { kind: 'browserless', host, token };
}

/** CDP-Endpunkt für eine Remote-Sitzung. Enthält das Token — nie loggen. */
export function browserlessEndpoint(
  config: Extract<BrowserProviderConfig, { kind: 'browserless' }>,
  sessionTimeoutMs: number,
): string {
  const url = new URL(`wss://${config.host}`);
  url.searchParams.set('token', config.token);
  url.searchParams.set('timeout', String(Math.max(1, Math.floor(sessionTimeoutMs))));
  return url.toString();
}

/** Öffnet einen eigenen Remote-Browser für genau eine Sitzung. */
export async function connectRemoteBrowser(
  config: Extract<BrowserProviderConfig, { kind: 'browserless' }>,
  sessionTimeoutMs: number,
): Promise<Browser> {
  try {
    return await chromium.connectOverCDP(browserlessEndpoint(config, sessionTimeoutMs), { timeout: 30_000 });
  } catch {
    // Fehlertext kann den Endpunkt samt Token enthalten.
    throw new BrowserProviderError('BROWSER_PROVIDER_UNREACHABLE');
  }
}

export interface LiveView {
  url: string;
  interactable: boolean;
  expiresInMs: number;
}

/**
 * Erzeugt einen Viewer-Link für die Seite einer Browserless-Sitzung über den
 * CDP-Befehl `Browserless.liveURL`. `interactable` wird von Browserless
 * serverseitig erzwungen; ein read-only Link lässt keine Eingaben zu.
 */
export async function createLiveView(
  page: Page,
  options: { interactable: boolean; timeoutMs: number },
): Promise<LiveView> {
  const timeout = Math.min(Math.max(Math.floor(options.timeoutMs), 60_000), MAX_LIVE_VIEW_TIMEOUT_MS);
  const cdp = await page.context().newCDPSession(page);
  try {
    // Browserless-eigener CDP-Befehl, nicht im Playwright-Typenkatalog.
    const send = cdp.send.bind(cdp) as unknown as (
      method: string,
      params: Record<string, unknown>,
    ) => Promise<{ liveURL?: string; error?: string }>;
    const result = await send('Browserless.liveURL', { timeout, interactable: options.interactable });
    if (!result?.liveURL || result.error) throw new BrowserProviderError('LIVE_VIEW_FAILED');
    return { url: result.liveURL, interactable: options.interactable, expiresInMs: timeout };
  } catch (error) {
    if (error instanceof BrowserProviderError) throw error;
    throw new BrowserProviderError('LIVE_VIEW_FAILED');
  } finally {
    await cdp.detach().catch(() => undefined);
  }
}
