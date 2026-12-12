/**
 * Eingangsschicht vor dem vorhandenen SiteOS-Blueprint.
 * Erfindet keine Preise, keine Namen und keine Bilder.
 * Medien bleiben `not_configured`, bis ein autorisierter Nachweis vorliegt.
 */

import { detectIndustry, detectLocality } from '../blueprint/brief.ts';
import { refineBlueprint } from '../blueprint/refine.ts';
import { buildSiteFromPrompt, type BuildResult } from '../pipeline.ts';
import { meetsWcagAA } from '../render/theme.ts';
import { renderSite, type RenderedPage } from '../render/renderer.ts';
import type { SiteBlueprint, SiteTheme } from '../types.ts';

export type PromptMode = 'express' | 'guided' | 'professional' | 'agentic';

export interface IntakeQuestion {
  id: string;
  category: 'required' | 'optional' | 'creative' | 'technical' | 'financial';
  ask: string;
  reason: string;
}

export interface ArtDirection {
  id: string;
  idea: string;
  theme: SiteTheme;
  motion: 'none' | 'reduced' | 'requested-not-built' | 'realtime-pbr';
  avoids: readonly string[];
}

export interface ProjectArtifacts {
  businessBrief: { nameConfirmed: boolean; name: string | null; trade: string | null; locality: string | null };
  customerIntent: { goal: string; campaignDate: string | null; dateStatus: 'absent' | 'resolved' | 'unresolved' };
  requirements: { booking: boolean; discountPercent: number | null; basePriceConfirmed: false };
  creativeBrief: { directionId: string; delegated: readonly string[] };
  artDirection: ArtDirection;
  contentStrategy: { inventedClaims: false; servicesFrom: 'catalog-preset' | 'customer' };
  assetPlan: { hero: string; status: 'not_configured' | 'synthetic-scene'; authenticPhoto: false };
  interaction: { booking: 'not-connected' | 'not-requested' };
  technical: { renderer: 'siteos-core'; scripts: false; templateWarning: string | null };
  backendPlan: { status: 'not-required' | 'later' };
  publishingPlan: { status: 'preview-only'; live: false };
  acceptance: readonly string[];
}

export interface CustomerDraft {
  mode: PromptMode;
  known: readonly string[];
  questions: readonly IntakeQuestion[];
  artifacts: ProjectArtifacts;
  built: BuildResult;
  pages: RenderedPage[];
  media: { status: 'not_configured' | 'synthetic-scene'; reason: string };
}

const TRADE_TERMS: readonly { term: string; trade: string }[] = [
  { term: 'friseur', trade: 'friseur' },
  { term: 'friseursalon', trade: 'friseur' },
  { term: 'salon', trade: 'friseur' },
  { term: 'schrein', trade: 'schreinerei' },
  { term: 'tischler', trade: 'schreinerei' },
];

function theme(partial: SiteTheme): SiteTheme | null {
  if (!meetsWcagAA(partial.foreground, partial.surface)) return null;
  if (!meetsWcagAA(partial.accent, partial.surface, true)) return null;
  return partial;
}

const SALON = theme({
  mode: 'light', surface: '#F3EEE6', foreground: '#1C1917', accent: '#7C2D12',
  fontDisplay: 'Palatino, Palatino Linotype, serif', fontBody: 'system-ui, sans-serif', radiusPx: 2,
});
const WORKSHOP = theme({
  mode: 'light', surface: '#F7F5F2', foreground: '#1F2933', accent: '#3F6212',
  fontDisplay: 'system-ui, sans-serif', fontBody: 'system-ui, sans-serif', radiusPx: 0,
});
const CLINICAL = theme({
  mode: 'light', surface: '#F4F7F8', foreground: '#0F172A', accent: '#0F766E',
  fontDisplay: 'system-ui, sans-serif', fontBody: 'system-ui, sans-serif', radiusPx: 8,
});
const CINEMATIC = theme({
  mode: 'dark', surface: '#14110E', foreground: '#F6F1E8', accent: '#D6B483',
  fontDisplay: 'Palatino, Palatino Linotype, serif', fontBody: 'system-ui, sans-serif', radiusPx: 0,
});

function directionFor(prompt: string, industry: string, trade: string | null): ArtDirection {
  const text = prompt.toLowerCase();
  const avoids = [
    'kein Plattform-Blau als Kundenmarke',
    'keine erfundenen Kundenfotos',
    'keine Dashboard-Karten auf der Kundenseite',
    'kein Path Tracing und keine Personenmodelle',
  ];
  const motion = /3d|animation|cinematic/.test(text) ? 'requested-not-built' as const : 'reduced' as const;
  if (/reinig|gebäuderein|bürorein|reinigungsmittel/.test(text)) {
    return {
      id: 'office-daylight',
      idea: 'Helles gereinigtes Zimmer als synthetische Echtzeit-Szene. Tageslicht, Glas, Holz. Kein Foto und keine Personen.',
      theme: WORKSHOP!,
      motion: 'realtime-pbr',
      avoids,
    };
  }
  if (trade === 'friseur') {
    return { id: 'salon-editorial', idea: 'Ruhige Salonseite, warme Fläche, serife Überschrift. Kein Beleg für den konkreten Salon.', theme: SALON!, motion, avoids };
  }
  if (industry === 'handwerk' || trade === 'schreinerei') {
    return { id: 'workshop-daylight', idea: 'Helle Werkstattseite ohne dekorative Bewegung.', theme: WORKSHOP!, motion: 'none', avoids };
  }
  if (industry === 'zahnarzt' || industry === 'arztpraxis') {
    return { id: 'clinical-calm', idea: 'Ruhige Praxisseite. Keine Heilversprechen.', theme: CLINICAL!, motion: 'none', avoids };
  }
  if (industry === 'ecommerce' || /luxus|produkt/.test(text)) {
    return { id: 'cinematic-product', idea: 'Dunkle Produktseite. Bewegung ist angefragt, aber nicht gebaut.', theme: CINEMATIC!, motion, avoids };
  }
  return { id: 'workshop-daylight', idea: 'Schlichte Seite, bis eine eigene Richtung bestätigt ist.', theme: WORKSHOP!, motion: 'none', avoids };
}

function confirmedName(prompt: string, answers: Record<string, string>): string | null {
  const answered = answers.companyName?.trim();
  if (answered) return answered;
  const marked = /(?:heißt|heisst|namens|firma)\s+[„"]([^“"]{2,80})[“"]/u.exec(prompt);
  if (marked?.[1]) return marked[1].trim();
  const quoted = /[„"]([^“"]{2,80})[“"]/u.exec(prompt);
  const value = quoted?.[1]?.trim();
  if (!value || /prozent|rabatt|heute|uhr/i.test(value)) return null;
  return value;
}

function discountPercent(prompt: string): number | null {
  const match = /(\d{1,2})\s*prozent/i.exec(prompt);
  if (!match) return null;
  const value = Number(match[1]);
  return value > 0 && value < 100 ? value : null;
}

function campaignDate(prompt: string, now: string | undefined, timeZone: string | undefined): { date: string | null; status: 'absent' | 'resolved' | 'unresolved' } {
  if (!/\bheute\b/i.test(prompt)) return { date: null, status: 'absent' };
  if (!now || !timeZone) return { date: null, status: 'unresolved' };
  const parsed = new Date(now);
  if (Number.isNaN(parsed.getTime())) return { date: null, status: 'unresolved' };
  try {
    return { date: new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(parsed), status: 'resolved' };
  } catch {
    return { date: null, status: 'unresolved' };
  }
}

export function assessWish(prompt: string, answers: Record<string, string> = {}, mode: PromptMode = 'express', now?: string, timeZone?: string): { known: string[]; questions: IntakeQuestion[] } {
  const known: string[] = [];
  const questions: IntakeQuestion[] = [];
  const locality = answers.locality?.trim() || detectLocality(prompt) || localityBesidePostal(prompt);
  const name = confirmedName(prompt, answers);
  const { industry, confident } = detectIndustry(prompt);
  const trade = TRADE_TERMS.find((item) => prompt.toLowerCase().includes(item.term))?.trade ?? null;
  const date = campaignDate(prompt, now, timeZone);
  if (confident) known.push(`Branche ${industry}`);
  if (trade) known.push(`Gewerk ${trade}`);
  if (locality) known.push(`Ort ${locality}`);
  else questions.push({ id: 'locality', category: 'required', ask: 'In welchem Ort sitzt das Unternehmen?', reason: 'Der Ort wird nicht aus der Branche abgeleitet.' });
  if (name) known.push(`Name ${name}`);
  else questions.push({ id: 'companyName', category: 'required', ask: 'Wie heißt das Unternehmen?', reason: 'Ein Branchenwort ist kein Firmenname.' });
  const local = readLocalFacts(prompt, answers);
  if (trade || locality) {
    if (local.street) known.push(`Straße ${local.street}`);
    else questions.push({ id: 'street', category: 'optional', ask: 'Wie lauten Straße und Hausnummer?', reason: 'Eine Straße wird nicht aus dem Ort abgeleitet.' });
    if (local.postalCode) known.push(`PLZ ${local.postalCode}`);
    else questions.push({ id: 'postalCode', category: 'optional', ask: 'Wie lautet die Postleitzahl?', reason: 'Die Postleitzahl wird nicht ergänzt.' });
    if (local.telephone) known.push(`Telefon ${local.telephone}`);
    else questions.push({ id: 'telephone', category: 'optional', ask: 'Welche Telefonnummer darf auf der Kontaktseite stehen?', reason: 'Ohne Nummer bleibt das Feld leer.' });
    if (local.openingHours) known.push(`Öffnungszeiten ${local.openingHours}`);
    else questions.push({ id: 'openingHours', category: 'optional', ask: 'Welche Öffnungszeiten sind bestätigt?', reason: 'Ein einzelner Termin ist keine Öffnungszeit.' });
    known.push('Google-Unternehmensprofil nicht verbunden');
  }
  const percent = discountPercent(prompt);
  if (percent !== null) {
    known.push(`Rabatt ${percent} Prozent`);
    if (!answers.basePrice?.trim()) {
      questions.push({ id: 'basePrice', category: 'financial', ask: 'Auf welchen bestätigten Preis bezieht sich der Rabatt?', reason: 'Ein Ausgangspreis wird nicht ergänzt.' });
    }
  }
  if (date.status === 'unresolved') {
    questions.push({ id: 'campaignDate', category: 'required', ask: 'Welches Datum ist mit „heute“ gemeint?', reason: 'Ohne Zeitpunkt und Zeitzone bleibt das Datum offen.' });
  }
  if (date.status === 'resolved') known.push(`Datum ${date.date}`);
  if (/\btermin\b/i.test(prompt)) known.push('Ziel Termin füllen');
  if (mode !== 'express' && !/ruhig|warm|dunkel|hell|editorial/.test(prompt.toLowerCase())) {
    questions.push({ id: 'mood', category: 'creative', ask: 'Welche Stimmung soll die Seite haben?', reason: 'Ohne Antwort bleibt die Richtung im vorgeschlagenen Rahmen.' });
  }
  if (mode === 'professional' && /\btermin\b/i.test(prompt)) {
    questions.push({ id: 'calendar', category: 'technical', ask: 'Welcher Kalender ist verbunden?', reason: 'Eine Buchung wird ohne Anschluss nicht als verbindlich behandelt.' });
  }
  if (mode === 'agentic') {
    questions.push({ id: 'approval', category: 'financial', ask: 'Welche Veröffentlichung ist freigegeben?', reason: 'Der Plan verbindet keine Konten und veröffentlicht nichts.' });
  }
  return { known, questions };
}

export async function draftFromWish(input: {
  prompt: string;
  answers?: Record<string, string>;
  mode?: PromptMode;
  now?: string;
  timeZone?: string;
  createdAt?: string;
}): Promise<CustomerDraft> {
  const mode = input.mode ?? 'express';
  const answers = input.answers ?? {};
  const assessment = assessWish(input.prompt, answers, mode, input.now, input.timeZone);
  const trade = TRADE_TERMS.find((item) => input.prompt.toLowerCase().includes(item.term))?.trade ?? null;
  const buildPrompt = trade === 'friseur' ? input.prompt.replace(/\batelier\b/gi, 'Salon') : input.prompt;
  const { industry } = detectIndustry(buildPrompt);
  const art = directionFor(input.prompt, industry, trade);
  const name = confirmedName(input.prompt, answers);
  const locality = answers.locality?.trim() || detectLocality(input.prompt) || localityBesidePostal(input.prompt);
  const date = campaignDate(input.prompt, input.now, input.timeZone);
  const percent = discountPercent(input.prompt);
  const booking = /\btermin\b/i.test(input.prompt);
  const templateWarning = trade === 'friseur' && industry === 'agentur'
    ? 'Die Seitenvorlage folgt „Agentur“, weil ein Begriff so erkannt wurde. Das ist nicht die bestätigte Branche.'
    : null;
  const stated = statedOffer(input.prompt, trade, percent, date.date);
  const services = statedServices(input.prompt, trade);
  const local = readLocalFacts(input.prompt, answers);
  const scene = art.id === 'office-daylight';
  const artifacts: ProjectArtifacts = {
    businessBrief: { nameConfirmed: Boolean(name), name, trade, locality },
    customerIntent: { goal: booking ? 'termin-fuellen' : 'unternehmen-zeigen', campaignDate: date.date, dateStatus: date.status },
    requirements: { booking, discountPercent: percent, basePriceConfirmed: false },
    creativeBrief: { directionId: art.id, delegated: assessment.questions.some((item) => item.id === 'mood') ? [] : ['stimmung'] },
    artDirection: art,
    contentStrategy: { inventedClaims: false, servicesFrom: services || answers.services ? 'customer' : 'catalog-preset' },
    assetPlan: scene
      ? { hero: 'Synthetische Echtzeit-Szene eines gereinigten Raums. Kein Foto der Räume des Kunden.', status: 'synthetic-scene', authenticPhoto: false }
      : { hero: 'Motiv erst nach bestätigtem Unternehmen und vorhandenem Bildnachweis.', status: 'not_configured', authenticPhoto: false },
    interaction: { booking: booking ? 'not-connected' : 'not-requested' },
    technical: { renderer: 'siteos-core', scripts: false, templateWarning },
    backendPlan: { status: booking ? 'later' : 'not-required' },
    publishingPlan: { status: 'preview-only', live: false },
    acceptance: ['Name nur wenn bestätigt', 'kein erfundener Preis', 'kein Bild ohne Nachweis', 'keine Live-Adresse'],
  };
  const built = await buildSiteFromPrompt(buildPrompt, {
    locale: 'de',
    model: null,
    createdAt: input.createdAt ?? '2026-12-09T00:00:00.000Z',
    theme: art.theme,
    enrichment: {
      ...(name ? { name } : trade ? { name: `${label(trade)} (Name offen)` } : {}),
      ...(locality && locality !== detectLocality(input.prompt) ? { locality } : answers.locality ? { locality: answers.locality } : {}),
      ...(stated ? { summary: stated } : {}),
      ...(services ? { services } : {}),
      ...(local.street ? { street: local.street } : {}),
      ...(local.postalCode ? { postalCode: local.postalCode } : {}),
      ...(local.telephone ? { telephone: local.telephone } : {}),
      ...(local.openingHours ? { openingHours: local.openingHours } : {}),
    },
  });
  return {
    mode,
    known: assessment.known,
    questions: assessment.questions,
    artifacts,
    built,
    pages: renderSite(built.blueprint, { presentation: 'showcase' }),
    media: scene
      ? { status: 'synthetic-scene', reason: 'Three.js mit Physical-Material und RoomEnvironment. Kein Path Tracing und kein Kundenfoto.' }
      : { status: 'not_configured', reason: 'Kein Bildgenerator ist in diesem Schritt autorisiert. Ein Platzhalter ist kein Salonfoto.' },
  };
}

function readLocalFacts(prompt: string, answers: Record<string, string>): { street: string | null; postalCode: string | null; telephone: string | null; openingHours: string | null } {
  return {
    street: cleanStreet(answers.street) ?? streetFromPrompt(prompt),
    postalCode: cleanPostal(answers.postalCode) ?? postalFromPrompt(prompt),
    telephone: cleanPhone(answers.telephone) ?? phoneFromPrompt(prompt),
    openingHours: cleanHours(answers.openingHours) ?? hoursFromPrompt(prompt),
  };
}

function localityBesidePostal(prompt: string): string | null {
  const match = /\b\d{5}\s+([A-ZÄÖÜ][\p{L}-]+)/u.exec(prompt);
  if (!match) return null;
  return match[1].replace(/[.,;:!?]+$/u, '');
}

function cleanStreet(value: string | undefined): string | null {
  const text = value?.trim() ?? '';
  return text.length >= 3 && /\d/.test(text) ? text : null;
}

function streetFromPrompt(prompt: string): string | null {
  const match = /((?:\p{L}+\s+)?\p{L}*?(?:straße|strasse|weg|platz|allee))\s+(\d+[a-z]?)\b/iu.exec(prompt);
  return match ? `${match[1]} ${match[2]}` : null;
}

function cleanPostal(value: string | undefined): string | null {
  const match = /^\d{5}$/.exec(value?.trim() ?? '');
  return match ? match[0] : null;
}

function postalFromPrompt(prompt: string): string | null {
  const labeled = /\b(?:PLZ|Postleitzahl)\s*(\d{5})\b/i.exec(prompt);
  if (labeled) return labeled[1];
  const beforePlace = /\b(\d{5})\s+[A-ZÄÖÜ]/u.exec(prompt);
  return beforePlace ? beforePlace[1] : null;
}

function cleanPhone(value: string | undefined): string | null {
  const text = value?.trim().replace(/\s+/g, ' ') ?? '';
  const digits = text.replace(/\D/g, '');
  if (digits.length < 6 || digits.length > 15) return null;
  if (!/^(\+|00|0)/.test(text.replace(/\s/g, ''))) return null;
  return text;
}

function phoneFromPrompt(prompt: string): string | null {
  const match = /(?:\+|00|0)[\d\s/()-]{6,}/.exec(prompt);
  return match ? cleanPhone(match[0]) : null;
}

function cleanHours(value: string | undefined): string | null {
  const text = value?.trim() ?? '';
  if (text.length < 4 || text.length > 120) return null;
  return /\b(?:Mo|Di|Mi|Do|Fr|Sa|So)\b/i.test(text) ? text : null;
}

function hoursFromPrompt(prompt: string): string | null {
  const match = /\b(?:Mo|Di|Mi|Do|Fr|Sa|So)\b[^.]{0,48}\d{1,2}(?::\d{2})?\s*[–-]\s*\d{1,2}(?::\d{2})?/iu.exec(prompt);
  return match ? match[0].replace(/\s+/g, ' ').trim() : null;
}

function label(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function statedOffer(prompt: string, trade: string | null, percent: number | null, date: string | null): string | null {
  const parts: string[] = [];
  if (trade) parts.push(label(trade));
  const time = /(\d{1,2}(?::\d{2})?\s*Uhr)/i.exec(prompt);
  if (time) parts.push(time[1].replace(/\s+/g, ' '));
  if (date) parts.push(date);
  if (percent !== null) parts.push(`${percent} Prozent Rabatt, Ausgangspreis nicht bestätigt`);
  return parts.length > 0 ? `${parts.join('. ')}.` : null;
}

function statedServices(prompt: string, trade: string | null): string[] | undefined {
  const named = ['waschen', 'schneiden', 'föhnen', 'foehnen', 'färben', 'faerben'];
  const found = named.filter((term) => prompt.toLowerCase().includes(term)).map(label);
  if (found.length > 0) return found;
  if (trade && !/beratung|wartung|notdienst/i.test(prompt)) return [label(trade)];
  return undefined;
}

export function reviseDraft(blueprint: SiteBlueprint, instruction: string): {
  blueprint: SiteBlueprint;
  pages: RenderedPage[];
  understood: boolean;
  changes: readonly string[];
} {
  const revised = refineBlueprint(blueprint, instruction);
  return {
    blueprint: revised.blueprint,
    pages: renderSite(revised.blueprint, { presentation: 'showcase' }),
    understood: revised.understood,
    changes: revised.changes.map((change) => change.code),
  };
}
