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
  section: 'BUILD' | 'AUTOMATE' | 'GOVERN';
  name: string;
  short: string;
  body: string;
  flow: string;
  href: string;
  /** Registry-Eintrag; null = kein Eintrag → kein Badge (keine erfundene Angabe). */
  registryId: string | null;
  /** Zusatzhinweis aus einem zweiten Registry-Eintrag, z. B. Telefonie. */
  note?: { registryId: string; text: (label: string) => string };
  stageCaption: string;
}

/**
 * Produktkatalog nach der Owner-Entscheidung vom 21.11.2026 (Definition A):
 * KI-Bots & Voice-Agenten · App Builder · Governance OS · Claude Code Optimizer.
 * Der Landingpage-Builder bleibt als Website-Modus des App Builders unter
 * `/landingpage-builder` erreichbar, ist aber kein eigenes Kernprodukt.
 * Status nur aus der Registry; Telefonie bleibt als Zusatzhinweis sichtbar.
 */
export const PRODUCTS: readonly V3Product[] = [
  {
    key: 'bots',
    section: 'AUTOMATE',
    name: 'KI-Bots & Voice-Agenten',
    short: 'Erreichbar bleiben und Kundenanfragen bearbeiten',
    body: 'Ein Chat-Assistent beantwortet Kundenanfragen nach Ihren Vorgaben und übergibt an Ihr Team.',
    flow: 'Anfrage → Antwort → Übergabe an das Team',
    href: `/ki-bots?source=${SOURCE}`,
    registryId: 'channel-bots',
    note: { registryId: 'voice-telephony', text: (label) => `Telefonie: ${label}` },
    stageCaption: 'Anfrage → Antwort → Übergabe',
  },
  {
    key: 'app-builder',
    section: 'BUILD',
    name: 'App Builder',
    short: 'Ideen in Websites und Anwendungen verwandeln',
    body: 'Geschäftsidee oder Ablauf beschreiben und einen ersten Website- oder Anwendungsentwurf in der Vorschau prüfen.',
    flow: 'Idee → Entwurf → Vorschau → Freigabe',
    href: `/app-builder?source=${SOURCE}`,
    registryId: 'web-builder',
    stageCaption: 'Idee → Entwurf → Website oder App',
  },
  {
    key: 'governance',
    section: 'GOVERN',
    name: 'Governance OS',
    short: 'Befunde, Zuständigkeiten und Nachweise steuern',
    body: 'KI-Register, Risiken, Vorfälle, Betroffenenanfragen, Dienstleister und Freigaben an einem Ort.',
    flow: 'Befund → Zuständigkeit → Freigabe → Nachweis',
    href: `/governance-os?source=${SOURCE}`,
    registryId: 'governance-runtime-core',
    stageCaption: 'Berechtigungen · Regeln · Nachweise',
  },
  {
    key: 'optimizer',
    section: 'BUILD',
    name: 'Claude Code Optimizer',
    short: 'Websites und Code gezielt verbessern',
    body: 'Website-Adresse eingeben und Befunde zu Sicherheit, Datenschutz und Sichtbarkeit erhalten.',
    flow: 'Adresse eingeben → Befunde prüfen → abhaken',
    href: `/claude-code-optimizer?source=${SOURCE}`,
    registryId: 'cloud-code-optimizer',
    stageCaption: 'Website & Code → gezielt verbessert',
  },
];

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

export type LandingFaq = {
  q: string;
  a: string;
  /** Optionaler Verweis unter der Antwort — Strings können keinen Link tragen. */
  link?: { to: string; label: string };
};

export function faqs(): LandingFaq[] {
  const telephony = registryStatus('voice-telephony');
  return [
    {
      q: 'Brauche ich für den Website-Scan ein Konto?',
      a: 'Nein. Sie geben Ihre Website-Adresse und Ihre E-Mail-Adresse ein und sehen das Ergebnis direkt danach auf der Seite.',
    },
    {
      // Enthält „Website-Scan“ → wird auf den Produktseiten (KiBotsLanding) wie
      // die Konto-Frage ausgefiltert; sie gehört zum Scan auf `/`.
      q: 'Wie ordne ich die Ergebnisse des Website-Scans ein?',
      a: 'Die Befunde sind technische Hinweise auf mögliche Risiken. Sie helfen Ihnen zu entscheiden, welche Punkte Sie genauer prüfen lassen sollten.',
    },
    {
      q: 'Wie kann ich meine KI-Systeme einordnen?',
      a: 'Der Check zum EU AI Act gibt Ihnen eine erste Orientierung zur Risikoklasse Ihres KI-Systems.',
      link: { to: '/eu-ai-act-check', label: 'Zum Check zum EU AI Act' },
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
