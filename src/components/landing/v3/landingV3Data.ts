/**
 * Startseite v3 (`/`) — alle Inhalte, die nicht reiner Fließtext sind,
 * kommen aus den vorhandenen Quellen:
 *   - Produktstatus      → src/product/implementation-status.ts
 *   - Preise, Testphase  → shared/pricing.ts (über config/pricing.ts)
 *   - Beta-Angebot       → src/config/beta.ts
 *   - Steuerhinweis      → pricingTaxNote(COMPANY.taxMode)
 *   - Firma              → src/config/company.ts
 *
 * Nichts hiervon wird im Design-Export gepflegt. Der Export (Claude Design,
 * „RealSync Startseite v3“) liefert nur Gestaltung und Texte.
 */
import { BETA, betaSignupHref, isBetaPlan } from '../../../config/beta';
import { COMPANY } from '../../../config/company';
import { PUBLIC_PRICING_VISIBLE } from '../../../config/public-pricing';
import { tierById, type PricingTier } from '../../../config/pricing';
import { CTA } from '../../../content/runtimeVocab';
import { IMPLEMENTATION_ITEMS, type ImplementationStatus } from '../../../product/implementation-status';
import { checkoutHrefForPlan, formatPriceEur, monthlyPriceSuffix, pricingTaxNote, type Plan } from '@/shared/pricing';

export const SOURCE = 'landing-v3';

// ── Status ──────────────────────────────────────────────────────────────────

export const STATUS_TEXT: Record<ImplementationStatus, string> = {
  live: 'Live',
  preview: 'Preview',
  'coming-soon': 'In Vorbereitung',
};

export function registryStatus(id: string): ImplementationStatus | null {
  return IMPLEMENTATION_ITEMS.find((i) => i.id === id)?.status ?? null;
}

// ── Produkte ────────────────────────────────────────────────────────────────

export interface V3Product {
  key: string;
  section: 'BUILD' | 'AUTOMATE' | 'GROW' | 'GOVERN';
  name: string;
  short: string;
  body: string;
  flow: string;
  /**
   * Öffentliche Produktseite, Warteliste oder Doku.
   * Produkte ohne eigene Seite führen zur Warteliste; die Detailansicht zeigt dann NO_PAGE_NOTE.
   */
  href: string;
  /** Registry-Eintrag; null = kein Eintrag → kein Badge (keine erfundene Angabe). */
  registryId: string | null;
  /** Zusatzhinweis aus einem zweiten Registry-Eintrag, z. B. Telefonie. */
  note?: { registryId: string; text: (label: string) => string };
  stageCaption: string;
  /** Was Kundinnen und Kunden damit tun können (Zielbild, kein Verfügbarkeitsversprechen). */
  canDo: string;
  /** Vorgesehener Funktionsumfang laut Zielarchitektur 2027; Verfügbarkeit zeigt allein der Status. */
  tools: readonly string[];
  /** Akzentfarbe der 3D-Kachel im Produktrad (kein Blau, Farbregel 07.12.2026). */
  accent: string;
  /**
   * Im Hero-Karussell unter SYNC (Bühnen-Auto-Advance) gezeigt.
   * AP-03: Sync Pages, Voice, App Builder, Compliance — Layout der Bühne bleibt stabil.
   */
  featured: boolean;
}

/**
 * Produktkatalog nach Owner-Entscheidung 07.12.2026 (Zielarchitektur 2027):
 * neun SYNC-Produkte statt der vier Produkte von Definition A (21.11.2026).
 * Status nur aus der Registry. Wo kein Registry-Eintrag das Produkt trägt,
 * steht kein Badge (keine erfundene Angabe). Produkte ohne eigene Produktseite
 * führen zur Warteliste und tragen NO_PAGE_NOTE in der Detailansicht.
 * Keine Preise (PUBLIC_PRICING_VISIBLE, shared/pricing.ts).
 * `/claude-code-optimizer` bleibt erreichbar und dient als Einstieg für SYNC Insights.
 * FEATURED_PRODUCTS (AP-03) steuert den Auto-Advance der SYNC-Bühne.
 */
export const PRODUCTS: readonly V3Product[] = [
  {
    key: 'pages',
    section: 'BUILD',
    name: 'SYNC Pages',
    short: 'Websites und Landingpages erstellen',
    body: 'Website oder Landingpage aus einer Beschreibung entwerfen und in der Vorschau prüfen.',
    flow: 'Beschreibung → Entwurf → Vorschau → Freigabe',
    href: `/landingpage-builder?source=${SOURCE}`,
    registryId: 'web-builder',
    stageCaption: 'Beschreibung → Website → Vorschau',
    canDo: 'Unternehmenswebsite oder Landingpage entwerfen, Inhalte bearbeiten, Formulare einbinden und nach Freigabe veröffentlichen.',
    tools: ['KI-Website-Generator', 'Landingpage-Builder', 'Visueller Editor', 'Branchenvorlagen', 'Formulare', 'Domain und Veröffentlichung'],
    accent: '#0f766e',
    featured: true,
  },
  {
    key: 'app-builder',
    section: 'BUILD',
    name: 'SYNC App Builder',
    short: 'Ideen in Web-Anwendungen verwandeln',
    body: 'Geschäftsidee oder Ablauf beschreiben und einen ersten Anwendungsentwurf in der Vorschau prüfen.',
    flow: 'Idee → Entwurf → Vorschau → Freigabe',
    href: `/app-builder?source=${SOURCE}`,
    registryId: 'web-builder',
    stageCaption: 'Idee → Entwurf → Anwendung',
    canDo: 'Individuelle Web-Anwendungen erstellen, bestehende Projekte bearbeiten und in einer abgeschotteten Umgebung testen.',
    tools: ['KI-Code-Generator', 'Visueller App-Builder', 'Code-Editor', 'Datenbank-Designer', 'Vorschau-Umgebung', 'GitHub-Anbindung'],
    accent: '#6d28d9',
    featured: true,
  },
  {
    key: 'bots',
    section: 'AUTOMATE',
    name: 'SYNC Voice',
    short: 'Erreichbar bleiben und Kundenanfragen bearbeiten',
    body: 'Ein Assistent beantwortet Kundenanfragen nach Ihren Vorgaben und übergibt an Ihr Team.',
    flow: 'Anfrage → Antwort → Übergabe an das Team',
    href: `/ki-bots?source=${SOURCE}`,
    registryId: 'channel-bots',
    note: { registryId: 'voice-telephony', text: (label) => `Telefonie: ${label}` },
    stageCaption: 'Anfrage → Antwort → Übergabe',
    canDo: 'Anfragen entgegennehmen, häufige Fragen beantworten, Terminwünsche und Rückrufe erfassen und an Ihr Team übergeben.',
    tools: ['Telefonassistent', 'Chat-Assistent', 'Wissensbasis', 'Rückrufliste', 'Übergabe an Mitarbeitende', 'Gesprächsauswertung'],
    accent: '#b45309',
    featured: true,
  },
  {
    key: 'ads',
    section: 'GROW',
    name: 'SYNC Ads',
    short: 'Werbemittel und Kampagnen vorbereiten',
    body: 'Werbebilder, Videos und Beiträge entwerfen und planen. Veröffentlicht wird nur nach Ihrer Freigabe.',
    flow: 'Idee → Entwurf → Freigabe → Kampagne',
    href: `/warteliste?interest=ads&source=${SOURCE}`,
    registryId: 'creative-studio',
    stageCaption: 'Idee → Werbemittel → Freigabe',
    canDo: 'Werbebilder, Videos, Beiträge und Werbetexte erstellen, Kampagnen planen und nach Freigabe veröffentlichen. Werbebudgets bleiben getrennt.',
    tools: ['KI-Bildgenerator', 'KI-Videogenerator', 'Werbetexter', 'Markenkit', 'Kampagnenplaner', 'Inhaltskalender'],
    accent: '#be185d',
    featured: false,
  },
  {
    key: 'insights',
    section: 'GROW',
    name: 'SYNC Insights',
    short: 'Website und Sichtbarkeit analysieren',
    body: 'Website-Adresse eingeben und Befunde zu Sicherheit, Datenschutz und Sichtbarkeit erhalten.',
    flow: 'Adresse eingeben → Befunde prüfen → abhaken',
    href: `/claude-code-optimizer?source=${SOURCE}`,
    registryId: 'cloud-code-optimizer',
    stageCaption: 'Website → Befunde → Verbesserungen',
    canDo: 'Websites analysieren, SEO-Probleme erkennen, Wettbewerber vergleichen und Verbesserungsvorschläge erhalten.',
    tools: ['Website-Analyse', 'SEO-Werkzeuge', 'Keyword-Recherche', 'Wettbewerbsvergleich', 'Website-Überwachung', 'Berichte'],
    accent: '#15803d',
    featured: false,
  },
  {
    key: 'creatorseal',
    section: 'GOVERN',
    name: 'SYNC CreatorSeal',
    short: 'Herkunft digitaler Inhalte dokumentieren',
    body: 'Dateien registrieren, Integrität prüfen und technische Herkunftsnachweise erstellen. Keine rechtliche Garantie der Urheberschaft.',
    flow: 'Datei → Prüfsumme → Nachweis',
    href: `/warteliste?interest=creatorseal&source=${SOURCE}`,
    registryId: null,
    stageCaption: 'Datei → Prüfsumme → Nachweis',
    canDo: 'Digitale Dateien registrieren, ihre Integrität prüfen, Herkunftsangaben dokumentieren und technische Nachweisberichte erstellen.',
    tools: ['Asset-Register', 'Prüfsummen', 'Zeitstempel', 'C2PA-Prüfung', 'Digitale Signatur', 'Nachweis-Export'],
    accent: '#a16207',
    featured: false,
  },
  {
    key: 'governance',
    section: 'GOVERN',
    name: 'SYNC Compliance',
    short: 'Befunde, Zuständigkeiten und Nachweise steuern',
    body: 'KI-Register, Risiken, Vorfälle, Betroffenenanfragen, Dienstleister und Freigaben an einem Ort.',
    flow: 'Befund → Zuständigkeit → Freigabe → Nachweis',
    href: `/governance-os?source=${SOURCE}`,
    registryId: 'governance-runtime-core',
    stageCaption: 'Berechtigungen · Regeln · Nachweise',
    canDo: 'Websites prüfen, KI-Systeme erfassen, Risiken dokumentieren, Datenschutzprozesse organisieren und Nachweise sammeln. Keine automatische Rechtskonformität.',
    tools: ['DSGVO-Website-Scan', 'AI-Act-Einstufung', 'KI-Register', 'Risiken und Vorfälle', 'Betroffenenanfragen', 'Nachweis-Ablage'],
    accent: '#334155',
    featured: true,
  },
  {
    key: 'workflow',
    section: 'AUTOMATE',
    name: 'SYNC Workflow',
    short: 'Wiederkehrende Abläufe automatisieren',
    body: 'Anwendungen verbinden und Abläufe mit Freigabeschritten kontrolliert ausführen lassen.',
    flow: 'Auslöser → Ablauf → Freigabe → Ergebnis',
    href: `/warteliste?interest=workflow&source=${SOURCE}`,
    registryId: 'automation-n8n',
    stageCaption: 'Auslöser → Ablauf → Ergebnis',
    canDo: 'Anwendungen verbinden, Anfragen weiterleiten, Berichte erzeugen und wiederkehrende Aufgaben kontrolliert ausführen lassen.',
    tools: ['Visueller Workflow-Builder', 'Auslöser und Zeitpläne', 'Webhooks', 'Connector-Bibliothek', 'Freigabeschritte', 'Ausführungsverlauf'],
    accent: '#c2410c',
    featured: false,
  },
  {
    key: 'agent-api',
    section: 'AUTOMATE',
    name: 'SYNC Agent OS API',
    short: 'Entwicklerzugang zur Agenten-Infrastruktur',
    body: 'Eigene Anwendungen über eine kontrollierte Schnittstelle mit KI-Agenten verbinden. Zugang auf Anfrage.',
    flow: 'Schlüssel → Aufruf → Freigabe → Ergebnis',
    href: `/api-docs?source=${SOURCE}`,
    registryId: null,
    stageCaption: 'Schnittstelle · Agenten · Kontrolle',
    canDo: 'Eigene Software mit KI-Agenten verbinden, freigegebene Werkzeuge nutzen und den API-Verbrauch im Blick behalten.',
    tools: ['Entwicklerkonsole', 'API-Schlüssel', 'Agent Execution API', 'MCP-Registry', 'SDK', 'Verbrauchsübersicht'],
    accent: '#57534e',
    featured: false,
  },
];

/** Hero-Karussell unter SYNC: nur Produkte mit Bühne, Reihenfolge wie PRODUCTS. */
export const FEATURED_PRODUCTS: readonly V3Product[] = PRODUCTS.filter((p) => p.featured);

/** Indizes der Featured-Produkte in PRODUCTS — für den Auto-Advance der SYNC-Bühne. */
export const FEATURED_INDICES: readonly number[] = PRODUCTS
  .map((p, i) => (p.featured ? i : -1))
  .filter((i) => i >= 0);

/** Hinweis in der Detailansicht, wenn noch keine eigene Produktseite existiert. */
export const NO_PAGE_NOTE = 'Noch keine eigene Produktseite – Planungsstand.';

/** Eigene Produktseite = kein Wartelisten-Link (AP-03 Planungsstand vs. #2604 Warteliste). */
export function hasOwnProductPage(p: V3Product): boolean {
  return !p.href.startsWith('/warteliste');
}

/**
 * AI Receptionist: führendes Produkt (AGENTS.md K4, Owner-Entscheidung 18.11.2026),
 * erster Abschnitt nach dem Hero. Status bleibt Owner-Vorgabe „In Vorbereitung“:
 * Telefonie ist laut Registry `voice-telephony` nicht live. Darum nur der geplante
 * Ablauf, kein Leistungsversprechen. Einstiege: Warteliste (Interesse `bots`) und
 * der erreichbare Chat-Assistent (`channel-bots`, Status aus der Registry).
 */
export const RECEPTIONIST = {
  name: 'AI Receptionist',
  audience: 'Für Betriebe mit Kundenkontakt, zuerst im Handwerk',
  heading: 'Ihr KI-Mitarbeiter am Empfang.',
  body: 'Nimmt Anfragen an, erfasst Kontakt und Terminwunsch und übergibt an einen Menschen.',
  steps: ['Anfrage annehmen', 'Kontakt erfassen', 'Terminwunsch aufnehmen', 'An einen Menschen übergeben'],
  status: 'coming-soon' as ImplementationStatus,
  waitlistHref: `/warteliste?interest=bots&source=${SOURCE}-receptionist`,
  waitlistCta: 'Auf die Warteliste',
  tryHref: `/chatbot/start?source=${SOURCE}-receptionist`,
  tryCta: 'Chat-Assistent ausprobieren',
  tryRegistryId: 'channel-bots',
};

export function productStatus(p: V3Product): { status: ImplementationStatus; label: string } | null {
  if (!p.registryId) return null;
  const s = registryStatus(p.registryId);
  return s ? { status: s, label: STATUS_TEXT[s] } : null;
}

export function productNote(p: V3Product): string | null {
  if (!p.note) return null;
  const s = registryStatus(p.note.registryId);
  return s && s !== 'live' ? p.note.text(STATUS_TEXT[s]) : null;
}

// ── Preise ──────────────────────────────────────────────────────────────────

const PLAN_IDS = ['starter', 'growth', 'agency', 'enterprise'] as const;
export const BETA_OFFER = BETA.active && BETA.publicOffer;

function planHref(plan: Plan, source: string): string {
  if (BETA_OFFER && isBetaPlan(plan.id)) return betaSignupHref(plan.id, source);
  return checkoutHrefForPlan(plan, { interval: 'month', source });
}

export interface V3PlanCard {
  id: string;
  name: string;
  featured: boolean;
  badge: string | null;
  price: string;
  listPrice: string | null;
  unit: string;
  note: string;
  desc: string;
  features: string[];
  cta: string;
  href: string;
}

/** `source` steuert nur das Tracking-Ziel der Links (Standard: Startseite v3). */
export function planCards(source: string = SOURCE): V3PlanCard[] {
  return PLAN_IDS.map((id) => tierById(id))
    .filter((t): t is PricingTier => Boolean(t))
    .map((tier) => {
      const plan = tier.plan;
      const inquiry = tier.priceOnRequest || plan.purchaseMode === 'inquiry';
      const beta = BETA_OFFER && isBetaPlan(plan.id);
      return {
        id: plan.id,
        name: plan.name,
        featured: plan.highlight,
        badge: beta ? BETA.badge : plan.trialDays > 0 ? `${plan.trialDays} Tage Test` : null,
        price: tier.priceOnRequest ? 'Auf Anfrage' : beta ? formatPriceEur(0) : formatPriceEur(plan.price.monthlyEur),
        listPrice: beta && !tier.priceOnRequest ? formatPriceEur(plan.price.monthlyEur) : null,
        unit: tier.priceOnRequest ? tier.priceSuffix : monthlyPriceSuffix(plan),
        note: tier.priceOnRequest
          ? 'SLA nach Vereinbarung'
          : beta
            ? `kostenlos bis ${BETA.endsLabel}`
            : plan.trialDays > 0
              ? `${plan.trialDays} Tage kostenlos testen · monatlich kündbar`
              : 'monatlich kündbar',
        desc: plan.outcomeHeadline,
        features: tier.bullets.filter((b) => b.trim().length > 0).slice(0, 3),
        cta: beta ? 'Kostenlos testen' : inquiry ? CTA.enterprise : plan.ctaLabel,
        href: inquiry ? checkoutHrefForPlan(plan, { source: `${source}-pricing` }) : planHref(plan, `${source}-pricing`),
      };
    });
}

export const TAX_NOTE = pricingTaxNote(COMPANY.taxMode);

export function pricingIntro(): string {
  return BETA_OFFER
    ? `Offene Beta bis ${BETA.endsLabel}: Starter, Growth und Agency kostenlos testen – keine Kreditkarte, kein Abo.`
    : 'Der Website-Scan ist kostenlos. Tarife mit Testphase testen Sie vor der ersten Zahlung.';
}

// ── Häufige Fragen (nur, was der Bestand belegt) ────────────────────────────

export function faqs(): Array<{ q: string; a: string }> {
  const telephony = registryStatus('voice-telephony');
  return [
    {
      q: 'Brauche ich für den Website-Scan ein Konto?',
      a: 'Nein. Sie geben Ihre Website-Adresse und Ihre E-Mail-Adresse ein und sehen das Ergebnis direkt danach auf der Seite.',
    },
    // Preisfrage nur, solange Preispakete öffentlich gezeigt werden (Owner 03.12.2026).
    ...(PUBLIC_PRICING_VISIBLE
      ? [{ q: 'Was kostet der Einstieg?', a: `${pricingIntro()} ${TAX_NOTE}` }]
      : []),
    {
      q: 'Handelt die KI auf eigene Faust?',
      a: 'Freigaben laufen über das Governance OS und bleiben dort nachvollziehbar. Die automatische Policy-Prüfung arbeitet derzeit im Beobachtungsmodus.',
    },
    {
      q: 'Kann der Voice Agent schon telefonieren?',
      a:
        telephony === 'live'
          ? 'Ja, die Telefonie ist in Betrieb.'
          : `Noch nicht. Der Assistent beantwortet Anfragen derzeit im Chat. Telefonie: ${telephony ? STATUS_TEXT[telephony] : 'nicht erfasst'}.`,
    },
  ];
}

export const COMPANY_LINE = `© ${new Date().getFullYear()} ${COMPANY.companyName} · ${COMPANY.headquartersAddress.city}`;

export const LEGAL_LINKS: ReadonlyArray<{ to: string; label: string }> = [
  { to: '/legal/impressum', label: 'Impressum' },
  { to: '/legal/privacy', label: 'Datenschutz' },
  { to: '/legal/terms', label: 'AGB' },
  { to: '/legal/avv', label: 'AVV' },
  { to: '/legal/widerruf', label: 'Widerruf' },
  { to: '/legal/sub-processors', label: 'Unterauftragsverarbeiter' },
  { to: '/security', label: 'Sicherheit' },
  { to: '/contact-sales', label: 'Kontakt' },
];

/** Einstieg ohne Website: Anmeldung, danach direkt ins Dashboard. */
export const LOGIN_TO_DASHBOARD_HREF = `/welcome?next=${encodeURIComponent('/app/dashboard')}&source=${SOURCE}-login`;

/** Beschriftung des Produkt-Links je nach Ziel (Produktseite, Warteliste, Doku). */
export function productCtaLabel(p: V3Product): string {
  if (p.href.startsWith('/warteliste')) return 'Auf die Warteliste';
  if (p.href.startsWith('/api-docs')) return 'Zur Entwicklerdoku';
  return 'Produktseite ansehen';
}
