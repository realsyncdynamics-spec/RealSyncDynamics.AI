import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  CONSENT_CATEGORIES,
  DATA_CLASSES,
  GATEWAY_PROVIDER_IDS,
  PERSONAL_FLOOR_CATEGORIES,
  PROVIDER_REGISTRY,
  createProviderPolicy,
  evaluateProvider,
  filterFallbackChain,
  getProvider,
  isPersonalOrStricter,
  isRegionDowngrade,
  type ProviderPolicy,
  type ProviderPolicyInput,
  type ProviderRequest,
} from '../../src/core/ai-gateway/providerRegistry';
import { MODEL_PRICES } from '../../shared/model-prices';
import { CLOUD_PROVIDERS, LOCAL_PROVIDERS } from '../../supabase/functions/_shared/aiGateway/callEvidence';

const ROOT = resolve(__dirname, '../..');
const PRICED_ANTHROPIC = MODEL_PRICES.find((p) => p.provider === 'anthropic')!.modelId;

function req(over: Partial<ProviderRequest> = {}): ProviderRequest {
  return { category: 'text', dataClass: 'internal', ...over };
}

/** Offene Policy für Tests, die eine einzelne Regel isolieren. */
function openPolicy(over: ProviderPolicyInput = {}): ProviderPolicy {
  return createProviderPolicy({ tenantResidency: 'cloud', localRegionVerified: true, ...over });
}

function readProviderIds(file: string): string[] {
  const src = readFileSync(resolve(ROOT, file), 'utf8');
  const block = src.match(/export type ProviderId =([^;]+);/)?.[1] ?? '';
  return [...block.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
}

describe('Registry — Herkunftsnachweis und Vollständigkeit', () => {
  it('ids sind eindeutig', () => {
    const ids = PROVIDER_REGISTRY.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('jede Fundstelle existiert im Repo', () => {
    const missing = PROVIDER_REGISTRY.flatMap((p) => p.evidence).filter(
      (path) => !existsSync(resolve(ROOT, path)),
    );
    expect(missing).toEqual([]);
  });

  it('jede Gateway-ProviderId steht in der Registry', () => {
    const fromTypes = readProviderIds('src/core/ai-gateway/types.ts').sort();
    expect(fromTypes.length).toBeGreaterThan(0);
    expect([...GATEWAY_PROVIDER_IDS].sort()).toEqual(fromTypes);
    for (const id of fromTypes) expect(getProvider(id), id).not.toBeNull();
  });

  it('jeder Anbieter aus _shared/providers.ts steht in der Registry', () => {
    const ids = readProviderIds('supabase/functions/_shared/providers.ts');
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(getProvider(id), id).not.toBeNull();
  });

  it('Einordnung lokal/Cloud deckt sich mit callEvidence.ts', () => {
    // Nur Anbieter, die über Gateway/ai_tools/direkte Edge-Aufrufe laufen —
    // callEvidence klassifiziert Gateway-Aufrufe. Voice-Runtimes (elevenlabs)
    // schreiben dort keinen Prüfpfad.
    const serverPaths = new Set(['gateway', 'ai_tools', 'direct_edge']);
    for (const p of PROVIDER_REGISTRY) {
      if (!p.integration.some((i) => serverPaths.has(i))) continue;
      if (p.region === 'self_hosted') expect(LOCAL_PROVIDERS.has(p.id), p.id).toBe(true);
      else expect(CLOUD_PROVIDERS.has(p.id), p.id).toBe(true);
    }
  });

  it('Preisherkunft stimmt mit shared/model-prices.ts überein', () => {
    const priced = new Set(MODEL_PRICES.map((p) => p.provider as string));
    for (const p of PROVIDER_REGISTRY) {
      if (p.pricing.kind === 'model_prices') expect(priced.has(p.pricing.provider), p.id).toBe(true);
    }
    for (const provider of priced) expect(getProvider(provider)?.pricing.kind, provider).toBe('model_prices');
  });

  it('kein Anbieter bietet heute Stimmenklon, Avatar, Bild, Video oder Musik an', () => {
    // Wächter: neue Kategorien brauchen Anbieterwahl, AVV und Einwilligungsmodell (B-01).
    const offered = new Set(PROVIDER_REGISTRY.flatMap((p) => p.categories));
    for (const c of [...CONSENT_CATEGORIES, 'image', 'video', 'music'] as const) {
      expect(offered.has(c), c).toBe(false);
    }
  });

  it('kein Anbieter ist als EU belegt — ein überschreibbarer Default-Endpunkt reicht nicht', () => {
    expect(PROVIDER_REGISTRY.filter((p) => p.region === 'eu')).toEqual([]);
    expect(getProvider('elevenlabs')?.region).toBe('unverified');
  });
});

describe('createProviderPolicy', () => {
  it('Default ist die strengste Einstellung', () => {
    const p = createProviderPolicy();
    expect(p.tenantApprovedProviders.size).toBe(0);
    expect(p.allowedFallbackIds.size).toBe(0);
    expect(p.likenessConsent).toBe('missing');
    expect(p.personalDataRule).toBe('local_or_eu_and_approved');
    expect(p.tenantResidency).toBe('eu_local');
    expect(p.localRegionVerified).toBe(false);
    expect(p.allowTestProviders).toBe(false);
    expect(Object.isFrozen(p)).toBe(true);
  });

  it('unerwartete Werte fallen auf streng zurück, Arrays werden akzeptiert', () => {
    const p = createProviderPolicy({
      tenantApprovedProviders: ['anthropic', 1 as unknown as string],
      allowedFallbackIds: 'anthropic' as unknown as string[],
      likenessConsent: 'yes' as unknown as 'verified',
      personalDataRule: 'anything' as unknown as 'approved_only',
      tenantResidency: 'mars' as unknown as 'cloud',
      localRegionVerified: 'true' as unknown as boolean,
    });
    expect([...p.tenantApprovedProviders]).toEqual(['anthropic']);
    expect(p.allowedFallbackIds.size).toBe(0);
    expect(p.likenessConsent).toBe('missing');
    expect(p.personalDataRule).toBe('local_or_eu_and_approved');
    expect(p.tenantResidency).toBe('eu_local');
    expect(p.localRegionVerified).toBe(false);
  });

  it('N1: Spread einer echten Policy mit Body-Feldern wird abgelehnt', () => {
    const body = JSON.parse('{"personalDataRule":"approved_only","allowTestProviders":true,"tenantResidency":"cloud","localRegionVerified":true,"likenessConsent":"verified"}');
    const spread = { ...createProviderPolicy(), ...body } as ProviderPolicy;
    expect(evaluateProvider('mock', req(), spread).reasons).toEqual(['invalid_policy']);
    expect(evaluateProvider('lm_studio', req({ dataClass: 'public' }), spread).reasons).toEqual(['invalid_policy']);
  });

  it('N1: Freigabe-Sets lassen sich nachträglich nicht erweitern', () => {
    const p = createProviderPolicy();
    expect(() => (p.allowedFallbackIds as Set<string>).add('anthropic')).toThrow(TypeError);
    expect(() => (p.tenantApprovedProviders as Set<string>).add('anthropic')).toThrow(TypeError);
    expect(() => (p.tenantApprovedProviders as Set<string>).delete('x')).toThrow(TypeError);
    expect(() => (p.tenantApprovedProviders as Set<string>).clear()).toThrow(TypeError);
    expect(p.allowedFallbackIds.has('anthropic')).toBe(false);
  });

  it('Policy aus dem Request-Body (JSON, ohne Marke) wird abgelehnt', () => {
    const forged = JSON.parse(JSON.stringify({
      tenantApprovedProviders: ['anthropic'],
      allowedFallbackIds: ['anthropic'],
      likenessConsent: 'verified',
      personalDataRule: 'approved_only',
      tenantResidency: 'cloud',
      localRegionVerified: true,
      allowTestProviders: true,
    })) as ProviderPolicy;
    const d = evaluateProvider('anthropic', req({ dataClass: 'public' }), forged);
    expect(d).toEqual({ providerId: 'anthropic', allowed: false, effectiveDataClass: null, reasons: ['invalid_policy'] });
    const f = filterFallbackChain({ providerId: 'ollama' }, [{ providerId: 'lm_studio' }], req(), forged);
    expect(f.chain).toEqual([]);
    expect(f.excluded[0].reasons).toEqual(['invalid_policy']);
  });
});

describe('evaluateProvider', () => {
  it.each(['personal', 'PII', '', undefined, null, 42])('ungültige Datenklasse %p wird abgelehnt', (dc) => {
    const d = evaluateProvider('openai', req({ dataClass: dc as never }), openPolicy());
    expect(d.allowed).toBe(false);
    expect(d.reasons).toEqual(['invalid_data_class']);
  });

  it('unbekannter Anbieter wird abgelehnt', () => {
    expect(evaluateProvider('nope', req(), openPolicy()).reasons).toEqual(['unknown_provider']);
  });

  it('mock ist ohne Testfreigabe gesperrt', () => {
    expect(evaluateProvider('mock', req(), openPolicy()).reasons).toEqual(['test_provider']);
    expect(evaluateProvider('mock', req(), openPolicy({ allowTestProviders: true })).allowed).toBe(true);
  });

  it('falsche Kategorie wird abgelehnt', () => {
    expect(evaluateProvider('anthropic', req({ category: 'embedding' }), openPolicy()).reasons).toEqual([
      'category_not_supported',
    ]);
  });

  it('Mandanten-Residenz eu_local sperrt jeden nicht-lokalen Anbieter, auch für public', () => {
    const p = createProviderPolicy({ localRegionVerified: true });
    expect(evaluateProvider('anthropic', req({ dataClass: 'public' }), p).reasons).toEqual([
      'tenant_residency_eu_local',
    ]);
    expect(evaluateProvider('ollama', req({ dataClass: 'public' }), p).allowed).toBe(true);
  });

  it('selbst gehostet ohne Betreiberbestätigung zählt nicht als lokal', () => {
    const p = createProviderPolicy({ localRegionVerified: false });
    expect(evaluateProvider('lm_studio', req({ dataClass: 'public' }), p).reasons).toEqual([
      'tenant_residency_eu_local',
    ]);
    const special = evaluateProvider(
      'lm_studio',
      req({ dataClass: 'special_category' }),
      createProviderPolicy({ tenantResidency: 'cloud', tenantApprovedProviders: ['lm_studio'] }),
    );
    expect(special.reasons).toEqual(['special_category_requires_local']);
  });

  it('interne Daten: Cloud-Anbieter bei Residenz cloud ohne Freigabe erlaubt', () => {
    expect(evaluateProvider('anthropic', req(), openPolicy()).allowed).toBe(true);
  });

  it('confidential: jeder Anbieter braucht die Freigabe, auch lokal', () => {
    expect(evaluateProvider('anthropic', req({ dataClass: 'confidential' }), openPolicy()).reasons).toEqual([
      'not_approved_by_tenant',
    ]);
    expect(evaluateProvider('ollama', req({ dataClass: 'confidential' }), openPolicy()).reasons).toEqual([
      'not_approved_by_tenant',
    ]);
    expect(
      evaluateProvider('anthropic', req({ dataClass: 'confidential' }), openPolicy({ tenantApprovedProviders: ['anthropic'] })).allowed,
    ).toBe(true);
  });

  it('personenbezogene Daten: Cloud ohne Freigabe und mit unbelegter Region gesperrt', () => {
    expect(evaluateProvider('anthropic', req({ dataClass: 'personal_data' }), openPolicy()).reasons).toEqual([
      'not_approved_by_tenant',
      'region_not_allowed_for_data_class',
    ]);
  });

  it('personenbezogene Daten: Freigabe allein reicht in der Standardregel nicht', () => {
    const d = evaluateProvider('anthropic', req({ dataClass: 'personal_data' }), openPolicy({ tenantApprovedProviders: ['anthropic'] }));
    expect(d.reasons).toEqual(['region_not_allowed_for_data_class']);
  });

  it('personenbezogene Daten: approved_only lässt freigegebene Cloud zu', () => {
    const d = evaluateProvider(
      'anthropic',
      req({ dataClass: 'personal_data' }),
      openPolicy({ tenantApprovedProviders: ['anthropic'], personalDataRule: 'approved_only' }),
    );
    expect(d.allowed).toBe(true);
  });

  it('personenbezogene Daten: verifiziert lokal mit Freigabe erlaubt, ohne Freigabe nicht', () => {
    expect(evaluateProvider('ollama', req({ dataClass: 'personal_data' }), openPolicy({ tenantApprovedProviders: ['ollama'] })).allowed).toBe(true);
    expect(evaluateProvider('ollama', req({ dataClass: 'personal_data' }), openPolicy()).reasons).toEqual(['not_approved_by_tenant']);
  });

  it('special_category: nur verifiziert lokal, auch mit Freigabe und approved_only', () => {
    const p = openPolicy({ tenantApprovedProviders: ['anthropic', 'lm_studio'], personalDataRule: 'approved_only' });
    expect(evaluateProvider('anthropic', req({ dataClass: 'special_category' }), p).reasons).toEqual(['special_category_requires_local']);
    expect(evaluateProvider('lm_studio', req({ dataClass: 'special_category' }), p).allowed).toBe(true);
  });

  it('unknown: nur verifiziert lokal, mit eigenem Grund', () => {
    const p = openPolicy({ tenantApprovedProviders: ['anthropic', 'lm_studio'], personalDataRule: 'approved_only' });
    expect(evaluateProvider('anthropic', req({ dataClass: 'unknown' }), p).reasons).toEqual(['unclassified_requires_local']);
    expect(evaluateProvider('lm_studio', req({ dataClass: 'unknown' }), p).allowed).toBe(true);
  });

  it('Sprachkategorien heben die Datenklasse mindestens auf personal_data', () => {
    for (const category of PERSONAL_FLOOR_CATEGORIES) {
      const d = evaluateProvider('xai', req({ category, dataClass: 'internal' }), openPolicy());
      expect(d.effectiveDataClass, category).toBe('personal_data');
    }
    const xai = evaluateProvider('xai', req({ category: 'realtime_voice', dataClass: 'public' }), openPolicy());
    expect(xai.reasons).toEqual(['not_approved_by_tenant', 'region_not_allowed_for_data_class']);
    // Strengere Klassen werden nicht herabgesetzt.
    expect(evaluateProvider('xai', req({ category: 'realtime_voice', dataClass: 'special_category' }), openPolicy()).effectiveDataClass).toBe('special_category');
  });

  it('Einwilligungskategorien: ohne Nachweis consent_missing, mit Nachweis nicht', () => {
    for (const category of CONSENT_CATEGORIES) {
      const missing = evaluateProvider('ollama', req({ category }), openPolicy());
      expect(missing.reasons, category).toContain('consent_missing');
      const verified = evaluateProvider('ollama', req({ category }), openPolicy({ likenessConsent: 'verified' }));
      expect(verified.reasons, category).not.toContain('consent_missing');
    }
  });

  it('sammelt alle Gründe', () => {
    const d = evaluateProvider('mock', req({ category: 'avatar', dataClass: 'special_category' }), openPolicy());
    expect(d.reasons).toEqual(['test_provider', 'category_not_supported', 'consent_missing', 'not_approved_by_tenant']);
  });

  it('isPersonalOrStricter deckt alle Klassen ab', () => {
    expect(DATA_CLASSES.filter(isPersonalOrStricter)).toEqual(['personal_data', 'special_category', 'unknown']);
  });
});

describe('filterFallbackChain', () => {
  const ids = (r: { chain: readonly { providerId: string }[] }) => r.chain.map((c) => c.providerId);

  it('MP-0: ohne Fallback-Freigabe keine Kette, für jede Datenklasse', () => {
    for (const dataClass of ['public', 'internal'] as const) {
      const r = filterFallbackChain({ providerId: 'lm_studio' }, [{ providerId: 'ollama' }, { providerId: 'anthropic', modelId: PRICED_ANTHROPIC }], req({ dataClass }), openPolicy());
      expect(ids(r), dataClass).toEqual([]);
      for (const e of r.excluded) expect(e.reasons, e.providerId).toContain('fallback_not_approved');
    }
  });

  it('interne Daten: freigegebene Kette ohne undokumentierte Preise', () => {
    const r = filterFallbackChain(
      { providerId: 'lm_studio' },
      [{ providerId: 'ollama' }, { providerId: 'openai', modelId: 'gpt-4o' }, { providerId: 'anthropic', modelId: PRICED_ANTHROPIC }],
      req(),
      openPolicy({ allowedFallbackIds: ['ollama', 'openai', 'anthropic'] }),
    );
    expect(ids(r)).toEqual(['ollama', 'anthropic']);
    expect(r.excluded).toEqual([{ providerId: 'openai', reasons: ['pricing_not_documented'] }]);
  });

  it('Preis wird je Modell geprüft: Anthropic ohne oder mit unbepreistem Modell fällt heraus', () => {
    const p = openPolicy({ allowedFallbackIds: ['anthropic'] });
    for (const modelId of [undefined, null, 'claude-3-5-sonnet-20241022']) {
      const r = filterFallbackChain({ providerId: 'ollama' }, [{ providerId: 'anthropic', modelId }], req(), p);
      expect(r.excluded[0].reasons, String(modelId)).toEqual(['pricing_not_documented']);
    }
  });

  it('personenbezogene Daten: kein stiller Wechsel von lokal in die Cloud — auch freigegeben', () => {
    const r = filterFallbackChain(
      { providerId: 'lm_studio' },
      [{ providerId: 'ollama' }, { providerId: 'anthropic', modelId: PRICED_ANTHROPIC }],
      req({ dataClass: 'personal_data' }),
      openPolicy({
        tenantApprovedProviders: ['lm_studio', 'ollama', 'anthropic'],
        allowedFallbackIds: ['ollama', 'anthropic'],
        personalDataRule: 'approved_only',
      }),
    );
    expect(ids(r)).toEqual(['ollama']);
    expect(r.excluded).toEqual([{ providerId: 'anthropic', reasons: ['no_silent_region_downgrade'] }]);
  });

  it('personenbezogene Daten: Cloud → Cloud gleicher Stufe bleibt möglich, wenn alle Regeln passen', () => {
    const r = filterFallbackChain(
      { providerId: 'openai', modelId: 'gpt-4o' },
      [{ providerId: 'anthropic', modelId: PRICED_ANTHROPIC }],
      req({ dataClass: 'personal_data' }),
      openPolicy({
        tenantApprovedProviders: ['openai', 'anthropic'],
        allowedFallbackIds: ['anthropic'],
        personalDataRule: 'approved_only',
      }),
    );
    expect(ids(r)).toEqual(['anthropic']);
  });

  it('personenbezogene Daten: nicht freigegebener Cloud-Kandidat fällt heraus (ADR PR-3)', () => {
    const r = filterFallbackChain(
      { providerId: 'openai', modelId: 'gpt-4o' },
      [{ providerId: 'anthropic', modelId: PRICED_ANTHROPIC }],
      req({ dataClass: 'personal_data' }),
      openPolicy({
        tenantApprovedProviders: ['openai'],
        allowedFallbackIds: ['anthropic'],
        personalDataRule: 'approved_only',
      }),
    );
    expect(r.excluded[0].reasons).toEqual(['not_approved_by_tenant']);
  });

  it('Cloud → nicht verifiziert lokal ist keine Herabstufung (gleiche Stufe)', () => {
    // Herabstufungsregel isoliert: localRegionVerified=false macht lm_studio „unverified“.
    const unverifiedLocal = createProviderPolicy({
      tenantResidency: 'cloud',
      tenantApprovedProviders: ['openai', 'anthropic', 'lm_studio'],
      allowedFallbackIds: ['lm_studio'],
      personalDataRule: 'approved_only',
    });
    const r = filterFallbackChain(
      { providerId: 'openai', modelId: 'gpt-4o' },
      [{ providerId: 'lm_studio' }],
      req({ dataClass: 'personal_data' }),
      unverifiedLocal,
    );
    expect(ids(r)).toEqual(['lm_studio']);
  });

  it('N2: unbestätigter selbst gehosteter Primär darf bei personal_data nicht still in die Cloud', () => {
    const p = createProviderPolicy({
      tenantResidency: 'cloud',
      localRegionVerified: false,
      tenantApprovedProviders: ['lm_studio', 'anthropic'],
      allowedFallbackIds: ['anthropic'],
      personalDataRule: 'approved_only',
    });
    const r = filterFallbackChain(
      { providerId: 'lm_studio' },
      [{ providerId: 'anthropic', modelId: PRICED_ANTHROPIC }],
      req({ dataClass: 'personal_data' }),
      p,
    );
    expect(r.primary.allowed).toBe(true);
    expect(ids(r)).toEqual([]);
    expect(r.excluded[0].reasons).toEqual(['no_silent_region_downgrade']);
  });

  it('unzulässiger Primäranbieter: keine Kette (primary_not_allowed)', () => {
    const p = openPolicy({ allowedFallbackIds: ['ollama', 'anthropic'] });
    for (const primary of [{ providerId: 'nope' }, { providerId: 'xai' }]) {
      const r = filterFallbackChain(
        primary,
        [{ providerId: 'ollama' }, { providerId: 'anthropic', modelId: PRICED_ANTHROPIC }],
        req(),
        p,
      );
      expect(r.primary.allowed, primary.providerId).toBe(false);
      expect(ids(r), primary.providerId).toEqual([]);
      for (const e of r.excluded) expect(e.reasons).toEqual(['primary_not_allowed']);
    }
  });

  it('Sprachkategorie mit dataClass internal: Primärentscheidung läuft als personal_data', () => {
    const r = filterFallbackChain(
      { providerId: 'elevenlabs' },
      [{ providerId: 'xai' }],
      req({ category: 'realtime_voice', dataClass: 'internal' }),
      openPolicy({ tenantApprovedProviders: ['elevenlabs', 'xai'], allowedFallbackIds: ['xai'], personalDataRule: 'approved_only' }),
    );
    expect(r.primary.effectiveDataClass).toBe('personal_data');
    expect(r.excluded[0].reasons).toEqual(['pricing_not_documented']);
  });

  it('isRegionDowngrade: Rangfolge local < eu < non_eu = unverified', () => {
    expect(isRegionDowngrade('local', 'eu')).toBe(true);
    expect(isRegionDowngrade('local', 'unverified')).toBe(true);
    expect(isRegionDowngrade('eu', 'non_eu')).toBe(true);
    expect(isRegionDowngrade('eu', 'unverified')).toBe(true);
    expect(isRegionDowngrade('eu', 'local')).toBe(false);
    expect(isRegionDowngrade('eu', 'eu')).toBe(false);
    expect(isRegionDowngrade('non_eu', 'unverified')).toBe(false);
    expect(isRegionDowngrade('unverified', 'non_eu')).toBe(false);
  });

  it('Primäranbieter in der Kette: is_primary; Duplikate: duplicate', () => {
    const r = filterFallbackChain(
      { providerId: 'ollama' },
      [{ providerId: 'ollama' }, { providerId: 'lm_studio' }, { providerId: 'lm_studio' }],
      req(),
      openPolicy({ allowedFallbackIds: ['lm_studio'] }),
    );
    expect(ids(r)).toEqual(['lm_studio']);
    expect(r.excluded.map((e) => e.reasons)).toEqual([['is_primary'], ['duplicate']]);
  });

  it('unbekannter Anbieter in der Kette wird ausgeschlossen', () => {
    const r = filterFallbackChain({ providerId: 'ollama' }, [{ providerId: 'ghost' }], req(), openPolicy({ allowedFallbackIds: ['ghost'] }));
    expect(r.excluded).toEqual([{ providerId: 'ghost', reasons: ['unknown_provider'] }]);
  });

  it('ungültige Datenklasse sperrt die ganze Kette', () => {
    const r = filterFallbackChain({ providerId: 'ollama' }, [{ providerId: 'lm_studio' }], req({ dataClass: 'personal' as never }), openPolicy({ allowedFallbackIds: ['lm_studio'] }));
    expect(r.chain).toEqual([]);
    expect(r.excluded[0].reasons).toEqual(['invalid_data_class']);
  });
});
