import { Link } from 'react-router-dom';
import { Construction } from 'lucide-react';
import { getImplementation } from '../../product/implementation-status';

/**
 * Platzhalter für Apps ohne Funktion (Status „Geplant").
 *
 * Bewusst ohne Formular, Upload oder Aktionsknopf: Die Seite täuscht keine
 * Funktion vor. Text und Status kommen aus der Status-SSoT
 * (`implementation-status.ts`); erreichbar nur innerhalb von `AppGate`.
 */
export function AppPreparationView({ title, statusId }: { title: string; statusId: string }) {
  const item = getImplementation(statusId);
  const planned = item?.status !== 'live';
  return (
    <section className="mx-auto max-w-2xl p-6" data-testid={`app-preparation-${statusId}`}>
      <div className="border border-titanium-900 bg-obsidian-900 p-6">
        <div className="mb-3 flex items-center gap-2">
          <Construction className="h-4 w-4 text-titanium-400" aria-hidden="true" />
          <span className="font-mono text-[10px] uppercase tracking-wide border border-titanium-700 px-1.5 py-0.5 text-titanium-300">
            {planned ? 'In Vorbereitung' : 'Verfügbar'}
          </span>
        </div>
        <h1 className="text-xl font-semibold text-titanium-100">{title}</h1>
        <p className="mt-2 text-sm text-titanium-400">
          Diese App ist geplant und noch nicht nutzbar. Sobald sie freigegeben ist, erscheint sie hier ohne
          weiteren Schritt.
        </p>
        <Link
          to="/app/dashboard"
          className="mt-5 inline-block border border-titanium-700 px-3 py-1.5 font-mono text-xs text-titanium-200 hover:border-titanium-500"
        >
          Zur Übersicht
        </Link>
      </div>
    </section>
  );
}

export function ImageGeneratorPreparationView() {
  return <AppPreparationView title="Bild-Generator" statusId="creative-studio" />;
}

export function VideoGeneratorPreparationView() {
  return <AppPreparationView title="Video-Generator" statusId="creative-studio" />;
}

export function SoftwareFactoryPreparationView() {
  return <AppPreparationView title="Software Factory" statusId="software-factory" />;
}
