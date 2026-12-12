import { Link } from 'react-router-dom';
import { STATUS_LABEL } from '../../product/implementation-status';
import { PLATFORM_HOST_SETUP } from './publish/setup';

const zone = PLATFORM_HOST_SETUP.find((step) => step.setting.includes('*.sites'));

/**
 * Die Subdomain ist anwählbar erst nach der Zonen-Freigabe.
 * Dieser Dialog veröffentlicht nichts und zeigt keine Adresse als live.
 */
export function PublishChoice() {
  return (
    <section className="mt-4 border border-titanium-800 px-4 py-4" data-testid="publish-choice">
      <h2 className="text-sm font-medium text-titanium-100">Wie möchten Sie veröffentlichen?</h2>
      <ul className="mt-3 space-y-3 text-sm">
        <li className="text-titanium-400">
          <span className="text-titanium-200">Plattform-Subdomain.</span>{' '}
          Nicht live. {zone?.setting} {zone?.expected}
        </li>
        <li>
          <Link to="/app/websites" className="text-[#e4cfa2] underline underline-offset-4">
            Vorhandene Domain verbinden
          </Link>
          <span className="text-titanium-400">
            {' '}— {STATUS_LABEL.preview}. Der bestehende Dialog unter Websites prüft das Konto. Eine Verbindung wird hier nicht bestätigt.
          </span>
        </li>
        <li className="text-titanium-400">
          <span className="text-titanium-200">Neue Domain registrieren.</span>{' '}
          Nicht verfügbar. Kein Registrar ist angebunden, es gibt keine Suche und keine Bestellung.
        </li>
      </ul>
    </section>
  );
}
