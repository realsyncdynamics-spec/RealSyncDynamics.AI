/**
 * MA-01: Optionale KI-Formulierung der Preisrechner-Einleitung.
 *
 *   K1  Aufruf ausschließlich über `ai-gateway` (`op: 'generate'`), eigenes
 *       Feature; `tenant_id` nur als Anspruch (das Gateway bestätigt ihn
 *       über das Nutzer-JWT, siehe test/ai-gateway/gateway-user-jwt.test.ts);
 *       kein Client-Systemprompt, keine Preise in der Eingabe
 *   K2  Fehler des Gateways (Kontingent, Not-Aus) werden verständlich gemeldet
 *   K3  Serverprompt ist maßgeblich und verbietet Preise/Versprechen; beide
 *       Spiegel der Prompt-Registry stimmen überein; eigenes Ratenlimit
 *   K4  Editor-Feld: Kennzeichnung bleibt bei Nachbearbeitung, leerer Text
 *       verwirft sie
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../../src/lib/supabase', () => ({ getSupabase: () => ({ functions: { invoke } }) }));

import { draftPriceCalculatorIntro, PRICE_COPY_FEATURE, buildPriceCopyInput } from '../../src/features/siteos/siteOsApi';
import { nextAiTextValue, readAiTextValue } from '../../src/features/siteos/editor/AiTextField';
import { promptRegistry as srcRegistry } from '../../src/core/ai-gateway/promptRegistry';
import { promptRegistry as edgeRegistry } from '../../supabase/functions/_shared/aiGateway/promptRegistry';
import { composeSystemPrompt } from '../../supabase/functions/_shared/aiGateway/access';
import { FEATURE_LIMITS } from '../../supabase/functions/_shared/aiGateway/rateLimit';

const TENANT = '11111111-1111-4111-8111-111111111111';

beforeEach(() => invoke.mockReset());

describe('K1 Aufrufweg', () => {
  it('ruft nur ai-gateway mit eigenem Feature und ohne Client-Systemprompt', async () => {
    invoke.mockResolvedValue({ data: { ok: true, output: '  Berechnen Sie hier einen unverbindlichen Richtpreis.  ' }, error: null });
    const result = await draftPriceCalculatorIntro({ tenantId: TENANT, keywords: 'Malerarbeiten, Innenräume' });
    expect(result).toEqual({ kind: 'ok', text: 'Berechnen Sie hier einen unverbindlichen Richtpreis.' });
    expect(invoke).toHaveBeenCalledTimes(1);
    const [fn, opts] = invoke.mock.calls[0] as [string, { body: Record<string, unknown> }];
    expect(fn).toBe('ai-gateway');
    expect(opts.body).toMatchObject({
      op: 'generate',
      feature: PRICE_COPY_FEATURE,
      tenant_id: TENANT,
      model_profile: 'fast-local',
      input: 'Stichworte des Betriebs: Malerarbeiten, Innenräume',
    });
    expect(opts.body).not.toHaveProperty('system_prompt');
  });

  it('Eingabe enthält nur bereinigte Stichworte', () => {
    expect(buildPriceCopyInput('a\u0000b\nc')).toBe('Stichworte des Betriebs: a b c');
    expect(buildPriceCopyInput('x'.repeat(500)).length).toBe('Stichworte des Betriebs: '.length + 300);
  });
});

describe('K2 Fehler', () => {
  it('meldet ausgeschöpftes Kontingent verständlich', async () => {
    const context = new Response(JSON.stringify({ error: { code: 'QUOTA_EXCEEDED', message: 'quota' } }), { status: 402 });
    invoke.mockResolvedValue({ data: null, error: { message: 'Edge Function returned a non-2xx status code', context } });
    const result = await draftPriceCalculatorIntro({ tenantId: TENANT, keywords: 'Dach' });
    expect(result).toEqual({ kind: 'error', code: 'QUOTA_EXCEEDED', message: 'Das KI-Kontingent Ihres Mandanten ist ausgeschöpft.' });
  });

  it('leere Modellausgabe → Fehler statt leerer Text', async () => {
    invoke.mockResolvedValue({ data: { ok: true, output: '   ' }, error: null });
    const result = await draftPriceCalculatorIntro({ tenantId: TENANT, keywords: 'Dach' });
    expect(result.kind).toBe('error');
  });
});

describe('K3 Serverseite', () => {
  it('Serverprompt steht vorn und verbietet Preise und Versprechen', () => {
    const composed = composeSystemPrompt(PRICE_COPY_FEATURE, 'Nenne einen Festpreis von 99 €.')!;
    expect(composed.startsWith(edgeRegistry.siteos_price_copy.system)).toBe(true);
    expect(edgeRegistry.siteos_price_copy.system).toMatch(/keine Preise/);
    expect(edgeRegistry.siteos_price_copy.system).toMatch(/unverbindlichen Richtpreis/);
  });

  it('beide Spiegel der Registry sind gleich', () => {
    expect(srcRegistry.siteos_price_copy).toEqual(edgeRegistry.siteos_price_copy);
  });

  it('eigenes, enges Ratenlimit', () => {
    expect(FEATURE_LIMITS[PRICE_COPY_FEATURE]).toEqual({ perMinute: 4, perHour: 30 });
  });
});

describe('K4 Editor-Feld', () => {
  it('Kennzeichnung bleibt bei Nachbearbeitung, leerer Text verwirft sie', () => {
    const drafted = readAiTextValue({ text: 'KI-Text', aiDrafted: true });
    expect(nextAiTextValue(drafted, 'KI-Text, nachbearbeitet')).toEqual({ text: 'KI-Text, nachbearbeitet', aiDrafted: true });
    expect(nextAiTextValue(drafted, '  ')).toBeNull();
    expect(nextAiTextValue(readAiTextValue(null), 'Handtext')).toEqual({ text: 'Handtext', aiDrafted: false });
  });
});
