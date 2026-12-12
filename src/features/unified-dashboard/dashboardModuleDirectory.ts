import {
  CANONICAL_PLATFORM_PROGRAMS, STRATEGIC_SYNC_PRODUCTS, UNIFIED_CAPABILITIES, resolveRegistryStatus,
  type UnifiedCapabilityId,
} from './unifiedCatalog';
import { dashboardProductHref } from '../../product/dashboardProductEntry';

export type DirectoryEntry = {
  id: string;
  label: string;
  detail: string;
  keywords: string;
} & ({ kind: 'tool'; capability: UnifiedCapabilityId } | { kind: 'route'; to: string });

/** Existing working surfaces, not new products or new entitlement grants. */
export const DAILY_WORKSPACE_LINKS: readonly DirectoryEntry[] = [
  { id: 'daily-business', kind: 'route', label: 'Mein Betrieb', detail: 'Gespeicherte Seiten, Bots und Eingänge', keywords: 'unternehmen betrieb projekte', to: '/app/betrieb' },
  { id: 'daily-calendar', kind: 'route', label: 'Kalender', detail: 'Bot-Terminagenda; keine Kapazitätsprüfung', keywords: 'termine terminbuchung öffnungszeiten buchung', to: '/app/dashboard?view=calendar' },
  { id: 'daily-crm', kind: 'route', label: 'CRM · Kundenaktivitäten', detail: 'Lesende Vorgangshistorie; Kontaktstammdaten noch nicht verfügbar', keywords: 'crm kunden kontakte historie anfragen kundenverwaltung', to: '/app/dashboard?view=crm' },
  { id: 'daily-orders', kind: 'route', label: 'Bestellungen', detail: 'Gespeicherte Bot-Aufträge, Lieferung und Abholung verwalten', keywords: 'restaurant gastronomie pizza speisen auftrag bestellung', to: '/app/dashboard?view=orders' },
  { id: 'daily-whatsapp', kind: 'route', label: 'WhatsApp-Kanäle', detail: 'Vorhandene Geschäftsnummern und Bot-Zuordnung konfigurieren', keywords: 'nachrichten kommunikation whatsapp business', to: '/app/bots/whatsapp' },
  { id: 'daily-inbox', kind: 'route', label: 'Posteingang', detail: 'Bot-Anfragen, Termine und Aufträge', keywords: 'kunden anfragen termine nachrichten', to: '/app/bots/inbox' },
  { id: 'daily-voice', kind: 'route', label: 'Voice Agent · Gespräche', detail: 'Gesprächsprüfpfad; Agenten individuell unter Meine Bots konfigurieren', keywords: 'telefonie rufnummer stimme voice agent', to: '/app/voice' },
  { id: 'daily-bots', kind: 'route', label: 'Meine Bots', detail: 'Vorhandene Bot-Verwaltung und Konfiguration', keywords: 'telefon voice assistent öffnungszeiten', to: '/app/bots' },
  { id: 'daily-sites', kind: 'route', label: 'Meine Websites', detail: 'SiteOS-Projekte bearbeiten', keywords: 'landingpage webseiten builder', to: '/app/siteos' },
  { id: 'daily-costs', kind: 'route', label: 'KI-Nutzung & Kosten', detail: 'Vorhandene Kostenübersicht; kein buchbares Guthaben', keywords: 'token credits verbrauch budget wallet', to: '/app/costs' },
  { id: 'daily-billing', kind: 'route', label: 'Abrechnung', detail: 'Bestehende Abonnementverwaltung', keywords: 'rechnung zahlung plan abo stripe', to: '/app/billing' },
  { id: 'daily-settings', kind: 'route', label: 'Einstellungen', detail: 'Vorhandene Workspace-Einstellungen', keywords: 'konfiguration konto', to: '/app/settings' },
];

export function directoryRouteLabel(to: string): string {
  return to.startsWith('/app/') ? 'Workspace' : to.startsWith('/builder/') ? 'Editor' : 'Außerhalb des Dashboards';
}

export function buildModuleDirectory(): DirectoryEntry[] {
  const entries: DirectoryEntry[] = [...DAILY_WORKSPACE_LINKS];
  for (const product of STRATEGIC_SYNC_PRODUCTS) {
    const to = dashboardProductHref(product.id);
    if (to) entries.push({ id: 'product-' + product.id, kind: 'route', label: product.name, detail: resolveRegistryStatus(product.registryId)?.label ?? 'Status nicht bestätigt', keywords: product.role, to });
  }
  for (const cap of UNIFIED_CAPABILITIES) {
    entries.push({ id: 'tool-' + cap.id, kind: 'tool', label: cap.label, detail: resolveRegistryStatus(cap.registryId)?.label ?? 'Status nicht bestätigt', keywords: cap.shortLabel + ' ' + cap.tagline, capability: cap.id });
  }
  for (const program of CANONICAL_PLATFORM_PROGRAMS) {
    entries.push({ id: 'program-' + program.id, kind: 'route', label: program.name, detail: directoryRouteLabel(program.primaryRoute), keywords: program.summary, to: program.primaryRoute });
    for (const [index, sub] of program.subRoutes.entries()) {
      entries.push({ id: 'program-' + program.id + '-' + index, kind: 'route', label: sub.label, detail: directoryRouteLabel(sub.to), keywords: program.name, to: sub.to });
    }
  }
  return entries;
}

function normalize(value: string): string {
  return value.toLocaleLowerCase('de-DE').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss');
}

export function searchModuleDirectory(entries: readonly DirectoryEntry[], query: string): DirectoryEntry[] {
  const tokens = normalize(query.trim()).split(/\s+/).filter(Boolean);
  if (!tokens.length) return [...DAILY_WORKSPACE_LINKS];
  const seen = new Set<string>();
  return entries.filter(entry => {
    const haystack = normalize([entry.label, entry.detail, entry.keywords, entry.kind === 'route' ? entry.to : entry.capability].join(' '));
    if (!tokens.every(token => haystack.includes(token))) return false;
    const key = entry.kind === 'route' ? entry.to : 'tool:' + entry.capability;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
