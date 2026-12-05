import { afterEach, describe, expect, it, vi } from 'vitest';
import { refinePrompt, stripFence } from '@/src/features/prompt-maker/aiRefine';
import { copyText, makeTxtBlob, promptFileName } from '@/src/features/prompt-maker/textExport';
import { AiGatewayEdgeError } from '@/src/core/ai-gateway/edgeClient';

const base = { prompt: 'VIDEO-PROMPT\n[OFFEN: Slogan]', instruction: 'Kürzer', format: 'video' as const, promptLanguage: 'de' as const, tenantId: 't-1' };

function client(impl: (req: Record<string, unknown>) => Promise<unknown>) {
  return { client: { generate: vi.fn(impl) } } as never;
}

describe('Prompt Maker · KI-Verfeinerung über das AI-Gateway', () => {
  afterEach(() => vi.useRealTimers());

  it('Erfolg liefert den Text; Mandant, Feature und Datenregel werden gesendet', async () => {
    const deps = client(async () => ({ provider: 'ollama', model: 'm', profile: 'quality-local', output: '```\nNEU\n```', trace_id: 'x', latency_ms: 1 }));
    const outcome = await refinePrompt(base, deps);
    expect(outcome).toEqual({ ok: true, text: 'NEU', provider: 'ollama', model: 'm' });
    const req = (deps as unknown as { client: { generate: ReturnType<typeof vi.fn> } }).client.generate.mock.calls[0][0];
    expect(req.tenant_id).toBe('t-1');
    expect(req.feature).toBe('prompt_maker_refine');
    expect(req.model_profile).toBe('quality-local');
    expect(req.system_prompt).toContain('[OFFEN: …]');
    expect(req.input).toContain('<anweisung>\nKürzer\n</anweisung>');
  });

  it('ohne Workspace wird nichts gesendet', async () => {
    const deps = client(async () => ({}));
    const outcome = await refinePrompt({ ...base, tenantId: null }, deps);
    expect(outcome).toMatchObject({ ok: false, reason: 'unavailable' });
    expect((deps as unknown as { client: { generate: ReturnType<typeof vi.fn> } }).client.generate).not.toHaveBeenCalled();
  });

  it('Gateway-Fehler ist nie ein Erfolg (Kontingent, Policy, kein Provider)', async () => {
    for (const [code, reason] of [['QUOTA_EXCEEDED', 'unavailable'], ['POLICY_BLOCKED', 'error'], ['NO_PROVIDER', 'unavailable']] as const) {
      const outcome = await refinePrompt(base, client(async () => { throw new AiGatewayEdgeError(403, code, 'x'); }));
      expect(outcome).toMatchObject({ ok: false, reason });
    }
  });

  it('leere Modellausgabe ist ein Fehler', async () => {
    const outcome = await refinePrompt(base, client(async () => ({ provider: 'ollama', model: 'm', profile: 'quality-local', output: '   ', trace_id: 'x', latency_ms: 1 })));
    expect(outcome).toMatchObject({ ok: false, reason: 'error' });
  });

  it('Abbruch durch den Nutzer beendet sofort', async () => {
    const controller = new AbortController();
    const pending = refinePrompt({ ...base, signal: controller.signal }, client(() => new Promise(() => {})));
    controller.abort();
    await expect(pending).resolves.toMatchObject({ ok: false, reason: 'aborted' });
  });

  it('Zeitüberschreitung meldet timeout', async () => {
    vi.useFakeTimers();
    const pending = refinePrompt({ ...base, timeoutMs: 1000 }, client(() => new Promise(() => {})));
    await vi.advanceTimersByTimeAsync(2500);
    await expect(pending).resolves.toMatchObject({ ok: false, reason: 'timeout' });
  });

  it('stripFence lässt normalen Text unverändert', () => {
    expect(stripFence('  Text  ')).toBe('Text');
  });
});

describe('Prompt Maker · Export', () => {
  it('TXT ist UTF-8 mit BOM und erhält Umlaute', async () => {
    const blob = makeTxtBlob('Größe „Übersicht“ – ß');
    expect(blob.type).toBe('text/plain;charset=utf-8');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder('utf-8').decode(bytes.slice(3))).toBe('Größe „Übersicht“ – ß');
  });

  it('Dateiname nach Format und Datum', () => {
    expect(promptFileName('landing', new Date('2026-12-02T10:00:00Z'))).toBe('prompt-landingpage-2026-12-02.txt');
  });

  it('Kopieren: Clipboard-API, bei Fehler ehrlicher Rückgabewert', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await expect(copyText('abc')).resolves.toBe(true);
    writeText.mockRejectedValueOnce(new Error('denied'));
    const exec = vi.fn().mockReturnValue(false);
    Object.defineProperty(document, 'execCommand', { value: exec, configurable: true });
    await expect(copyText('abc')).resolves.toBe(false);
  });
});
