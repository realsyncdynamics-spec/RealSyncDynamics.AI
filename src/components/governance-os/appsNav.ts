/**
 * Gruppe „Apps" ganz oben in der Seitenleiste.
 *
 * Die Kunden-Apps (Builder, Voice, Bots, Bild, Video, Factory) stehen vor den
 * Governance-Gruppen, statt unter „Module" versteckt zu sein.
 *
 * Status kommt ausschließlich aus `src/product/implementation-status.ts`
 * (`statusId`). Live → kein Kennzeichen, Preview → „Preview",
 * Coming Soon → „Geplant". Kein Status wird hier fest verdrahtet.
 */
import {
  getImplementation,
  type ImplementationStatus,
} from '../../product/implementation-status';

export interface AppNavItem {
  id: string;
  label: string;
  /** lucide-Icon-Name (ICON_MAP in GovernanceSidebar). */
  icon: string;
  route: string;
  /** ID in IMPLEMENTATION_ITEMS. */
  statusId: string;
}

export const APPS_NAV: readonly AppNavItem[] = [
  { id: 'landingpage-builder', label: 'Landingpage Builder', icon: 'LayoutTemplate', route: '/app/siteos', statusId: 'web-builder' },
  { id: 'app-builder', label: 'App Builder', icon: 'Layers', route: '/app/app-builder', statusId: 'web-builder' },
  { id: 'voice-agent', label: 'Voice Agent', icon: 'Mic', route: '/app/voice', statusId: 'voice-telephony' },
  { id: 'bots', label: 'Chat- & WhatsApp-Bots', icon: 'MessageSquare', route: '/app/bots', statusId: 'channel-bots' },
  { id: 'image-generator', label: 'Bild-Generator', icon: 'Image', route: '/app/creative-studio/bild', statusId: 'creative-studio' },
  { id: 'video-generator', label: 'Video-Generator', icon: 'Film', route: '/app/creative-studio/video', statusId: 'creative-studio' },
  { id: 'software-factory', label: 'Software Factory', icon: 'Terminal', route: '/app/software-factory', statusId: 'software-factory' },
];

/**
 * Modul-IDs aus GOVERNANCE_MODULES, die jetzt nur noch unter „Apps" stehen
 * und deshalb in den übrigen Gruppen nicht doppelt erscheinen.
 */
export const APPS_NAV_MODULE_IDS: ReadonlySet<string> = new Set(['bots']);

const BADGE_LABEL: Record<ImplementationStatus, string | null> = {
  live: null,
  preview: 'Preview',
  'coming-soon': 'Geplant',
};

/** Kennzeichen für einen App-Eintrag; `null` bei Live oder unbekanntem Status. */
export function appStatusBadge(item: AppNavItem): string | null {
  const status = getImplementation(item.statusId)?.status;
  return status ? BADGE_LABEL[status] : null;
}
