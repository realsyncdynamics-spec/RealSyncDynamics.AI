// App-Starter der Seitenleiste: die Produkte des Kunden (Landingpage Builder,
// Voice Agent, App Builder …) stehen ganz oben, Governance darunter.
// Reihenfolge = Produktstrategie K6 (P1 Landingpage, P2 Voice, P3 Builder/
// Automation/Software Factory, P4 Creative Studio).
//
// Status kommt ausschließlich aus `src/product/implementation-status.ts`
// (AGENTS.md „Claims und Preise") — hier wird kein Status behauptet.
import {
  Bot, Film, Factory, Image as ImageIcon, LayoutTemplate, Blocks, Mic, Zap,
  type LucideIcon,
} from 'lucide-react';
import {
  getImplementation,
  type ImplementationStatus,
} from '../../product/implementation-status';

export type LauncherAppId =
  | 'landingpage'
  | 'voice'
  | 'bots'
  | 'app-builder'
  | 'automations'
  | 'software-factory'
  | 'image'
  | 'video';

export interface LauncherApp {
  id: LauncherAppId;
  label: string;
  description: string;
  /** Ziel inkl. Query; Aktivzustand vergleicht nur den Pfad. */
  route: string;
  icon: LucideIcon;
  /** Eintrag in implementation-status.ts. */
  statusId: string;
}

export const LAUNCHER_APPS: readonly LauncherApp[] = [
  {
    id: 'landingpage',
    label: 'Landingpage Builder',
    description: 'Landingpages aus einem Prompt bauen, prüfen und veröffentlichen.',
    route: '/app/siteos',
    icon: LayoutTemplate,
    statusId: 'web-builder',
  },
  {
    id: 'voice',
    label: 'Voice Agent',
    description: 'Telefon- und Sprachassistent für eingehende Anfragen.',
    route: '/app/voice',
    icon: Mic,
    statusId: 'voice-agent-onboarding',
  },
  {
    id: 'bots',
    label: 'Chat- & WhatsApp-Bots',
    description: 'Bots für Website-Chat und WhatsApp.',
    route: '/app/bots',
    icon: Bot,
    statusId: 'channel-bots',
  },
  {
    id: 'app-builder',
    label: 'App Builder',
    description: 'Web-Apps und Dashboards im Build Studio erstellen.',
    route: '/build',
    icon: Blocks,
    statusId: 'web-builder',
  },
  {
    id: 'automations',
    label: 'Automationen',
    description: 'Abläufe und Workflows automatisieren.',
    route: '/app/automations',
    icon: Zap,
    statusId: 'automation-n8n',
  },
  {
    id: 'software-factory',
    label: 'Software Factory',
    description: 'Agenten setzen Arbeitspakete als geprüfte Code-Änderung um.',
    route: '/app/software-factory',
    icon: Factory,
    statusId: 'software-factory',
  },
  {
    id: 'image',
    label: 'Bild-Generator',
    description: 'Bilder für Website, Social Media und Werbung erzeugen.',
    route: '/app/creative-studio?mode=bild',
    icon: ImageIcon,
    statusId: 'creative-studio',
  },
  {
    id: 'video',
    label: 'Video-Generator',
    description: 'Kurze Videos für Website und Social Media erzeugen.',
    route: '/app/creative-studio?mode=video',
    icon: Film,
    statusId: 'creative-studio',
  },
];

export function launcherStatus(app: LauncherApp): ImplementationStatus {
  // Unbekannt ⇒ nicht als verfügbar ausweisen (fail-closed für Claims).
  return getImplementation(app.statusId)?.status ?? 'coming-soon';
}

/** Kurzlabel für die 248px-Leiste; „live" bekommt kein Badge. */
export const LAUNCHER_STATUS_SHORT: Record<ImplementationStatus, string | null> = {
  live: null,
  preview: 'Preview',
  'coming-soon': 'Bald',
};

export function launcherPath(app: LauncherApp): string {
  return app.route.split('?')[0];
}

export function getLauncherApp(id: LauncherAppId): LauncherApp | undefined {
  return LAUNCHER_APPS.find((a) => a.id === id);
}
