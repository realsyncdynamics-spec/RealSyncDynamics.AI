/**
 * Gemeinsame Grundlage der vier Produkt-Landingpages (Entwurf, Stand 19.11.2026).
 *
 * Website-Architektur laut Owner (19.11.2026): eine Unternehmensstartseite auf
 * `/` plus vier eigenständige Produktseiten unter der bestehenden Domain, in
 * derselben Reihenfolge wie der Produktkatalog der Startseite (Definition A,
 * 21.11.2026): `/ki-bots` (eigene Seite, auch `/telefonassistent`) sowie
 * `/app-builder`, `/governance-os`, `/claude-code-optimizer` (ProductLanding.tsx).
 * Auf `/claude-code-optimizer` ersetzt die Landingpage seit 06.12.2026 die frühere
 * Übersicht; diese liegt jetzt unter `/claude-code-optimizer/ueberblick`, der
 * Ablauf darunter (`/scan`, `/ergebnis`, `/anmelden`, `/bericht`) bleibt.
 *
 * Quellen wie auf der Startseite v3:
 *   - Status  → src/product/implementation-status.ts (über registryStatus)
 *   - Preise  → shared/pricing.ts (über planCards / config/pricing.ts)
 *   - Rechtliches, Firma, Steuerhinweis → landingV3Data.ts
 */
import { tierById } from '../../../config/pricing';
import type { ChannelId } from '@/shared/pricing';
import { STATUS_TEXT, registryStatus } from '../v3/landingV3Data';
import { PUBLIC_PRICING_VISIBLE } from '../../../config/public-pricing';

export interface ProductPage {
  key: 'ki-bots' | 'landingpage-builder' | 'app-builder' | 'governance-os' | 'claude-code-optimizer';
  name: string;
  /** Geplante Marketing-Adresse. */
  plannedPath: string;
  /** Heute verlinktes Ziel: eigene Landingpage, falls gebaut, sonst die Funktionsroute. */
  href: string;
  /** true, sobald die Landingpage unter `plannedPath` existiert. */
  built: boolean;
}

export const PRODUCT_PAGES: readonly ProductPage[] = [
  { key: 'ki-bots', name: 'KI-Bots & Voice-Agenten', plannedPath: '/ki-bots', href: '/ki-bots', built: true },
  { key: 'app-builder', name: 'App Builder', plannedPath: '/app-builder', href: '/app-builder', built: true },
  { key: 'governance-os', name: 'Governance OS', plannedPath: '/governance-os', href: '/governance-os', built: true },
  { key: 'claude-code-optimizer', name: 'Claude Code Optimizer', plannedPath: '/claude-code-optimizer', href: '/claude-code-optimizer', built: true },
];

/**
 * Seiten ohne eigenen Navigationseintrag zeigen auf ihr Kernprodukt: Der
 * Landingpage-Builder ist der Website-Modus des App Builders (Owner 21.11.2026,
 * Definition A) und markiert darum den App Builder als aktuelle Seite.
 */
export function navProductKey(key: ProductPage['key']): ProductPage['key'] {
  return key === 'landingpage-builder' ? 'app-builder' : key;
}

/** Statuslabel aus der Registry; `null`, wenn es keinen Eintrag gibt (dann kein Badge). */
export function statusLabel(registryId: string): string | null {
  const s = registryStatus(registryId);
  return s ? STATUS_TEXT[s] : null;
}

const CHANNEL_LABEL: Record<ChannelId, string> = {
  website: 'Website-Chat',
  whatsapp: 'WhatsApp',
  telegram: 'Telegram',
  slack: 'Slack',
  teams: 'Teams',
  email: 'E-Mail',
  voice: 'Telefon',
};

/**
 * Kanäle eines Tarifs aus `shared/pricing.ts`. Telefon trägt den Registry-Status
 * von `voice-telephony`, solange die Telefonie nicht live ist.
 */
export function planChannels(planId: 'starter' | 'growth' | 'agency' | 'enterprise'): string[] {
  const plan = tierById(planId)?.plan;
  if (!plan) return [];
  const telephony = registryStatus('voice-telephony');
  return plan.channels.map((c) =>
    c === 'voice' && telephony && telephony !== 'live'
      ? `${CHANNEL_LABEL.voice} (${STATUS_TEXT[telephony]})`
      : CHANNEL_LABEL[c],
  );
}

export interface ProductLinkLike {
  label: string;
  to: string;
}

const SHOW_FLOW: ProductLinkLike = { label: 'So läuft es ab', to: '#ablauf' };

/**
 * Ersetzt Preis- und Kauf-Links, solange öffentliche Preispakete ausgeblendet
 * sind (PUBLIC_PRICING_VISIBLE, Owner 03.12.2026): `/pricing…` führt zum Ablauf,
 * `/checkout/…` zum bestehenden Produkteinstieg. Sichtbare Preise: unverändert.
 */
export function visibleLink<T extends ProductLinkLike>(
  link: T,
  entry: T | undefined,
  pricingVisible: boolean = PUBLIC_PRICING_VISIBLE,
): ProductLinkLike {
  if (pricingVisible) return link;
  if (link.to.startsWith('/pricing')) return SHOW_FLOW;
  if (link.to.startsWith('/checkout/')) return entry ?? SHOW_FLOW;
  return link;
}
