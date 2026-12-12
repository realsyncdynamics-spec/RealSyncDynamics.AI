import { describe, expect, it } from 'vitest';
import {
  findConflicts,
  firstIncompleteStep,
  initialState,
  summarize,
  toggleMultiValue,
  validateStep,
} from '@/src/features/prompt-maker/engine';
import { buildPrompt } from '@/src/features/prompt-maker/builders';
import { FORMAT_OPTIONS, STEPS_BY_FORMAT, TOTAL_QUESTIONS, findField } from '@/src/features/prompt-maker/questions';
import { CUSTOM, type ChoiceField, type PromptFormat } from '@/src/features/prompt-maker/types';
import { complete, run } from './fixtures';

const FORMATS: PromptFormat[] = ['video', 'image', 'landing', 'website'];

describe('Prompt Maker · Konfiguration', () => {
  it('Frage 1 bietet genau die vier Formate', () => {
    expect(FORMAT_OPTIONS.map((o) => o.value)).toEqual(['video', 'image', 'landing', 'website']);
  });

  it.each(FORMATS)('Pfad %s hat genau die Fragen 2–7 (zusammen 7 Hauptfragen)', (format) => {
    const steps = STEPS_BY_FORMAT[format];
    expect(steps.map((s) => s.number)).toEqual([2, 3, 4, 5, 6, 7]);
    expect(1 + steps.length).toBe(TOTAL_QUESTIONS);
  });

  it.each(FORMATS)('Pfad %s: stabile, eindeutige Feld-IDs; Hauptfrage ist eine Auswahl', (format) => {
    const ids = STEPS_BY_FORMAT[format].flatMap((s) => s.fields.map((f) => f.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(new RegExp(`^(${format}|shared)\\.`));
    for (const step of STEPS_BY_FORMAT[format]) expect(step.fields[0].kind).not.toBe('text');
  });

  it('Auswahlwerte je Feld sind eindeutig', () => {
    for (const format of FORMATS) {
      for (const field of STEPS_BY_FORMAT[format].flatMap((s) => s.fields)) {
        if (field.kind === 'text') continue;
        const values = field.options.map((o) => o.value);
        expect(new Set(values).size, field.id).toBe(values.length);
      }
    }
  });
});

describe('Prompt Maker · Ablauf und Zustand', () => {
  it.each(FORMATS)('vollständiger Pfad %s besteht alle sieben Schritte ohne Widerspruch', (format) => {
    const state = complete(format);
    for (let i = 0; i <= 6; i += 1) expect(validateStep(state, i), `Schritt ${i}`).toEqual({});
    expect(findConflicts(state)).toEqual([]);
    expect(firstIncompleteStep(state)).toBeNull();
  });

  it('Frage 1 ohne Auswahl ist ungültig', () => {
    expect(validateStep(initialState(), 0)).toHaveProperty('format');
  });

  it('Formatwechsel erhält Pfadantworten und gemeinsame Werte; inaktive Antworten fließen nicht ein', () => {
    let state = complete('video');
    state = run(state, { type: 'selectFormat', format: 'landing' });
    expect(state.answersByFormat.video['video.goal']).toBe('sell');
    expect(state.shared.audience).toBe('Hausbesitzer in Franken');
    expect(state.shared.brandName).toBe('Muster Heiztechnik');
    const landing = buildPrompt(state)!;
    expect(landing.text).not.toContain('Szene');
    expect(landing.text).not.toContain('Reels');
    // zurück: Video-Antworten sind unverändert da
    state = run(state, { type: 'selectFormat', format: 'video' });
    expect(validateStep(state, 5)).toEqual({});
  });

  it('ausgeblendete Detailfelder gelangen nicht in den Prompt (Freiraum-Seite)', () => {
    let state = complete('image');
    expect(buildPrompt(state)!.text).toContain('rechte Bildhälfte');
    state = run(state, { type: 'setValue', fieldId: 'image.composition', value: 'closeup' });
    expect(state.answersByFormat.image['image.copySpace']).toBe('right'); // aufbewahrt
    expect(buildPrompt(state)!.text).not.toContain('Werbetext');
  });

  it('Seitenverhältnis folgt dem Einsatzort, solange es nicht selbst gewählt wurde', () => {
    let state = run(initialState(), { type: 'selectFormat', format: 'video' }, { type: 'setValue', fieldId: 'video.placement', value: 'reels' });
    expect(state.answersByFormat.video['video.aspect']).toBe('9:16');
    state = run(state, { type: 'setValue', fieldId: 'video.placement', value: 'youtube' });
    expect(state.answersByFormat.video['video.aspect']).toBe('16:9');
    expect(findConflicts(state)).toEqual([]);
  });

  it('geänderte übergeordnete Auswahl erzeugt einen sichtbaren Widerspruch statt stiller Übernahme', () => {
    let state = run(
      initialState(),
      { type: 'selectFormat', format: 'video' },
      { type: 'setValue', fieldId: 'video.placement', value: 'reels' },
      { type: 'setValue', fieldId: 'video.aspect', value: '16:9' },
    );
    expect(findConflicts(state)).toEqual([]); // bewusst gewählt
    state = run(state, { type: 'setValue', fieldId: 'video.placement', value: 'feed' });
    expect(state.answersByFormat.video['video.aspect']).toBe('16:9'); // nicht still überschrieben
    const [conflict] = findConflicts(state);
    expect(conflict.stepNumber).toBe(2);
    expect(conflict.fixes[0]).toMatchObject({ fieldId: 'video.aspect', value: '1:1' });
    expect(firstIncompleteStep(run(state, ...ANSWERS_AFTER_Q2))).toBe(1);
    // Beibehalten löst den Widerspruch
    state = run(state, { type: 'acknowledge', key: conflict.key });
    expect(findConflicts(state)).toEqual([]);
  });

  it('nicht mehr passende Auswahl wird gemeldet (Referenzperson ohne Personenmotiv)', () => {
    let state = run(
      initialState(),
      { type: 'selectFormat', format: 'image' },
      { type: 'setValue', fieldId: 'image.subject', value: 'person' },
      { type: 'toggleMulti', fieldId: 'image.preserve', value: 'person' },
      { type: 'setValue', fieldId: 'image.subject', value: 'room' },
    );
    const conflict = findConflicts(state).find((c) => c.fieldId === 'image.preserve');
    expect(conflict?.ackLabel).toBeUndefined();
    state = run(state, { type: 'setValue', fieldId: conflict!.fixes[0].fieldId, value: conflict!.fixes[0].value });
    expect(state.answersByFormat.image['image.preserve']).toEqual([]);
  });

  it('„Keine zusätzlichen Funktionen“ schließt andere Funktionen aus und umgekehrt', () => {
    const field = findField('website', 'website.features') as ChoiceField;
    expect(toggleMultiValue(field, ['search', 'filter'], 'none')).toEqual(['none']);
    expect(toggleMultiValue(field, ['none'], 'search')).toEqual(['search']);
  });

  it('Onlineshop ohne Shop-Funktion ist ein Widerspruch mit Korrekturvorschlag', () => {
    let state = run(complete('website'), { type: 'setValue', fieldId: 'website.type', value: 'shop' });
    const conflict = findConflicts(state).find((c) => c.key.startsWith('website:shop'));
    expect(conflict).toBeDefined();
    state = run(state, { type: 'setValue', fieldId: 'website.features', value: conflict!.fixes[0].value });
    expect(state.answersByFormat.website['website.features']).toContain('shop');
    expect(validateStep(state, 6)).toHaveProperty(['website.shop']);
  });

  it('Fakten: Pflicht ist Eingabe oder ausdrückliche Markierung als offen', () => {
    let state = run(initialState(), { type: 'selectFormat', format: 'landing' }, { type: 'setValue', fieldId: 'landing.offerType', value: 'product' });
    expect(validateStep(state, 1)).toHaveProperty(['shared.brandName']);
    state = run(state, { type: 'setOpen', fieldId: 'shared.brandName', open: true });
    expect(validateStep(state, 1)).not.toHaveProperty(['shared.brandName']);
  });

  it('eigene Angabe verlangt Text; eigene Videodauer muss eine ganze Zahl 1–600 sein', () => {
    let state = run(initialState(), { type: 'selectFormat', format: 'video' }, { type: 'setValue', fieldId: 'video.duration', value: CUSTOM },
      { type: 'setValue', fieldId: 'video.pace', value: 'calm' });
    expect(validateStep(state, 4)['video.duration']).toMatch(/eigene Angabe/);
    state = run(state, { type: 'setCustom', fieldId: 'video.duration', text: '7,5' });
    expect(validateStep(state, 4)['video.duration']).toMatch(/ganze Zahl/);
    state = run(state, { type: 'setCustom', fieldId: 'video.duration', text: '45' });
    expect(validateStep(state, 4)).toEqual({});
  });

  it('Markenangaben werden nur in leere Felder vorausgefüllt und bleiben editierbar', () => {
    let state = run(initialState(), { type: 'setValue', fieldId: 'shared.brandName', value: '' });
    state = run(state, { type: 'prefill', values: { brandName: 'Workspace GmbH', brandColors: 'Primär #112233' } });
    expect(state.shared.brandName).toBe('Workspace GmbH');
    expect(state.prefilled.brandName).toBe(true);
    state = run(state, { type: 'selectFormat', format: 'website' }, { type: 'setValue', fieldId: 'shared.brandName', value: 'Eigene Marke' });
    expect(state.prefilled.brandName).toBeUndefined();
    state = run(state, { type: 'prefill', values: { brandName: 'Workspace GmbH' } });
    expect(state.shared.brandName).toBe('Eigene Marke');
  });

  it('Zusammenfassung weist Annahmen und offene Fakten aus', () => {
    const state = run(complete('video'), { type: 'setValue', fieldId: 'video.music', value: '__suggest' });
    const entries = summarize(state).flatMap((s) => s.entries);
    expect(entries.find((e) => e.fieldId === 'video.music')?.assumption).toBe(true);
  });
});

// Restliche Pflichtangaben eines Videos nach Frage 2 — damit nur der Widerspruch offen bleibt.
const ANSWERS_AFTER_Q2 = [
  { type: 'setValue', fieldId: 'video.goal', value: 'sell' },
  { type: 'setValue', fieldId: 'shared.offer', value: 'X' },
  { type: 'setValue', fieldId: 'shared.brandName', value: 'Y' },
  { type: 'setValue', fieldId: 'video.style', value: 'natural' },
  { type: 'setValue', fieldId: 'video.duration', value: '15' },
  { type: 'setValue', fieldId: 'video.pace', value: 'calm' },
  { type: 'toggleMulti', fieldId: 'video.delivery', value: 'visuals' },
  { type: 'setValue', fieldId: 'video.music', value: 'calm' },
  { type: 'setValue', fieldId: 'video.ending', value: 'open' },
] as const;
