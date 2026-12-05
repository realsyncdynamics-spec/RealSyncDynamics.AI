/**
 * Prompt Maker — regelbasierter Prompt-Aufbau je Format (ohne externe API).
 *
 * Jede Auswahl wird einer konkreten Anforderung zugeordnet; das Ergebnis ist
 * kein Protokoll der Antworten. Fakten stammen nur aus Eingaben; als offen
 * markierte Fakten erscheinen als `[OFFEN: …]` und werden nie erfunden.
 */
import { activeValues, type ActiveValue } from './engine';
import { WEBSITE_PAGE_SUGGESTIONS } from './questions';
import {
  CUSTOM,
  SUGGEST,
  type ChoiceField,
  type PromptFormat,
  type PromptLanguage,
  type PromptMakerState,
  type PromptSettings,
} from './types';

export interface ScenePrompt {
  index: number;
  title: string;
  start: number;
  end: number;
  seconds: number;
  prompt: string;
}

export interface BuildResult {
  format: PromptFormat;
  text: string;
  scenes: ScenePrompt[];
  /** Nur für Zielwerkzeuge, die nachweislich einen separaten Negativprompt nutzen. */
  negativePrompt: string | null;
  /** Kreative Vorschläge, die das Werkzeug wählen soll — in der Oberfläche als Annahmen gezeigt. */
  assumptions: string[];
  /** Fakten, die als offen markiert wurden. */
  openFacts: string[];
}

export interface TargetTool {
  value: string;
  label: string;
  hint?: string;
}

export const TARGET_TOOLS: Record<PromptFormat, readonly TargetTool[]> = {
  video: [{ value: 'generic', label: 'Allgemein', hint: 'Allgemein nutzbarer Prompt ohne Modellparameter' }],
  image: [
    { value: 'generic', label: 'Allgemein', hint: 'Allgemein nutzbarer Prompt ohne Modellparameter' },
    { value: 'stable-diffusion', label: 'Stable Diffusion', hint: 'Ausschlüsse als separater Negativprompt' },
    { value: 'midjourney', label: 'Midjourney', hint: 'Seitenverhältnis als --ar, Ausschlüsse als --no' },
  ],
  landing: [
    { value: 'generic', label: 'Allgemein', hint: 'Für jeden Website-Builder oder jede Agentur' },
    { value: 'coding-agent', label: 'Coding-Agent', hint: 'z. B. Claude Code im bestehenden Projekt' },
  ],
  website: [
    { value: 'generic', label: 'Allgemein', hint: 'Für jeden Website-Builder oder jede Agentur' },
    { value: 'coding-agent', label: 'Coding-Agent', hint: 'z. B. Claude Code im bestehenden Projekt' },
  ],
};

// ── Hilfen ─────────────────────────────────────────────────────────────────

type Tr = (de: string, en: string) => string;

const LANGUAGE_NAMES: Record<string, [string, string]> = {
  de: ['Deutsch', 'German'],
  en: ['Englisch', 'English'],
  fr: ['Französisch', 'French'],
  es: ['Spanisch', 'Spanish'],
  it: ['Italienisch', 'Italian'],
};

export function languageName(code: string, lang: PromptLanguage, settings: PromptSettings): string {
  if (code === 'other') return settings.contentLanguageOther.trim() || (lang === 'de' ? 'die gewünschte Sprache' : 'the requested language');
  const names = LANGUAGE_NAMES[code];
  if (!names) return code;
  return lang === 'de' ? names[0] : names[1];
}

const FACT_LABELS: Record<string, [string, string]> = {
  'shared.brandName': ['Marken- oder Produktname', 'brand or product name'],
  'shared.offer': ['Angebot / Kernaussage', 'offer / key message'],
  'shared.brandColors': ['Markenfarben', 'brand colours'],
  'video.slogan': ['Slogan', 'slogan'],
  'video.url': ['Website-Adresse', 'website address'],
  'video.contact': ['Kontaktweg', 'contact details'],
  'video.booking': ['Buchungsadresse', 'booking address'],
  'landing.booking': ['Buchungsweg', 'booking route'],
  'landing.checkout': ['Kauf- und Zahlungsweg', 'purchase and payment route'],
  'landing.download': ['Download-Inhalt', 'download content'],
  'website.booking': ['Buchungswerkzeug', 'booking tool'],
  'website.shop': ['Sortiment und Zahlungsanbieter', 'product range and payment provider'],
};

class Ctx {
  readonly values: Map<string, ActiveValue>;
  readonly lang: PromptLanguage;
  readonly t: Tr;
  readonly assumptions: string[] = [];
  readonly openFacts: string[] = [];

  constructor(readonly state: PromptMakerState) {
    this.values = activeValues(state);
    this.lang = state.settings.promptLanguage;
    this.t = (de, en) => (this.lang === 'de' ? de : en);
  }

  text(id: string): string {
    const v = this.values.get(id)?.value;
    return typeof v === 'string' ? v.trim() : '';
  }

  raw(id: string): string {
    return this.text(id);
  }

  list(id: string): string[] {
    const v = this.values.get(id)?.value;
    return Array.isArray(v) ? v : [];
  }

  /** Fakt: Eingabe, sonst `[OFFEN: …]`, wenn ausdrücklich offen markiert, sonst leer. */
  fact(id: string): string | undefined {
    const av = this.values.get(id);
    const text = av && typeof av.value === 'string' ? av.value.trim() : '';
    if (text) return text;
    if (av?.open) {
      const [de, en] = FACT_LABELS[id] ?? [av.field.label, av.field.label];
      this.openFacts.push(de);
      return `[${this.t('OFFEN', 'OPEN')}: ${this.t(de, en)}]`;
    }
    return undefined;
  }

  /** Anforderung einer Einzelauswahl (Direktive, eigene Angabe oder Vorschlag). */
  choice(id: string, suggestDe?: string, suggestEn?: string): string | undefined {
    const av = this.values.get(id);
    if (!av || av.field.kind === 'text') return undefined;
    const value = typeof av.value === 'string' ? av.value : '';
    if (!value) return undefined;
    if (value === CUSTOM) return av.custom.trim() || undefined;
    if (value === SUGGEST) {
      this.assumptions.push(`${av.field.label}: passender Vorschlag des Zielwerkzeugs`);
      return this.t(suggestDe ?? 'passend zum Gesamtstil frei wählen', suggestEn ?? 'choose freely to match the overall style');
    }
    return directiveOf(av.field, value, this.lang);
  }

  /** Anforderungen einer Mehrfachauswahl inkl. eigener Angaben. */
  choices(id: string): string[] {
    const av = this.values.get(id);
    if (!av || av.field.kind === 'text') return [];
    const field = av.field;
    return this.list(id).flatMap((value) => {
      if (value === CUSTOM) return splitList(av.custom);
      const text = directiveOf(field, value, this.lang);
      return text ? [text] : [];
    });
  }

  contentLanguage(): string {
    return languageName(this.state.settings.contentLanguage, this.lang, this.state.settings);
  }
}

function directiveOf(field: ChoiceField, value: string, lang: PromptLanguage): string | undefined {
  const option = field.options.find((o) => o.value === value);
  if (!option) return undefined;
  return option.directive ? option.directive[lang] : option.label;
}

export function splitList(text: string): string[] {
  return text.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
}

const sentence = (s: string): string => {
  const trimmed = s.trim();
  if (!trimmed) return '';
  const upper = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?…“"]$/.test(upper) ? upper : `${upper}.`;
};

const quote = (lang: PromptLanguage, s: string) => (lang === 'de' ? `„${s}“` : `"${s}"`);

const lines = (...parts: (string | false | undefined | null)[]): string =>
  parts.filter((p): p is string => typeof p === 'string' && p.length > 0).join('\n');

// ── Video ──────────────────────────────────────────────────────────────────

export function videoDurationSeconds(state: PromptMakerState): number {
  const ctx = new Ctx(state);
  const value = ctx.raw('video.duration');
  if (value === CUSTOM) {
    const n = Number(ctx.values.get('video.duration')?.custom.trim());
    return Number.isInteger(n) && n > 0 ? n : 0;
  }
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/**
 * Teilt die Gesamtlänge auf Szenen auf. Die Summe ergibt immer exakt `total`.
 * Ruhig: wenige lange Szenen; dynamisch: viele kurze; Spannungsaufbau: lang
 * beginnend, kürzer werdend.
 */
export function sceneDurations(total: number, pace: string): number[] {
  if (!Number.isInteger(total) || total < 1) return [];
  const average = pace === 'calm' ? 6 : pace === 'dynamic' ? 3 : 4;
  let n = Math.round(total / average);
  n = Math.max(n, Math.min(3, total));
  n = Math.max(1, Math.min(n, 8, total));
  const base = Math.floor(total / n);
  const out = new Array<number>(n).fill(base);
  let rest = total - base * n;
  if (pace === 'buildup') {
    for (let i = 0; rest > 0; i += 1, rest -= 1) out[i] += 1;
  } else {
    for (let i = n - 1; rest > 0; i -= 1, rest -= 1) out[i] += 1;
  }
  return out;
}

const SCENE_ROLES: Record<string, [string, string][]> = {
  sell: [
    ['Einstieg: das Produkt im Detail als sofortiger Blickfang', 'Opening: the product in detail as an instant eye-catcher'],
    ['das Produkt in der Anwendung', 'the product in use'],
    ['der Nutzen wird sichtbar', 'the benefit becomes visible'],
    ['das Produkt aus einer zweiten Perspektive', 'the product from a second angle'],
    ['Anwendung im Alltag der Zielgruppe', 'use in the target group’s everyday life'],
    ['ein Detail, das Qualität zeigt', 'a detail that shows quality'],
  ],
  explain: [
    ['Einstieg: Ausgangslage oder Problem der Kundschaft', 'Opening: the customer’s starting point or problem'],
    ['die Dienstleistung beginnt', 'the service begins'],
    ['der Ablauf Schritt für Schritt', 'the process step by step'],
    ['die fachliche Ausführung im Detail', 'the skilled work in detail'],
    ['das Ergebnis für die Kundschaft', 'the result for the customer'],
  ],
  brand: [
    ['Einstieg: die Markenwelt in einem prägnanten Bild', 'Opening: the brand world in one striking image'],
    ['die Menschen hinter der Marke', 'the people behind the brand'],
    ['die Haltung der Marke im Handeln', 'the brand’s attitude in action'],
    ['wiedererkennbare Details in Farben und Formen', 'recognisable details in colours and shapes'],
    ['die Marke im Leben der Zielgruppe', 'the brand in the target group’s life'],
  ],
  story: [
    ['Einstieg: Figur und Ausgangssituation', 'Opening: character and initial situation'],
    ['ein Wunsch oder Hindernis wird sichtbar', 'a wish or obstacle becomes visible'],
    ['der Wendepunkt', 'the turning point'],
    ['die Figur handelt', 'the character takes action'],
    ['die Auflösung', 'the resolution'],
  ],
};

const ENDING_ROLES: Record<string, [string, string]> = {
  product: ['Abschluss: Produktaufnahme', 'Ending: product shot'],
  logo: ['Abschluss: Logo und Slogan', 'Ending: logo and slogan'],
  website: ['Abschluss: Aufforderung, die Website zu besuchen', 'Ending: call to visit the website'],
  contact: ['Abschluss: Aufforderung zur Kontaktaufnahme', 'Ending: call to get in touch'],
  booking: ['Abschluss: Aufforderung, einen Termin zu buchen', 'Ending: call to book an appointment'],
  open: ['Abschluss: offenes filmisches Ende', 'Ending: open cinematic ending'],
};

function cameraFor(pace: string, index: number, count: number, t: Tr): { camera: string; transition: string } {
  const last = index === count - 1;
  const transitionEnd = t('Ende des Videos', 'end of video');
  if (pace === 'calm') {
    return { camera: t('langsame, gleichmäßige Kamerafahrt', 'slow, steady camera move'), transition: last ? transitionEnd : t('weiche Überblendung', 'soft dissolve') };
  }
  if (pace === 'dynamic') {
    return {
      camera: t('bewegte Kamera mit schnellem Push-in oder Schwenk', 'moving camera with a quick push-in or pan'),
      transition: last ? transitionEnd : t('harter Schnitt im Takt', 'hard cut on the beat'),
    };
  }
  const progress = count > 1 ? index / (count - 1) : 1;
  if (progress < 0.4) {
    return { camera: t('ruhige, fast statische Einstellung', 'calm, almost static shot'), transition: last ? transitionEnd : t('weiche Überblendung', 'soft dissolve') };
  }
  if (progress < 0.8) {
    return { camera: t('zunehmend bewegte Kamera', 'increasingly moving camera'), transition: last ? transitionEnd : t('schnellerer Schnitt', 'faster cut') };
  }
  return { camera: t('schnelle Kamerabewegung bis zum Höhepunkt', 'fast camera move up to the climax'), transition: last ? transitionEnd : t('harter Schnitt', 'hard cut') };
}

function buildVideo(ctx: Ctx): BuildResult {
  const { t, lang } = ctx;
  const total = videoDurationSeconds(ctx.state);
  const pace = ctx.raw('video.pace');
  const goal = ctx.raw('video.goal') || 'sell';
  const ending = ctx.raw('video.ending') || 'open';
  const delivery = ctx.list('video.delivery');
  const speaking = delivery.some((d) => ['voiceover', 'oncamera', 'avatar'].includes(d));
  const overlays = delivery.includes('overlays');

  const aspect = ctx.choice('video.aspect');
  const placement = ctx.choice('video.placement');
  const style = ctx.choice('video.style');
  const brand = ctx.fact('shared.brandName');
  const offer = ctx.fact('shared.offer');
  const colors = ctx.text('shared.brandColors');
  const reference = ctx.text('shared.references');
  const audience = ctx.text('shared.audience');

  // Szenen
  const durations = sceneDurations(total, pace);
  const roles = SCENE_ROLES[goal] ?? SCENE_ROLES.sell;
  const middle = roles.slice(1);
  const endRole = ENDING_ROLES[ending] ?? ENDING_ROLES.open;
  let start = 0;
  const scenes: ScenePrompt[] = durations.map((seconds, i) => {
    const count = durations.length;
    let role: string;
    if (count === 1) role = `${t(roles[0][0], roles[0][1])}; ${t(endRole[0], endRole[1])}`;
    else if (i === 0) role = t(roles[0][0], roles[0][1]);
    else if (i === count - 1) role = t(endRole[0], endRole[1]);
    else {
      const pick = middle[(i - 1) % middle.length];
      const round = Math.floor((i - 1) / middle.length);
      role = t(pick[0], pick[1]) + (round > 0 ? t(' (Variation)', ' (variation)') : '');
    }
    const { camera, transition } = cameraFor(pace, i, count, t);
    const overlay = overlays
      ? i === count - 1 && ['website', 'contact', 'booking', 'logo'].includes(ending)
        ? t('Einblendung: siehe Abschluss', 'On-screen text: see ending')
        : `${t('Einblendung', 'On-screen text')}: [${t('OFFEN', 'OPEN')}: ${t(`kurzer Text zu Szene ${i + 1}`, `short text for scene ${i + 1}`)}]`
      : undefined;
    const title = `${t('Szene', 'Scene')} ${i + 1} · ${start}–${start + seconds} s (${seconds} s) · ${role}`;
    const prompt = [
      sentence(`${role}`),
      style && sentence(style),
      aspect && sentence(aspect),
      sentence(`${t('Kamera', 'Camera')}: ${camera}`),
      sentence(`${t('Übergang', 'Transition')}: ${transition}`),
      sentence(`${t('Dauer', 'Duration')}: ${seconds} ${t('Sekunden', 'seconds')}`),
      colors && sentence(`${t('Markenfarben', 'Brand colours')}: ${colors}`),
      sentence(t('Figuren, Produkt und Farben wie in den übrigen Szenen', 'Characters, product and colours as in the other scenes')),
      overlay && sentence(overlay),
    ].filter(Boolean).join(' ');
    const scene: ScenePrompt = { index: i + 1, title, start, end: start + seconds, seconds, prompt };
    start += seconds;
    return scene;
  });

  // Ton
  const voices = ctx.choices('video.delivery').filter((_, i) => ['voiceover', 'oncamera', 'avatar'].includes(delivery[i] ?? ''));
  const avatarNote = ctx.text('video.avatarNote');
  const spokenCode = ctx.raw('video.spokenLanguage');
  const spokenLanguage = spokenCode === CUSTOM
    ? ctx.values.get('video.spokenLanguage')?.custom.trim() || ctx.contentLanguage()
    : spokenCode ? languageName(spokenCode, lang, ctx.state.settings) : ctx.contentLanguage();
  const music = ctx.choice('video.music', 'zum Stil passend frei wählen', 'choose freely to match the style');

  const sound: string[] = [];
  if (delivery.includes('visuals')) sound.push(t('Keine Sprache und kein Text im Bild – nur Bilder und Musik.', 'No speech and no on-screen text – images and music only.'));
  if (speaking) sound.push(sentence(`${voices.join(t(' und ', ' and '))}${avatarNote ? ` (${avatarNote})` : ''}, ${t('Sprache', 'language')}: ${spokenLanguage}`));
  if (overlays) sound.push(t('Texteinblendungen kurz (höchstens sechs Wörter), gut lesbar im sicheren Bildbereich.', 'On-screen text short (six words at most), legible within the safe area.'));
  if (music) sound.push(sentence(`${t('Musik', 'Music')}: ${music}`));

  // Gesprochener Text getrennt von der Regie
  let spoken: string | undefined;
  if (speaking) {
    const script = ctx.text('video.script');
    if (script) {
      spoken = lines(quote(lang, script), t('(Wörtlich übernehmen. Nicht kürzen oder ergänzen.)', '(Use verbatim. Do not shorten or extend.)'));
    } else {
      ctx.openFacts.push('Sprechertext');
      const words = Math.max(1, Math.round(total * 2.2));
      spoken = `[${t('OFFEN', 'OPEN')}: ${t(`Sprechertext, etwa ${words} Wörter für ${total} Sekunden`, `voice-over script, about ${words} words for ${total} seconds`)}]`;
    }
  }

  // Abschluss
  const endingParts: string[] = [];
  const endDirective = ctx.choice('video.ending');
  if (ending === 'logo') {
    const slogan = ctx.fact('video.slogan');
    endingParts.push(`${t('Schlussbild: Logo', 'Final shot: logo')}${brand ? ` ${t('von', 'of')} ${brand}` : ''}${slogan ? ` ${t('mit Slogan', 'with slogan')} ${quote(lang, slogan)}` : ''}`);
  } else if (endDirective) {
    endingParts.push(endDirective);
  }
  const endFact = ending === 'website' ? ctx.fact('video.url') : ending === 'contact' ? ctx.fact('video.contact') : ending === 'booking' ? ctx.fact('video.booking') : undefined;
  if (endFact) endingParts.push(`${t('Eingeblendet', 'Displayed')}: ${endFact}`);
  const endText = ctx.text('video.endText');
  if (endText) endingParts.push(`${t('Wortlaut der Einblendung', 'On-screen wording')}: ${quote(lang, endText)}`);

  const header = [
    `${t('Format', 'Format')}: ${[aspect, `${total} ${t('Sekunden Gesamtlänge', 'seconds total')}`, placement].filter(Boolean).join(', ')}`,
    audience && `${t('Zielgruppe', 'Target audience')}: ${audience}`,
    ctx.choice('video.goal'),
    offer && `${t('Thema / Kernaussage', 'Topic / key message')}: ${offer}`,
    brand && `${t('Marke / Produkt', 'Brand / product')}: ${brand}`,
  ];

  const text = lines(
    t('VIDEO-PROMPT', 'VIDEO PROMPT'),
    ...header.map((h) => (h ? sentence(h) : '')),
    '',
    t('STIL', 'STYLE'),
    style && sentence(style),
    colors && sentence(`${t('Markenfarben', 'Brand colours')}: ${colors}`),
    reference && sentence(`${t('Referenz (nicht abgerufen, nur Hinweis)', 'Reference (not fetched, note only)')}: ${reference}`),
    ctx.choice('video.pace') && sentence(ctx.choice('video.pace')!),
    '',
    t('TON UND VERMITTLUNG', 'SOUND AND DELIVERY'),
    ...sound,
    '',
    `${t('SZENENFOLGE', 'SCENE SEQUENCE')} (${t('Summe', 'total')} ${durations.reduce((a, b) => a + b, 0)} s)`,
    ...scenes.flatMap((s) => [s.title, `  ${t('Regie', 'Direction')}: ${s.prompt}`]),
    spoken !== undefined && '',
    spoken !== undefined && `${t('GESPROCHENER TEXT', 'SPOKEN TEXT')} (${spokenLanguage}) – ${t('getrennt von den Regieanweisungen', 'separate from the direction')}`,
    spoken,
    '',
    t('ABSCHLUSS', 'ENDING'),
    ...endingParts.map(sentence),
    '',
    t('VORGABEN', 'RULES'),
    t('- Figuren, Produkt, Farben und Licht bleiben in allen Szenen konsistent.', '- Characters, product, colours and lighting stay consistent across all scenes.'),
    t('- Die Szenendauern ergeben zusammen genau die Gesamtlänge.', '- Scene durations add up exactly to the total length.'),
    t('- Keine erfundenen Namen, Zahlen, Preise, Logos oder Aussagen. Platzhalter [OFFEN: …] nicht selbst ausfüllen.', '- No invented names, numbers, prices, logos or claims. Do not fill in [OPEN: …] placeholders yourself.'),
  );

  if (!ctx.values.get('video.music')?.value) ctx.assumptions.push('Musik: nicht festgelegt');
  ctx.assumptions.push('Szenenfolge und Kameraführung: regelbasierter Vorschlag aus Ziel, Dynamik und Abschluss');
  return { format: 'video', text, scenes, negativePrompt: null, assumptions: ctx.assumptions, openFacts: ctx.openFacts };
}

// ── Foto & Bild ────────────────────────────────────────────────────────────

const COPY_SPACE: Record<string, [string, string]> = {
  left: [
    'Freiraum für Werbetext links: das Motiv steht im rechten Bilddrittel, die linke Bildhälfte bleibt ruhig, einfarbig und frei von Details',
    'copy space on the left: the subject sits in the right third, the left half stays calm, plain and free of detail',
  ],
  right: [
    'Freiraum für Werbetext rechts: das Motiv steht im linken Bilddrittel, die rechte Bildhälfte bleibt ruhig, einfarbig und frei von Details',
    'copy space on the right: the subject sits in the left third, the right half stays calm, plain and free of detail',
  ],
  top: [
    'Freiraum für Werbetext oben: das Motiv steht im unteren Bildbereich, das obere Drittel bleibt ruhig und frei von Details',
    'copy space at the top: the subject sits in the lower area, the top third stays calm and free of detail',
  ],
  bottom: [
    'Freiraum für Werbetext unten: das Motiv steht im oberen Bildbereich, das untere Drittel bleibt ruhig und frei von Details',
    'copy space at the bottom: the subject sits in the upper area, the bottom third stays calm and free of detail',
  ],
};

function buildImage(ctx: Ctx): BuildResult {
  const { t, lang } = ctx;
  const tool = ctx.state.settings.targetTool.image;
  const style = ctx.choice('image.style');
  const subject = ctx.choice('image.subject');
  const description = ctx.text('image.description');
  const productName = ctx.fact('shared.brandName');
  const environment = ctx.choice('image.environment');
  const light = ctx.choice('image.light');
  const composition = ctx.raw('image.composition') === 'space'
    ? (() => {
        const side = ctx.raw('image.copySpace');
        const pair = COPY_SPACE[side];
        return pair ? t(pair[0], pair[1]) : ctx.choice('image.composition');
      })()
    : ctx.choice('image.composition');
  const aspectValue = ctx.raw('image.aspect') === CUSTOM
    ? ctx.values.get('image.aspect')?.custom.trim() ?? ''
    : ctx.raw('image.aspect');
  const purpose = ctx.choice('image.purpose');
  const intent = ctx.text('image.intent');
  const audience = ctx.text('shared.audience');
  const reference = ctx.text('shared.references');

  const preserve = ctx.list('image.preserve');
  const colors = preserve.includes('brand') ? ctx.fact('shared.brandColors') : undefined;
  const preserveField = ctx.values.get('image.preserve')?.field;
  const keep = preserve
    .filter((v) => v !== 'brand' && v !== 'nothing')
    .map((v) => (preserveField && preserveField.kind !== 'text' ? directiveOf(preserveField, v, lang) : undefined))
    .filter((v): v is string => Boolean(v));
  const details = ctx.text('image.details');
  const exclusions = splitList(ctx.text('image.exclusions'));

  const subjectLine = [
    style,
    `${t('Hauptmotiv', 'main subject')}: ${[subject, description].filter(Boolean).join(t(' – ', ' – '))}`,
    productName ? `${t('Produkt', 'product')} ${quote(lang, productName)}` : undefined,
  ].filter(Boolean).join(', ');

  const paragraph = [
    sentence(subjectLine),
    environment && sentence(environment),
    composition && sentence(composition),
    light && sentence(light),
    colors && sentence(`${t('Farben: Markenfarben', 'Colours: brand colours')} ${colors}${t(' dominieren die Farbgebung', ' dominate the palette')}`),
    (keep.length > 0 || details) && sentence(`${t('Unverändert erhalten', 'Keep unchanged')}: ${[...keep, details].filter(Boolean).join('; ')}`),
    purpose && sentence(purpose),
    intent && sentence(`${t('Wirkung', 'Mood')}: ${intent}`),
    audience && sentence(`${t('Zielgruppe', 'Target audience')}: ${audience}`),
    aspectValue && tool !== 'midjourney' && sentence(`${t('Format', 'Format')}: ${t('Seitenverhältnis', 'aspect ratio')} ${aspectValue}`),
    exclusions.length > 0 && tool === 'generic' && sentence(`${t('Nicht im Bild', 'Not in the image')}: ${exclusions.join(', ')}`),
  ].filter(Boolean).join(' ');

  let mainPrompt = paragraph;
  if (tool === 'midjourney') {
    const params = [
      /^\d{1,2}:\d{1,2}$/.test(aspectValue) ? `--ar ${aspectValue}` : '',
      exclusions.length > 0 ? `--no ${exclusions.join(', ')}` : '',
    ].filter(Boolean).join(' ');
    if (params) mainPrompt = `${paragraph} ${params}`;
  }

  const negativePrompt = tool === 'stable-diffusion' && exclusions.length > 0 ? exclusions.join(', ') : null;

  const text = lines(
    mainPrompt,
    reference && '',
    reference && sentence(`${t('Referenz (nicht abgerufen, nur Hinweis)', 'Reference (not fetched, note only)')}: ${reference}`),
    preserve.includes('person') && '',
    preserve.includes('person') && t('Hinweis: Das Referenzbild der Person im Zielwerkzeug anhängen.', 'Note: attach the reference image of the person in the target tool.'),
  );

  return { format: 'image', text, scenes: [], negativePrompt, assumptions: ctx.assumptions, openFacts: ctx.openFacts };
}

// ── Landingpage ────────────────────────────────────────────────────────────

const CTA_LABELS: Record<string, [string, string]> = {
  buy: ['Jetzt kaufen', 'Buy now'],
  inquiry: ['Anfrage senden', 'Send enquiry'],
  book: ['Termin buchen', 'Book an appointment'],
  register: ['Jetzt registrieren', 'Register now'],
  download: ['Jetzt herunterladen', 'Download now'],
};

function ctaLabel(ctx: Ctx, action: string): string {
  const labels = CTA_LABELS[action];
  if (!labels) return '';
  const content = ctx.state.settings.contentLanguage;
  if (content === 'de') return quote(ctx.lang, labels[0]);
  if (content === 'en') return quote(ctx.lang, labels[1]);
  return `${quote(ctx.lang, labels[1])} ${ctx.t(`(sinngemäß auf ${ctx.contentLanguage()})`, `(phrased in ${ctx.contentLanguage()})`)}`;
}

const QUALITY_BLOCK = (t: Tr, kind: 'landing' | 'website') => [
  t('MOBILE DARSTELLUNG', 'MOBILE'),
  t('- Mobile-first, kein horizontales Scrollen, Touch-Ziele mindestens 44 × 44 px.', '- Mobile-first, no horizontal scrolling, touch targets at least 44 × 44 px.'),
  kind === 'landing'
    ? t('- Haupt-CTA auf dem Smartphone ohne Scrollen sichtbar und mit dem Daumen erreichbar.', '- Main CTA visible without scrolling on a phone and reachable with the thumb.')
    : t('- Navigation auf dem Smartphone als Menü-Button mit zugänglichem, per Tastatur bedienbarem Menü.', '- Navigation on phones as a menu button with an accessible, keyboard-operable menu.'),
  '',
  t('BARRIEREFREIHEIT', 'ACCESSIBILITY'),
  t('- Kontrast nach WCAG 2.2 AA (Text mindestens 4,5:1).', '- Contrast per WCAG 2.2 AA (text at least 4.5:1).'),
  t('- Formulare mit sichtbaren Labels, Fehlermeldungen direkt am Feld, Pflichtfelder gekennzeichnet.', '- Forms with visible labels, errors next to the field, required fields marked.'),
  t('- Vollständig per Tastatur bedienbar, sichtbare Fokusmarkierung, logische Überschriftenhierarchie, Alt-Texte für Bilder.', '- Fully keyboard operable, visible focus indicator, logical heading hierarchy, alt text for images.'),
  '',
  t('METADATEN UND SEO', 'METADATA AND SEO'),
  kind === 'landing'
    ? t('- Genau eine H1; Title höchstens 60 Zeichen; Meta-Description höchstens 155 Zeichen; Open-Graph-Bild und -Titel.', '- Exactly one H1; title at most 60 characters; meta description at most 155 characters; Open Graph image and title.')
    : t('- Je Seite eigener Title (höchstens 60 Zeichen), eigene Meta-Description (höchstens 155 Zeichen) und genau eine H1; sprechende URLs; sitemap.xml.', '- Per page a unique title (max. 60 characters), unique meta description (max. 155 characters) and exactly one H1; readable URLs; sitemap.xml.'),
  t('- Strukturierte Daten nur mit tatsächlich vorhandenen Angaben.', '- Structured data only with information that actually exists.'),
  '',
  t('PERFORMANCE', 'PERFORMANCE'),
  t('- Bilder in modernen Formaten mit festen Abmessungen, Lazy Loading unterhalb des ersten Bildschirms.', '- Images in modern formats with fixed dimensions, lazy loading below the first screen.'),
  t('- Keine render-blockierenden Skripte, Schriften mit font-display: swap, sparsamer Einsatz von Drittanbieter-Skripten.', '- No render-blocking scripts, fonts with font-display: swap, minimal third-party scripts.'),
];

const HONESTY_BLOCK = (t: Tr) => [
  t('VERBOTE', 'DO NOT'),
  t('- Keine erfundenen Kundenstimmen, Logos, Zertifikate, Auszeichnungen, Zahlen, Preise oder Rechtsangaben.', '- No invented testimonials, logos, certificates, awards, numbers, prices or legal statements.'),
  t('- Fehlende Angaben als [OFFEN: …] stehen lassen. Impressum und Datenschutz verlinken; deren Inhalte liefert der Betreiber.', '- Leave missing information as [OPEN: …]. Link imprint and privacy policy; the operator supplies their content.'),
];

const AGENT_NOTE = (t: Tr) => [
  '',
  t('UMSETZUNG', 'IMPLEMENTATION'),
  t('- Im bestehenden Projekt mit dem vorhandenen Stack und vorhandenen Komponenten arbeiten.', '- Work in the existing project with the existing stack and components.'),
  t('- Keine neuen kostenpflichtigen Dienste oder Abhängigkeiten ohne Rückfrage.', '- No new paid services or dependencies without asking.'),
];

function buildLanding(ctx: Ctx): BuildResult {
  const { t } = ctx;
  const action = ctx.raw('landing.action');
  const cta = ctaLabel(ctx, action);
  const brand = ctx.fact('shared.brandName');
  const offer = ctx.fact('shared.offer');
  const offerType = ctx.choice('landing.offerType');
  const audience = ctx.text('shared.audience');
  const look = ctx.choice('landing.look');
  const hero = ctx.choice('landing.hero');
  const reference = ctx.text('shared.references');
  const depth = ctx.raw('landing.depth');
  const proofs = ctx.text('landing.proofs');
  const palette = ctx.raw('landing.palette');
  const colors = palette === 'brand' ? ctx.fact('shared.brandColors') : undefined;
  const typography = ctx.choice('landing.type');

  let actionSection = '';
  let functionLine = '';
  if (action === 'buy') {
    const checkout = ctx.fact('landing.checkout');
    actionSection = t('Kaufbereich mit Angebot und Kaufknopf', 'Purchase section with offer and buy button');
    functionLine = `${t('Kaufknopf führt zu', 'Buy button leads to')}: ${checkout ?? '—'}. ${t('Preise nur aus vorhandenen Angaben.', 'Prices only from provided information.')}`;
  } else if (action === 'inquiry' || action === 'register') {
    const fields = ctx.choices('landing.formFields');
    actionSection = action === 'inquiry' ? t('Anfrageformular', 'Enquiry form') : t('Registrierungsformular', 'Registration form');
    functionLine = `${actionSection} ${t('mit den Feldern', 'with the fields')}: ${fields.join(', ')}. ${t('Bestätigung nach dem Absenden; Hinweis zur Datenverarbeitung (Text liefert der Betreiber).', 'Confirmation after submitting; data-processing notice (operator supplies the text).')}`;
  } else if (action === 'book') {
    const booking = ctx.fact('landing.booking');
    actionSection = t('Buchungsbereich', 'Booking section');
    functionLine = `${t('Terminbuchung über', 'Appointment booking via')}: ${booking ?? '—'}.`;
  } else if (action === 'download') {
    const download = ctx.fact('landing.download');
    actionSection = t('Download-Bereich', 'Download section');
    functionLine = `${t('Download', 'Download')}: ${download ?? '—'}. ${t('Dateiformat und Größe nur aus vorhandenen Angaben.', 'File format and size only from provided information.')}`;
  }

  const sections: string[] = [`${t('Hero', 'Hero')}`];
  if (depth === 'much') sections.push(t('Ausgangslage der Zielgruppe', 'The target group’s situation'));
  sections.push(depth === 'little' ? t('Nutzen in drei kurzen Punkten', 'Benefit in three short points') : t('Nutzen im Detail', 'Benefits in detail'));
  if (depth === 'some' || depth === 'much') sections.push(t('Ablauf in drei Schritten', 'Process in three steps'));
  if (depth === 'much' && proofs) sections.push(`${t('Nachweise (nur diese)', 'Proof (only these)')}: ${proofs}`);
  if (actionSection) sections.push(actionSection);
  if (depth === 'some' || depth === 'much') sections.push(t('FAQ (Antworten nur aus vorhandenen Informationen, sonst [OFFEN: …])', 'FAQ (answers only from available information, otherwise [OPEN: …])'));
  sections.push(t('Abschluss mit wiederholtem Haupt-CTA', 'Closing section repeating the main CTA'));

  const paletteLine = palette === 'brand'
    ? `${t('Markenfarben', 'Brand colours')}: ${colors ?? '—'}; ${t('die stärkste Farbe nur für den Haupt-CTA', 'the strongest colour reserved for the main CTA')}`
    : ctx.choice('landing.palette');
  if (palette === 'suggest') ctx.assumptions.push('Farbpalette: Vorschlag passend zum Look');

  const text = lines(
    t('BAUPROMPT LANDINGPAGE', 'BUILD PROMPT: LANDING PAGE'),
    sentence(`${t('Erstelle eine einzelne Landingpage für', 'Build a single landing page for')} ${brand ?? t('das Angebot', 'the offer')}${offerType ? ` (${offerType})` : ''}`),
    sentence(`${t('Sprache der Seiteninhalte', 'Language of the page content')}: ${ctx.contentLanguage()}`),
    '',
    t('SEITENZIEL', 'PAGE GOAL'),
    sentence(`${t('Genau eine Hauptaktion', 'Exactly one main action')}: ${ctx.choice('landing.action') ?? ''}; ${t('Haupt-CTA', 'main CTA')} ${cta}`),
    t('- Keine konkurrierenden Nebenaktionen; jeder Abschnitt führt zum Haupt-CTA.', '- No competing secondary actions; every section leads to the main CTA.'),
    '',
    t('NUTZENVERSPRECHEN', 'VALUE PROPOSITION'),
    offer && sentence(`${t('Angebot und Kundennutzen', 'Offer and customer benefit')}: ${offer}`),
    audience && sentence(`${t('Zielgruppe', 'Target audience')}: ${audience}`),
    t('- Die H1 formuliert den Nutzen für diese Zielgruppe in einem Satz.', '- The H1 states the benefit for this audience in one sentence.'),
    '',
    t('HERO (ERSTER SICHTBARER BEREICH)', 'HERO (FIRST VISIBLE AREA)'),
    hero && sentence(`${t('Blickfang', 'Focal point')}: ${hero}`),
    sentence(`${t('Haupt-CTA', 'Main CTA')} ${cta} ${t('ohne Scrollen sichtbar', 'visible without scrolling')}`),
    reference && sentence(`${t('Referenz oder vorhandene Assets (nicht abgerufen)', 'Reference or existing assets (not fetched)')}: ${reference}`),
    '',
    t('ABSCHNITTE IN DIESER REIHENFOLGE', 'SECTIONS IN THIS ORDER'),
    ...sections.map((s, i) => `${i + 1}. ${s}`),
    '',
    t('HANDLUNGSAUFRUF UND FUNKTIONEN (NUR DIESE TATSÄCHLICH UMSETZEN)', 'CALL TO ACTION AND FEATURES (IMPLEMENT ONLY THESE)'),
    functionLine && `- ${functionLine}`,
    '',
    t('GESTALTUNG', 'DESIGN'),
    look && sentence(`${t('Look', 'Look')}: ${look}`),
    paletteLine && sentence(`${t('Farben', 'Colours')}: ${paletteLine}`),
    typography && sentence(`${t('Typografie', 'Typography')}: ${typography}`),
    hero && look && sentence(`${t('Bildsprache', 'Imagery')}: ${t('passend zum Look; im Hero', 'matching the look; in the hero')} ${hero}`),
    '',
    ...QUALITY_BLOCK(t, 'landing'),
    '',
    ...HONESTY_BLOCK(t),
    ...(ctx.state.settings.targetTool.landing === 'coding-agent' ? AGENT_NOTE(t) : []),
  );

  return { format: 'landing', text, scenes: [], negativePrompt: null, assumptions: ctx.assumptions, openFacts: ctx.openFacts };
}

// ── Webseite ───────────────────────────────────────────────────────────────

const PAGE_TASKS: Record<string, [string, string]> = {
  home: ['Startseite: in Sekunden klären, was angeboten wird und für wen; direkter Einstieg in die Hauptaufgabe', 'Home: make clear within seconds what is offered and for whom; direct entry into the main task'],
  services: ['Leistungen: jede Leistung mit Nutzen, Ablauf und nächstem Schritt', 'Services: each service with benefit, process and next step'],
  about: ['Über uns: Menschen, Haltung und Arbeitsweise (nur vorhandene Angaben)', 'About: people, attitude and way of working (only provided information)'],
  projects: ['Projekte: Arbeiten mit Bild, Aufgabe und Ergebnis (nur echte Projekte)', 'Projects: work with image, task and result (real projects only)'],
  shop: ['Shop: Produktliste, Produktdetailseite, Warenkorb', 'Shop: product list, product detail page, cart'],
  blog: ['Blog / Aktuelles: Beiträge mit Datum und Kategorie', 'Blog / news: posts with date and category'],
  faq: ['FAQ: häufige Fragen als aufklappbare Liste (Antworten nur aus vorhandenen Informationen)', 'FAQ: common questions as an expandable list (answers only from available information)'],
  contact: ['Kontakt: alle Kontaktwege auf einen Blick', 'Contact: all contact channels at a glance'],
  members: ['Mitgliederbereich: geschützte Inhalte nach Anmeldung', 'Members area: protected content after sign-in'],
  legal: ['Impressum & Datenschutz: Pflichtseiten, Inhalte liefert der Betreiber', 'Imprint & privacy: mandatory pages, the operator supplies the content'],
};

const DESIGN_TYPE: Record<string, [string, string]> = {
  minimal: ['klare, moderne Sans-Serif mit wenigen Schriftgrößen', 'clean, modern sans-serif with few font sizes'],
  premium: ['elegante Serifenschrift für Überschriften, ruhige Sans-Serif für Text', 'elegant serif for headings, calm sans-serif for body text'],
  personal: ['freundliche, runde Sans-Serif', 'friendly, rounded sans-serif'],
  tech: ['präzise Sans-Serif, Monospace für Daten und Kennzeichnungen', 'precise sans-serif, monospace for data and labels'],
  creative: ['markante Überschriftenschrift mit starkem Größenkontrast', 'distinctive headline typeface with strong size contrast'],
};

function buildWebsite(ctx: Ctx): BuildResult {
  const { t } = ctx;
  const type = ctx.raw('website.type');
  const brand = ctx.fact('shared.brandName');
  const audience = ctx.text('shared.audience');
  const visitorGoal = ctx.choice('website.visitorGoal');
  const features = ctx.list('website.features');
  const pageValues = ctx.list('website.pages');
  const customPages = pageValues.includes(CUSTOM) ? splitList(ctx.values.get('website.pages')?.custom ?? '') : [];
  const pages = pageValues.filter((p) => p !== CUSTOM);
  const has = (f: string) => features.includes(f);

  const sitemap = [
    ...pages.map((p) => {
      const task = PAGE_TASKS[p];
      let line = task ? t(task[0], task[1]) : p;
      if (p === 'contact' && has('contact-form')) line += t('; mit Kontaktformular', '; with contact form');
      return line;
    }),
    ...customPages.map((name) => `${name}: ${t('eigener Bereich, Aufgabe mit dem Betreiber klären', 'custom section, clarify its purpose with the operator')}`),
  ];

  const navPages = pages.filter((p) => p !== 'legal' && p !== 'home');
  const pageName = (p: string) => (PAGE_TASKS[p] ? t(PAGE_TASKS[p][0], PAGE_TASKS[p][1]).split(':')[0] : p);

  // Funktionen, Daten, Rollen, Schnittstellen — nur aus gewählten Anforderungen
  const functions: string[] = [];
  if (has('contact-form')) functions.push(`${t('Kontaktformular mit den Feldern', 'Contact form with the fields')}: ${ctx.choices('website.contactFields').join(', ')}; ${t('Hinweis zur Datenverarbeitung (Text liefert der Betreiber)', 'data-processing notice (operator supplies the text)')}`);
  if (has('booking')) functions.push(`${t('Terminbuchung über', 'Appointment booking via')}: ${ctx.fact('website.booking') ?? '—'}`);
  if (has('search')) functions.push(t('Suche über alle Seiteninhalte', 'Search across all page content'));
  if (has('filter')) functions.push(`${t('Filter nach', 'Filter by')}: ${ctx.text('website.filter')}`);
  if (has('shop')) functions.push(`${t('Shop: Produkte, Warenkorb und Bestellung; Sortiment und Zahlung', 'Shop: products, cart and checkout; range and payment')}: ${ctx.fact('website.shop') ?? '—'}`);
  if (has('account')) functions.push(`${t('Kundenkonto: Anmeldung, Passwort-Zurücksetzen und Rollen', 'Customer account: sign-in, password reset and roles')}: ${ctx.text('website.roles')}`);
  if (has('multilingual')) functions.push(`${t('Mehrsprachigkeit', 'Multilingual')}: ${ctx.text('website.languages')}; ${t('Sprachumschalter und hreflang-Angaben', 'language switcher and hreflang tags')}`);

  const needsAuth = has('account');
  const needsDatabase = has('account') || has('shop');
  const needsPayments = has('shop');
  const needsCms = pages.includes('blog') || type === 'portal';
  const derived: string[] = [];
  const excluded: string[] = [];
  (needsAuth ? derived : excluded).push(t('Anmeldung', 'authentication'));
  (needsDatabase ? derived : excluded).push(t('Datenbank', 'database'));
  (needsPayments ? derived : excluded).push(t('Zahlungen', 'payments'));
  (needsCms ? derived : excluded).push(t('Redaktionssystem (CMS)', 'content management (CMS)'));

  const palette = ctx.raw('website.palette');
  const colors = palette === 'brand' ? ctx.fact('shared.brandColors') : undefined;
  if (palette === 'suggest') ctx.assumptions.push('Farbpalette: Vorschlag passend zur Gestaltung');
  const design = ctx.raw('website.design');
  const typography = DESIGN_TYPE[design];
  const reference = ctx.text('shared.references');
  const languageLine = has('multilingual')
    ? `${t('Sprachen', 'Languages')}: ${ctx.text('website.languages')}`
    : `${t('Sprache der Inhalte', 'Content language')}: ${ctx.contentLanguage()}`;

  const text = lines(
    t('BAUPROMPT WEBSEITE', 'BUILD PROMPT: WEBSITE'),
    sentence(`${t('Erstelle eine', 'Build a')} ${ctx.choice('website.type') ?? t('Website', 'website')}${brand ? ` ${t('für', 'for')} ${brand}` : ''}`),
    audience && sentence(`${t('Zielgruppe', 'Target audience')}: ${audience}`),
    visitorGoal && sentence(`${t('Hauptaufgabe der Besucher', 'Main visitor task')}: ${visitorGoal}`),
    sentence(languageLine),
    '',
    t('SITEMAP UND AUFGABEN DER SEITEN', 'SITEMAP AND PAGE PURPOSES'),
    ...sitemap.map((s, i) => `${i + 1}. ${s}`),
    '',
    t('NAVIGATION', 'NAVIGATION'),
    sentence(`${t('Hauptnavigation', 'Main navigation')}: ${[...navPages.map(pageName), ...customPages].join(', ') || t('Startseite', 'home')}`),
    t('- Logo bzw. Name führt zur Startseite; ein hervorgehobener Handlungsaufruf im Header führt zur Hauptaufgabe.', '- Logo or name links to home; one highlighted call to action in the header leads to the main task.'),
    pages.includes('legal') && t('- Impressum und Datenschutz im Footer.', '- Imprint and privacy policy in the footer.'),
    '',
    t('GEMEINSAME KOMPONENTEN', 'SHARED COMPONENTS'),
    t('- Header mit Navigation und Handlungsaufruf; Footer mit Kontakt und Pflichtlinks; Abschnitt mit Handlungsaufruf.', '- Header with navigation and call to action; footer with contact and mandatory links; call-to-action section.'),
    ...ctx.choices('website.content').map((c) => `- ${c}`),
    '',
    t('GESTALTUNG', 'DESIGN'),
    ctx.choice('website.design') && sentence(ctx.choice('website.design')!),
    sentence(`${t('Farben', 'Colours')}: ${palette === 'brand' ? `${t('Markenfarben', 'brand colours')} ${colors ?? '—'}` : t('eine zur Gestaltung passende Palette vorschlagen', 'propose a palette that fits the design')}`),
    typography && sentence(`${t('Typografie', 'Typography')}: ${t(typography[0], typography[1])}`),
    reference && sentence(`${t('Referenzen oder vorhandene Inhalte (nicht abgerufen)', 'References or existing content (not fetched)')}: ${reference}`),
    '',
    t('FUNKTIONEN (NUR DIESE TATSÄCHLICH UMSETZEN)', 'FEATURES (IMPLEMENT ONLY THESE)'),
    ...(functions.length > 0 ? functions.map((f) => `- ${f}`) : [t('- Keine zusätzlichen Funktionen; statische Seiten.', '- No additional features; static pages.')]),
    '',
    t('DATEN, ROLLEN UND SCHNITTSTELLEN', 'DATA, ROLES AND INTEGRATIONS'),
    derived.length > 0 && sentence(`${t('Erforderlich', 'Required')}: ${derived.join(', ')}`),
    excluded.length > 0 && sentence(`${t('Nicht umsetzen', 'Do not implement')}: ${excluded.join(', ')}`),
    '',
    ...QUALITY_BLOCK(t, 'website'),
    '',
    ...HONESTY_BLOCK(t),
    ...(ctx.state.settings.targetTool.website === 'coding-agent' ? AGENT_NOTE(t) : []),
  );

  const suggested = WEBSITE_PAGE_SUGGESTIONS[type] ?? [];
  if (suggested.length > 0 && suggested.every((p) => pages.includes(p)) && pages.length === suggested.length) {
    ctx.assumptions.push('Seitenstruktur: Standardvorschlag für die gewählte Website-Art');
  }
  return { format: 'website', text, scenes: [], negativePrompt: null, assumptions: ctx.assumptions, openFacts: ctx.openFacts };
}

// ── Einstieg ───────────────────────────────────────────────────────────────

export function buildPrompt(state: PromptMakerState): BuildResult | null {
  if (!state.format) return null;
  const ctx = new Ctx(state);
  switch (state.format) {
    case 'video': return buildVideo(ctx);
    case 'image': return buildImage(ctx);
    case 'landing': return buildLanding(ctx);
    case 'website': return buildWebsite(ctx);
    default: return null;
  }
}
