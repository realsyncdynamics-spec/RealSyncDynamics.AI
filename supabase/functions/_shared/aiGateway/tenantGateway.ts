// Gemeinsamer Zugang für Edge Functions, die KI-Aufrufe für einen bereits
// geprüften Mandanten über den ai-gateway schicken (M1 CP-03), statt einen
// LLM-Provider direkt aufzurufen. Damit gelten für sie dieselben Kontrollen
// wie für jeden Gateway-Aufruf: PDP, Evidence (ai_evidence_events),
// Kontingentsperre, Buchung (usage_events), Rate-Limit, EU-lokaler Provider.
//
// Zwei Zugänge — beide vorhandene Pfade des Gateways, kein neuer:
//   - Nutzerkontext: der Nutzer-JWT des Aufrufers wird durchgereicht
//     (wie classify-document). Der Gateway prüft Identität und
//     Mitgliedschaft selbst noch einmal (requireAuthAndTenant).
//   - Kein Nutzer (Cron): Service-Pfad über internalGatewayConfig mit
//     signierter Tenant-Bestätigung (MP-0). Fehlen die Secrets, lehnt der
//     Gateway mandantengebundene Aufrufe ab — kein Rückfall auf einen
//     Direktaufruf.
//
// Keine Deno-/jsr-Importe: `env` wird injiziert (vitest-importierbar).

import { AiGatewayEdgeClient, type EdgeClientConfig } from './edgeClient.ts';
import { internalGatewayConfig } from './internalClient.ts';

export type TenantGatewayAccess =
  | { kind: 'user'; authToken: string }
  | { kind: 'service'; caller: string };

export type TenantGatewayClient =
  | { ok: true; client: AiGatewayEdgeClient }
  | { ok: false; code: 'AI_GATEWAY_NOT_CONFIGURED' | 'AI_GATEWAY_UNAUTHORIZED'; missing: string[] };

/** Bearer-Token aus dem Authorization-Header; '' wenn keiner vorhanden. */
export function bearerToken(headers: Headers): string {
  const raw = headers.get('Authorization') ?? headers.get('authorization') ?? '';
  return raw.startsWith('Bearer ') ? raw.slice(7).trim() : '';
}

export function tenantGatewayClient(
  access: TenantGatewayAccess,
  env: (name: string) => string | undefined,
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): TenantGatewayClient {
  const extra: Pick<EdgeClientConfig, 'fetchImpl' | 'timeoutMs'> = {
    ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
    ...(opts.timeoutMs ? { timeoutMs: opts.timeoutMs } : {}),
  };

  if (access.kind === 'user') {
    if (!access.authToken) return { ok: false, code: 'AI_GATEWAY_UNAUTHORIZED', missing: ['user session'] };
    const supabaseUrl = env('SUPABASE_URL');
    const apiKey = env('SUPABASE_ANON_KEY');
    const missing = [
      !supabaseUrl ? 'SUPABASE_URL' : null,
      !apiKey ? 'SUPABASE_ANON_KEY' : null,
    ].filter((x): x is string => x !== null);
    if (missing.length > 0) return { ok: false, code: 'AI_GATEWAY_NOT_CONFIGURED', missing };
    // Kein internalKey: Nutzerpfad, der Gateway autorisiert über den JWT.
    return { ok: true, client: new AiGatewayEdgeClient({ supabaseUrl: supabaseUrl!, apiKey: apiKey!, authToken: access.authToken, ...extra }) };
  }

  const cfg = internalGatewayConfig(access.caller, env);
  if (!cfg.ok) return { ok: false, code: 'AI_GATEWAY_NOT_CONFIGURED', missing: cfg.missing };
  return { ok: true, client: new AiGatewayEdgeClient({ ...cfg.config, ...extra }) };
}
