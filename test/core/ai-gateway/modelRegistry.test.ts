import { describe, it, expect, vi } from 'vitest';
import {
  classifyHealthError,
  discoverLocalModels,
  isLocalProviderId,
  type LocalProviderSource,
} from '../../../src/core/ai-gateway/modelRegistry';
import { OllamaAdapter } from '../../../src/core/ai-gateway/providers/ollamaAdapter';
import type { AiProviderHealth, ProviderId } from '../../../src/core/ai-gateway/types';

const NOW = () => new Date('2026-12-01T22:00:00.000Z');

function stub(id: ProviderId, health: () => Promise<AiProviderHealth>) {
  return { id, health: vi.fn(health) };
}

describe('modelRegistry – lokale Provider', () => {
  it('kennt nur ollama und lm_studio als lokal', () => {
    expect(isLocalProviderId('ollama')).toBe(true);
    expect(isLocalProviderId('lm_studio')).toBe(true);
    expect(isLocalProviderId('anthropic')).toBe(false);
    expect(isLocalProviderId('openai')).toBe(false);
  });

  it('listet Modelle eines erreichbaren Providers als AVAILABLE, unbekannte Felder bleiben null', async () => {
    const adapter = stub('ollama', async () => ({ ok: true, models: ['qwen2.5:7b', 'llama3.1:8b', 'llama3.1:8b', ' '] }));
    const snap = await discoverLocalModels([{ id: 'ollama', configured: true, adapter }], { now: NOW });

    expect(snap.checked_at).toBe('2026-12-01T22:00:00.000Z');
    expect(snap.providers).toEqual([
      expect.objectContaining({ provider_id: 'ollama', locality: 'local', status: 'AVAILABLE', model_count: 2, reason: null }),
    ]);
    expect(snap.models.map((m) => m.model_id)).toEqual(['llama3.1:8b', 'qwen2.5:7b']);
    for (const m of snap.models) {
      expect(m.status).toBe('AVAILABLE');
      expect(m.context_limit).toBeNull();
      expect(m.supports_tools).toBeNull();
      expect(m.license).toBeNull();
      expect(m.price_source).toBeNull();
      expect(m.cost_model).toBe('operator_infrastructure');
    }
  });

  it('ruft Cloud-Provider nie auf und führt sie als DISABLED', async () => {
    const cloud = stub('anthropic', async () => ({ ok: true, models: ['should-not-appear'] }));
    const snap = await discoverLocalModels(
      [{ id: 'anthropic', configured: true, adapter: cloud } as LocalProviderSource],
      { now: NOW },
    );
    expect(cloud.health).not.toHaveBeenCalled();
    expect(snap.providers[0]).toMatchObject({ provider_id: 'anthropic', locality: 'cloud', status: 'DISABLED', reason: 'cloud_provider_excluded' });
    expect(snap.models).toHaveLength(0);
  });

  it('markiert fehlende Konfiguration als UNCONFIGURED ohne Netzaufruf', async () => {
    const adapter = stub('lm_studio', async () => ({ ok: true, models: ['x'] }));
    const snap = await discoverLocalModels([{ id: 'lm_studio', configured: false, adapter }], { now: NOW });
    expect(adapter.health).not.toHaveBeenCalled();
    expect(snap.providers[0].status).toBe('UNCONFIGURED');
  });

  it('erkennt einen Adapter mit falscher ID als UNVERIFIED', async () => {
    const adapter = stub('lm_studio', async () => ({ ok: true, models: ['x'] }));
    const snap = await discoverLocalModels([{ id: 'ollama', configured: true, adapter }], { now: NOW });
    expect(adapter.health).not.toHaveBeenCalled();
    expect(snap.providers[0]).toMatchObject({ status: 'UNVERIFIED', reason: 'adapter_id_mismatch' });
  });

  it('meldet DEGRADED, wenn der Provider erreichbar ist, aber keine Modelle geladen hat', async () => {
    const adapter = stub('ollama', async () => ({ ok: true, models: [] }));
    const snap = await discoverLocalModels([{ id: 'ollama', configured: true, adapter }], { now: NOW });
    expect(snap.providers[0]).toMatchObject({ status: 'DEGRADED', reason: 'no_models_loaded', model_count: 0 });
  });

  it('bricht nach dem Timeout ab und meldet OFFLINE', async () => {
    const adapter = stub('ollama', () => new Promise<AiProviderHealth>(() => {}));
    const snap = await discoverLocalModels([{ id: 'ollama', configured: true, adapter }], { timeoutMs: 20, now: NOW });
    expect(snap.providers[0].status).toBe('OFFLINE');
    expect(snap.providers[0].reason).toContain('timeout');
  });

  it('fängt geworfene Fehler aus health() ab', async () => {
    const adapter = stub('lm_studio', async () => {
      throw new Error('ECONNREFUSED');
    });
    const snap = await discoverLocalModels([{ id: 'lm_studio', configured: true, adapter }], { now: NOW });
    expect(snap.providers[0]).toMatchObject({ status: 'OFFLINE', reason: 'ECONNREFUSED' });
  });

  it('ordnet HTTP-Fehler den Registry-Status zu', () => {
    expect(classifyHealthError('Ollama HTTP 401')).toBe('UNAUTHORIZED');
    expect(classifyHealthError('HTTP 403')).toBe('UNAUTHORIZED');
    expect(classifyHealthError('HTTP 429')).toBe('RATE_LIMITED');
    expect(classifyHealthError('HTTP 503')).toBe('DEGRADED');
    expect(classifyHealthError('fetch failed')).toBe('OFFLINE');
    expect(classifyHealthError(undefined)).toBe('OFFLINE');
  });

  it('arbeitet mit dem echten OllamaAdapter und nutzt nur /api/tags', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ models: [{ name: 'gemma2:9b' }] }), { status: 200 }),
    ) as unknown as typeof fetch;
    const adapter = new OllamaAdapter({ model: 'gemma2:9b', fetchImpl });
    const snap = await discoverLocalModels([{ id: 'ollama', configured: true, adapter }], { now: NOW });

    expect(snap.models.map((m) => m.model_id)).toEqual(['gemma2:9b']);
    const calls = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls).toHaveLength(1);
    expect(String(calls[0][0])).toMatch(/\/api\/tags$/);
  });
});
