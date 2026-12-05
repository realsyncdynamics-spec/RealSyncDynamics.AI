import { describe, expect, it } from 'vitest';
import { initialState } from '@/src/features/prompt-maker/engine';
import {
  PROJECT_SPEC_SCHEMA,
  PROJECT_SPEC_VERSION,
  buildProjectSpec,
  parseProjectSpec,
  serializeProjectSpec,
} from '@/src/features/prompt-maker/spec';
import { buildPrompt } from '@/src/features/prompt-maker/builders';
import { specFileName } from '@/src/features/prompt-maker/textExport';
import type { PromptFormat } from '@/src/features/prompt-maker/types';
import { complete, run } from './fixtures';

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
    const spec = buildProjectSpec(complete('website'), NOW)!;
    const palette = spec.steps.flatMap((s) => s.fields).find((f) => f.id === 'website.palette');
    expect(palette).toBeDefined();
    expect(['assumption', 'answered']).toContain(palette!.status);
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
  });

  it('Dateiname der Spezifikation', () => {
    expect(specFileName('landing', NOW)).toBe('projektspezifikation-landingpage-2026-12-05.json');
    expect(specFileName('image', NOW)).toBe('projektspezifikation-bild-2026-12-05.json');
  });
});
