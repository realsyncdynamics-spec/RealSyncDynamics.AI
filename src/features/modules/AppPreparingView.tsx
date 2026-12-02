// Ehrliche Platzhalterseite für Apps aus dem App-Starter, die noch nicht
// freigegeben sind (Software Factory, Bild-/Video-Generator). Status und
// Beschreibung kommen aus implementation-status.ts — keine eigene Behauptung.
import { Link, useSearchParams } from 'react-router-dom';
import {
  getLauncherApp,
  launcherStatus,
  type LauncherAppId,
} from '../../components/governance-os/appLauncher';

interface AppPreparingViewProps {
  /** Feste App oder `creative` → Bild/Video aus `?mode=`. */
  app: LauncherAppId | 'creative';
}

export function AppPreparingView({ app }: AppPreparingViewProps) {
  const [params] = useSearchParams();
  const id: LauncherAppId =
    app === 'creative' ? (params.get('mode') === 'video' ? 'video' : 'image') : app;
  const entry = getLauncherApp(id);
  if (!entry) return null;
  const Icon = entry.icon;
  const status = launcherStatus(entry);

  return (
    <div className="mx-auto max-w-2xl px-6 py-12" data-testid={`app-preparing-${id}`}>
      <p className="font-mono text-[11px] uppercase tracking-widest text-titanium-500">App</p>
      <h1 className="mt-2 flex items-center gap-3 text-2xl text-titanium-100">
        <Icon className="h-6 w-6 text-titanium-400" aria-hidden="true" />
        {entry.label}
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-titanium-300">{entry.description}</p>

      <div className="mt-8 border border-titanium-900 bg-obsidian-900 px-6 py-10 text-center">
        <p className="text-sm text-titanium-200">
          {status === 'live' ? 'Verfügbar' : 'Diese App ist in Vorbereitung.'}
        </p>
        <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-titanium-500">
          Sobald sie freigegeben ist, öffnet sie sich direkt hier im Dashboard. Bis dahin
          stehen Landingpage Builder und App Builder bereit.
        </p>
        <p
          className="mt-4 inline-block border border-amber-800/60 bg-amber-950/30 px-2 py-1 font-mono text-[11px] text-amber-300"
          data-testid="app-preparing-status"
        >
          Status: {status === 'live' ? 'Live' : status === 'preview' ? 'Preview' : 'In Vorbereitung'}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link
            to="/app/siteos"
            className="border border-titanium-700 px-4 py-2 text-sm text-titanium-100 hover:bg-obsidian-800"
          >
            Landingpage Builder öffnen
          </Link>
          <Link
            to="/build"
            className="border border-titanium-800 px-4 py-2 text-sm text-titanium-300 hover:bg-obsidian-800"
          >
            App Builder öffnen
          </Link>
        </div>
      </div>
    </div>
  );
}
