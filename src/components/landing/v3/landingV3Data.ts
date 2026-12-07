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
  section: 'BUILD' | 'AUTOMATE' | 'GOVERN' | 'CREATE' | 'ANALYZE';
  name: string;
  short: string;
  body: string;
  flow: string;
  /** Öffentliche Produktseite; null = noch keine eigene Seite (Karte erklärt den Planungsstand). */
  href: string | null;
  /** Registry-Eintrag; null = kein Eintrag → kein Badge (keine erfundene Angabe). */
  registryId: string | null;
  /** Zusatzhinweis aus einem zweiten Registry-Eintrag, z. B. Telefonie. */
  note?: { registryId: string; text: (label: string) => string };
  stageCaption: string;
  /** Im Hero-Katalog unter SYNC gezeigt (Karussell mit Bühne). */
  featured: boolean;
}

/**
 * Produktübersicht nach Zielarchitektur 2027 (AP-03, Arbeitsfassung 1.2):
 * neun Produkte, Reihenfolge nach K6 (P1 Pages, P2 Voice, P3 App Builder/Automation).
 * Claude Code Optimizer ist kein Produkt der Übersicht mehr (Owner-Entscheidung 18.11.2026);
 * seine Seite `/claude-code-optimizer` bleibt erreichbar. Creative Studio wird bis D-01
 * nicht als zehntes Produkt geführt. Compliance zeigt kein Badge (D-02 offen, kein
 * eigener Registry-Eintrag). Status nur aus der Registry; ohne Seite kein Link.
 */
export const PRODUCTS: readonly V3Product[] = [
  {
    key: 'pages',
    section: 'BUILD',
    name: 'Sync Pages',
    short: 'Websites und Landingpages erstellen',
    body: 'Website oder Landingpage beschreiben, Entwurf in der Vorschau prüfen und vor der Veröffentlichung freigeben.',
    flow: 'Beschreibung → Entwurf → Vorschau → Freigabe',
    href: `/landingpage-builder?source=${SOURCE}`,
    registryId: 'web-builder',
    stageCaption: 'Beschreibung → Entwurf → Landingpage',
    featured: true,
  },
  {
    key: 'voice',
    section: 'AUTOMATE',
    name: 'Voice',
    short: 'Erreichbar bleiben und Kundenanfragen bearbeiten',
    body: 'Ein Assistent nimmt Kundenanfragen nach Ihren Vorgaben an und übergibt an Ihr Team.',
    flow: 'Anfrage → Antwort → Übergabe an das Team',
    href: `/ki-bots?source=${SOURCE}`,
    registryId: 'voice-telephony',
    note: { registryId: 'channel-bots', text: (label) => `Chat-Assistent: ${label}` },
    stageCaption: 'Anfrage → Antwort → Übergabe',
    featured: true,
  },
  {
    key: 'app-builder',
    section: 'BUILD',
    name: 'App Builder',
    short: 'Ideen in Anwendungen verwandeln',
    body: 'Geschäftsidee oder Ablauf beschreiben und einen ersten Anwendungsentwurf in der Vorschau prüfen.',
    flow: 'Idee → Entwurf → Vorschau → Freigabe',
    href: `/app-builder?source=${SOURCE}`,
    registryId: 'web-builder',
    stageCaption: 'Idee → Entwurf → Anwendung',
    featured: true,
  },
  {
    key: 'workflow',
    section: 'AUTOMATE',
    name: 'Workflow',
    short: 'Wiederkehrende Abläufe automatisieren',
    body: 'Abläufe mit Auslösern, Freigaben und Verlauf zusammenstellen.',
    flow: 'Auslöser → Schritte → Freigabe → Verlauf',
    href: null,
    registryId: 'automation-n8n',
    stageCaption: 'Auslöser → Ablauf → Verlauf',
    featured: false,
  },
  {
    key: 'agent-os-api',
    section: 'BUILD',
    name: 'Agent OS API',
    short: 'Agenten und Anwendungen anbinden',
    body: 'Schnittstelle für eigene Agenten und Anwendungen; Aufrufe laufen über die gemeinsame Kontrollschicht.',
    flow: 'Aufruf → Prüfung → Antwort → Nachweis',
    href: `/api-docs?source=${SOURCE}`,
    registryId: 'agent-governance',
    stageCaption: 'Aufruf → Prüfung → Nachweis',
    featured: false,
  },
  {
    key: 'compliance',
    section: 'GOVERN',
    name: 'Compliance',
    short: 'Befunde, Zuständigkeiten und Nachweise steuern',
    body: 'KI-Register, Risiken, Vorfälle, Betroffenenanfragen, Dienstleister und Freigaben an einem Ort.',
    flow: 'Befund → Zuständigkeit → Freigabe → Nachweis',
    href: `/governance-os?source=${SOURCE}`,
    registryId: null,
    stageCaption: 'Berechtigungen · Regeln · Nachweise',
    featured: true,
  },
  {
    key: 'insights',
    section: 'ANALYZE',
    name: 'Insights',
    short: 'Berichte und Auswertungen',
    body: 'Berichte und Auswertungen zu Ihren Abläufen.',
    flow: 'Daten → Bericht → Entscheidung',
    href: null,
    registryId: null,
    stageCaption: 'Daten → Bericht',
    featured: false,
  },
  {
    key: 'creatorseal',
    section: 'GOVERN',
    name: 'CreatorSeal',
    short: 'Herkunft von Inhalten nachweisen',
    body: 'Herkunftsnachweise für Bilder, Videos und Texte prüfen.',
    flow: 'Inhalt → Prüfung → Herkunftsnachweis',
    href: null,
    registryId: null,
    stageCaption: 'Inhalt → Herkunftsnachweis',
    featured: false,
  },
  {
    key: 'ads',
    section: 'CREATE',
    name: 'Ads',
    short: 'Kampagnenbilder und Videos',
    body: 'Bilder und Videos für Kampagnen erstellen.',
    flow: 'Briefing → Entwurf → Freigabe',
    href: null,
    registryId: 'creative-studio',
    stageCaption: 'Briefing → Kampagnenmotiv',
    featured: false,
  },
];

/** Hero-Katalog unter SYNC: nur die Produkte mit Bühne, Reihenfolge wie PRODUCTS. */
export const FEATURED_PRODUCTS: readonly V3Product[] = PRODUCTS.filter((p) => p.featured);

/** Hinweis auf Karten ohne eigene Produktseite. */
export const NO_PAGE_NOTE = 'Noch keine eigene Produktseite – Planungsstand.';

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
