/**
 * RealSync Dynamics AI — Digital Avatar Builder V2.0
 * Central State Management, Undo/Redo History, Multi-Tenant API Client & 14 Industry Templates
 */

export const ASPECT_RATIOS = {
  '16:9': { label: '16:9 Querformat (YouTube / Präsentation)', w: 1280, h: 720, hdW: 1920, hdH: 1080 },
  '9:16': { label: '9:16 Hochformat (Reels / TikTok / Shorts)', w: 720, h: 1280, hdW: 1080, hdH: 1920 },
  '1:1': { label: '1:1 Quadrat (Social Media / Feed)', w: 1080, h: 1080, hdW: 1080, hdH: 1080 },
  '4:5': { label: '4:5 Portrait (Instagram Feed)', w: 864, h: 1080, hdW: 1080, hdH: 1350 },
  '4:3': { label: '4:3 Klassisch (Präsentation / Web)', w: 1024, h: 768, hdW: 1440, hdH: 1080 },
  custom: { label: 'Benutzerdefinierte Auflösung', w: 1280, h: 720, hdW: 1280, hdH: 720 }
};

export const PHOTO_SUIT_PRESETS = [
  { id: 'original', label: '↺ Original', hex: '#1c2026', strength: 0 },
  { id: 'navy', label: '👔 Navy-Blau', hex: '#142d5e', strength: 84 },
  { id: 'anthracite', label: '🖤 Anthrazit', hex: '#1e2430', strength: 78 },
  { id: 'bordeaux', label: '🍷 Bordeaux', hex: '#471525', strength: 82 },
  { id: 'forest', label: '🌲 Tannengrün', hex: '#14382b', strength: 82 },
  { id: 'sand', label: '🧥 Sand-Business', hex: '#594b3d', strength: 76 }
];

export const OUTFIT_CATALOG = [
  { id: 'business-suit', label: 'Business-Anzug', icon: '🤵', jacketHex: '#121620', shirtHex: '#f4f7fc', blazer: true, collar: true },
  { id: 'business-casual', label: 'Business Casual', icon: '👔', jacketHex: '#1e3356', shirtHex: '#eef3fb', blazer: true, collar: true },
  { id: 'casual', label: 'Freizeit', icon: '👕', jacketHex: '#232b38', shirtHex: '#1b2434', blazer: false, collar: false },
  { id: 'craftsman', label: 'Handwerker', icon: '🛠️', jacketHex: '#1f3b63', shirtHex: '#d97706', blazer: true, collar: true },
  { id: 'gastro', label: 'Gastronomie', icon: '🍽️', jacketHex: '#18181b', shirtHex: '#fafafa', blazer: true, collar: true },
  { id: 'medical', label: 'Medizin & Praxis', icon: '🩺', jacketHex: '#f1f5f9', shirtHex: '#0284c7', blazer: true, collar: true },
  { id: 'law', label: 'Kanzlei & Recht', icon: '⚖️', jacketHex: '#0f172a', shirtHex: '#ffffff', blazer: true, collar: true },
  { id: 'sport', label: 'Sport & Coaching', icon: '🏃', jacketHex: '#065f46', shirtHex: '#10b981', blazer: false, collar: false },
  { id: 'moderation', label: 'Moderation & Event', icon: '🎤', jacketHex: '#1e1b4b', shirtHex: '#e0e7ff', blazer: true, collar: true },
  { id: 'custom', label: 'Individuelles Outfit', icon: '🎨', jacketHex: '#162447', shirtHex: '#f8fafc', blazer: true, collar: true }
];

export const FACE_SCULPT_PRESETS = {
  formal: {
    id: 'formal',
    label: '👔 Förmlich & Souverän',
    tip: 'Kleinere, wache Augen, ruhiger geschlossener Business-Mund und markantere Kontur',
    eyeSize: -26,
    eyeFocus: 24,
    eyeSpacing: -4,
    formalCompose: 74,
    browFocus: 32,
    jawSculpt: 22,
    motionPreset: 'professional'
  },
  serious: {
    id: 'serious',
    label: '🎯 Markant & Ernst',
    tip: 'Deutlich kleinere, scharfe Augen, ernster Executive-Blick, geschlossener Mund und schmale Kieferlinie',
    eyeSize: -34,
    eyeFocus: 38,
    eyeSpacing: -5,
    formalCompose: 92,
    browFocus: 46,
    jawSculpt: 32,
    motionPreset: 'neutral'
  },
  natural: {
    id: 'natural',
    label: '🤝 Natürlich & Nahbar',
    tip: 'Natürlich verkleinerte Augen mit entspanntem Blick und dezentem, sympathischem Ausdruck',
    eyeSize: -20,
    eyeFocus: 16,
    eyeSpacing: -2,
    formalCompose: 38,
    browFocus: 18,
    jawSculpt: 14,
    motionPreset: 'calm'
  },
  original: {
    id: 'original',
    label: '↺ Original-Proportionen',
    tip: 'Unveränderte Augen- und Gesichtsproportionen der Ausgangsvorlage',
    eyeSize: 0,
    eyeFocus: 0,
    eyeSpacing: 0,
    formalCompose: 0,
    browFocus: 0,
    jawSculpt: 0,
    motionPreset: 'friendly'
  }
};

export const MOTION_PRESETS = {
  friendly: { label: 'Freundlich', smile: 0.72, blinkRate: 1.0, nod: 0.25, brow: 0.18, headMove: 0.45, breath: 1.0, eyeContact: 0.9 },
  professional: { label: 'Professionell', smile: 0.36, blinkRate: 0.9, nod: 0.20, brow: 0.12, headMove: 0.30, breath: 0.85, eyeContact: 0.95 },
  enthusiastic: { label: 'Begeistert', smile: 0.88, blinkRate: 1.15, nod: 0.50, brow: 0.42, headMove: 0.75, breath: 1.2, eyeContact: 0.9 },
  calm: { label: 'Ruhig', smile: 0.24, blinkRate: 0.75, nod: 0.10, brow: 0.06, headMove: 0.18, breath: 0.7, eyeContact: 0.95 },
  explaining: { label: 'Erklärend', smile: 0.42, blinkRate: 1.0, nod: 0.42, brow: 0.30, headMove: 0.55, breath: 1.0, eyeContact: 0.88 },
  sales: { label: 'Verkaufsgespräch', smile: 0.65, blinkRate: 1.0, nod: 0.38, brow: 0.25, headMove: 0.52, breath: 1.05, eyeContact: 0.96 },
  presentation: { label: 'Präsentation', smile: 0.50, blinkRate: 0.95, nod: 0.32, brow: 0.24, headMove: 0.48, breath: 1.0, eyeContact: 0.92 },
  neutral: { label: 'Neutral', smile: 0.08, blinkRate: 0.85, nod: 0.0, brow: 0.0, headMove: 0.12, breath: 0.75, eyeContact: 1.0 }
};

export const CAMERA_PRESETS_V2 = {
  portrait: { label: 'Porträt', pos: [0, 0.08, 5.35], target: [0, 0.04, 0] },
  closeup: { label: 'Nahaufnahme', pos: [0, 0.16, 4.80], target: [0, 0.12, 0] },
  upperbody: { label: 'Oberkörper', pos: [0, 0.02, 5.85], target: [0, -0.02, 0] },
  fullstage: { label: 'Ganzkörper / Bühne', pos: [0, -0.08, 7.15], target: [0, -0.10, 0] },
  interview: { label: 'Interview (Leicht seitlich)', pos: [-0.78, 0.06, 5.75], target: [0.04, 0.02, 0] },
  product: { label: 'Produktpräsentation (Platz rechts)', pos: [0.92, 0.04, 6.15], target: [0.50, 0.0, 0] },
  moderation: { label: 'Moderation', pos: [0, 0.04, 6.05], target: [0, 0.0, 0] },
  social: { label: 'Social Media (Dynamisch)', pos: [0.30, 0.08, 5.45], target: [0, 0.04, 0] },
  assistant: { label: 'Website-Assistent', pos: [0, 0.06, 5.55], target: [0, 0.02, 0] }
};

export const BACKGROUND_PRESETS = [
  { id: 'realsync-office', label: 'Dunkles Marken-Studio', color: '#070b14', type: '3d-office', tip: 'Edler, ruhiger Studio-Hintergrund für seriöse Unternehmensvideos' },
  { id: 'clean-slate', label: 'Nachtblau Schlicht', color: '#0f172a', type: 'solid', tip: 'Ruhiges Dunkelblau ohne Ablenkung' },
  { id: 'bright-office', label: 'Helles Beratungsbüro', color: '#e2e8f0', type: 'solid', tip: 'Freundlicher heller Hintergrund für Beratung, Schulung & Handel' },
  { id: 'workshop-warm', label: 'Handwerk & Werkstatt', color: '#271c15', type: 'solid', tip: 'Warmer Erdton – passend für Meisterbetriebe, Bau & Technik' },
  { id: 'medical-clean', label: 'Praxis & Gesundheit', color: '#dff2ef', type: 'solid', tip: 'Helles, beruhigendes Mintgrün für Arztpraxen & Pflege' },
  { id: 'gastro-evening', label: 'Gastronomie & Abendlicht', color: '#230b13', type: 'solid', tip: 'Warmer Bordeaux-Ton für Restaurants, Cafés & Events' },
  { id: 'law-library', label: 'Kanzlei & Finanzen', color: '#172033', type: 'solid', tip: 'Klassisches Marineblau für Rechtsanwälte, Steuerberater & Immobilien' },
  { id: 'hologram', label: 'Moderne 3D-Bühne', color: '#060c1a', type: '3d-grid', tip: 'Dezente 3D-Bodenlinien für Technik- und Produktvorstellungen' },
  { id: 'transparent', label: 'Freigestellt (ohne Hintergrund)', color: 'transparent', type: 'transparent', tip: 'Durchsichtiger Hintergrund zum Einfügen auf Webseiten oder Folien' },
  { id: 'greenscreen', label: 'Grüner Studio-Hintergrund', color: '#00d959', type: 'solid', tip: 'Klassischer Greenscreen zur Weiterverarbeitung in Schnittprogrammen' }
];

export const INDUSTRY_TEMPLATES = [
  {
    id: 'tpl-handwerk',
    industry: 'Handwerksbetriebe',
    icon: '🛠️',
    description: '2 Szenen (16:9) · Persönliche Begrüßung & Terminanfrage für Meisterbetriebe',
    recommendedVoice: 'dominik-studio-hd',
    aspectRatio: '16:9',
    outfit: 'craftsman',
    background: 'workshop-warm',
    camera: 'upperbody',
    motionPreset: 'friendly',
    titleText: 'Ihr Meisterbetrieb vor Ort · Jetzt unverbindlich anfragen',
    scenes: [
      {
        title: '1. Persönliche Begrüßung',
        duration: 7,
        transition: 'fade',
        subtitle: 'Herzlich willkommen in unserem Meisterbetrieb – wir packen Ihr Projekt sauber an!',
        script: 'Herzlich willkommen in unserem Meisterbetrieb! Schön, dass Sie vorbeischauen. Ich zeige Ihnen kurz, wie wir Ihr Vorhaben sauber, pünktlich und zum klaren Festpreis umsetzen.'
      },
      {
        title: '2. Termin & Rückruf',
        duration: 6,
        transition: 'fade',
        subtitle: 'Schildern Sie uns kurz Ihr Anliegen – wir rufen noch heute zurück.',
        script: 'Tragen Sie Ihren Wunschtermin einfach kurz ins Formular ein. Wir melden uns noch heute persönlich bei Ihnen zurück.'
      }
    ]
  },
  {
    id: 'tpl-gastro',
    industry: 'Gastronomie',
    icon: '🍷',
    description: '2 Szenen (9:16 Hochformat) · Einladung & Tischreservierung für Restaurants und Cafés',
    recommendedVoice: 'markus-freundlich',
    aspectRatio: '9:16',
    outfit: 'gastro',
    background: 'gastro-evening',
    camera: 'social',
    motionPreset: 'enthusiastic',
    titleText: 'Frisch aus unserer Küche · Jetzt Lieblingstisch sichern',
    scenes: [
      {
        title: '1. Herzlicher Empfang',
        duration: 6,
        transition: 'fade',
        subtitle: 'Schön, dass Sie da sind! Entdecken Sie unsere frische Saisonkarte.',
        script: 'Schön, dass Sie bei uns reinschauen! Freuen Sie sich auf frische regionale Zutaten und unsere aktuellen Empfehlungen aus der Küche.'
      },
      {
        title: '2. Tisch reservieren',
        duration: 5,
        transition: 'fade',
        subtitle: 'Reservieren Sie Ihren Tisch mit wenigen Klicks direkt online.',
        script: 'Sichern Sie sich Ihren Lieblingstisch für heute Abend ganz bequem mit einem Klick hier auf unserer Seite.'
      }
    ]
  },
  {
    id: 'tpl-immobilien',
    industry: 'Immobilien',
    icon: '🏢',
    description: '2 Szenen (16:9) · Seriöse Objektvorstellung & kostenfreie Immobilienbewertung',
    recommendedVoice: 'dominik-studio-hd',
    aspectRatio: '16:9',
    outfit: 'business-suit',
    background: 'realsync-office',
    camera: 'moderation',
    motionPreset: 'sales',
    titleText: 'Persönliche Immobilienberatung & Marktwertermittlung',
    scenes: [
      {
        title: '1. Vertrauen & Erfahrung',
        duration: 7,
        transition: 'fade',
        subtitle: 'Wir begleiten Ihren Immobilienverkauf oder Ihre Suche persönlich vor Ort.',
        script: 'Sie möchten Ihre Immobilie sicher zum besten Marktpreis verkaufen oder suchen Ihr neues Zuhause? Ich begleite Sie persönlich von der Bewertung bis zum Notartermin.'
      },
      {
        title: '2. Kostenfreie Ersteinschätzung',
        duration: 6,
        transition: 'fade',
        subtitle: 'Jetzt unverbindliches Beratungsgespräch vereinbaren.',
        script: 'Fordern Sie jetzt Ihre unverbindliche Ersteinschätzung an – diskret, fundiert und direkt aus Ihrer Region.'
      }
    ]
  },
  {
    id: 'tpl-arztpraxis',
    industry: 'Arztpraxen',
    icon: '🩺',
    description: '2 Szenen (16:9) · Ruhige Patienten-Orientierung, Terminwunsch & Rezeptservice',
    recommendedVoice: 'markus-ruhig',
    aspectRatio: '16:9',
    outfit: 'medical',
    background: 'medical-clean',
    camera: 'portrait',
    motionPreset: 'calm',
    titleText: 'Willkommen in unserer Praxis · Termine & Rezepte online',
    scenes: [
      {
        title: '1. Ruhige Patienten-Begrüßung',
        duration: 7,
        transition: 'fade',
        subtitle: 'Herzlich willkommen in unserer Praxis – wir nehmen uns Zeit für Sie.',
        script: 'Guten Tag und herzlich willkommen in unserer Praxis. Damit Ihr Besuch so entspannt wie möglich verläuft, haben wir die wichtigsten Wege hier kurz für Sie gebündelt.'
      },
      {
        title: '2. Online-Termin & Folgerezept',
        duration: 6,
        transition: 'fade',
        subtitle: 'Termine und Folgerezepte rund um die Uhr bequem online anfragen.',
        script: 'Vereinbaren Sie Ihren Wunschtermin oder bestellen Sie ein Folgerezept jederzeit in Ruhe online – ohne Warteschleife am Telefon.'
      }
    ]
  },
  {
    id: 'tpl-kanzlei',
    industry: 'Rechtsanwälte',
    icon: '⚖️',
    description: '2 Szenen (16:9) · Souveräne Mandanten-Begrüßung & vertrauliche Ersteinschätzung',
    recommendedVoice: 'markus-ruhig',
    aspectRatio: '16:9',
    outfit: 'law',
    background: 'law-library',
    camera: 'interview',
    motionPreset: 'professional',
    titleText: 'Vertrauliche Ersteinschätzung & persönliche Mandantenbetreuung',
    scenes: [
      {
        title: '1. Klare Orientierung',
        duration: 7,
        transition: 'fade',
        subtitle: 'Rechtliche Fragen verdienen klare und verständliche Antworten.',
        script: 'Guten Tag. Wenn es um Ihr gutes Recht geht, zählen klare Worte und eine verlässliche Strategie statt komplizierter Paragraphen.'
      },
      {
        title: '2. Vertrauliche Kontaktaufnahme',
        duration: 6,
        transition: 'fade',
        subtitle: 'Schildern Sie uns Ihren Fall vertraulich für eine zeitnahe Rückmeldung.',
        script: 'Schildern Sie uns Ihr Anliegen einfach vertraulich über das Formular. Wir melden uns zeitnah mit einer klaren Einschätzung bei Ihnen.'
      }
    ]
  },
  {
    id: 'tpl-friseur',
    industry: 'Friseure',
    icon: '✂️',
    description: '2 Szenen (9:16 Hochformat) · Sympathisches Salon-Video für Instagram & Webseite',
    recommendedVoice: 'ramona-studio',
    aspectRatio: '9:16',
    outfit: 'casual',
    background: 'clean-slate',
    camera: 'social',
    motionPreset: 'friendly',
    titleText: 'Dein neuer Look · Freie Wunschtermine diese Woche',
    scenes: [
      {
        title: '1. Frischer Stil im Salon',
        duration: 5,
        transition: 'fade',
        subtitle: 'Zeit für frischen Wind und typgerechte Beratung in unserem Salon!',
        script: 'Lust auf einen frischen Schnitt, natürliche Farben oder ein neues Styling? Bei uns stehst du mit deiner persönlichen Beratung im Mittelpunkt.'
      },
      {
        title: '2. Direkt Wunschtermin buchen',
        duration: 5,
        transition: 'fade',
        subtitle: 'Such dir deinen freien Termin direkt mit einem Klick online aus.',
        script: 'Such dir deinen freien Wunschtermin für diese Woche direkt hier online aus – wir freuen uns auf dich!'
      }
    ]
  },
  {
    id: 'tpl-tattoo',
    industry: 'Tattoo-Studios',
    icon: '🖋️',
    description: '2 Szenen (9:16 Hochformat) · Individuelles Motiv-Briefing & Beratungstermin',
    recommendedVoice: 'markus-ruhig',
    aspectRatio: '9:16',
    outfit: 'casual',
    background: 'clean-slate',
    camera: 'closeup',
    motionPreset: 'calm',
    titleText: 'Individuelles Tattoo-Design · Persönliches Vorgespräch',
    scenes: [
      {
        title: '1. Dein Unikat entsteht',
        duration: 6,
        transition: 'cut',
        subtitle: 'Jedes Motiv entwerfen wir individuell genau nach deiner Vorstellung.',
        script: 'Bei uns gibt es keine Motive von der Stange. Jedes Design entsteht im persönlichen Gespräch genau nach deiner Idee und deinem Stil.'
      },
      {
        title: '2. Referenzbild senden',
        duration: 5,
        transition: 'fade',
        subtitle: 'Schick uns deine Idee und sichere dir deinen Beratungstermin.',
        script: 'Schick uns einfach deine Motiv-Idee herüber und sichere dir deinen unverbindlichen Beratungstermin im Studio.'
      }
    ]
  },
  {
    id: 'tpl-einzelhandel',
    industry: 'Einzelhandel',
    icon: '🛍️',
    description: '2 Szenen (4:5 Feed-Format) · Aktuelle Neuheiten & Reservierung im Ladengeschäft',
    recommendedVoice: 'ramona-studio',
    aspectRatio: '4:5',
    outfit: 'business-casual',
    background: 'bright-office',
    camera: 'product',
    motionPreset: 'enthusiastic',
    titleText: 'Frisch eingetroffen · Vor Ort anprobieren & reservieren',
    scenes: [
      {
        title: '1. Highlights der Woche',
        duration: 6,
        transition: 'fade',
        subtitle: 'Entdecken Sie unsere neuesten Lieblingsstücke direkt bei uns im Geschäft!',
        script: 'Schauen Sie mal, was heute frisch bei uns im Laden eingetroffen ist! Wir haben die schönsten Neuheiten der Saison für Sie zusammengestellt.'
      },
      {
        title: '2. Im Geschäft zurücklegen',
        duration: 5,
        transition: 'fade',
        subtitle: 'Auf Wunsch legen wir Ihren Favoriten gerne unverbindlich für Sie zurück.',
        script: 'Schreiben Sie uns kurz, dann legen wir Ihr Wunschstück gerne unverbindlich zur Ansicht für Sie zurück.'
      }
    ]
  },
  {
    id: 'tpl-beratung',
    industry: 'Unternehmensberatung',
    icon: '📈',
    description: '2 Szenen (16:9) · Klare Vorstellung für Mittelstand, Strategie & Digitalisierung',
    recommendedVoice: 'dominik-studio-hd',
    aspectRatio: '16:9',
    outfit: 'business-suit',
    background: 'realsync-office',
    camera: 'moderation',
    motionPreset: 'presentation',
    titleText: 'Klare Prozesse & messbare Entlastung für den Mittelstand',
    scenes: [
      {
        title: '1. Nutzen auf den Punkt',
        duration: 7,
        transition: 'fade',
        subtitle: 'Wir entlasten Ihr Team spürbar im Tagesgeschäft.',
        script: 'Viele Betriebe verlieren jeden Tag wertvolle Stunden durch doppelte Handgriffe. Wir helfen Ihnen, Abläufe einfach, sicher und verständlich zu automatisieren.'
      },
      {
        title: '2. Erstgespräch vereinbaren',
        duration: 6,
        transition: 'fade',
        subtitle: 'In 20 Minuten prüfen wir gemeinsam Ihre größten Zeitgewinner.',
        script: 'Lassen Sie uns in einem kurzen Gespräch unverbindlich prüfen, welcher Schritt Ihrem Unternehmen sofort am meisten Zeit spart.'
      }
    ]
  },
  {
    id: 'tpl-onlineshop',
    industry: 'Online-Shops',
    icon: '📦',
    description: '2 Szenen (1:1 Quadrat) · Persönlicher digitaler Kaufberater auf Produktseiten',
    recommendedVoice: 'markus-freundlich',
    aspectRatio: '1:1',
    outfit: 'business-casual',
    background: 'clean-slate',
    camera: 'product',
    motionPreset: 'sales',
    titleText: 'Ihr persönlicher Kaufberater · In 30 Sekunden zum passenden Modell',
    scenes: [
      {
        title: '1. Entscheidungshilfe',
        duration: 6,
        transition: 'fade',
        subtitle: 'Unsicher bei der Auswahl? Ich helfe Ihnen in wenigen Sekunden weiter.',
        script: 'Sie überlegen noch, welche Ausführung am besten zu Ihrem Einsatz passt? Ich fasse Ihnen die wichtigsten Unterschiede kurz und ehrlich zusammen.'
      },
      {
        title: '2. Direkt Frage stellen',
        duration: 5,
        transition: 'fade',
        subtitle: 'Stellen Sie Ihre Frage einfach direkt hier im Fenster.',
        script: 'Tippen Sie Ihre Frage einfach unten ein – ich gebe Ihnen sofort die passende Empfehlung.'
      }
    ]
  },
  {
    id: 'tpl-produkt',
    industry: 'Produktpräsentationen',
    icon: '🚀',
    description: '2 Szenen (16:9) · Verständliche Produktvorstellung mit Platz für Einblendungen',
    recommendedVoice: 'lukas-klar',
    aspectRatio: '16:9',
    outfit: 'moderation',
    background: 'hologram',
    camera: 'product',
    motionPreset: 'explaining',
    titleText: 'Neu vorgestellt · Alle Vorteile in einer Minute erklärt',
    scenes: [
      {
        title: '1. Problem & Lösung',
        duration: 7,
        transition: 'fade',
        subtitle: 'Auf einen Blick: Was unsere Lösung im Alltag wirklich leichter macht.',
        script: 'Hier sehen Sie auf einen Blick, wie unsere neue Lösung funktioniert und wie viel Zeit Sie damit schon ab dem ersten Tag einsparen.'
      },
      {
        title: '2. Live ausprobieren',
        duration: 6,
        transition: 'fade',
        subtitle: 'Starten Sie jetzt direkt Ihre persönliche Vorschau.',
        script: 'Probieren Sie es am besten gleich selbst aus oder wünschen Sie sich eine kurze persönliche Vorführung.'
      }
    ]
  },
  {
    id: 'tpl-social',
    industry: 'Social Media',
    icon: '📱',
    description: '2 Szenen (9:16 Hochformat) · Aufmerksamkeitsstarker Kurzclip für Reels, TikTok & Shorts',
    recommendedVoice: 'markus-freundlich',
    aspectRatio: '9:16',
    outfit: 'casual',
    background: 'realsync-office',
    camera: 'social',
    motionPreset: 'enthusiastic',
    titleText: '3 Praxis-Tipps für mehr Kundenanfragen über deine Webseite',
    scenes: [
      {
        title: '1. Starker Einstieg',
        duration: 5,
        transition: 'cut',
        subtitle: 'Warum springen Besucher auf Webseiten ohne Anfrage wieder ab?',
        script: 'Wusstest du, dass die meisten Besucher eine Webseite nach wenigen Sekunden verlassen, nur weil niemand sofort ihre erste Frage beantwortet?'
      },
      {
        title: '2. Lösung & Aufruf',
        duration: 5,
        transition: 'fade',
        subtitle: 'Ein persönlicher Avatar begrüßt deine Kunden rund um die Uhr!',
        script: 'Mit deinem eigenen sprechenden Avatar begrüßt du jeden Besucher persönlich. Schreib uns kurz, wenn wir das für dich einrichten sollen!'
      }
    ]
  },
  {
    id: 'tpl-schulung',
    industry: 'Mitarbeiterschulungen',
    icon: '🎓',
    description: '2 Szenen (16:9) · Freundliches Lern- und Einarbeitungsvideo für neue Teammitglieder',
    recommendedVoice: 'ramona-studio',
    aspectRatio: '16:9',
    outfit: 'business-casual',
    background: 'bright-office',
    camera: 'moderation',
    motionPreset: 'explaining',
    titleText: 'Willkommen im Team · Schritt für Schritt gut eingearbeitet',
    scenes: [
      {
        title: '1. Herzlich willkommen im Team',
        duration: 7,
        transition: 'fade',
        subtitle: 'Schön, dass du im Team bist! Hier erfährst du die wichtigsten Schritte.',
        script: 'Herzlich willkommen im Team! In diesem kurzen Video zeige ich dir Schritt für Schritt, wie unser Tagesablauf aussieht und wo du alle Vorlagen findest.'
      },
      {
        title: '2. Checkliste & Ansprechpartner',
        duration: 6,
        transition: 'fade',
        subtitle: 'Alle Unterlagen kannst du jederzeit in Ruhe noch einmal nachschlagen.',
        script: 'Geh die Punkte ganz entspannt in deinem Tempo durch – und wenn Fragen auftauchen, sind wir jederzeit für dich da.'
      }
    ]
  },
  {
    id: 'tpl-website-greeting',
    industry: 'Website-Begrüßung',
    icon: '👋',
    description: '2 Szenen (16:9) · Perfekt für deinen eingebetteten Live-Avatar auf der Startseite',
    recommendedVoice: 'dominik-studio-hd',
    aspectRatio: '16:9',
    outfit: 'business-suit',
    background: 'realsync-office',
    camera: 'assistant',
    motionPreset: 'friendly',
    titleText: 'Ihr persönlicher Ansprechpartner · Direkt hier auf unserer Seite',
    scenes: [
      {
        title: '1. Freundlicher Empfang',
        duration: 6,
        transition: 'fade',
        subtitle: 'Hallo und herzlich willkommen! Wie darf ich Ihnen heute weiterhelfen?',
        script: 'Hallo und herzlich willkommen auf unserer Webseite! Ich bin Ihr digitaler Mitarbeiter und beantworte Ihnen gerne direkt Ihre ersten Fragen.'
      },
      {
        title: '2. Rückruf anbieten',
        duration: 6,
        transition: 'fade',
        subtitle: 'Auf Wunsch merke ich gerne direkt einen persönlichen Rückruf für Sie vor.',
        script: 'Oder hinterlassen Sie kurz Ihren Namen und Ihre Nummer – dann meldet sich unser Team persönlich bei Ihnen.'
      }
    ]
  }
];

export function createDefaultProjectState() {
  return {
    projectId: '',
    projectName: 'Mein RealSync Avatar-Projekt',
    appMode: 'avatar', // 'avatar' | 'video' | 'live'
    aspectRatio: '16:9',
    customWidth: 1280,
    customHeight: 720,

    // Technical & visual distinction required by Section 4:
    // '3d-model' | '2.5d-relief' | '2d-animated' | 'static-photo'
    avatarRepresentation: '2.5d-relief',
    avatarPresetId: 'founder-rigged',
    customPortraitUrl: '',
    customModel3dUrl: '',
    avatarName: 'Founder Avatar (RealSync)',

    // Appearance & Styling (Section 6)
    styling: {
      outfitId: 'business-suit',
      jacketHex: '#121620',
      shirtHex: '#f4f7fc',
      glassesMode: 'off', // 'dark' | 'tint' | 'clear-glasses' | 'off'
      showEarStuds: true,
      showChoker: true,
      showTattoo: true,
      headwear: 'none', // 'none' | 'cap' | 'hardhat'
      hairBaseHex: '#634329',
      hairHighlightHex: '#b88852',
      hairVolume: 1.0,
      stubbleAmount: 0.64,
      skinHex: '#e6b292',
      companyLogoUrl: ''
    },

    // Non-destructive Picsart Image Adjustments, Photo Garment Recolor, Retouch Inpainting & Outpainting (Section 5)
    imageAdjustments: {
      brightness: 100,
      contrast: 100,
      saturation: 100,
      temperature: 0, // -50 cool .. +50 warm
      sharpness: 0,   // 0 .. 100
      blur: 0,        // 0 .. 20 px
      opacity: 100,
      shadow: 0,
      rotation: 0,
      flipH: false,
      flipV: false,
      scale: 100,
      cropPreset: 'free',
      filterPreset: 'none',
      bgRemovedDataUrl: '',
      photoSuitPreset: 'original',
      photoSuitHex: '#142d5e',
      photoSuitStrength: 0,
      outpaintMode: 'none', // 'none' | 'expand-18' | 'wide-16-9' | 'tall-9-16'
      retouchDataUrl: '',
      retouchBrushSize: 28
    },

    // Multi-Layer Overlay Stack (Text, Logos, Images, Shapes with Masks & Groups)
    layers: [
      {
        id: 'lyr_title_1',
        type: 'text',
        name: 'Bauchbinde / Titel',
        text: 'RealSync Dynamics AI — Ihr digitaler Ansprechpartner',
        x: 0.5,
        y: 0.88,
        scale: 1.0,
        opacity: 1.0,
        color: '#ffffff',
        bgColor: 'rgba(13, 22, 44, 0.82)',
        visible: false,
        locked: false,
        group: 'Texte',
        mask: 'none'
      }
    ],

    // Facial Proportions, Eye Sizing & Formal Executive Composure
    faceSculpt: {
      preset: 'formal',
      eyeSize: -26,       // -45 .. +20 (%) -> negative shrinks oversized cartoon eyes to realistic human proportions
      eyeFocus: 24,       // 0 .. 100 (%)   -> lowers upper lids gently & adds natural orbital shadow while keeping eyes alert
      eyeSpacing: -4,     // -25 .. +25 (%) -> horizontal inter-pupillary adjustment
      formalCompose: 74,  // 0 .. 100 (%)   -> closes wide teeth-grin into composed formal executive mouth & steady posture
      browFocus: 32,      // -25 .. +60 (%) -> lowers & levels eyebrows for serious executive authority
      jawSculpt: 22       // -25 .. +45 (%) -> tapers mid-cheek & sharpens masculine jawline
    },

    // Expression & Motion Settings (Section 8)
    motion: {
      preset: 'professional',
      blink: 1.0,
      smile: 0.32,
      gazeX: 0.0,
      gazeY: 0.0,
      eyeContact: 0.96,
      headMovement: 0.28,
      nod: 0.16,
      breathing: 0.85,
      lipSyncStrength: 1.0,
      eyebrows: 0.10,
      postureFollow: 0.26,
      intensity: 0.92
    },

    // Voice & Speech Settings (Section 7 — Natural Human Neural Studio Voices)
    voice: {
      voiceURI: 'dominik-studio-hd',
      neuralVoiceId: 'dominik-studio-hd',
      rate: 1.0,
      pitch: 1.0,
      volume: 0.95,
      bgMusicTrack: 'none', // 'none' | 'ambient-tech' | 'warm-acoustic' | 'uploaded'
      bgMusicUrl: '',
      bgMusicVolume: 0.18,
      uploadedVoiceUrl: '',
      uploadedVoiceName: '',
      pronunciations: [{ from: 'RealSync', to: 'Riel-Sünk' }],
      consentGranted: false
    },

    // Camera, Background & 3D Studio Lighting (Section 9)
    studio: {
      cameraPreset: 'upperbody',
      cameraZoom: 1.0,
      cameraMotion: 'none', // 'none' | 'gentle-dolly' | 'slow-orbit'
      dofBlur: 0,
      backgroundId: 'realsync-office',
      customBgUrl: '',
      customBgColor: '#070b14',
      keyLightIntensity: 1.75,
      fillLightIntensity: 0.95,
      rimLightIntensity: 7.0,
      ambientIntensity: 1.15,
      shadowsEnabled: true,
      envReflection: 1.0,
      quality: 'high' // 'low' | 'medium' | 'high'
    },

    // Effects (Section 10 / Menu 10)
    effects: {
      vignette: 0,
      warmGrade: 0,
      rimGlow: 20,
      subtitlesEnabled: true
    },

    // Multi-Scene Video Editor & 7-Track Structure (Section 10)
    activeSceneIndex: 0,
    scenes: [
      {
        id: 'scn_1',
        title: 'Szene 1 — Begrüßung',
        duration: 7,
        transition: 'fade',
        script: 'Hallo und herzlich willkommen! Ich bin Ihr digitaler Avatar von RealSync Dynamics AI. Laden Sie einfach Ihr eigenes Foto hoch oder passen Sie dieses Projekt direkt an.',
        avatarRepresentation: '2.5d-relief',
        backgroundId: 'realsync-office',
        cameraPreset: 'upperbody',
        audioUrl: '',
        subtitleText: 'Hallo und herzlich willkommen bei RealSync Dynamics AI!'
      }
    ]
  };
}

export class BuilderStore {
  constructor() {
    this.tenantId = localStorage.getItem('rs_tenant_id') || 'realsync_main';
    this.accessToken = sessionStorage.getItem('rs_sb_access_token') || '';
    this.authSession = {
      mode: 'unknown',
      authenticated: false,
      user: null,
      role: '',
      tenant_name: '',
      memberships: []
    };
    this.consumeSsoTokenFromLocation();
    this.theme = localStorage.getItem('rs_theme') || 'dark';
    this.expertMode = false;
    this.snapGuides = false;
    this.guidesOverlayVisible = false;

    this.state = createDefaultProjectState();
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = false;
    this.lastSavedAt = null;
    this.listeners = new Set();

    this.providers = {};
    this.mediaItems = [];
    this.activeUploadXhr = null;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify(reason = 'update') {
    for (const fn of this.listeners) {
      try {
        fn(this.state, reason);
      } catch (e) {
        console.error('Store listener error:', e);
      }
    }
  }

  consumeSsoTokenFromLocation() {
    if (typeof window === 'undefined') return;
    try {
      const hash = window.location.hash ? window.location.hash.slice(1) : '';
      if (!hash) return;
      const hp = new URLSearchParams(hash);
      const tok = hp.get('rs_sso') || hp.get('access_token') || '';
      if (tok && tok.length >= 16) {
        this.accessToken = tok;
        sessionStorage.setItem('rs_sb_access_token', tok);
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    } catch (_e) {}
  }

  getAuthHeaders(extra = {}) {
    const h = {
      'X-Tenant-Id': this.tenantId,
      ...extra
    };
    if (this.accessToken) {
      h.Authorization = `Bearer ${this.accessToken}`;
    }
    return h;
  }

  async syncAuthSession() {
    try {
      const resp = await fetch('/api/auth/session', {
        method: 'GET',
        headers: this.getAuthHeaders()
      });
      const data = await resp.json().catch(() => ({}));
      this.authSession = {
        mode: data.mode || 'supabase_cloud',
        authenticated: Boolean(data.authenticated),
        user: data.user || null,
        role: data.role || '',
        tenant_name: data.tenant_name || '',
        memberships: Array.isArray(data.memberships) ? data.memberships : [],
        error: data.error || ''
      };
      if (this.authSession.authenticated && data.tenant_id) {
        this.tenantId = data.tenant_id;
        localStorage.setItem('rs_tenant_id', this.tenantId);
      } else if (this.authSession.mode === 'supabase_cloud' && !this.authSession.authenticated) {
        this.accessToken = '';
        sessionStorage.removeItem('rs_sb_access_token');
      }
      this.notify('auth-updated');
      return this.authSession;
    } catch (_e) {
      return this.authSession;
    }
  }

  async loginWithSupabase(email, password) {
    const resp = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.authenticated) {
      throw new Error(data.error || `Anmeldung fehlgeschlagen (${resp.status})`);
    }
    if (data.access_token) {
      this.accessToken = data.access_token;
      sessionStorage.setItem('rs_sb_access_token', data.access_token);
    }
    if (data.tenant_id) {
      this.tenantId = data.tenant_id;
      localStorage.setItem('rs_tenant_id', data.tenant_id);
    }
    await this.syncAuthSession();
    return this.authSession;
  }

  async logoutSupabase() {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: this.getAuthHeaders()
    }).catch(() => {});
    this.accessToken = '';
    sessionStorage.removeItem('rs_sb_access_token');
    await this.syncAuthSession();
  }

  setTenant(newTenantId) {
    if (this.authSession.mode === 'supabase_cloud') {
      const allowed = (this.authSession.memberships || []).some((m) => m.tenant_id === newTenantId);
      if (!allowed) {
        throw new Error('Mandantenwechsel abgelehnt: Keine verifizierte Mitgliedschaft.');
      }
    }
    this.tenantId = newTenantId;
    localStorage.setItem('rs_tenant_id', newTenantId);
    this.state = createDefaultProjectState();
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = false;
    this.notify('tenant-changed');
  }

  resetToNewProject() {
    this.pushUndoSnapshot('Neues Projekt');
    this.state = createDefaultProjectState();
    this.dirty = true;
    this.notify('new-project');
  }

  pushUndoSnapshot(label = 'Änderung') {
    const snap = JSON.stringify(this.state);
    if (this.undoStack.length > 0 && this.undoStack[this.undoStack.length - 1].snap === snap) {
      return;
    }
    this.undoStack.push({ label, snap });
    if (this.undoStack.length > 45) this.undoStack.shift();
    this.redoStack = [];
    this.dirty = true;
  }

  mutate(mutatorFn, label = 'Änderung') {
    this.pushUndoSnapshot(label);
    mutatorFn(this.state);
    this.dirty = true;
    this.notify(label);
  }

  undo() {
    if (this.undoStack.length === 0) return false;
    const currentSnap = JSON.stringify(this.state);
    const prev = this.undoStack.pop();
    this.redoStack.push({ label: prev.label, snap: currentSnap });
    this.state = JSON.parse(prev.snap);
    this.dirty = true;
    this.notify('undo');
    return prev.label;
  }

  redo() {
    if (this.redoStack.length === 0) return false;
    const currentSnap = JSON.stringify(this.state);
    const next = this.redoStack.pop();
    this.undoStack.push({ label: next.label, snap: currentSnap });
    this.state = JSON.parse(next.snap);
    this.dirty = true;
    this.notify('redo');
    return next.label;
  }

  async apiFetch(path, options = {}) {
    const headers = this.getAuthHeaders(options.headers || {});
    if (options.body && typeof options.body === 'string' && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    const resp = await fetch(path, { ...options, headers });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      if (resp.status === 401) {
        this.notify('auth-required');
      }
      const err = new Error(data.error || `Serverfehler (${resp.status})`);
      err.status = resp.status;
      err.code = data.code || '';
      throw err;
    }
    return data;
  }

  uploadMediaFile(file, { name = '', projectId = '', onProgress = null } = {}) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      this.activeUploadXhr = xhr;
      xhr.open('POST', '/api/media/upload', true);
      xhr.setRequestHeader('X-Tenant-Id', this.tenantId);
      if (this.accessToken) {
        xhr.setRequestHeader('Authorization', `Bearer ${this.accessToken}`);
      }

      if (xhr.upload && onProgress) {
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) {
            onProgress(Math.round((ev.loaded / ev.total) * 100));
          }
        };
      }

      xhr.onload = () => {
        this.activeUploadXhr = null;
        let parsed = {};
        try {
          parsed = JSON.parse(xhr.responseText || '{}');
        } catch (_e) {}
        if (xhr.status >= 200 && xhr.status < 300 && parsed.item) {
          this.mediaItems.unshift(parsed.item);
          this.notify('media-uploaded');
          resolve(parsed.item);
        } else {
          reject(new Error(parsed.error || `Upload fehlgeschlagen (Status ${xhr.status}).`));
        }
      };

      xhr.onerror = () => {
        this.activeUploadXhr = null;
        reject(new Error('Netzwerkfehler beim Datei-Upload.'));
      };

      xhr.onabort = () => {
        this.activeUploadXhr = null;
        reject(new Error('Upload wurde abgebrochen.'));
      };

      const fd = new FormData();
      fd.append('file', file, file.name || 'upload.bin');
      if (name) fd.append('name', name);
      if (projectId || this.state.projectId) fd.append('project_id', projectId || this.state.projectId);
      xhr.send(fd);
    });
  }

  cancelActiveUpload() {
    if (this.activeUploadXhr) {
      this.activeUploadXhr.abort();
      this.activeUploadXhr = null;
      return true;
    }
    return false;
  }

  async refreshProviders() {
    const res = await this.apiFetch('/api/providers/status');
    this.providers = res.providers || {};
    return this.providers;
  }

  async refreshMedia() {
    const res = await this.apiFetch('/api/media');
    this.mediaItems = res.items || [];
    this.notify('media-refreshed');
    return this.mediaItems;
  }

  async saveProject(thumbnailData = '') {
    const payload = {
      id: this.state.projectId || undefined,
      name: this.state.projectName,
      aspect_ratio: this.state.aspectRatio,
      mode: this.state.appMode,
      state: this.state,
      thumbnail_data: thumbnailData
    };
    const res = await this.apiFetch('/api/projects', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    this.state.projectId = res.id;
    this.dirty = false;
    this.lastSavedAt = new Date();
    localStorage.setItem(`rs_last_project_${this.tenantId}`, res.id);
    this.notify('project-saved');
    return res;
  }

  async loadProject(projectId) {
    const res = await this.apiFetch(`/api/projects/${encodeURIComponent(projectId)}`);
    if (res.project && res.project.state) {
      const defaults = createDefaultProjectState();
      const loaded = res.project.state;
      this.undoStack = [];
      this.redoStack = [];
      this.state = {
        ...defaults,
        ...loaded,
        faceSculpt: { ...defaults.faceSculpt, ...(loaded.faceSculpt || {}) },
        projectId: res.project.id
      };
      // Migrate projects saved before faceSculpt existed so old wide-grin defaults become composed & formal
      if (!loaded.faceSculpt && this.state.motion && this.state.motion.preset === 'friendly') {
        this.state.motion = { ...defaults.motion };
      }
      this.dirty = false;
      this.lastSavedAt = new Date(res.project.updated_at * 1000);
      localStorage.setItem(`rs_last_project_${this.tenantId}`, res.project.id);
      this.notify('project-loaded');
    }
    return res.project;
  }

  applyIndustryTemplate(templateId) {
    const tpl = INDUSTRY_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return false;
    const outfitObj = OUTFIT_CATALOG.find((o) => o.id === tpl.outfit) || OUTFIT_CATALOG[0];
    const motionObj = MOTION_PRESETS[tpl.motionPreset] || MOTION_PRESETS.friendly;

    this.mutate((s) => {
      s.projectName = `${tpl.industry} — Avatar-Projekt`;
      s.aspectRatio = tpl.aspectRatio;
      s.styling.outfitId = outfitObj.id;
      s.styling.jacketHex = outfitObj.jacketHex;
      s.styling.shirtHex = outfitObj.shirtHex;
      s.studio.backgroundId = tpl.background;
      s.studio.cameraPreset = tpl.camera;
      s.motion.preset = tpl.motionPreset;
      s.motion.smile = motionObj.smile;
      s.motion.nod = motionObj.nod;
      s.motion.headMovement = motionObj.headMove;
      s.motion.eyebrows = motionObj.brow;

      if (tpl.recommendedVoice) {
        s.voice.voiceURI = tpl.recommendedVoice;
        s.voice.neuralVoiceId = tpl.recommendedVoice;
      }

      s.scenes = tpl.scenes.map((sc, idx) => ({
        id: `scn_${Date.now()}_${idx}`,
        title: sc.title,
        duration: sc.duration,
        transition: sc.transition,
        script: sc.script,
        avatarRepresentation: s.avatarRepresentation,
        backgroundId: tpl.background,
        cameraPreset: tpl.camera,
        audioUrl: '',
        subtitleText: sc.subtitle || sc.script
      }));
      s.activeSceneIndex = 0;

      // Update or add top title banner layer (positioned at y=0.11 so it never overlaps bottom subtitle!)
      const titleLayer = s.layers.find((l) => l.type === 'text');
      if (titleLayer) {
        titleLayer.text = tpl.titleText;
        titleLayer.y = 0.11;
        titleLayer.visible = true;
      } else {
        s.layers.push({
          id: 'lyr_tpl_' + Date.now(),
          type: 'text',
          name: 'Branchen-Titel',
          text: tpl.titleText,
          x: 0.5,
          y: 0.11,
          scale: 0.92,
          opacity: 1.0,
          color: '#ffffff',
          bgColor: 'rgba(13, 22, 44, 0.84)',
          visible: true,
          locked: false,
          group: 'Texte',
          mask: 'none'
        });
      }
    }, `Vorlage „${tpl.industry}“ geladen`);
    return true;
  }
}
