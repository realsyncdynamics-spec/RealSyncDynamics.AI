import { describe, expect, it } from 'vitest';
import { buildPrompt, sceneDurations } from '@/src/features/prompt-maker/builders';
import { initialState } from '@/src/features/prompt-maker/engine';
import { CUSTOM } from '@/src/features/prompt-maker/types';
import { complete, run } from './fixtures';

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe('Prompt Maker · Video', () => {
  it.each([1, 2, 7, 15, 30, 45, 60, 600])('Szenendauern ergeben exakt %i s (alle Dynamiken)', (total) => {
    for (const pace of ['calm', 'dynamic', 'buildup']) {
      const parts = sceneDurations(total, pace);
      expect(sum(parts)).toBe(total);
      expect(parts.every((p) => Number.isInteger(p) && p >= 1)).toBe(true);
      expect(parts.length).toBeLessThanOrEqual(8);
    }
  });

  it('„Dynamisch“ erzeugt mehr Szenen und schnelle Schnitte als „Ruhig“', () => {
    expect(sceneDurations(30, 'dynamic').length).toBeGreaterThan(sceneDurations(30, 'calm').length);
    const dynamic = buildPrompt(complete('video'))!;
    expect(dynamic.text).toContain('schnelle Schnitte');
    expect(dynamic.text).toContain('harter Schnitt im Takt');
    const calm = buildPrompt(run(complete('video'), { type: 'setValue', fieldId: 'video.pace', value: 'calm' }))!;
    expect(calm.text).toContain('weiche Überblendung');
    expect(calm.text).not.toContain('harter Schnitt');
  });

  it('Szenenprompts sind einzeln vorhanden und summieren sich zur Gesamtlänge', () => {
    const result = buildPrompt(complete('video'))!;
    expect(sum(result.scenes.map((s) => s.seconds))).toBe(30);
    expect(result.scenes.at(-1)!.end).toBe(30);
    expect(result.text).toContain('(Summe 30 s)');
    for (const scene of result.scenes) expect(scene.prompt).toContain('Seitenverhältnis 9:16');
  });

  it('gesprochener Text ist von der Regie getrennt; wörtlicher Text wird unverändert übernommen', () => {
    const withoutScript = buildPrompt(complete('video'))!;
    expect(withoutScript.text).toMatch(/GESPROCHENER TEXT \(Deutsch\) – getrennt von den Regieanweisungen\n\[OFFEN: Sprechertext/);
    expect(withoutScript.openFacts).toContain('Sprechertext');
    const script = 'Jetzt Termin sichern – wir beraten Sie gern.';
    const withScript = buildPrompt(run(complete('video'), { type: 'setValue', fieldId: 'video.script', value: script }))!;
    expect(withScript.text).toContain(`„${script}“`);
    const direction = withScript.text.split('GESPROCHENER TEXT')[0];
    expect(direction).not.toContain(script);
  });

  it('„Termin buchen“ als Abschluss übernimmt die eingegebene Adresse, nichts Erfundenes', () => {
    const text = buildPrompt(complete('video'))!.text;
    expect(text).toContain('Aufforderung, einen Termin zu buchen');
    expect(text).toContain('muster-heiztechnik.de/termin');
  });

  it('eigene Dauer wird genutzt', () => {
    const state = run(complete('video'), { type: 'setValue', fieldId: 'video.duration', value: CUSTOM }, { type: 'setCustom', fieldId: 'video.duration', text: '7' });
    const result = buildPrompt(state)!;
    expect(sum(result.scenes.map((s) => s.seconds))).toBe(7);
  });

  it('englische Prompt-Sprache bei deutscher Inhaltssprache', () => {
    const state = run(complete('video'), { type: 'settings', patch: { promptLanguage: 'en' } });
    const text = buildPrompt(state)!.text;
    expect(text).toContain('SCENE SEQUENCE');
    expect(text).toContain('SPOKEN TEXT (German)');
  });
});

describe('Prompt Maker · Foto & Bild', () => {
  it('Freiraum rechts steuert die Komposition; keine Kameradaten oder Qualitätsfloskeln', () => {
    const text = buildPrompt(complete('image'))!.text;
    expect(text).toContain('Freiraum für Werbetext rechts');
    expect(text).toContain('linken Bilddrittel');
    expect(text).toMatch(/Seitenverhältnis 1:1/);
    expect(text).not.toMatch(/\b(8k|4k|masterpiece|best quality|ultra detailed|\d+\s?mm|f\/\d)/i);
    expect(text).toContain('die originalen Produktfarben');
  });

  it('Negativprompt nur für Stable Diffusion; Midjourney nutzt --ar und --no; allgemein ohne Parameter', () => {
    const generic = buildPrompt(complete('image'))!;
    expect(generic.negativePrompt).toBeNull();
    expect(generic.text).toContain('Nicht im Bild: kein Text, keine Hände');
    expect(generic.text).not.toContain('--');

    const sd = buildPrompt(run(complete('image'), { type: 'targetTool', format: 'image', tool: 'stable-diffusion' }))!;
    expect(sd.negativePrompt).toBe('kein Text, keine Hände');
    expect(sd.text).not.toContain('Nicht im Bild');

    const mj = buildPrompt(run(complete('image'), { type: 'targetTool', format: 'image', tool: 'midjourney' }))!;
    expect(mj.negativePrompt).toBeNull();
    expect(mj.text).toContain('--ar 1:1');
    expect(mj.text).toContain('--no kein Text, keine Hände');
  });
});

describe('Prompt Maker · Landingpage', () => {
  it('„Termin buchen“ wird Haupt-CTA mit tatsächlichem Buchungsweg', () => {
    const text = buildPrompt(complete('landing'))!.text;
    expect(text).toContain('Haupt-CTA „Termin buchen“');
    expect(text).toContain('Terminbuchung über: Calendly-Link auf der bestehenden Website');
    expect(text).toContain('FAQ');
    expect(text).toContain('Keine erfundenen Kundenstimmen');
  });

  it('offen markierter Name erscheint als Platzhalter statt erfunden', () => {
    const state = run(complete('landing'), { type: 'setValue', fieldId: 'shared.brandName', value: '' }, { type: 'setOpen', fieldId: 'shared.brandName', open: true });
    const result = buildPrompt(state)!;
    expect(result.text).toContain('[OFFEN: Marken- oder Produktname]');
    expect(result.openFacts).toContain('Marken- oder Produktname');
  });

  it('Nachweis-Abschnitt nur mit vorhandenen Nachweisen', () => {
    const much = run(complete('landing'), { type: 'setValue', fieldId: 'landing.depth', value: 'much' });
    expect(buildPrompt(much)!.text).not.toContain('Nachweise (nur diese)');
    const withProof = run(much, { type: 'setValue', fieldId: 'landing.proofs', value: 'Meisterbetrieb seit 1998' });
    expect(buildPrompt(withProof)!.text).toContain('Nachweise (nur diese): Meisterbetrieb seit 1998');
  });
});

describe('Prompt Maker · Webseite', () => {
  it('Sitemap aus Vorschlägen; ohne Shop/Konto keine Anmeldung, Datenbank oder Zahlungen', () => {
    const text = buildPrompt(complete('website'))!.text;
    expect(text).toContain('Leistungen: jede Leistung');
    expect(text).toContain('Kontaktformular mit den Feldern: Name, E-Mail');
    expect(text).toMatch(/Nicht umsetzen: Anmeldung, Datenbank, Zahlungen, Redaktionssystem \(CMS\)/);
  });

  it('Shop-Funktion leitet Datenbank und Zahlungen ab', () => {
    const state = run(complete('website'),
      { type: 'toggleMulti', fieldId: 'website.features', value: 'shop' },
      { type: 'setValue', fieldId: 'website.shop', value: '20 Produkte, Zahlung über Stripe' });
    const text = buildPrompt(state)!.text;
    expect(text).toMatch(/Erforderlich: Datenbank, Zahlungen/);
    expect(text).toContain('20 Produkte, Zahlung über Stripe');
  });

  it('„Keine zusätzlichen Funktionen“ ergibt statische Seiten', () => {
    const state = run(complete('website'), { type: 'toggleMulti', fieldId: 'website.features', value: 'none' });
    expect(buildPrompt(state)!.text).toContain('Keine zusätzlichen Funktionen; statische Seiten.');
  });

  it('ohne Format kein Prompt', () => {
    expect(buildPrompt(initialState())).toBeNull();
  });
});
