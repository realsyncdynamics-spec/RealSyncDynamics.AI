// Model Registry — lokale Provider (V5.0 Phase 3, Owner-Entscheidung D1 vom 01.12.2026)
//
// Ermittelt verfügbare Modelle ausschließlich über die vorhandenen lokalen
// Adapter (`OllamaAdapter`, `LMStudioAdapter`) und deren `health()`-Aufruf.
// Es gibt bewusst KEINEN Cloud-Pfad: die Entscheidung vom 26.09. („Cloud-Kette
// in keinem Pfad“) gilt weiter. Cloud-Provider-IDs werden zur Laufzeit
// abgewiesen und als DISABLED geführt, nie abgefragt.
//
// Grundsätze:
// - Discovery löst keine Generierung aus (keine kostenpflichtigen Health Checks).
// - Nicht verifizierte Felder bleiben `null` (unbekannt), nichts wird erfunden.
// - Lokale Inferenz ist nicht „kostenlos“: Kostenmodell = Betreiber-Infrastruktur.
// - Jeder Discovery-Aufruf ist zeitlich begrenzt (Timeout je Provider).

import type { AiProviderAdapter, AiProviderHealth, ProviderId } from './types';

export type LocalProviderId = Extract<ProviderId, 'ollama' | 'lm_studio'>;

export const LOCAL_PROVIDER_IDS: readonly LocalProviderId[] = ['ollama', 'lm_studio'];

export type RegistryStatus =
  | 'AVAILABLE'
  | 'UNCONFIGURED'
  | 'UNAUTHORIZED'
  | 'OFFLINE'
  | 'RATE_LIMITED'
  | 'DEGRADED'
  | 'DISABLED'
  | 'DEPRECATED'
  | 'UNVERIFIED';

export interface LocalProviderSource {
  id: ProviderId;
  /** false, wenn für den Provider keine Basis-URL/Konfiguration vorliegt. */
  configured: boolean;
  /** Nur `health()` wird verwendet. */
  adapter?: Pick<AiProviderAdapter, 'id' | 'health'>;
}

export interface ProviderRegistryEntry {
  provider_id: ProviderId;
  locality: 'local' | 'cloud';
  status: RegistryStatus;
  /** Kurzer, secrets-freier Grund für den Status. */
  reason: string | null;
  model_count: number;
  checked_at: string;
}

export interface ModelRegistryEntry {
  provider_id: LocalProviderId;
  /** Tatsächliche Modell-ID, wie vom Provider gemeldet. */
  model_id: string;
  display_name: string;
  locality: 'local';
  status: RegistryStatus;
  /** Unbekannt, solange nicht verifiziert. */
  context_limit: number | null;
  output_limit: number | null;
  supports_tools: boolean | null;
  supports_structured_output: boolean | null;
  supports_streaming: boolean | null;
  license: string | null;
  /** Kein Listenpreis: Kosten entstehen beim Betreiber (Hardware, Strom). */
  cost_model: 'operator_infrastructure';
  price_source: null;
  checked_at: string;
}

export interface ModelRegistrySnapshot {
  checked_at: string;
  providers: ProviderRegistryEntry[];
  models: ModelRegistryEntry[];
}

export interface DiscoverOptions {
  /** Maximale Wartezeit je Provider in ms (Standard 3000). */
  timeoutMs?: number;
  now?: () => Date;
}

const DEFAULT_TIMEOUT_MS = 3000;

export function isLocalProviderId(id: ProviderId): id is LocalProviderId {
  return (LOCAL_PROVIDER_IDS as readonly string[]).includes(id);
}

/** Ordnet eine fehlgeschlagene Health-Antwort einem Registry-Status zu. */
export function classifyHealthError(error: string | undefined): RegistryStatus {
  const msg = (error ?? '').toLowerCase();
  const http = /http\s*(\d{3})/.exec(msg);
  const code = http ? Number(http[1]) : null;
  if (code === 401 || code === 403) return 'UNAUTHORIZED';
  if (code === 429) return 'RATE_LIMITED';
  if (code !== null && code >= 500) return 'DEGRADED';
  // Netzwerkfehler, Timeout und sonstige Fehler: Provider nicht erreichbar.
  return 'OFFLINE';
}

async function healthWithTimeout(
  adapter: Pick<AiProviderAdapter, 'health'>,
  timeoutMs: number,
): Promise<AiProviderHealth> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<AiProviderHealth>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, error: `timeout after ${timeoutMs}ms` }), timeoutMs);
  });
  try {
    return await Promise.race([
      adapter.health().catch((err: unknown) => ({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      })),
      timeout,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function uniqueSorted(ids: readonly string[] | undefined): string[] {
  return Array.from(new Set((ids ?? []).map((m) => m.trim()).filter(Boolean))).sort();
}

/**
 * Fragt die übergebenen lokalen Provider parallel ab und liefert einen
 * Registry-Snapshot. Cloud-Provider werden nie aufgerufen.
 */
export async function discoverLocalModels(
  sources: readonly LocalProviderSource[],
  options: DiscoverOptions = {},
): Promise<ModelRegistrySnapshot> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const checkedAt = (options.now?.() ?? new Date()).toISOString();

  const results = await Promise.all(
    sources.map(async (source) => {
      const base = { provider_id: source.id, checked_at: checkedAt } as const;

      if (!isLocalProviderId(source.id)) {
        return {
          provider: {
            ...base,
            locality: 'cloud' as const,
            status: 'DISABLED' as const,
            reason: 'cloud_provider_excluded',
            model_count: 0,
          },
          models: [] as ModelRegistryEntry[],
        };
      }

      if (!source.configured || !source.adapter) {
        return {
          provider: {
            ...base,
            locality: 'local' as const,
            status: 'UNCONFIGURED' as const,
            reason: 'not_configured',
            model_count: 0,
          },
          models: [] as ModelRegistryEntry[],
        };
      }

      if (source.adapter.id !== source.id) {
        return {
          provider: {
            ...base,
            locality: 'local' as const,
            status: 'UNVERIFIED' as const,
            reason: 'adapter_id_mismatch',
            model_count: 0,
          },
          models: [] as ModelRegistryEntry[],
        };
      }

      const health = await healthWithTimeout(source.adapter, timeoutMs);
      if (!health.ok) {
        return {
          provider: {
            ...base,
            locality: 'local' as const,
            status: classifyHealthError(health.error),
            reason: health.error ?? 'health_failed',
            model_count: 0,
          },
          models: [] as ModelRegistryEntry[],
        };
      }

      const providerId = source.id;
      const modelIds = uniqueSorted(health.models);
      const models: ModelRegistryEntry[] = modelIds.map((modelId) => ({
        provider_id: providerId,
        model_id: modelId,
        display_name: modelId,
        locality: 'local',
        status: 'AVAILABLE',
        context_limit: null,
        output_limit: null,
        supports_tools: null,
        supports_structured_output: null,
        supports_streaming: null,
        license: null,
        cost_model: 'operator_infrastructure',
        price_source: null,
        checked_at: checkedAt,
      }));

      return {
        provider: {
          ...base,
          locality: 'local' as const,
          status: models.length > 0 ? ('AVAILABLE' as const) : ('DEGRADED' as const),
          reason: models.length > 0 ? null : 'no_models_loaded',
          model_count: models.length,
        },
        models,
      };
    }),
  );

  return {
    checked_at: checkedAt,
    providers: results.map((r) => r.provider),
    models: results.flatMap((r) => r.models),
  };
}
