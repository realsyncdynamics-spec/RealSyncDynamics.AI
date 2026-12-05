/**
 * Prompt Maker — typisierte Fragenkonfiguration.
 *
 * Eine Konfiguration für alle vier Pfade statt vier kopierter Formulare.
 * Jede Auswahl trägt eine `directive`: die konkrete Anforderung, die sie im
 * Prompt erzeugt (z. B. „Dynamisch“ → kurze Einstellungen, schnelle Schnitte).
 */
import {
  CUSTOM,
  type AnswerContext,
  type AnswerValue,
  type ChoiceOption,
  type DeriveRule,
  type Directive,
  type FieldDef,
  type PromptFormat,
  type StepDef,
  type TextField,
} from './types';

const d = (de: string, en: string): Directive => ({ de, en });

const has = (ctx: AnswerContext, id: string, value: string): boolean => {
  const v = ctx.answers[id];
  return Array.isArray(v) ? v.includes(value) : v === value;
};

// ── Frage 1 ────────────────────────────────────────────────────────────────

export const QUESTION_1 = 'Was möchtest du erstellen?';

export const FORMAT_OPTIONS: readonly (ChoiceOption & { value: PromptFormat })[] = [
  { value: 'video', label: 'Video', hint: 'Werbefilm, Reel, Erklärvideo' },
  { value: 'image', label: 'Foto & Bild', hint: 'Produktbild, Social Media, Titelbild' },
  { value: 'landing', label: 'Landingpage', hint: 'Eine Seite für ein konkretes Angebot' },
  { value: 'website', label: 'Webseite', hint: 'Mehrere Seiten mit Navigation' },
];

// ── Gemeinsame Felder ──────────────────────────────────────────────────────

const audience = (required: boolean, label = 'Zielgruppe'): TextField => ({
  id: 'shared.audience',
  kind: 'text',
  sharedKey: 'audience',
  label: required ? label : `${label} (optional)`,
  placeholder: 'z. B. Hausbesitzer in der Region, die eine Heizung modernisieren wollen',
  required,
  maxLength: 240,
});

const brandName = (required: boolean, label = 'Marken- oder Produktname'): TextField => ({
  id: 'shared.brandName',
  kind: 'text',
  sharedKey: 'brandName',
  label,
  fact: true,
  required,
  maxLength: 120,
});

const brandColors = (required: boolean, showIf?: TextField['showIf']): TextField => ({
  id: 'shared.brandColors',
  kind: 'text',
  sharedKey: 'brandColors',
  label: required ? 'Markenfarben' : 'Markenfarben (optional)',
  placeholder: 'z. B. Dunkelblau #1B2A4A, Orange #F28C28',
  fact: required,
  required,
  maxLength: 200,
  ...(showIf ? { showIf } : {}),
});

const references = (label = 'Referenz (optional)'): TextField => ({
  id: 'shared.references',
  kind: 'text',
  sharedKey: 'references',
  label,
  help: 'Links werden nicht abgerufen oder ausgewertet. Sie stehen nur als Referenzangabe im Prompt.',
  placeholder: 'Beschreibung oder Link',
  maxLength: 400,
});

const CONTACT_FIELD_OPTIONS: readonly ChoiceOption[] = [
  { value: 'name', label: 'Name', directive: d('Name', 'name') },
  { value: 'email', label: 'E-Mail', directive: d('E-Mail', 'email') },
  { value: 'phone', label: 'Telefon', directive: d('Telefon', 'phone') },
  { value: 'company', label: 'Firma', directive: d('Firma', 'company') },
  { value: 'message', label: 'Nachricht', directive: d('Nachricht', 'message') },
];

// ── Pfad Video ─────────────────────────────────────────────────────────────

const SPEAKING = ['voiceover', 'oncamera', 'avatar'];
const isSpeaking = (ctx: AnswerContext) => SPEAKING.some((v) => has(ctx, 'video.delivery', v));

const VIDEO_STEPS: readonly StepDef[] = [
  {
    id: 'video-q2',
    number: 2,
    question: 'Wo wird dein Video gezeigt?',
    fields: [
      {
        id: 'video.placement',
        kind: 'single',
        label: 'Einsatzort',
        required: true,
        allowCustom: true,
        options: [
          { value: 'reels', label: 'Reels / TikTok / Shorts', hint: 'Vorschlag: Hochformat 9:16',
            directive: d('für Reels, TikTok und YouTube Shorts (mobil, oft ohne Ton, starker Einstieg in der ersten Sekunde)',
              'for Reels, TikTok and YouTube Shorts (mobile, often watched muted, strong hook within the first second)') },
          { value: 'youtube', label: 'YouTube / Website / Präsentation', hint: 'Vorschlag: Querformat 16:9',
            directive: d('für YouTube, die Website oder eine Präsentation (Querformat, mit Ton)',
              'for YouTube, a website or a presentation (landscape, with sound)') },
          { value: 'feed', label: 'Feed (Instagram, Facebook, LinkedIn)', hint: 'Vorschlag: quadratisch 1:1, alternativ Hochformat 4:5',
            directive: d('für den Social-Media-Feed (Scrollumfeld, Aussage auch ohne Ton verständlich)',
              'for the social media feed (scrolling context, message understandable without sound)') },
        ],
      },
      {
        id: 'video.aspect',
        kind: 'single',
        label: 'Seitenverhältnis',
        required: true,
        allowCustom: true,
        customLabel: 'Eigenes Verhältnis',
        options: [
          { value: '9:16', label: 'Hochformat 9:16', directive: d('Seitenverhältnis 9:16 (Hochformat)', 'aspect ratio 9:16 (vertical)') },
          { value: '16:9', label: 'Querformat 16:9', directive: d('Seitenverhältnis 16:9 (Querformat)', 'aspect ratio 16:9 (landscape)') },
          { value: '1:1', label: 'Quadratisch 1:1', directive: d('Seitenverhältnis 1:1 (quadratisch)', 'aspect ratio 1:1 (square)') },
          { value: '4:5', label: 'Hochformat 4:5', directive: d('Seitenverhältnis 4:5 (Hochformat)', 'aspect ratio 4:5 (portrait)') },
        ],
      },
      audience(false),
    ],
  },
  {
    id: 'video-q3',
    number: 3,
    question: 'Was soll das Video zeigen und erreichen?',
    fields: [
      {
        id: 'video.goal',
        kind: 'single',
        label: 'Ziel',
        required: true,
        options: [
          { value: 'sell', label: 'Produkt verkaufen',
            directive: d('Ziel: ein Produkt verkaufen – Produkt und Nutzen klar zeigen, am Ende ein Kaufimpuls',
              'Goal: sell a product – show the product and its benefit clearly, end with a purchase impulse') },
          { value: 'explain', label: 'Dienstleistung erklären',
            directive: d('Ziel: eine Dienstleistung verständlich erklären – Ausgangslage, Ablauf, Ergebnis',
              'Goal: explain a service clearly – starting point, process, result') },
          { value: 'brand', label: 'Marke vorstellen',
            directive: d('Ziel: die Marke vorstellen – Haltung, Menschen und Wiedererkennung',
              'Goal: introduce the brand – attitude, people and recognisability') },
          { value: 'story', label: 'Geschichte erzählen',
            directive: d('Ziel: eine Geschichte erzählen – Figur, Wendepunkt, Auflösung',
              'Goal: tell a story – character, turning point, resolution') },
        ],
      },
      {
        id: 'shared.offer',
        kind: 'text',
        sharedKey: 'offer',
        label: 'Thema, Angebot oder Kernaussage',
        placeholder: 'z. B. Wärmepumpe inklusive Montage in zwei Tagen',
        fact: true,
        required: true,
        multiline: true,
        maxLength: 400,
      },
      brandName(true),
    ],
  },
  {
    id: 'video-q4',
    number: 4,
    question: 'Welcher visuelle Stil passt dazu?',
    fields: [
      {
        id: 'video.style',
        kind: 'single',
        label: 'Stil',
        required: true,
        allowCustom: true,
        options: [
          { value: 'photoreal-ad', label: 'Fotorealistischer Werbefilm',
            directive: d('Look: fotorealistischer Werbefilm – hochwertige Ausleuchtung, saubere Produktdetails, kontrollierte Farbgebung',
              'Look: photorealistic commercial – high-end lighting, clean product detail, controlled colour grading') },
          { value: 'natural', label: 'Natürlich gefilmt',
            directive: d('Look: natürlich gefilmt – Handkamera-Anmutung, vorhandenes Licht, echte Umgebungen',
              'Look: naturally filmed – handheld feel, available light, real locations') },
          { value: 'cinematic', label: 'Filmisch & emotional',
            directive: d('Look: filmisch und emotional – weiches Gegenlicht, ruhige Farbstimmung, Fokus auf Gesichtern und Gesten',
              'Look: cinematic and emotional – soft backlight, calm colour mood, focus on faces and gestures') },
          { value: 'digital', label: 'Digitale Zukunftswelt',
            directive: d('Look: digitale Zukunftswelt – klare Lichtlinien, glatte Oberflächen, kühle Akzentfarben',
              'Look: digital future world – clean light lines, smooth surfaces, cool accent colours') },
          { value: 'animation', label: 'Animation',
            directive: d('Look: Animation – ein einheitlicher Zeichenstil in allen Szenen, klare Formen, flüssige Bewegungen',
              'Look: animation – one consistent drawing style across all scenes, clear shapes, fluid motion') },
        ],
      },
      brandColors(false),
      references(),
    ],
  },
  {
    id: 'video-q5',
    number: 5,
    question: 'Wie lang und wie dynamisch soll es werden?',
    fields: [
      {
        id: 'video.duration',
        kind: 'single',
        label: 'Gesamtlänge',
        required: true,
        allowCustom: true,
        customLabel: 'Eigene Dauer (Sekunden)',
        options: [
          { value: '15', label: '15 Sekunden' },
          { value: '30', label: '30 Sekunden' },
          { value: '60', label: '60 Sekunden' },
        ],
      },
      {
        id: 'video.pace',
        kind: 'single',
        label: 'Dynamik',
        required: true,
        options: [
          { value: 'calm', label: 'Ruhig & fließend',
            directive: d('Rhythmus: ruhig und fließend – lange Einstellungen, langsame Kamerafahrten, weiche Überblendungen',
              'Pacing: calm and flowing – long takes, slow camera moves, soft dissolves') },
          { value: 'dynamic', label: 'Dynamisch',
            directive: d('Rhythmus: dynamisch – kurze Einstellungen, schnelle Schnitte im Takt, bewegte Kamera mit Schwenks und Push-ins',
              'Pacing: dynamic – short shots, fast cuts on the beat, moving camera with pans and push-ins') },
          { value: 'buildup', label: 'Mit Spannungsaufbau',
            directive: d('Rhythmus: Spannungsaufbau – ruhiger Beginn, die Einstellungen werden kürzer, Höhepunkt kurz vor dem Ende',
              'Pacing: building tension – calm opening, shots get shorter, climax just before the end') },
        ],
      },
    ],
  },
  {
    id: 'video-q6',
    number: 6,
    question: 'Wie soll die Botschaft vermittelt werden?',
    fields: [
      {
        id: 'video.delivery',
        kind: 'multi',
        label: 'Vermittlung (Mehrfachauswahl)',
        required: true,
        options: [
          { value: 'voiceover', label: 'Sprecherstimme',
            directive: d('Sprecherstimme aus dem Off', 'off-screen voice-over') },
          { value: 'oncamera', label: 'Person vor der Kamera', incompatibleWith: ['avatar'],
            directive: d('eine Person spricht direkt in die Kamera', 'a person speaks directly to camera') },
          { value: 'avatar', label: 'Avatar', incompatibleWith: ['oncamera'],
            directive: d('ein digitaler Avatar spricht (Avatar im Zielwerkzeug auswählen)', 'a digital avatar speaks (select the avatar in the target tool)') },
          { value: 'overlays', label: 'Texteinblendungen',
            directive: d('kurze Texteinblendungen tragen die Kernaussagen', 'short on-screen text carries the key messages') },
          { value: 'visuals', label: 'Nur Bilder und Musik', exclusive: true,
            directive: d('keine Sprache und kein Text – nur Bilder und Musik', 'no speech and no text – images and music only') },
        ],
      },
      {
        id: 'video.spokenLanguage',
        kind: 'single',
        label: 'Sprache der Stimme',
        help: 'Ohne Auswahl gilt die Inhaltssprache aus den Einstellungen.',
        showIf: isSpeaking,
        allowCustom: true,
        options: [
          { value: 'de', label: 'Deutsch' },
          { value: 'en', label: 'Englisch' },
          { value: 'fr', label: 'Französisch' },
          { value: 'es', label: 'Spanisch' },
          { value: 'it', label: 'Italienisch' },
        ],
      },
      {
        id: 'video.music',
        kind: 'single',
        label: 'Musikstimmung',
        allowSuggest: true,
        options: [
          { value: 'none', label: 'Keine Musik', directive: d('keine Musik', 'no music') },
          { value: 'calm', label: 'Ruhig', directive: d('ruhige, zurückhaltende Musik', 'calm, understated music') },
          { value: 'uplifting', label: 'Positiv & treibend', directive: d('positive, treibende Musik', 'upbeat, driving music') },
          { value: 'epic', label: 'Groß & emotional', directive: d('große, emotionale Musik mit Steigerung', 'big, emotional music with a build') },
        ],
      },
      {
        id: 'video.script',
        kind: 'text',
        label: 'Gesprochener Text, wörtlich (optional)',
        help: 'Wird unverändert übernommen. Leer gelassen, markiert der Prompt den Sprechertext als offen.',
        multiline: true,
        maxLength: 1200,
        showIf: isSpeaking,
      },
      {
        id: 'video.avatarNote',
        kind: 'text',
        label: 'Avatar-Beschreibung (optional)',
        help: 'Avatar- und Stimmreferenzen lassen sich hier nicht hochladen. Wähle den Avatar im Zielwerkzeug; hier nur eine Beschreibung.',
        maxLength: 240,
        showIf: (ctx) => has(ctx, 'video.delivery', 'avatar'),
      },
    ],
  },
  {
    id: 'video-q7',
    number: 7,
    question: 'Womit soll das Video enden?',
    fields: [
      {
        id: 'video.ending',
        kind: 'single',
        label: 'Abschluss',
        required: true,
        options: [
          { value: 'product', label: 'Produktaufnahme',
            directive: d('Schlussbild: das Produkt groß und vollständig im Bild, ruhige Einstellung',
              'Final shot: the product large and complete in frame, steady shot') },
          { value: 'logo', label: 'Logo & Slogan',
            directive: d('Schlussbild: Logo mit Slogan', 'Final shot: logo with slogan') },
          { value: 'website', label: 'Website aufrufen',
            directive: d('Schlussbild: Aufforderung, die Website zu besuchen', 'Final shot: call to visit the website') },
          { value: 'contact', label: 'Kontakt aufnehmen',
            directive: d('Schlussbild: Aufforderung zur Kontaktaufnahme', 'Final shot: call to get in touch') },
          { value: 'booking', label: 'Termin buchen',
            directive: d('Schlussbild: Aufforderung, einen Termin zu buchen', 'Final shot: call to book an appointment') },
          { value: 'open', label: 'Offenes filmisches Ende',
            directive: d('Offenes filmisches Ende: die letzte Einstellung bleibt stehen, keine Einblendung',
              'Open cinematic ending: the last shot holds, no on-screen text') },
        ],
      },
      { id: 'video.slogan', kind: 'text', label: 'Slogan (wörtlich)', fact: true, required: true, maxLength: 120,
        showIf: (ctx) => has(ctx, 'video.ending', 'logo') },
      { id: 'video.url', kind: 'text', label: 'Website-Adresse', fact: true, required: true, inputMode: 'url', maxLength: 200,
        placeholder: 'z. B. beispiel.de', showIf: (ctx) => has(ctx, 'video.ending', 'website') },
      { id: 'video.contact', kind: 'text', label: 'Kontaktweg (Telefon, E-Mail oder Adresse)', fact: true, required: true, maxLength: 200,
        showIf: (ctx) => has(ctx, 'video.ending', 'contact') },
      { id: 'video.booking', kind: 'text', label: 'Buchungsadresse', fact: true, required: true, maxLength: 200,
        placeholder: 'z. B. beispiel.de/termin', showIf: (ctx) => has(ctx, 'video.ending', 'booking') },
      { id: 'video.endText', kind: 'text', label: 'Wortlaut der Einblendung (optional)', maxLength: 120,
        showIf: (ctx) => ['website', 'contact', 'booking'].some((v) => has(ctx, 'video.ending', v)) },
    ],
  },
];

// ── Pfad Foto & Bild ───────────────────────────────────────────────────────

const IMAGE_ASPECTS: readonly ChoiceOption[] = [
  { value: '1:1', label: 'Quadratisch 1:1' },
  { value: '4:5', label: 'Hochformat 4:5' },
  { value: '16:9', label: 'Querformat 16:9' },
  { value: '9:16', label: 'Hochformat 9:16' },
  { value: '3:2', label: 'Querformat 3:2' },
];

const IMAGE_STEPS: readonly StepDef[] = [
  {
    id: 'image-q2',
    number: 2,
    question: 'Wofür brauchst du das Bild?',
    fields: [
      {
        id: 'image.purpose',
        kind: 'single',
        label: 'Verwendung',
        required: true,
        options: [
          { value: 'shop', label: 'Shop-Produktbild', hint: 'Vorschlag: 1:1',
            directive: d('Verwendung: Produktbild für einen Onlineshop – Produkt vollständig und gut erkennbar',
              'Use: product image for an online shop – product complete and clearly recognisable') },
          { value: 'social', label: 'Social Media', hint: 'Vorschlag: 4:5',
            directive: d('Verwendung: Social-Media-Beitrag – Motiv auch auf kleinem Bildschirm sofort lesbar',
              'Use: social media post – subject instantly readable on a small screen') },
          { value: 'hero', label: 'Website-Titelbild', hint: 'Vorschlag: 16:9',
            directive: d('Verwendung: Titelbild einer Website – ruhige Bildfläche, funktioniert auch beschnitten',
              'Use: website hero image – calm image area, still works when cropped') },
          { value: 'ad', label: 'Werbeanzeige', hint: 'Vorschlag: 1:1',
            directive: d('Verwendung: Werbeanzeige – ein einziger, klarer Blickfang', 'Use: advertisement – one single, clear focal point') },
          { value: 'portrait', label: 'Porträt', hint: 'Vorschlag: 4:5',
            directive: d('Verwendung: Porträt – Person im Mittelpunkt, natürlicher Ausdruck', 'Use: portrait – person at the centre, natural expression') },
        ],
      },
      { id: 'image.aspect', kind: 'single', label: 'Seitenverhältnis', required: true, allowCustom: true,
        customLabel: 'Eigenes Verhältnis', options: IMAGE_ASPECTS },
      audience(false),
    ],
  },
  {
    id: 'image-q3',
    number: 3,
    question: 'Was soll das Hauptmotiv sein?',
    fields: [
      {
        id: 'image.subject',
        kind: 'single',
        label: 'Hauptmotiv',
        required: true,
        allowCustom: true,
        options: [
          { value: 'product', label: 'Produkt', directive: d('Produkt', 'product') },
          { value: 'person', label: 'Person', directive: d('Person', 'person') },
          { value: 'room', label: 'Raum', directive: d('Raum', 'interior space') },
          { value: 'landscape', label: 'Landschaft', directive: d('Landschaft', 'landscape') },
          { value: 'digital', label: 'Digitale Szene', directive: d('digitale Szene', 'digital scene') },
        ],
      },
      { id: 'image.description', kind: 'text', label: 'Beschreibung des Motivs', required: true, multiline: true, maxLength: 500,
        placeholder: 'z. B. matte, weiße Keramiktasse mit Holzdeckel' },
      { ...brandName(false, 'Produktname (optional)'), showIf: (ctx) => has(ctx, 'image.subject', 'product') },
      { id: 'image.intent', kind: 'text', label: 'Gewünschte Wirkung (optional)', maxLength: 200,
        placeholder: 'z. B. vertrauenswürdig und hochwertig' },
      references('Vorhandene Referenz (optional)'),
    ],
  },
  {
    id: 'image-q4',
    number: 4,
    question: 'Wie soll das Motiv dargestellt werden?',
    fields: [
      {
        id: 'image.style',
        kind: 'single',
        label: 'Darstellung',
        required: true,
        options: [
          { value: 'photoreal', label: 'Fotorealistisch',
            directive: d('fotorealistisch mit natürlichen Proportionen und Materialien', 'photorealistic with natural proportions and materials') },
          { value: 'natural', label: 'Natürlich & ungestellt',
            directive: d('natürlich und ungestellt, wie ein echter Moment', 'natural and unposed, like a real moment') },
          { value: 'studio', label: 'Hochwertige Studioaufnahme',
            directive: d('hochwertige Studioaufnahme mit kontrolliertem Licht und makellosen Oberflächen', 'high-end studio shot with controlled light and flawless surfaces') },
          { value: 'artistic', label: 'Künstlerisch',
            directive: d('künstlerische Interpretation mit freier Farb- und Formgebung', 'artistic interpretation with free use of colour and form') },
          { value: 'illustration', label: 'Illustration',
            directive: d('Illustration mit klaren Linien und flächigen Farben', 'illustration with clean lines and flat colours') },
        ],
      },
    ],
  },
  {
    id: 'image-q5',
    number: 5,
    question: 'Welche Umgebung und welches Licht passen dazu?',
    fields: [
      {
        id: 'image.environment',
        kind: 'single',
        label: 'Umgebung',
        required: true,
        allowCustom: true,
        options: [
          { value: 'studio', label: 'Studio', directive: d('im Studio vor ruhigem, einfarbigem Hintergrund', 'in a studio against a calm, single-colour background') },
          { value: 'everyday', label: 'Alltag', directive: d('in einer authentischen Alltagssituation', 'in an authentic everyday situation') },
          { value: 'nature', label: 'Natur', directive: d('in der Natur', 'outdoors in nature') },
          { value: 'architecture', label: 'Moderne Architektur', directive: d('in moderner Architektur mit klaren Linien', 'in modern architecture with clean lines') },
        ],
      },
      {
        id: 'image.light',
        kind: 'single',
        label: 'Licht',
        required: true,
        options: [
          { value: 'soft', label: 'Hell & weich', directive: d('helles, weiches Licht mit kaum harten Schatten', 'bright, soft light with hardly any hard shadows') },
          { value: 'warm', label: 'Warm', directive: d('warmes Licht mit goldenem Farbton', 'warm light with a golden tone') },
          { value: 'dramatic', label: 'Dunkel & dramatisch', directive: d('dunkles, dramatisches Licht mit starken Hell-Dunkel-Kontrasten', 'dark, dramatic light with strong contrast between light and shadow') },
        ],
      },
    ],
  },
  {
    id: 'image-q6',
    number: 6,
    question: 'Wie soll das Bild aufgebaut sein?',
    fields: [
      {
        id: 'image.composition',
        kind: 'single',
        label: 'Bildaufbau',
        required: true,
        options: [
          { value: 'closeup', label: 'Nahaufnahme',
            directive: d('Nahaufnahme auf Augenhöhe des Motivs, das Motiv füllt den Großteil des Bildes, Details im Fokus',
              'close-up at the subject’s eye level, the subject fills most of the frame, details in focus') },
          { value: 'full', label: 'Ganzes Motiv',
            directive: d('das ganze Motiv vollständig im Bild mit etwas Rand, frontale, leicht erhöhte Perspektive',
              'the entire subject fully in frame with some margin, frontal, slightly elevated perspective') },
          { value: 'context', label: 'Motiv in seiner Umgebung',
            directive: d('das Motiv in seiner Umgebung, Perspektive auf Augenhöhe, die Umgebung zeigt den Einsatz',
              'the subject within its surroundings, eye-level perspective, the surroundings show how it is used') },
          { value: 'space', label: 'Mit Freiraum für Werbetext',
            directive: d('Bildaufbau mit Freiraum für Werbetext', 'composition with empty space for ad copy') },
        ],
      },
      {
        id: 'image.copySpace',
        kind: 'single',
        label: 'Wo soll der Freiraum liegen?',
        required: true,
        showIf: (ctx) => has(ctx, 'image.composition', 'space'),
        options: [
          { value: 'left', label: 'Links', directive: d('links', 'left') },
          { value: 'right', label: 'Rechts', directive: d('rechts', 'right') },
          { value: 'top', label: 'Oben', directive: d('oben', 'top') },
          { value: 'bottom', label: 'Unten', directive: d('unten', 'bottom') },
        ],
      },
    ],
  },
  {
    id: 'image-q7',
    number: 7,
    question: 'Welche Farben und Details müssen erhalten bleiben?',
    fields: [
      {
        id: 'image.preserve',
        kind: 'multi',
        label: 'Muss erhalten bleiben (Mehrfachauswahl)',
        required: true,
        options: [
          { value: 'brand', label: 'Markenfarben', directive: d('Markenfarben', 'brand colours') },
          { value: 'product', label: 'Produktfarben', availableIf: (ctx) => has(ctx, 'image.subject', 'product'),
            directive: d('die originalen Produktfarben', 'the original product colours') },
          { value: 'person', label: 'Aussehen der Referenzperson', availableIf: (ctx) => has(ctx, 'image.subject', 'person'),
            directive: d('das Aussehen der Person aus dem Referenzbild (Gesicht, Haare, Statur; Referenzbild im Zielwerkzeug anhängen)',
              'the appearance of the person in the reference image (face, hair, build; attach the reference image in the target tool)') },
          { value: 'materials', label: 'Materialien', directive: d('Materialien und Oberflächen', 'materials and surfaces') },
          { value: 'nothing', label: 'Nichts Bestimmtes', exclusive: true },
        ],
      },
      brandColors(true, (ctx) => has(ctx, 'image.preserve', 'brand')),
      { id: 'image.details', kind: 'text', label: 'Details, die exakt erhalten bleiben müssen (optional)', maxLength: 300,
        placeholder: 'z. B. Etikett und Logo auf der Flasche' },
      { id: 'image.exclusions', kind: 'text', label: 'Ausschlüsse (optional)', maxLength: 300,
        placeholder: 'z. B. kein Text im Bild, keine weiteren Personen' },
    ],
  },
];

// ── Pfad Landingpage ───────────────────────────────────────────────────────

const LANDING_STEPS: readonly StepDef[] = [
  {
    id: 'landing-q2',
    number: 2,
    question: 'Welches konkrete Angebot steht im Mittelpunkt?',
    fields: [
      {
        id: 'landing.offerType',
        kind: 'single',
        label: 'Art des Angebots',
        required: true,
        options: [
          { value: 'product', label: 'Produkt', directive: d('ein Produkt', 'a product') },
          { value: 'service', label: 'Dienstleistung', directive: d('eine Dienstleistung', 'a service') },
          { value: 'event', label: 'Veranstaltung', directive: d('eine Veranstaltung', 'an event') },
          { value: 'app', label: 'App', directive: d('eine App', 'an app') },
          { value: 'free', label: 'Kostenloses Angebot', directive: d('ein kostenloses Angebot', 'a free offer') },
        ],
      },
      brandName(true, 'Marken-, Firmen- oder Produktname'),
      { id: 'shared.offer', kind: 'text', sharedKey: 'offer', label: 'Angebot und wichtigster Kundennutzen', fact: true,
        required: true, multiline: true, maxLength: 500, placeholder: 'z. B. Badsanierung aus einer Hand, fertig in zehn Werktagen' },
    ],
  },
  {
    id: 'landing-q3',
    number: 3,
    question: 'Wen möchtest du erreichen und welche Aktion ist das Ziel?',
    fields: [
      {
        id: 'landing.action',
        kind: 'single',
        label: 'Hauptaktion (genau eine)',
        required: true,
        options: [
          { value: 'buy', label: 'Kaufen', directive: d('Kaufen', 'Buy') },
          { value: 'inquiry', label: 'Anfrage senden', directive: d('Anfrage senden', 'Send an enquiry') },
          { value: 'book', label: 'Termin buchen', directive: d('Termin buchen', 'Book an appointment') },
          { value: 'register', label: 'Registrieren', directive: d('Registrieren', 'Register') },
          { value: 'download', label: 'Herunterladen', directive: d('Herunterladen', 'Download') },
        ],
      },
      audience(true),
    ],
  },
  {
    id: 'landing-q4',
    number: 4,
    question: 'Welcher Look passt zum Angebot?',
    fields: [
      {
        id: 'landing.look',
        kind: 'single',
        label: 'Look',
        required: true,
        options: [
          { value: 'clear', label: 'Klar & sachlich',
            directive: d('klar und sachlich – ruhiges Raster, viel Weißraum, nüchterne Bildsprache', 'clear and factual – calm grid, generous white space, sober imagery') },
          { value: 'premium', label: 'Edel & exklusiv',
            directive: d('edel und exklusiv – großzügige Abstände, wenige große Bilder, feine Details', 'premium and exclusive – generous spacing, few large images, refined details') },
          { value: 'personal', label: 'Persönlich & nahbar',
            directive: d('persönlich und nahbar – echte Menschen, warme Bilder, direkte Ansprache', 'personal and approachable – real people, warm images, direct address') },
          { value: 'tech', label: 'Modern & technisch',
            directive: d('modern und technisch – präzises Raster, Produktoberflächen, klare Datenpunkte', 'modern and technical – precise grid, product interfaces, clear data points') },
          { value: 'bold', label: 'Auffällig & kreativ',
            directive: d('auffällig und kreativ – starke Kontraste, große Typografie, ungewöhnliche Anordnung', 'bold and creative – strong contrast, large typography, unexpected layout') },
        ],
      },
    ],
  },
  {
    id: 'landing-q5',
    number: 5,
    question: 'Was soll im ersten sichtbaren Bereich dominieren?',
    fields: [
      {
        id: 'landing.hero',
        kind: 'single',
        label: 'Blickfang im Hero',
        required: true,
        options: [
          { value: 'photo', label: 'Produktfoto', directive: d('ein großes Produktfoto', 'a large product photo') },
          { value: 'person', label: 'Person', directive: d('eine Person, die das Angebot nutzt oder vertritt', 'a person who uses or represents the offer') },
          { value: 'app', label: 'App-Vorschau', directive: d('eine App-Vorschau im Geräterahmen', 'an app preview in a device frame') },
          { value: 'video', label: 'Video', directive: d('ein kurzes Video mit Standbild, ohne Autoplay mit Ton', 'a short video with poster image, no autoplay with sound') },
          { value: 'headline', label: 'Starke Überschrift', directive: d('eine große, starke Überschrift ohne dominierendes Bild', 'a large, strong headline without a dominant image') },
        ],
      },
      references('Vorhandene Referenz oder Projektassets (optional)'),
    ],
  },
  {
    id: 'landing-q6',
    number: 6,
    question: 'Welche Farben und welche Schriftwirkung passen zur Marke?',
    fields: [
      {
        id: 'landing.palette',
        kind: 'single',
        label: 'Farben',
        required: true,
        options: [
          { value: 'brand', label: 'Markenfarben', directive: d('Markenfarben', 'brand colours') },
          { value: 'light', label: 'Hell', directive: d('helle Grundfläche mit einer kräftigen Akzentfarbe für den Handlungsaufruf', 'light base with one strong accent colour for the call to action') },
          { value: 'dark', label: 'Dunkel', directive: d('dunkle Grundfläche mit heller Schrift und einer Akzentfarbe', 'dark base with light text and one accent colour') },
          { value: 'warm', label: 'Warm', directive: d('warme Farbtöne (Sand, Terrakotta, warmes Weiß)', 'warm tones (sand, terracotta, warm white)') },
          { value: 'suggest', label: 'Vorschlag erstellen', directive: d('eine zum Look passende Palette vorschlagen', 'propose a palette that fits the look') },
        ],
      },
      brandColors(true, (ctx) => has(ctx, 'landing.palette', 'brand')),
      {
        id: 'landing.type',
        kind: 'single',
        label: 'Schriftwirkung',
        required: true,
        options: [
          { value: 'modern', label: 'Klar & modern', directive: d('klare, moderne Sans-Serif', 'clean, modern sans-serif') },
          { value: 'elegant', label: 'Elegant', directive: d('elegante Serifenschrift für Überschriften, ruhige Sans-Serif für Text', 'elegant serif for headings, calm sans-serif for body text') },
          { value: 'bold', label: 'Markant', directive: d('markante, kräftige Überschriftenschrift', 'distinctive, heavy headline typeface') },
        ],
      },
    ],
  },
  {
    id: 'landing-q7',
    number: 7,
    question: 'Wie viel Erklärung brauchen deine Kunden vor der Entscheidung?',
    fields: [
      {
        id: 'landing.depth',
        kind: 'single',
        label: 'Umfang',
        required: true,
        options: [
          { value: 'little', label: 'Wenig – kurze Seite' },
          { value: 'some', label: 'Etwas – Nutzen, Ablauf und FAQ' },
          { value: 'much', label: 'Viel – vertiefte Erklärung mit vorhandenen Nachweisen' },
        ],
      },
      { id: 'landing.proofs', kind: 'text', label: 'Vorhandene Nachweise (optional)', multiline: true, maxLength: 500,
        help: 'Nur echte, vorhandene Nachweise. Ohne Angabe enthält die Seite keinen Nachweis-Abschnitt.',
        showIf: (ctx) => has(ctx, 'landing.depth', 'much') },
      { id: 'landing.formFields', kind: 'multi', label: 'Formularfelder', required: true, allowCustom: true,
        options: CONTACT_FIELD_OPTIONS,
        showIf: (ctx) => has(ctx, 'landing.action', 'inquiry') || has(ctx, 'landing.action', 'register') },
      { id: 'landing.booking', kind: 'text', label: 'Wie wird gebucht? (vorhandenes Buchungswerkzeug oder Link)', fact: true,
        required: true, maxLength: 200, showIf: (ctx) => has(ctx, 'landing.action', 'book') },
      { id: 'landing.checkout', kind: 'text', label: 'Wo wird gekauft? (Shop-Link oder Zahlungsanbieter)', fact: true,
        required: true, maxLength: 200, showIf: (ctx) => has(ctx, 'landing.action', 'buy') },
      { id: 'landing.download', kind: 'text', label: 'Was wird heruntergeladen?', fact: true, required: true, maxLength: 200,
        showIf: (ctx) => has(ctx, 'landing.action', 'download') },
    ],
  },
];

// ── Pfad Webseite ──────────────────────────────────────────────────────────

export const WEBSITE_PAGE_SUGGESTIONS: Record<string, readonly string[]> = {
  company: ['home', 'services', 'about', 'contact', 'legal'],
  portfolio: ['home', 'projects', 'about', 'contact', 'legal'],
  shop: ['home', 'shop', 'about', 'faq', 'contact', 'legal'],
  portal: ['home', 'blog', 'faq', 'about', 'contact', 'legal'],
  members: ['home', 'about', 'members', 'faq', 'contact', 'legal'],
};

const WEBSITE_STEPS: readonly StepDef[] = [
  {
    id: 'website-q2',
    number: 2,
    question: 'Welche Art von Webseite brauchst du?',
    fields: [
      {
        id: 'website.type',
        kind: 'single',
        label: 'Art der Webseite',
        required: true,
        options: [
          { value: 'company', label: 'Unternehmensseite', directive: d('Unternehmenswebsite', 'company website') },
          { value: 'portfolio', label: 'Portfolio', directive: d('Portfolio-Website', 'portfolio website') },
          { value: 'shop', label: 'Onlineshop', directive: d('Onlineshop', 'online shop') },
          { value: 'portal', label: 'Informationsportal', directive: d('Informationsportal', 'information portal') },
          { value: 'members', label: 'Mitgliederbereich', directive: d('Website mit Mitgliederbereich', 'website with a members area') },
        ],
      },
    ],
  },
  {
    id: 'website-q3',
    number: 3,
    question: 'Was sollen Besucher hauptsächlich finden oder erledigen?',
    fields: [
      {
        id: 'website.visitorGoal',
        kind: 'single',
        label: 'Hauptaufgabe der Besucher',
        required: true,
        options: [
          { value: 'services', label: 'Leistungen verstehen', directive: d('Leistungen verstehen', 'understand the services') },
          { value: 'work', label: 'Arbeiten ansehen', directive: d('Arbeiten ansehen', 'view the work') },
          { value: 'buy', label: 'Produkte kaufen', directive: d('Produkte kaufen', 'buy products') },
          { value: 'info', label: 'Informationen finden', directive: d('Informationen finden', 'find information') },
          { value: 'contact', label: 'Kontakt aufnehmen', directive: d('Kontakt aufnehmen', 'get in touch') },
        ],
      },
      audience(true),
      brandName(true, 'Name des Unternehmens oder der Marke'),
    ],
  },
  {
    id: 'website-q4',
    number: 4,
    question: 'Welche Seiten oder Bereiche werden gebraucht?',
    fields: [
      {
        id: 'website.pages',
        kind: 'multi',
        label: 'Seiten und Bereiche (Mehrfachauswahl)',
        required: true,
        allowCustom: true,
        customLabel: 'Eigene Bereiche (durch Komma getrennt)',
        options: [
          { value: 'home', label: 'Startseite' },
          { value: 'services', label: 'Leistungen' },
          { value: 'about', label: 'Über uns' },
          { value: 'projects', label: 'Projekte' },
          { value: 'shop', label: 'Shop' },
          { value: 'blog', label: 'Blog / Aktuelles' },
          { value: 'faq', label: 'FAQ' },
          { value: 'contact', label: 'Kontakt' },
          { value: 'members', label: 'Mitgliederbereich' },
          { value: 'legal', label: 'Impressum & Datenschutz' },
        ],
      },
    ],
  },
  {
    id: 'website-q5',
    number: 5,
    question: 'Welche Gestaltung passt zu deinem Auftritt?',
    fields: [
      {
        id: 'website.design',
        kind: 'single',
        label: 'Gestaltung',
        required: true,
        options: [
          { value: 'minimal', label: 'Minimalistisch', directive: d('minimalistisch – viel Weißraum, wenige Elemente, klare Hierarchie', 'minimalist – plenty of white space, few elements, clear hierarchy') },
          { value: 'premium', label: 'Hochwertig', directive: d('hochwertig – großzügige Abstände, große Bilder, feine Details', 'premium – generous spacing, large images, refined details') },
          { value: 'personal', label: 'Persönlich', directive: d('persönlich – echte Menschen, warme Bilder, direkte Ansprache', 'personal – real people, warm images, direct address') },
          { value: 'tech', label: 'Technisch', directive: d('technisch – präzises Raster, klare Linien, Daten und Details', 'technical – precise grid, clean lines, data and detail') },
          { value: 'creative', label: 'Kreativ', directive: d('kreativ – ungewöhnliche Anordnungen, starke Farbe, auffällige Typografie', 'creative – unusual layouts, strong colour, striking typography') },
        ],
      },
      {
        id: 'website.palette',
        kind: 'single',
        label: 'Farben',
        required: true,
        options: [
          { value: 'brand', label: 'Markenfarben übernehmen' },
          { value: 'suggest', label: 'Palette vorschlagen' },
        ],
      },
      brandColors(true, (ctx) => has(ctx, 'website.palette', 'brand')),
    ],
  },
  {
    id: 'website-q6',
    number: 6,
    question: 'Welche Inhalte sollen die Gestaltung prägen?',
    fields: [
      {
        id: 'website.content',
        kind: 'multi',
        label: 'Prägende Inhalte (Mehrfachauswahl)',
        required: true,
        options: [
          { value: 'photos', label: 'Große Fotos', directive: d('große, randlose Fotos als Abschnittsauftakt', 'large full-bleed photos opening sections') },
          { value: 'products', label: 'Produktbilder', directive: d('einheitliche Produktbilder auf ruhigem Hintergrund', 'consistent product images on a calm background') },
          { value: 'galleries', label: 'Projektgalerien', directive: d('Projektgalerien als Raster mit Großansicht', 'project galleries as a grid with enlarged view') },
          { value: 'videos', label: 'Videos', directive: d('Videos mit Standbild und Untertiteln, kein Autoplay mit Ton', 'videos with poster image and captions, no autoplay with sound') },
          { value: 'app', label: 'App-Vorschauen', directive: d('App-Vorschauen in Geräterahmen', 'app previews in device frames') },
          { value: 'text', label: 'Gut lesbare Texte', directive: d('gut lesbare Texte: 16–18 px Fließtext, 60–75 Zeichen Zeilenlänge, klare Zwischenüberschriften', 'readable text: 16–18 px body copy, 60–75 characters per line, clear subheadings') },
        ],
      },
      references('Referenzen oder vorhandene Inhalte (optional)'),
    ],
  },
  {
    id: 'website-q7',
    number: 7,
    question: 'Welche Funktionen müssen tatsächlich nutzbar sein?',
    fields: [
      {
        id: 'website.features',
        kind: 'multi',
        label: 'Funktionen (Mehrfachauswahl)',
        required: true,
        options: [
          { value: 'contact-form', label: 'Kontaktformular' },
          { value: 'booking', label: 'Terminbuchung' },
          { value: 'search', label: 'Suche' },
          { value: 'filter', label: 'Filter' },
          { value: 'shop', label: 'Shop' },
          { value: 'account', label: 'Kundenkonto' },
          { value: 'multilingual', label: 'Mehrsprachigkeit' },
          { value: 'none', label: 'Keine zusätzlichen Funktionen', exclusive: true },
        ],
      },
      { id: 'website.contactFields', kind: 'multi', label: 'Felder des Kontaktformulars', required: true, allowCustom: true,
        options: CONTACT_FIELD_OPTIONS, showIf: (ctx) => has(ctx, 'website.features', 'contact-form') },
      { id: 'website.booking', kind: 'text', label: 'Terminbuchung: vorhandenes Werkzeug oder Ablauf', fact: true, required: true,
        maxLength: 200, showIf: (ctx) => has(ctx, 'website.features', 'booking') },
      { id: 'website.filter', kind: 'text', label: 'Wonach wird gefiltert?', required: true, maxLength: 200,
        showIf: (ctx) => has(ctx, 'website.features', 'filter') },
      { id: 'website.shop', kind: 'text', label: 'Shop: Sortiment und Zahlungsanbieter', fact: true, required: true, maxLength: 300,
        showIf: (ctx) => has(ctx, 'website.features', 'shop') },
      { id: 'website.roles', kind: 'text', label: 'Kundenkonto: Wer meldet sich an und was ist dann möglich?', required: true,
        maxLength: 300, showIf: (ctx) => has(ctx, 'website.features', 'account') },
      { id: 'website.languages', kind: 'text', label: 'Sprachen', required: true, maxLength: 120,
        placeholder: 'z. B. Deutsch, Englisch', showIf: (ctx) => has(ctx, 'website.features', 'multilingual') },
    ],
  },
];

export const STEPS_BY_FORMAT: Record<PromptFormat, readonly StepDef[]> = {
  video: VIDEO_STEPS,
  image: IMAGE_STEPS,
  landing: LANDING_STEPS,
  website: WEBSITE_STEPS,
};

export const TOTAL_QUESTIONS = 7;

// ── Abgeleitete Vorschläge ─────────────────────────────────────────────────

const pick = (map: Record<string, string>) => (v: AnswerValue | undefined) =>
  typeof v === 'string' ? map[v] : undefined;

export const DERIVE_RULES: Record<PromptFormat, readonly DeriveRule[]> = {
  video: [
    {
      source: 'video.placement',
      target: 'video.aspect',
      suggest: pick({ reels: '9:16', youtube: '16:9', feed: '1:1' }),
      conflictOnMismatch: true,
      describe: (src, sug) => `Für „${src}“ ist ${sug} vorgeschlagen.`,
    },
  ],
  image: [
    {
      source: 'image.purpose',
      target: 'image.aspect',
      suggest: pick({ shop: '1:1', social: '4:5', hero: '16:9', ad: '1:1', portrait: '4:5' }),
      conflictOnMismatch: true,
      describe: (src, sug) => `Für „${src}“ ist ${sug} vorgeschlagen.`,
    },
  ],
  landing: [],
  website: [
    {
      source: 'website.type',
      target: 'website.pages',
      suggest: (v) => (typeof v === 'string' ? [...(WEBSITE_PAGE_SUGGESTIONS[v] ?? [])] : undefined),
      conflictOnMismatch: false,
      describe: (src, sug) => `Vorschlag für „${src}“: ${sug}.`,
    },
  ],
};

// ── Hilfen ─────────────────────────────────────────────────────────────────

export function allFields(format: PromptFormat): FieldDef[] {
  return STEPS_BY_FORMAT[format].flatMap((s) => s.fields);
}

export function findField(format: PromptFormat, id: string): FieldDef | undefined {
  return allFields(format).find((f) => f.id === id);
}

export function stepOfField(format: PromptFormat, id: string): StepDef | undefined {
  return STEPS_BY_FORMAT[format].find((s) => s.fields.some((f) => f.id === id));
}

export function optionLabel(field: FieldDef | undefined, value: string): string {
  if (!field || field.kind === 'text') return value;
  if (value === CUSTOM) return field.customLabel ?? 'Eigene Angabe';
  return field.options.find((o) => o.value === value)?.label ?? value;
}
