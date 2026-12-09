import {
  IMPLEMENTATION_ITEMS,
  STATUS_LABEL,
  type ImplementationStatus,
} from '../../product/implementation-status';
import { AUTOMATION_SKILLS } from '../../content/automationSkills';

export type UnifiedCategory = 'all' | 'build' | 'media' | 'automation' | 'platform';

export type UnifiedCapabilityId =
  | 'landingpage'
  | 'website'
  | 'app'
  | 'pitchdeck'
  | 'image'
  | 'video'
  | 'flyer'
  | 'instagram'
  | 'auto-gmail'
  | 'auto-social'
  | 'auto-voice'
  | 'auto-finance'
  | 'auto-scheduler'
  | 'platform-hub';

export type LayerTag = 'studio' | 'automation' | 'governance';

export interface ExecutionPhase {
  step: number;
  title: string;
  detail: string;
  layer: LayerTag;
}

export interface LinkedPlatformRoute {
  label: string;
  to: string;
  registryId?: string;
}

export interface UnifiedCapability {
  id: UnifiedCapabilityId;
  label: string;
  shortLabel: string;
  category: Exclude<UnifiedCategory, 'all'>;
  icon: string;
  /** Registry-ID aus src/product/implementation-status.ts (null = kein Status-Badge erfinden). */
  registryId: string | null;
  tagline: string;
  placeholder: string;
  starterPrompts: readonly string[];
  quickRefinements: readonly string[];
  phases: readonly ExecutionPhase[];
  routes: readonly LinkedPlatformRoute[];
}

export interface EverydayAutomationPreset {
  id: string;
  title: string;
  subtitle: string;
  group: 'gmail' | 'social' | 'voice' | 'backoffice';
  groupLabel: string;
  frequency: string;
  trigger: string;
  aiExecution: string;
  capabilityId: UnifiedCapabilityId;
  prompt: string;
  directRoute: string;
  directRouteLabel: string;
  connectors: readonly string[];
}

export interface CanonicalPlatformProgram {
  id: string;
  name: string;
  group: 'BUILD' | 'AUTOMATE' | 'GROW' | 'GOVERN' | 'OPERATIONS';
  summary: string;
  primaryRoute: string;
  subRoutes: readonly { label: string; to: string }[];
  registryId: string | null;
}

/** Ehrlicher Status ausschließlich aus src/product/implementation-status.ts. */
export function resolveRegistryStatus(
  registryId: string | null | undefined,
): { status: ImplementationStatus; label: string } | null {
  if (!registryId) return null;
  const entry = IMPLEMENTATION_ITEMS.find((i) => i.id === registryId);
  if (!entry) return null;
  return { status: entry.status, label: STATUS_LABEL[entry.status] };
}

export const UNIFIED_CAPABILITIES: readonly UnifiedCapability[] = [
  {
    id: 'landingpage',
    label: 'Landingpage (SYNC Pages)',
    shortLabel: 'Landingpage',
    category: 'build',
    icon: 'LayoutTemplate',
    registryId: 'web-builder',
    tagline: 'Echte Live-Synthese über siteos-core inkl. Sandbox-Vorschau, Anfrageformular & Pflichtseiten-Prüfung.',
    placeholder: 'z.B. Moderne Landingpage für Elektro-Meisterbetrieb in Erfurt mit Notdienst, Leistungen und Terminformular …',
    starterPrompts: [
      'Hochwertige Landingpage für einen Fachbetrieb für Wärmepumpen in Thüringen. Dunkel, klar, mit Leistungen, Referenzen und Anfrageformular.',
      'Landingpage für eine Steuerkanzlei in Leipzig mit digitalem Mandanten-Erstkontakt, Leistungsübersicht und Rückrufformular.',
      'Recruiting-Landingpage für ein mittelständisches Handwerksunternehmen mit 60-Sekunden-Schnellbewerbung und Team-Einblick.',
    ],
    quickRefinements: [
      'Mach das Farbschema dunkel.',
      'Nimm #e4cfa2 als Akzentfarbe.',
      'Füge ein Kontaktformular hinzu.',
      'Mach den Hero größer.',
    ],
    phases: [
      { step: 1, title: 'Branche, Nutzenversprechen & Struktur ableiten', detail: 'siteos-core analysiert Beschreibung und wählt passende Sektionen.', layer: 'studio' },
      { step: 2, title: 'Sektionen, Typografie & Farb-Tokens synthetisieren', detail: 'Deterministischer Blueprint wird aufgebaut und gerendert.', layer: 'studio' },
      { step: 3, title: 'Kontaktformular & Anfragen-Kanal vorbereiten', detail: 'Formularstruktur für Mandanten-Posteingang einbetten.', layer: 'automation' },
      { step: 4, title: 'Governance OS · Pflichtangaben & Befunde prüfen', detail: 'Barrierefreiheit, Impressum/Datenschutz-Hinweise und CSP-Sandbox prüfen.', layer: 'governance' },
      { step: 5, title: 'Echte HTML-Vorschau live auf Ihrer Ebene bereit', detail: 'Direkt im Sandbox-Rahmen bedienbar oder im Editor weiterbearbeiten.', layer: 'studio' },
    ],
    routes: [
      { label: 'Im Vollbild-Builder (/build) öffnen', to: '/build?kind=landing', registryId: 'web-builder' },
      { label: 'SYNC Pages Übersicht (/app/siteos)', to: '/app/siteos', registryId: 'web-builder' },
      { label: 'Bestehende Website modernisieren', to: '/app/siteos/modernize' },
    ],
  },
  {
    id: 'website',
    label: 'Webseite (Mehrseitig)',
    shortLabel: 'Webseite',
    category: 'build',
    icon: 'Globe',
    registryId: 'web-builder',
    tagline: 'Mehrseitiger Unternehmensauftritt mit Leistungen, Referenzen, Team & DSGVO-Prüfung.',
    placeholder: 'z.B. Unternehmenswebseite für Architekturbüro mit Projekten, Team, Leistungen und Terminvereinbarung …',
    starterPrompts: [
      'Hochwertige Website für ein Architekturbüro in Weimar. Dunkel, minimalistisch, viel Weißraum. Projekte, Team, Leistungen und Kontaktformular.',
      'Unternehmenswebsite für eine Zahnarztpraxis mit Leistungsspektrum, Teamvorstellung, Anfahrt und Online-Terminwunsch.',
      'Mehrseitige Website für einen IT- & Automatisierungs-Dienstleister mit Leistungsbereichen, Referenzen und Kontakt.',
    ],
    quickRefinements: [
      'Nimm #e8ddc8 als Akzentfarbe.',
      'Füge eine Referenzseite hinzu.',
      'Füge ein Kontaktformular hinzu.',
      'Die Ecken bitte eckig.',
    ],
    phases: [
      { step: 1, title: 'Seitenstruktur & Navigation entwerfen', detail: 'Start, Leistungen, Referenzen und Kontakt werden gegliedert.', layer: 'studio' },
      { step: 2, title: 'Inhalte & Gestaltung über siteos-core bauen', detail: 'Vollständiges HTML/CSS-Dokument deterministisch erzeugen.', layer: 'studio' },
      { step: 3, title: 'Anfrage- & Rückrufwege einbinden', detail: 'Übergabe an Posteingang und Website-Verwaltung vorbereiten.', layer: 'automation' },
      { step: 4, title: 'Governance OS · Sicherheits- & DSGVO-Befunde', detail: 'Keine Drittland-Skripte in der Vorschau, isolierte Sandbox.', layer: 'governance' },
      { step: 5, title: 'Webseiten-Entwurf live auf Ihrer Ebene', detail: 'Desktop, Tablet & Mobil direkt umschalten oder im Editor öffnen.', layer: 'studio' },
    ],
    routes: [
      { label: 'Im Website-Builder öffnen', to: '/build?kind=website', registryId: 'web-builder' },
      { label: '3D-Landingpage Vorlage ansehen', to: '/demo/3d-landingpage' },
      { label: 'Websites & Scans (/app/websites)', to: '/app/websites' },
    ],
  },
  {
    id: 'app',
    label: 'App bauen (SYNC App Builder)',
    shortLabel: 'App',
    category: 'build',
    icon: 'AppWindow',
    registryId: 'web-builder',
    tagline: 'Web-Anwendungen, Kundenportale & interne Dashboards entwerfen und in die Code-Workbench übergeben.',
    placeholder: 'z.B. Kundenportal-App für Sanitärunternehmen mit Auftragsstatus, Terminwahl und Dokumentenablage …',
    starterPrompts: [
      'Web-Anwendung für ein Handwerks-Kundenportal mit Auftragsübersicht, Statusanzeige, Terminbuchung und Rückruf-Anfrage.',
      'Internes Betriebs-Dashboard für Aufträge, Kundenanfragen, Lagerbestand und offene Freigaben im dunklen Design.',
      'Mandantenfähige B2B-Service-App für Projektfortschritt, Abnahmeprotokolle und Dokumentenaustausch.',
    ],
    quickRefinements: [
      'Mach das Farbschema dunkel.',
      'Nimm #e4cfa2 als Akzentfarbe.',
      'Füge ein Kontaktformular hinzu.',
      'Die Ecken bitte eckig.',
    ],
    phases: [
      { step: 1, title: 'Anwendungs-Architektur & Module strukturieren', detail: 'Oberflächenbereiche, Datenflüsse und Rollen ableiten.', layer: 'studio' },
      { step: 2, title: 'Oberflächen-Entwurf für Vorschau kompilieren', detail: 'Erster bedienbarer Entwurf wird im Sandbox-Rahmen aufgebaut.', layer: 'studio' },
      { step: 3, title: 'Workflow- & Webhook-Schnittstellen markieren', detail: 'Ereignisse für E-Mail, Bots und Freigaben vorbereiten.', layer: 'automation' },
      { step: 4, title: 'Governance OS · Mandanten- & Pfadschutz', detail: 'Isolierte Ausführung und dokumentierter Prüfpfad.', layer: 'governance' },
      { step: 5, title: 'App-Entwurf bereit — Übergabe an Code-Workbench möglich', detail: 'Direkt in /build oder /builder/:slug/code weiterentwickeln.', layer: 'studio' },
    ],
    routes: [
      { label: 'App im Build Studio (/build?kind=web_app)', to: '/build?kind=web_app', registryId: 'web-builder' },
      { label: 'Bolt Code-Workbench (/builder/studio/code)', to: '/builder/studio/code' },
      { label: 'Visueller Workspace (/builder/studio)', to: '/builder/studio' },
    ],
  },
  {
    id: 'pitchdeck',
    label: 'Pitchdeck & Präsentation',
    shortLabel: 'Pitchdeck',
    category: 'media',
    icon: 'Presentation',
    registryId: 'creative-studio',
    tagline: '6-Folien-Vertriebs- & Investoren-Präsentationen mit rotem Faden, Folien-Vorschau & Sprechernotizen.',
    placeholder: 'z.B. Vertriebs-Pitchdeck für unser Unternehmen: Problem, KI-Lösung, Ablauf und nächste Schritte …',
    starterPrompts: [
      'Vertriebs-Pitchdeck für mittelständische Geschäftskunden: Ausgangslage, unsere Lösung, klarer Ablauf in 4 Schritten und gemeinsamer Projektstart.',
      'Unternehmens-Präsentation für Partner & Investoren: Positionierung, modulare Plattform-Architektur, Governance-Kontrollschicht und Roadmap.',
      'Angebots-Präsentation für einen Neukunden mit Ist-Analyse, Umsetzungsvorschlag, Zeitplan und klaren Zuständigkeiten.',
    ],
    quickRefinements: [
      'Wechsle Akzent auf warmes Gold',
      'Schärfe die Nutzen-Folie für Geschäftsführer',
      'Ergänze Folie zu Datenschutz & Freigaben',
      'Kürze Sprechernotizen auf 3 Minuten Pitch',
    ],
    phases: [
      { step: 1, title: 'Dramaturgie & 6-Folien-Storyline entwerfen', detail: 'Ausgangslage → Lösung → Architektur → Mehrwert → Beweis → Nächster Schritt.', layer: 'studio' },
      { step: 2, title: 'Folien-Layouts im Obsidian/Gold-Raster setzen', detail: 'Klare Typografie, strukturierte Vergleichsbalken und Kernaussagen.', layer: 'studio' },
      { step: 3, title: 'Sprechernotizen & Versand-Nachfassen koppeln', detail: 'Talking-Points je Folie + optionaler Follow-up-Workflow.', layer: 'automation' },
      { step: 4, title: 'Governance OS · Ehrliche Aussagen ohne Übertreibung', detail: 'Prüfung auf sachliche Aussagen und dokumentierte Herkunft.', layer: 'governance' },
      { step: 5, title: 'Interaktives Pitchdeck auf Ihrer Ebene klickbar', detail: 'Blättern Sie direkt durch alle 6 Folien.', layer: 'studio' },
    ],
    routes: [
      { label: 'Herkunft dokumentieren (/app/provenance)', to: '/app/provenance' },
      { label: 'Dokumente & Berichte (/app/documents)', to: '/app/documents' },
    ],
  },
  {
    id: 'image',
    label: 'Bilder & Kampagnen-Grafik',
    shortLabel: 'Bilder',
    category: 'media',
    icon: 'Image',
    registryId: 'creative-studio',
    tagline: 'Marken-Visuals, Hero-Grafiken & Werbemotive entwerfen inkl. Master-Prompt & CreatorSeal-Übergabe.',
    placeholder: 'z.B. Minimalistisches Marken-Key-Visual auf dunklem Obsidian mit feinen Lichtringen für unsere Startseite …',
    starterPrompts: [
      'Minimalistisches Marken-Key-Visual im dunklen Obsidian-Stil mit konzentrischen Licht-Orbits und warmem Gold-Akzent für unseren Webauftritt.',
      'Hochwertiges Kampagnen-Motiv für ein regionales Handwerks- & Technikunternehmen: klare Geometrie, ruhiges Licht, seriöse Typografie.',
      'Social- & Display-Werbemotiv (4:5) für eine Fachkräfte-Kampagne mit starkem Kontrast und klarer Botschaft.',
    ],
    quickRefinements: [
      'Format auf 4:5 für Feed umstellen',
      'Format auf 1:1 Quadrat umstellen',
      'Warmen Gold-Lichtakzent setzen',
      'Kontrastreicheres Monochrom-Licht wählen',
    ],
    phases: [
      { step: 1, title: 'Bildkomposition, Licht & Perspektive festlegen', detail: 'Seitenverhältnis, Kontrast und Markenwirkung strukturieren.', layer: 'studio' },
      { step: 2, title: 'Vektor- & Studio-Komposition auf der Ebene aufbauen', detail: 'Mehrstufige Vorschau + kopierfertiger Bild-Masterprompt.', layer: 'studio' },
      { step: 3, title: 'Format-Varianten für Web, Flyer & Social ableiten', detail: '16:9 Hero, 4:5 Feed und 1:1 Kachel harmonisieren.', layer: 'automation' },
      { step: 4, title: 'CreatorSeal · Herkunftsnachweis & KI-Kennzeichnung', detail: 'Vorbereitung für Prüfsumme und Nachweis-Register.', layer: 'governance' },
      { step: 5, title: 'Visual-Entwurf & Prompt bereit', detail: 'Varianten vergleichen oder im Register für Herkunftsnachweise erfassen.', layer: 'studio' },
    ],
    routes: [
      { label: 'CreatorSeal Nachweis (/app/provenance)', to: '/app/provenance' },
      { label: 'SYNC Ads Warteliste & Info', to: '/warteliste?interest=ads&source=unified-dashboard' },
    ],
  },
  {
    id: 'video',
    label: 'Videos & Reels',
    shortLabel: 'Videos',
    category: 'media',
    icon: 'Film',
    registryId: 'creative-studio',
    tagline: 'Produktfilme, Erklärvideos & Social Reels mit Live-Motion-Bühne, 4-Szenen-Taktung & Sprechertext.',
    placeholder: 'z.B. 20-Sekunden Produktfilm: Vom unübersichtlichen Postfach zum ruhigen KI-gesteuerten Tagesgeschäft …',
    starterPrompts: [
      '20-Sekunden Produkt-Showreel: Wie ein Betrieb Website-Anfragen, E-Mails und Kundenkommunikation auf einer einzigen Ebene bündelt.',
      'Kurz-Erklärvideo für Social Media: Warum wiederkehrende Büroarbeit heute strukturiert vorbereitet statt jeden Tag neu getippt wird.',
      'Recruiting-Kurzclip für einen regionalen Fachbetrieb: Moderne Arbeitsweise, starkes Team, Bewerbung in 60 Sekunden.',
    ],
    quickRefinements: [
      'Goldene Highlight-Typografie aktivieren',
      'Szene 1 Hook prägnanter texten',
      'Klaren Call-to-Action am Ende stärken',
      'An Social-Workflow übergeben',
    ],
    phases: [
      { step: 1, title: '4-Szenen-Storyboard & Dramaturgie schreiben', detail: '00–05s Hook · 05–11s Lösung · 11–16s Ablauf · 16–20s Abschluss.', layer: 'studio' },
      { step: 2, title: '60-FPS Motion-Vorschau auf der Ebene rendern', detail: 'Animierte Orbital-Bühne mit Echtzeit-Timeline initialisieren.', layer: 'studio' },
      { step: 3, title: 'Sprechertext & Untertitel-Beats synchronisieren', detail: 'Deutsche Voiceover-Texte taktgenau je Szene anlegen.', layer: 'automation' },
      { step: 4, title: 'Governance OS · Transparenz & Herkunftsdokumentation', detail: 'KI-Kennzeichnungshinweis und Prüfpfad-Verknüpfung.', layer: 'governance' },
      { step: 5, title: 'Video-Storyboard & Live-Player abspielbereit', detail: 'Direkt auf der Ebene abspielen oder Szenen einzeln anspringen.', layer: 'studio' },
    ],
    routes: [
      { label: 'CreatorSeal Herkunftsnachweis (/app/provenance)', to: '/app/provenance' },
      { label: 'Workflow-Planer (/app/scheduler)', to: '/app/scheduler' },
    ],
  },
  {
    id: 'flyer',
    label: 'Flyer & Print (Vorder-/Rückseite)',
    shortLabel: 'Flyer',
    category: 'media',
    icon: 'FileText',
    registryId: 'creative-studio',
    tagline: 'Druckfertiges DIN-A5 Layout mit wendbarer Vorder- & Rückseite, Schnittmarken & echtem QR-Code.',
    placeholder: 'z.B. DIN-A5 Angebots- & Messeflyer mit 3 Leistungsbausteinen und QR-Code direkt auf unsere Landingpage …',
    starterPrompts: [
      'DIN-A5 Kundenflyer für unseren Fachbetrieb mit klarem Leistungsversprechen vorn und 3 Schritten + QR-Code zur Online-Anfrage auf der Rückseite.',
      'Messe- & Veranstaltungsflyer im edlen dunklen Design mit Programm-Highlights, Ansprechpartner und Scan-Code.',
      'Fachkräfte- & Azubi-Flyer mit QR-Code direkt auf unser 60-Sekunden-Bewerbungsformular.',
    ],
    quickRefinements: [
      'Goldenen Premium-Rahmen aktivieren',
      'Rückseite mit Aktions-Hinweis ergänzen',
      'Klaren Monochrom-Kontrast wählen',
      'QR-Ziel auf unsere Landingpage abstimmen',
    ],
    phases: [
      { step: 1, title: 'Vorder- & Rückseiten-Hierarchie aufbauen', detail: 'Aufmerksamkeitsstarke Titelseite + handlungsorientierte Rückseite.', layer: 'studio' },
      { step: 2, title: 'DIN-A5 Satzspiegel & Schnittmarken anlegen', detail: 'Saubere Ränder, klare Lesbarkeit und Kontrastprüfung.', layer: 'studio' },
      { step: 3, title: 'Echten Vektor-QR-Code für Direkt-Rücklauf erzeugen', detail: 'Verbindet Print nahtlos mit Ihrer digitalen Anfrage-Seite.', layer: 'automation' },
      { step: 4, title: 'Governance OS · Pflichtangaben-Hinweis prüfen', detail: 'Anbieterkennzeichnung auf Print-Werbemitteln berücksichtigen.', layer: 'governance' },
      { step: 5, title: 'Wendbarer Flyer live auf Ihrer Ebene bereit', detail: 'Mit 1 Klick zwischen Vorder- und Rückseite wechseln.', layer: 'studio' },
    ],
    routes: [
      { label: 'Ziel-Landingpage bauen (/build)', to: '/build?kind=landing', registryId: 'web-builder' },
      { label: 'Dokumente (/app/documents)', to: '/app/documents' },
    ],
  },
  {
    id: 'instagram',
    label: 'Instagram- & Social-Beitrag',
    shortLabel: 'Instagram',
    category: 'media',
    icon: 'Share2',
    registryId: 'creative-studio',
    tagline: '4-teilige Carousel-Posts im Smartphone-Rahmen inkl. Hook, Caption, Hashtags & Workflow-Übergabe.',
    placeholder: 'z.B. 4-Slide Instagram-Carousel: „Wie wir Kundenanfragen und Büroalltag endlich geordnet haben“ …',
    starterPrompts: [
      '4-teiliger Instagram-Carousel-Beitrag: „Vorher Chaos im Postfach — jetzt strukturierte Abläufe auf einer Ebene“ inkl. Caption & Hashtags.',
      'Instagram-Beitrag zur Mitarbeitergewinnung: Einblick in unseren Arbeitsalltag + klarer Aufruf zur Schnellbewerbung.',
      'Wissens-Carousel für Unternehmenskunden: „3 typische Zeitfresser im Büro, die eine saubere Automatisierung sofort abnimmt“.',
    ],
    quickRefinements: [
      'Stärkeren Hook auf Slide 1 setzen',
      'Goldenen Markenrahmen aktivieren',
      'Kommentar-Stichwort „INFO“ hervorheben',
      'In Social-Media-Automatisierung übergeben',
    ],
    phases: [
      { step: 1, title: 'Scroll-Stop-Hook & 4 Carousel-Karten texten', detail: 'Slide 1 Hook → Slide 2 Problem → Slide 3 Lösung → Slide 4 Handlungsaufruf.', layer: 'studio' },
      { step: 2, title: '4:5 Feed-Karten im Smartphone-Rahmen gestalten', detail: 'Optimale Schriftgröße und Markenwiedererkennung mobil.', layer: 'studio' },
      { step: 3, title: 'Caption, Hashtags & Folge-Workflow vorbereiten', detail: 'Direkte Übergabe an Zeitplaner und Anfrage-Antworten.', layer: 'automation' },
      { step: 4, title: 'Governance OS · Freigabe vor Veröffentlichung', detail: 'Kein Post geht ohne Ihre ausdrückliche Freigabe online.', layer: 'governance' },
      { step: 5, title: 'Instagram-Carousel zum Durchblättern bereit', detail: 'Alle 4 Slides direkt auf der Ebene testen.', layer: 'studio' },
    ],
    routes: [
      { label: 'Zeitplaner öffnen (/app/scheduler)', to: '/app/scheduler' },
      { label: 'Workflows (/app/workflows)', to: '/app/workflows', registryId: 'automation-n8n' },
    ],
  },
  {
    id: 'auto-gmail',
    label: 'Gmail- & E-Mail-Automatisierung',
    shortLabel: 'Gmail-Auto',
    category: 'automation',
    icon: 'MailCheck',
    registryId: 'automation-n8n',
    tagline: 'E-Mails nach Absender & Anliegen strukturieren, Antwortentwürfe vorbereiten und Freigaben steuern.',
    placeholder: 'z.B. Eingehende Kundenmails in Gmail automatisch nach Anfrage, Rechnung & Support sortieren und Antwortentwurf vorbereiten …',
    starterPrompts: [
      'Gmail-Unternehmens-Workflow: Eingehende E-Mails automatisch in Labels (Anfrage, Rechnung, Termin, Info) sortieren, Antwortentwurf vorbereiten und vor Versand zur Freigabe vorlegen.',
      'Rechnungs-Eingang aus Gmail: E-Mails mit Rechnungsanhang erkennen, sauber kennzeichnen und für die Steuerbeleg-Ablage vorbereiten.',
      'Angebots-Nachfass-Erinnerung: Offene Angebots-Threads prüfen und nach 4 Werktagen ohne Rückmeldung einen freundlichen Entwurf vorlegen.',
    ],
    quickRefinements: [
      'Freigabe-Gate vor jedem Versand erzwingen',
      '5-Minuten-Prüfintervall einstellen',
      'Rechnungs-Mails an Finanz-Ablage koppeln',
      'Tägliche Morgen-Übersicht um 07:30 ergänzen',
    ],
    phases: [
      { step: 1, title: 'Gmail-OAuth-Auslöser & Label-Regeln anlegen', detail: 'Basiert auf dem RealSync Gmail-Organizer-Muster (OAuth 2.0, keine Passwörter).', layer: 'automation' },
      { step: 2, title: 'KI-Klassifizierung & Antwort-Vorbereitung', detail: 'Unterscheidet Kundenanfragen, Belege, Termine und Newsletter.', layer: 'studio' },
      { step: 3, title: 'Folgeaktionen (Entwurf, Label, Beleg-Hinweis) verknüpfen', detail: 'Verbindet Postfach mit Workflows, Finanzen und Freigaben.', layer: 'automation' },
      { step: 4, title: 'Governance OS · Vier-Augen-Freigabe & Prüfpfad', detail: 'Entwürfe bleiben unter Ihrer Kontrolle; jeder Lauf wird protokolliert.', layer: 'governance' },
      { step: 5, title: 'Gmail-Automatisierung auf der Ebene testbereit', detail: 'Simulieren Sie rechts live einen E-Mail-Durchlauf Schritt für Schritt.', layer: 'automation' },
    ],
    routes: [
      { label: 'Workflows öffnen (/app/workflows)', to: '/app/workflows', registryId: 'automation-n8n' },
      { label: 'Anbindungen (/app/connectors)', to: '/app/connectors' },
      { label: 'Freigaben (/app/approvals)', to: '/app/approvals' },
    ],
  },
  {
    id: 'auto-social',
    label: 'Social-Media-Automatisierung',
    shortLabel: 'Social-Auto',
    category: 'automation',
    icon: 'CalendarClock',
    registryId: 'automation-n8n',
    tagline: 'Wöchentliche Themenplanung, Beitragsentwürfe mit Freigabeschritt & strukturierte Kanal-Ausspielung.',
    placeholder: 'z.B. Jeden Montag 3 Beitragsentwürfe für Instagram & LinkedIn vorbereiten und nach meiner Freigabe einplanen …',
    starterPrompts: [
      'Wöchentlicher Social-Media-Ablauf: Jeden Montag Themen aus unseren Leistungen aufbereiten, Bild- & Textentwürfe erstellen und nach meiner Freigabe einplanen.',
      'Projekt-zu-Social-Ablauf: Aus jedem abgeschlossenen Kundenprojekt strukturiert einen Referenzbeitrag für Instagram und LinkedIn vorbereiten.',
      'Kommentar- & Anfrage-Übergabe: Wiederkehrende Fragen aus Social-Kanälen erfassen und geordnet in den Bot-Posteingang leiten.',
    ],
    quickRefinements: [
      'Montag-08:00-Uhr-Zeitplan setzen',
      'Pflicht-Freigabe vor Veröffentlichung aktivieren',
      'CreatorSeal-Nachweis an Visuals hängen',
      'Webhook-Benachrichtigung ergänzen',
    ],
    phases: [
      { step: 1, title: 'Zeitplan-Trigger (Scheduler) konfigurieren', detail: 'Wiederkehrender Wochentakt ohne manuelles Anstupsen.', layer: 'automation' },
      { step: 2, title: 'Beitrags- & Visual-Entwürfe generieren', detail: 'Plattformgerechte Formate für Feed, Story und Fachnetzwerk.', layer: 'studio' },
      { step: 3, title: 'Freigabe-Warteschlange & Kanal-Übergabe verdrahten', detail: 'Kein ungeprüfter Autopost — 1-Klick-Freigabe im Dashboard.', layer: 'governance' },
      { step: 4, title: 'Governance OS · Marken- & Transparenzregeln', detail: 'Dokumentierte Freigabe im Prüfpfad.', layer: 'governance' },
      { step: 5, title: 'Social-Workflow bereit zur Live-Simulation', detail: 'Starten Sie rechts den Probelauf durch alle 5 Stationen.', layer: 'automation' },
    ],
    routes: [
      { label: 'Scheduler (/app/scheduler)', to: '/app/scheduler' },
      { label: 'Workflows (/app/workflows)', to: '/app/workflows', registryId: 'automation-n8n' },
      { label: 'Webhooks (/app/webhooks)', to: '/app/webhooks' },
    ],
  },
  {
    id: 'auto-voice',
    label: 'SYNC Voice & KI-Bots',
    shortLabel: 'Voice & Bots',
    category: 'automation',
    icon: 'AudioLines',
    registryId: 'channel-bots',
    tagline: 'Kundenanfragen im Chat, WhatsApp & Empfang entgegennehmen, strukturieren und ans Team übergeben.',
    placeholder: 'z.B. Empfangs-Assistent für Kundenanfragen: Anliegen & Rückrufwunsch erfassen und geordnet ans Team übergeben …',
    starterPrompts: [
      'Digitaler Empfangs-Assistent für unseren Betrieb: Häufige Fragen aus bestätigter Wissensbasis beantworten, Terminwunsch erfassen und ans Team übergeben.',
      'Website- & WhatsApp-Anfragebot für Kanzlei oder Praxis: Anliegen strukturiert aufnehmen, Rückrufbitte priorisieren und im Posteingang ablegen.',
      'Branchen-Empfangsvorlage für Handwerk & Service: Störungsmeldung von regulärer Angebotsanfrage trennen und zuständige Person benachrichtigen.',
    ],
    quickRefinements: [
      'Übergabe an Menschen bei Unsicherheit erzwingen',
      'Klare KI-Kennzeichnung in Begrüßung setzen',
      'Rückrufliste im Bot-Posteingang priorisieren',
      'WhatsApp-Kanal-Vorbereitung einbinden',
    ],
    phases: [
      { step: 1, title: 'Eingangskanal & KI-Begrüßung festlegen', detail: 'Klare Vorstellung als KI-Assistent (EU AI Act Transparenz).', layer: 'governance' },
      { step: 2, title: 'Bestätigte Wissensbasis & Fragenkatalog binden', detail: 'Antwortet ausschließlich auf Basis freigegebener Betriebsdaten.', layer: 'studio' },
      { step: 3, title: 'Kontakt-, Terminwunsch- & Rückruf-Erfassung', detail: 'Strukturierte Übergabe in den zentralen Bot-Posteingang.', layer: 'automation' },
      { step: 4, title: 'Governance OS · Eskalations- & Übergaberegel', detail: 'Termine erst nach Buchung bestätigen, sonst an Mitarbeitende übergeben.', layer: 'governance' },
      { step: 5, title: 'Empfangs-Ablauf auf Ihrer Ebene simulierbar', detail: 'Testen Sie den Anfrage-Durchlauf oder öffnen Sie die Bot-Verwaltung.', layer: 'automation' },
    ],
    routes: [
      { label: 'KI-Bots verwalten (/app/bots)', to: '/app/bots', registryId: 'channel-bots' },
      { label: 'Bot-Posteingang (/app/bots/inbox)', to: '/app/bots/inbox' },
      { label: 'Voice Übersicht (/app/voice)', to: '/app/voice', registryId: 'voice-telephony' },
      { label: 'Chat-Assistent testen (/chatbot/start)', to: '/chatbot/start', registryId: 'channel-bots' },
    ],
  },
  {
    id: 'auto-finance',
    label: 'Belege, Finanzen & Lager-Auto',
    shortLabel: 'Belege & Betrieb',
    category: 'automation',
    icon: 'Receipt',
    registryId: null,
    tagline: 'Steuerbelege sammeln, Fristen überwachen, Export vorbereiten und Lagerbestände im Blick halten.',
    placeholder: 'z.B. Alle Eingangsbelege geordnet für den Steuerberater-Export sammeln und an Fristen erinnern …',
    starterPrompts: [
      'Monatliche Steuerbeleg-Routine: Eingangs- und Ausgangsbelege strukturiert erfassen, Vollständigkeit prüfen und Export-Paket für den Steuerberater vorbereiten.',
      'Fristen- & Erinnerungs-Ablauf: Wichtige Abgabe- und Prüftermine überwachen und rechtzeitig im Dashboard erinnern.',
      'Warenwirtschaft & Lager-Überblick: Artikel, Lieferanten und Bestandsbewegungen zentral nachvollziehbar führen.',
    ],
    quickRefinements: [
      'Monatliche Vollständigkeits-Erinnerung setzen',
      'Vier-Augen-Prüfung vor Export aktivieren',
      'Lager-Mindestbestand-Hinweis verknüpfen',
      'Prüfpfad-Dokumentation anhängen',
    ],
    phases: [
      { step: 1, title: 'Beleg- & Bestandsquellen zuordnen', detail: 'Dokumenteneingang und Zeitraum strukturieren (keine Steuerberatung).', layer: 'automation' },
      { step: 2, title: 'Kategorisierung & Prüfstatus aufbereiten', detail: 'Fehlende Nachweise und offene Prüfungen sichtbar machen.', layer: 'studio' },
      { step: 3, title: 'Erinnerungen & Export-Bündel einrichten', detail: 'Saubere Übergabe an Buchhaltung / Steuerkanzlei vorbereiten.', layer: 'automation' },
      { step: 4, title: 'Governance OS · Nachvollziehbare Belegkette', detail: 'Revisionssichere Protokollierung aller Freigaben und Exporte.', layer: 'governance' },
      { step: 5, title: 'Betriebs- & Beleg-Workflow einsatzbereit', detail: 'Direkt in Finanzen (/finance) oder Lager (/operations) öffnen.', layer: 'automation' },
    ],
    routes: [
      { label: 'Finanzen & Steuerbelege (/finance)', to: '/finance', registryId: 'finance-tax-evidence' },
      { label: 'Warenwirtschaft & Lager (/operations)', to: '/operations', registryId: 'operations-inventory' },
      { label: 'Mein Betrieb (/app/betrieb)', to: '/app/betrieb' },
    ],
  },
  {
    id: 'auto-scheduler',
    label: 'Tages-Briefing & Skills',
    shortLabel: 'Tages-Autopilot',
    category: 'automation',
    icon: 'Sparkles',
    registryId: 'governance-runtime-core',
    tagline: 'Morgen-Briefing, DSGVO-Website-Check, Dokumenten-Generierung & Meeting-Auswertung kombinieren.',
    placeholder: 'z.B. Jeden Morgen offene Freigaben, neue Website-Befunde, Anfragen und anstehende Aufgaben bündeln …',
    starterPrompts: [
      'Tägliches Geschäftsführer-Briefing um 07:30 Uhr: Neue Kundenanfragen, offene Freigaben, aktuelle Website-Befunde und heutige Prioritäten kompakt zusammenfassen.',
      'Wöchentlicher DSGVO- & Compliance-Check: Eigene Website auf Tracker, Header und Pflichtseiten prüfen und Befunde samt Dokumenten-Vorschlag ablegen.',
      'Meeting-Protokoll-Skill: Aus Besprechungsnotizen konkrete Aufgaben, Zuständigkeiten und datenschutzrelevante Punkte extrahieren.',
    ],
    quickRefinements: [
      'Täglichen 07:30-Uhr-Takt hinterlegen',
      'DSGVO-Audit-Skill direkt einbinden',
      'Freigaben-Übersicht an erste Stelle setzen',
      'Wöchentlichen Berichts-Export ergänzen',
    ],
    phases: [
      { step: 1, title: 'Tägliche Signale & Self-Service-Skills auswählen', detail: `Verbindet Scheduler, Prüfpfad und ${AUTOMATION_SKILLS.length} Automatisierungs-Skills.`, layer: 'automation' },
      { step: 2, title: 'Priorisierte Entscheidungs-Übersicht aufbauen', detail: 'Wichtigste Aufgaben zuerst, Routine im Hintergrund.', layer: 'studio' },
      { step: 3, title: 'Direkt-Aktionen & Dokumenten-Pfade verknüpfen', detail: '1 Klick zu Freigaben, Berichten, VVT/AVV/TOM und Scans.', layer: 'automation' },
      { step: 4, title: 'Governance OS · Vollständiger Nachweis je Lauf', detail: 'Jede Ausführung bleibt im Mandanten-Prüfpfad nachvollziehbar.', layer: 'governance' },
      { step: 5, title: 'Tages-Autopilot auf Ihrer Ebene bereit', detail: 'Probelauf starten oder direkt Automatisierungs-Skills öffnen.', layer: 'automation' },
    ],
    routes: [
      { label: 'Automatisierungs-Skills (/app/automations)', to: '/app/automations' },
      { label: 'Zeitplaner (/app/scheduler)', to: '/app/scheduler' },
      { label: 'Kostenloser Website-Scan (/audit)', to: '/audit' },
    ],
  },
  {
    id: 'platform-hub',
    label: 'Alle RealSync Programme',
    shortLabel: 'Alle Programme',
    category: 'platform',
    icon: 'Layers',
    registryId: 'governance-runtime-core',
    tagline: 'Direkter Zugriff auf alle Module im Repository: Governance OS, Optimizer, Agent OS API, Kodee, Tools.',
    placeholder: 'Beschreiben Sie Ihr Ziel — SYNC öffnet oder baut das passende Modul direkt auf Ihrer Ebene …',
    starterPrompts: [
      'Zeige mir den kompletten Überblick über Governance OS, KI-Register, Freigaben und Nachweis-Ablage für unser Unternehmen.',
    ],
    quickRefinements: [
      'Mach das Farbschema dunkel.',
      'Nimm #e4cfa2 als Akzentfarbe.',
    ],
    phases: [
      { step: 1, title: 'Plattform-Register geladen', detail: 'Alle erreichbaren Routen und Status aus implementation-status.ts synchronisiert.', layer: 'governance' },
      { step: 2, title: 'Mandanten- & Berechtigungsschicht aktiv', detail: 'RouteEntitlementGate und AppGate schützen Mandantendaten.', layer: 'governance' },
      { step: 3, title: 'Direktstart bereit', detail: 'Wählen Sie jedes Programm direkt aus dem Katalog oder der linken Leiste.', layer: 'studio' },
    ],
    routes: [
      { label: 'Alle Module (/app/modules)', to: '/app/modules' },
      { label: 'Claude Code Optimizer (/claude-code-optimizer)', to: '/claude-code-optimizer', registryId: 'cloud-code-optimizer' },
      { label: 'Kodee System-Assistent (/kodee)', to: '/kodee', registryId: 'kodee' },
    ],
  },
];

export const EVERYDAY_AUTOMATION_PRESETS: readonly EverydayAutomationPreset[] = [
  {
    id: 'daily-gmail-triage',
    title: 'Gmail-Posteingang & Kundenanfragen-Autopilot',
    subtitle: 'E-Mails automatisch nach Absender & Anliegen labeln und Antwortentwürfe kontrolliert vorbereiten.',
    group: 'gmail',
    groupLabel: 'Gmail & E-Mail',
    frequency: 'Alle 5 Min. · OAuth 2.0',
    trigger: 'Neue E-Mail im Unternehmenspostfach',
    aiExecution: 'Sortiert nach Kundenanfrage, Rechnung oder Info, legt fehlende Labels an und bereitet Antwortentwurf zur Freigabe vor.',
    capabilityId: 'auto-gmail',
    prompt: 'Gmail-Unternehmens-Workflow: Eingehende E-Mails automatisch klassifizieren, passende Labels setzen, Antwortentwurf vorbereiten und vor Versand im Freigabe-Gate zeigen.',
    directRoute: '/app/workflows',
    directRouteLabel: 'In Workflows öffnen',
    connectors: ['Gmail OAuth', 'Workflows', 'Freigaben'],
  },
  {
    id: 'daily-gmail-invoices',
    title: 'Eingangsrechnungen aus E-Mails für Steuerbelege sammeln',
    subtitle: 'Keine Belegsuche am Monatsende — Rechnungs-Mails markieren und geordnet für den Export vorbereiten.',
    group: 'backoffice',
    groupLabel: 'Finanzen & Belege',
    frequency: 'Laufend + Monatsabschluss',
    trigger: 'E-Mail mit PDF-Beleg oder Dokumenten-Upload',
    aiExecution: 'Erkennt Rechnungsdokumente, ordnet sie dem Steuerjahr zu und hält Fristen sowie Export-Pakete bereit.',
    capabilityId: 'auto-finance',
    prompt: 'Steuerbeleg-Routine: Alle Rechnungsdokumente strukturiert für das laufende Steuerjahr sammeln, fehlende Nachweise markieren und Export vorbereiten.',
    directRoute: '/finance/documents',
    directRouteLabel: 'Beleg-Ablage öffnen',
    connectors: ['Gmail', 'Finanzen (/finance)', 'Prüfpfad'],
  },
  {
    id: 'daily-social-plan',
    title: 'Wöchentlicher Instagram- & LinkedIn-Inhaltsplaner',
    subtitle: 'Einmal pro Woche fertige Bild-, Carousel- & Textentwürfe prüfen statt täglich neu zu grübeln.',
    group: 'social',
    groupLabel: 'Social Media',
    frequency: 'Jeden Montag · 08:00 Uhr',
    trigger: 'Zeitgesteuerter Wochenstart im Scheduler',
    aiExecution: 'Erstellt 4:5 Carousel-Entwürfe, Hooks & Captions im Markendesign und legt sie zur 1-Klick-Freigabe vor.',
    capabilityId: 'auto-social',
    prompt: 'Wöchentlicher Social-Media-Ablauf: Jeden Montag 3 Instagram- und LinkedIn-Beitragsentwürfe aus unseren Leistungen vorbereiten und zur Freigabe vorlegen.',
    directRoute: '/app/scheduler',
    directRouteLabel: 'Scheduler öffnen',
    connectors: ['Scheduler', 'Creative Studio', 'Freigabe-Gate'],
  },
  {
    id: 'daily-reception-bot',
    title: 'Digitaler Empfang für Website-Chat & WhatsApp-Anfragen',
    subtitle: 'Nimmt Kundenfragen rund um die Uhr auf, beantwortet Standardfragen und übergibt Rückrufe ans Team.',
    group: 'voice',
    groupLabel: 'Empfang & Bots',
    frequency: 'Rund um die Uhr',
    trigger: 'Neue Kundenanfrage über Website-Chat oder WhatsApp-Kanal',
    aiExecution: 'Antwortet aus Ihrer bestätigten Wissensbasis, erfasst Kontakt & Terminwunsch und legt den Vorgang im Bot-Posteingang ab.',
    capabilityId: 'auto-voice',
    prompt: 'Digitaler Empfangs-Assistent: Kundenanfragen rund um die Uhr freundlich aufnehmen, Standardfragen klären und Rückrufwünsche geordnet ans Team übergeben.',
    directRoute: '/app/bots/inbox',
    directRouteLabel: 'Bot-Posteingang öffnen',
    connectors: ['SYNC Voice / Bots', 'WhatsApp', 'Bot-Inbox'],
  },
  {
    id: 'daily-morning-brief',
    title: 'Geschäftsführer-Morgen-Briefing um 07:30 Uhr',
    subtitle: 'Ein klarer Tagesstart mit allen offenen Freigaben, Anfragen, Fristen und Website-Befunden.',
    group: 'backoffice',
    groupLabel: 'Chef-Alltag',
    frequency: 'Mo–Sa · 07:30 Uhr',
    trigger: 'Täglicher Morgen-Lauf im Scheduler',
    aiExecution: 'Bündelt neue Leads, wartende Freigaben, Steuer-/Compliance-Fristen und Systemmeldungen in einer kompakten Übersicht.',
    capabilityId: 'auto-scheduler',
    prompt: 'Tägliches Morgen-Briefing um 07:30 Uhr: Offene Freigaben, neue Kundenanfragen, wichtige Fristen und Befunde übersichtlich zusammenfassen.',
    directRoute: '/app/approvals',
    directRouteLabel: 'Offene Freigaben',
    connectors: ['Scheduler', 'Freigaben', 'Alerts'],
  },
  {
    id: 'daily-dsgvo-watch',
    title: 'Automatischer Website-DSGVO- & Tracker-Prüflauf',
    subtitle: 'Erkennt unzulässige Vorab-Tracker, fehlende Security-Header und veraltete Pflichtangaben frühzeitig.',
    group: 'backoffice',
    groupLabel: 'Chef-Alltag',
    frequency: 'Bei Änderung & wöchentlich',
    trigger: 'DSGVO Audit Skill (`dsgvo-audit`)',
    aiExecution: 'Scannt Ihre öffentliche Domain auf Consent-Verhalten, Drittland-Anfragen und Pflichtseiten und speichert den Nachweis.',
    capabilityId: 'auto-scheduler',
    prompt: 'Wöchentlicher DSGVO-Website-Prüflauf: Öffentliche Seiten auf Vorab-Tracker, Security-Header und Pflichtseiten prüfen und Befunde dokumentieren.',
    directRoute: '/app/automations?skill=dsgvo-audit',
    directRouteLabel: 'DSGVO-Skill starten',
    connectors: ['DSGVO Audit Skill', 'Scans', 'Evidence Vault'],
  },
  {
    id: 'daily-quote-followup',
    title: 'Freundliches Angebots-Nachfassen ohne Vergessen',
    subtitle: 'Offene Angebote im Blick behalten und rechtzeitig eine persönliche Rückfrage als Entwurf erhalten.',
    group: 'gmail',
    groupLabel: 'Gmail & E-Mail',
    frequency: 'Täglicher Abgleich',
    trigger: 'Versendetes Angebot seit 4 Werktagen ohne Antwort',
    aiExecution: 'Prüft den Gesprächsverlauf und formuliert eine unaufdringliche, persönliche Nachfass-Mail als Gmail-Entwurf.',
    capabilityId: 'auto-gmail',
    prompt: 'Angebots-Nachfass-Workflow: Nach 4 Werktagen ohne Kundenreaktion automatisch einen höflichen Nachfass-Entwurf in Gmail zur Freigabe bereitstellen.',
    directRoute: '/app/workflows',
    directRouteLabel: 'Workflow ansehen',
    connectors: ['Gmail', 'Workflows', 'Freigabe'],
  },
  {
    id: 'daily-meeting-notes',
    title: 'Meeting-Notizen → Aufgaben, Protokoll & Datenschutz-Check',
    subtitle: 'Nach jedem Gespräch in Sekunden klare To-dos und dokumentierte Entscheidungen.',
    group: 'gmail',
    groupLabel: 'Gmail & E-Mail',
    frequency: 'Nach jedem Termin',
    trigger: 'Meeting Compliance Skill (`meeting-compliance`)',
    aiExecution: 'Extrahiert Aufgaben, Verantwortliche sowie DSGVO-/AI-Act-relevante Entscheidungen und bereitet die Follow-up-Mail vor.',
    capabilityId: 'auto-scheduler',
    prompt: 'Meeting-Auswertung: Aus Gesprächsstichpunkten automatisch Ergebnisprotokoll, Aufgabenliste und Kunden-Zusammenfassung erstellen.',
    directRoute: '/app/automations?skill=meeting-compliance',
    directRouteLabel: 'Meeting-Skill öffnen',
    connectors: ['Automatisierungs-Skills', 'Dokumente', 'Gmail'],
  },
  {
    id: 'daily-docs-bundle',
    title: 'Pflichtdokumente-Generator (Datenschutz, AVV, VVT, TOM)',
    subtitle: 'Aus vorhandenen Befunden und Unternehmensangaben strukturierte Dokumententwürfe ableiten.',
    group: 'backoffice',
    groupLabel: 'Finanzen & Belege',
    frequency: 'Bei neuem Tool / Dienstleister',
    trigger: 'Dokumenten Skill (`dokumenten-skill`)',
    aiExecution: 'Übernimmt Unternehmens- und Scan-Kontext und erzeugt abgestimmte Entwürfe für VVT, AVV, TOM und Datenschutzerklärung.',
    capabilityId: 'auto-scheduler',
    prompt: 'Dokumenten-Workflow: Aus unseren Unternehmensangaben und Scan-Befunden strukturierte Entwürfe für VVT, AVV und TOM vorbereiten.',
    directRoute: '/dokumente-bundle',
    directRouteLabel: 'Dokumente-Bundle öffnen',
    connectors: ['Dokumenten Skill', 'VVT-Wizard', 'AVV-Generator'],
  },
  {
    id: 'daily-inventory-watch',
    title: 'Lagerbestand- & Lieferanten-Überblick',
    subtitle: 'Artikelbewegungen, Lagerorte und Nachbestellbedarf ohne Excel-Chaos führen.',
    group: 'backoffice',
    groupLabel: 'Finanzen & Belege',
    frequency: 'Laufend bei Buchung',
    trigger: 'Lagerbewegung in Operations (/operations)',
    aiExecution: 'Dokumentiert Bestandsänderungen, Barcodes und Lieferanten übersichtlich und meldet Engpässe im Betriebs-Cockpit.',
    capabilityId: 'auto-finance',
    prompt: 'Warenwirtschafts-Routine: Artikelbestände, Lagerbewegungen und Lieferanten zentral überwachen und kritische Bestände hervorheben.',
    directRoute: '/operations/inventory',
    directRouteLabel: 'Lagerbestand öffnen',
    connectors: ['Operations', 'Barcodes', 'Berichte'],
  },
  {
    id: 'daily-screenshot-bug',
    title: 'Screenshot-Feedback → Strukturiertes Aufgaben-Ticket',
    subtitle: 'Kunden- oder Team-Screenshots sofort in klare Fehler- oder Änderungstickets verwandeln.',
    group: 'social',
    groupLabel: 'Social Media',
    frequency: 'Bei jedem Feedback-Eingang',
    trigger: 'Screenshot Feedback Skill (`screenshot-feedback`)',
    aiExecution: 'Erkennt betroffene Oberfläche, beschreibt das Problem strukturiert, schätzt Priorität ein und übergibt per Webhook.',
    capabilityId: 'auto-scheduler',
    prompt: 'Screenshot-Feedback-Workflow: Hochgeladene Screenshots automatisch analysieren, Priorität einordnen und als sauberes Ticket übergeben.',
    directRoute: '/app/automations?skill=screenshot-feedback',
    directRouteLabel: 'Feedback-Skill öffnen',
    connectors: ['Screenshot Agent', 'Webhooks', 'n8n'],
  },
  {
    id: 'daily-m365-telegram',
    title: 'Microsoft 365, Shopify & Telegram Benachrichtigungs-Brücke',
    subtitle: 'Wichtige Ereignisse genau dort empfangen, wo Ihr Team ohnehin arbeitet.',
    group: 'voice',
    groupLabel: 'Empfang & Bots',
    frequency: 'Ereignisgesteuert',
    trigger: 'Neuer Lead, Vorfall oder Freigabe-Anforderung',
    aiExecution: 'Leitet geprüfte Ereignisse über angebundene Konnektoren und Webhooks mit Wiederholungs-Schutz weiter.',
    capabilityId: 'auto-voice',
    prompt: 'Benachrichtigungs-Brücke: Wichtige Kundenanfragen und Freigabe-Ereignisse über verbundene Unternehmenskanäle zustellen.',
    directRoute: '/app/connectors',
    directRouteLabel: 'Konnektoren verwalten',
    connectors: ['Microsoft 365', 'Telegram', 'Shopify', 'Webhooks'],
  },
];

/**
 * Vollständiges Verzeichnis aller echten Plattform-Programme im RealSyncDynamics.AI Repository —
 * alles direkt aus diesem einen Dashboard heraus erreichbar.
 */
export const CANONICAL_PLATFORM_PROGRAMS: readonly CanonicalPlatformProgram[] = [
  {
    id: 'sync-pages',
    name: 'SYNC Pages (Landingpages & Websites)',
    group: 'BUILD',
    summary: 'Websites & Landingpages aus Beschreibung entwerfen, modernisieren und veröffentlichen.',
    primaryRoute: '/app/siteos',
    registryId: 'web-builder',
    subRoutes: [
      { label: 'Live Builder', to: '/build' },
      { label: 'Modernisieren', to: '/app/siteos/modernize' },
      { label: '3D-Vorlage', to: '/demo/3d-landingpage' },
    ],
  },
  {
    id: 'sync-app-builder',
    name: 'SYNC App Builder & Code-Workbench',
    group: 'BUILD',
    summary: 'Web-Apps, Dashboards und Code-Projekte mit Visuellem Editor und Bolt-Workbench bauen.',
    primaryRoute: '/build?kind=web_app',
    registryId: 'web-builder',
    subRoutes: [
      { label: 'Code-Workbench', to: '/builder/studio/code' },
      { label: 'Visueller Editor', to: '/builder/studio' },
      { label: 'Produktseite', to: '/app-builder' },
    ],
  },
  {
    id: 'sync-voice',
    name: 'SYNC Voice & KI-Bots',
    group: 'AUTOMATE',
    summary: 'Chat-Assistenten, WhatsApp-Kanäle, Rückrufliste und Empfangs-Vorlagen verwalten.',
    primaryRoute: '/app/bots',
    registryId: 'channel-bots',
    subRoutes: [
      { label: 'Bot-Inbox', to: '/app/bots/inbox' },
      { label: 'WhatsApp', to: '/app/bots/whatsapp' },
      { label: 'Voice-Sessions', to: '/app/voice' },
    ],
  },
  {
    id: 'sync-workflow',
    name: 'SYNC Workflow, Gmail & Automations-Skills',
    group: 'AUTOMATE',
    summary: 'Visuelle Workflows, Zeitpläne, Webhooks, Konnektoren und vordefinierte Skills.',
    primaryRoute: '/app/workflows',
    registryId: 'automation-n8n',
    subRoutes: [
      { label: 'Skills', to: '/app/automations' },
      { label: 'Scheduler', to: '/app/scheduler' },
      { label: 'Konnektoren', to: '/app/connectors' },
      { label: 'Webhooks', to: '/app/webhooks' },
    ],
  },
  {
    id: 'sync-ads-media',
    name: 'SYNC Ads & Creative Studio',
    group: 'GROW',
    summary: 'Bilder, Videos, Pitchdecks, Flyer und Social-Beiträge direkt auf der KI-Ebene entwerfen.',
    primaryRoute: '/dashboard-studio',
    registryId: 'creative-studio',
    subRoutes: [
      { label: 'CreatorSeal', to: '/app/provenance' },
      { label: 'SEO & Marketing', to: '/app/seo-marketing-dashboard' },
    ],
  },
  {
    id: 'sync-insights',
    name: 'SYNC Insights & Claude Code Optimizer',
    group: 'GROW',
    summary: 'Websites, SEO-Sichtbarkeit und Claude-Code-Setups analysieren und optimieren.',
    primaryRoute: '/claude-code-optimizer',
    registryId: 'cloud-code-optimizer',
    subRoutes: [
      { label: 'Website-Scan', to: '/audit' },
      { label: 'SEO-Dashboard', to: '/app/seo-marketing-dashboard' },
      { label: 'Analytics', to: '/app/analytics' },
    ],
  },
  {
    id: 'governance-os',
    name: 'Governance OS & SYNC Compliance',
    group: 'GOVERN',
    summary: 'Verpflichtende Kontrollschicht: KI-Register, Risiken, Freigaben, Policy-Packs & DSGVO-Dokumente.',
    primaryRoute: '/app/compliance',
    registryId: 'governance-runtime-core',
    subRoutes: [
      { label: 'KI-Systeme', to: '/app/ai-systems' },
      { label: 'Freigaben', to: '/app/approvals' },
      { label: 'Dokumente (VVT/AVV)', to: '/app/documents' },
      { label: 'ISO 42001 Hub', to: '/app/governance/iso42001-hub' },
    ],
  },
  {
    id: 'creatorseal',
    name: 'SYNC CreatorSeal & Evidence Vault',
    group: 'GOVERN',
    summary: 'Herkunft digitaler Inhalte dokumentieren, Prüfsummen und hash-verkettete Nachweise führen.',
    primaryRoute: '/app/provenance',
    registryId: null,
    subRoutes: [
      { label: 'Evidence Vault', to: '/app/evidence' },
      { label: 'Beweiskette', to: '/app/governance/evidence' },
      { label: 'Prüfpfad', to: '/app/governance/audit-trail' },
    ],
  },
  {
    id: 'agent-os-kodee',
    name: 'SYNC Agent OS API & Kodee',
    group: 'AUTOMATE',
    summary: 'Agenten ausführen, API-Schlüssel, Token-Kosten und Server-Assistent Kodee steuern.',
    primaryRoute: '/app/agents',
    registryId: null,
    subRoutes: [
      { label: 'API-Keys', to: '/app/keys' },
      { label: 'Kodee', to: '/kodee' },
      { label: 'Kosten', to: '/app/costs' },
      { label: 'API-Doku', to: '/api-docs' },
    ],
  },
  {
    id: 'operations-lager',
    name: 'Mein Betrieb & Warenwirtschaft (Lager)',
    group: 'OPERATIONS',
    summary: 'Artikel, Bestände, Lagerbewegungen, Lieferanten, Standorte und Barcodes verwalten.',
    primaryRoute: '/operations',
    registryId: null,
    subRoutes: [
      { label: 'Mein Betrieb', to: '/app/betrieb' },
      { label: 'Artikel & Bestand', to: '/operations/inventory' },
      { label: 'Lieferanten', to: '/operations/suppliers' },
      { label: 'Barcodes', to: '/operations/barcodes' },
    ],
  },
  {
    id: 'finance-tax',
    name: 'Finanzen & Steuerbelege',
    group: 'OPERATIONS',
    summary: 'Belege sammeln, Steuerjahre gliedern, Fristen überwachen und Export-Pakete schnüren.',
    primaryRoute: '/finance',
    registryId: null,
    subRoutes: [
      { label: 'Belege', to: '/finance/documents' },
      { label: 'Nachweise', to: '/finance/tax-evidence' },
      { label: 'Fristen', to: '/finance/reminders' },
      { label: 'Exporte', to: '/finance/exports' },
    ],
  },
  {
    id: 'free-tools-legal',
    name: 'Legal RAG & Compliance-Werkzeuge',
    group: 'GOVERN',
    summary: 'Sofort nutzbare Generatoren & Rechner: AVV, VVT, TOM, DSFA, AI-Act-Klassifikator, Cookie-Scanner.',
    primaryRoute: '/tools',
    registryId: null,
    subRoutes: [
      { label: 'Legal RAG', to: '/app/legal-rag' },
      { label: 'AVV-Generator', to: '/avv-generator' },
      { label: 'VVT-Wizard', to: '/vvt-wizard' },
      { label: 'AI-Act-Check', to: '/ai-act-klassifikator' },
    ],
  },
];

export function extractProjectName(prompt: string, fallback = 'RealSync Projekt'): string {
  const cleaned = prompt.trim();
  if (!cleaned) return fallback;
  const match = cleaned.match(
    /für\s+(?:ein(?:e|en)?\s+)?([A-ZÄÖÜa-zäöüß0-9&.\-\s]{3,34}?)(?:\s+(?:mit|in|inkl|und|aus|im|auf|:|—|-|\.)|[,.]|$)/i,
  );
  if (match && match[1]) {
    const candidate = match[1].trim();
    if (candidate.length >= 3 && !/^(unser|unsere|unseren|mein|meine|den|die|das)$/i.test(candidate)) {
      return candidate
        .split(/\s+/)
        .slice(0, 4)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
    }
  }
  return fallback;
}
