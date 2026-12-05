import { describe, expect, it } from 'vitest';
import { initialState } from '@/src/features/prompt-maker/engine';
import {
  PROJECT_SPEC_MAX_CHARS,
  PROJECT_SPEC_SCHEMA,
  PROJECT_SPEC_VERSION,
  buildProjectSpec,
  parseProjectSpec,
  serializeProjectSpec,
} from '@/src/features/prompt-maker/spec';
import { buildPrompt } from '@/src/features/prompt-maker/builders';
import { specFileName } from '@/src/features/prompt-maker/textExport';
import { SUGGEST, type PromptFormat } from '@/src/features/prompt-maker/types';
import { ANSWERS, complete, run } from './fixtures';

const NOW = new Date('2026-12-05T10:00:00.000Z');
const FORMATS: PromptFormat[] = ['video', 'image', 'landing', 'website'];

describe('Prompt Maker – Projektspezifikation (AP-10)', () => {
  it('liefert ohne gewähltes Format keine Spezifikation', () => {
    expect(buildProjectSpec(initialState(), NOW)).toBeNull();
  });

  it.each(FORMATS)('%s: Spezifikation ist versioniert, vollständig und round-trip-fähig', (format) => {
    const state = complete(format);
    const spec = buildProjectSpec(state, NOW)!;
    expect(spec.schema).toBe(PROJECT_SPEC_SCHEMA);
    expect(spec.version).toBe(PROJECT_SPEC_VERSION);
    expect(spec.generatedAt).toBe('2026-12-05T10:00:00.000Z');
    expect(spec.format).toBe(format);
    // Prompt-Text ist identisch mit dem regelbasierten Ergebnis.
    expect(spec.prompt.text).toBe(buildPrompt(state)!.text);
    expect(spec.steps).toHaveLength(6);
    expect(spec.steps.map((s) => s.number)).toEqual([2, 3, 4, 5, 6, 7]);

    const parsed = parseProjectSpec(serializeProjectSpec(spec));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.spec).toEqual(spec);
  });

  it('Landingpage und Webseite zeigen auf den vorhandenen Builder, Medienformate nicht', () => {
    expect(buildProjectSpec(complete('landing'), NOW)!.target).toEqual({
      kind: 'build',
      builderKind: 'landing',
      route: '/build?kind=landing',
    });
    expect(buildProjectSpec(complete('website'), NOW)!.target).toEqual({
      kind: 'build',
      builderKind: 'website',
      route: '/build?kind=website',
    });
    expect(buildProjectSpec(complete('video'), NOW)!.target).toEqual({ kind: 'media' });
    expect(buildProjectSpec(complete('image'), NOW)!.target).toEqual({ kind: 'media' });
  });

  it('enthält Rohwerte und gemeinsame Angaben, aber keine Mandanten- oder Nutzerdaten', () => {
    const spec = buildProjectSpec(complete('video'), NOW)!;
    const placement = spec.steps.flatMap((s) => s.fields).find((f) => f.id === 'video.placement');
    expect(placement?.values).toEqual(['reels']);
    expect(placement?.status).toBe('answered');
    expect(spec.shared.brandName).toBe('Muster Heiztechnik');
    const json = serializeProjectSpec(spec);
    expect(json).not.toMatch(/tenant_?id|user_?id|email/i);
  });

  it('weist „Passender Vorschlag“ als Annahme aus', () => {
    const state = run(complete('video'), { type: 'setValue', fieldId: 'video.music', value: SUGGEST });
    const music = buildProjectSpec(state, NOW)!.steps.flatMap((s) => s.fields).find((f) => f.id === 'video.music');
    expect(music?.values).toEqual([SUGGEST]);
    expect(music?.status).toBe('assumption');
    const answered = buildProjectSpec(complete('video'), NOW)!.steps.flatMap((s) => s.fields).find((f) => f.id === 'video.music');
    expect(answered?.status).toBe('answered');
  });

  it('übernimmt keine ausgeblendeten oder vorausgefüllten Mandantenangaben', () => {
    // Firmenname und Markenfarben aus dem Workspace-Branding vorausgefüllt.
    const base = run(initialState(), {
      type: 'reset',
      prefill: { brandName: 'Mandant Musterfirma GmbH', brandColors: '#123456' },
    });
    // Bild mit Motiv „Person“: das Feld Produktname/Marke ist ausgeblendet.
    const state = run(
      base,
      { type: 'selectFormat', format: 'image' },
      ...ANSWERS.image.filter((a) => !('fieldId' in a && a.fieldId === 'image.subject')),
      { type: 'setValue', fieldId: 'image.subject', value: 'person' },
    );
    const spec = buildProjectSpec(state, NOW)!;
    const json = serializeProjectSpec(spec);
    expect(json).not.toContain('Mandant Musterfirma GmbH');
    expect(json).not.toContain('#123456');
    expect(spec.shared).not.toHaveProperty('brandName');
    expect(spec.shared).not.toHaveProperty('brandColors');
  });

  it('übernimmt keine Angaben aus einem zuvor bearbeiteten anderen Format', () => {
    const state = run(complete('video'), { type: 'selectFormat', format: 'image' }, ...ANSWERS.image);
    const json = serializeProjectSpec(buildProjectSpec(state, NOW)!);
    expect(json).not.toContain('muster-heiztechnik.de/termin');
    expect(json).not.toContain('Wärmepumpe');
  });

  it('markiert offene Fakten und setzt complete=false', () => {
    // Das Beispiel lässt den Sprechertext offen; die Spezifikation übernimmt das 1:1.
    const baseline = buildProjectSpec(complete('video'), NOW)!;
    expect(baseline.openFacts).toEqual(buildPrompt(complete('video'))!.openFacts);
    expect(baseline.complete).toBe(baseline.openFacts.length === 0);
    const imageSpec = buildProjectSpec(complete('image'), NOW)!;
    expect(imageSpec.complete).toBe(imageSpec.openFacts.length === 0);
    const state = run(
      complete('video'),
      { type: 'setValue', fieldId: 'video.booking', value: '' },
      { type: 'setOpen', fieldId: 'video.booking', open: true },
    );
    const spec = buildProjectSpec(state, NOW)!;
    const booking = spec.steps.flatMap((s) => s.fields).find((f) => f.id === 'video.booking');
    expect(booking?.status).toBe('open');
    expect(spec.openFacts.length).toBe(baseline.openFacts.length + 1);
    expect(spec.complete).toBe(false);
    expect(parseProjectSpec(serializeProjectSpec(spec)).ok).toBe(true);
  });

  describe('parseProjectSpec behandelt Eingaben als nicht vertrauenswürdig', () => {
    const valid = () => JSON.parse(serializeProjectSpec(buildProjectSpec(complete('landing'), NOW)!));

    it('lehnt kaputtes JSON ab', () => {
      expect(parseProjectSpec('{nope')).toEqual({ ok: false, error: 'Kein gültiges JSON.' });
    });

    it('lehnt fremdes Schema und unbekannte Version ab', () => {
      expect(parseProjectSpec({ ...valid(), schema: 'other' }).ok).toBe(false);
      expect(parseProjectSpec({ ...valid(), version: 2 }).ok).toBe(false);
    });

    it('lehnt ein umgebogenes Builder-Ziel ab', () => {
      const spec = valid();
      spec.target.route = 'https://evil.example/build';
      expect(parseProjectSpec(spec)).toEqual({ ok: false, error: 'Builder-Ziel passt nicht zum Format.' });
      const media = { ...valid(), format: 'video' };
      expect(parseProjectSpec(media).ok).toBe(false);
    });

    it('lehnt widersprüchliches complete ab', () => {
      const spec = valid();
      spec.openFacts = ['Preis'];
      spec.complete = true;
      expect(parseProjectSpec(spec).ok).toBe(false);
    });

    it('lehnt fehlenden Prompt-Text ab', () => {
      const spec = valid();
      spec.prompt.text = '   ';
      expect(parseProjectSpec(spec).ok).toBe(false);
    });

    it('lehnt ein Medienziel für Builder-Formate und ein Builder-Ziel für Medienformate ab', () => {
      expect(parseProjectSpec({ ...valid(), target: { kind: 'media' } }).ok).toBe(false);
      const video = JSON.parse(serializeProjectSpec(buildProjectSpec(complete('video'), NOW)!));
      expect(parseProjectSpec(video).ok).toBe(true);
      expect(parseProjectSpec({ ...video, target: { kind: 'media', route: '/x' } }).ok).toBe(false);
    });

    it('lehnt falsche Typen ab statt sie durchzureichen', () => {
      expect(parseProjectSpec({ ...valid(), complete: 'true' }).ok).toBe(false);
      expect(parseProjectSpec({ ...valid(), version: '1' }).ok).toBe(false);
      expect(parseProjectSpec({ ...valid(), openFacts: [{}] }).ok).toBe(false);
      expect(parseProjectSpec({ ...valid(), assumptions: [1] }).ok).toBe(false);
      expect(parseProjectSpec({ ...valid(), steps: [null] }).ok).toBe(false);
      expect(parseProjectSpec({ ...valid(), shared: { tenant_id: 'x' } }).ok).toBe(false);
      expect(parseProjectSpec({ ...valid(), contentPolicy: undefined }).ok).toBe(false);
      expect(parseProjectSpec({ ...valid(), generatedAt: 'gestern' }).ok).toBe(false);
      const noScenes = valid();
      delete noScenes.prompt.scenes;
      expect(parseProjectSpec(noScenes).ok).toBe(false);
      const badField = valid();
      badField.steps[0].fields[0].values = [{ evil: true }];
      expect(parseProjectSpec(badField).ok).toBe(false);
    });

    it('wirft nie, auch nicht bei Objekten ohne Prototyp oder Riesendateien', () => {
      const bare = Object.assign(Object.create(null), valid(), { version: Object.create(null) });
      expect(() => parseProjectSpec(bare)).not.toThrow();
      expect(parseProjectSpec(bare).ok).toBe(false);
      expect(parseProjectSpec('x'.repeat(PROJECT_SPEC_MAX_CHARS + 1))).toEqual({
        ok: false,
        error: 'Spezifikation ist zu groß.',
      });
    });
  });

  it('Dateiname der Spezifikation', () => {
    expect(specFileName('landing', NOW)).toBe('projektspezifikation-landingpage-2026-12-05.json');
    expect(specFileName('image', NOW)).toBe('projektspezifikation-bild-2026-12-05.json');
  });
});
