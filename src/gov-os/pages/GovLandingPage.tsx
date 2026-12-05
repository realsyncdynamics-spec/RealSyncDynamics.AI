import { Link } from 'react-router-dom';
import { ArrowRight, Shield } from 'lucide-react';
import { SEOHead } from '../../components/SEOHead';
import { GOV_APPS, TENANT } from '../catalog';

const PILLARS = [
  {
    kicker: 'Lauf',
    title: 'Automatisierung mit Human Gate',
    body: 'OZG-Anträge, Aktenlauf, NIS2-Meldung, Auskunft nach Art. 15: die Maschine bereitet vor. Zeichnung, Zuschlag und Versand bleiben bei der Behörde.',
  },
  {
    kicker: 'Pflicht',
    title: 'Prüfpfad statt Versprechen',
    body: 'Jede Automation schreibt in die Hash-Kette. DSGVO, NIS2, EU AI Act, IT-Grundschutz und BITV teilen denselben Nachweisraum.',
  },
  {
    kicker: 'Souveränität',
    title: 'EU-Residenz ist Default',
    body: 'Inferenz in Frankfurt oder lokal. Kein Drittlandtransfer für Bürgerdaten. MFA und Public-Sector-Baseline sind nicht abschaltbar.',
  },
];

const FACTS = [
  ['OZG', 'Leistungen mit BundID und eIDAS'],
  ['NIS2', '24-Stunden-Meldung mit Gate'],
  ['AI Act', 'Behörden-KI als Hochrisiko'],
  ['XÖV', 'FITKO, DVDV, Fachnachrichten'],
  ['LHO', 'Haushaltsbindung vor Anordnung'],
  ['BITV', 'BFSG-Scan über Bescheide'],
];

export function GovLandingPage() {
  return (
    <div className="min-h-screen bg-obsidian-950 text-titanium-100">
      <SEOHead
        title="Gov OS — Verwaltungsbetriebssystem mit Automatisierung | RealSyncDynamics.AI"
        description="RealSync Gov OS: das Betriebssystem für Landes- und Kommunalverwaltung. OZG, NIS2, DSGVO, EU AI Act, Aktenlauf und Haushaltsfreigabe — automatisiert, mit Human Gate und Prüfpfad."
        canonical="/gov"
      />

      <div className="flex h-7 items-center justify-between border-b border-brass-700/60 bg-brass-900 px-4 font-mono text-[10px] tracking-[0.16em] text-brass-100 uppercase">
        <span>VS-NfD Demo · Keine echten Bürgerdaten</span>
        <span className="hidden sm:inline">{TENANT.residency} · {TENANT.operator} {TENANT.version}</span>
      </div>

      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Link to="/" className="flex items-center gap-2 text-sm text-titanium-200">
          <Shield className="h-4 w-4 text-brass-400" />
          RealSync <span className="text-titanium-500">Gov OS</span>
        </Link>
        <nav className="flex items-center gap-5 text-sm text-titanium-400">
          <Link to="/behoerden" className="hover:text-titanium-100">Behörden</Link>
          <Link to="/pricing" className="hover:text-titanium-100">Enterprise</Link>
          <Link to="/gov/os" className="border border-security-500 bg-security-500 px-4 py-2 font-mono text-[11px] font-semibold tracking-wider text-white uppercase hover:bg-security-400">
            System betreten
          </Link>
        </nav>
      </header>

      <main>
        <section className="relative overflow-hidden border-b border-titanium-800">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 opacity-40"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(226,226,226,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(226,226,226,0.06) 1px, transparent 1px)',
              backgroundSize: '40px 40px',
            }}
          />
          <div className="relative mx-auto max-w-6xl px-6 py-20 sm:py-28">
            <p className="font-mono text-[11px] tracking-[0.22em] text-brass-400 uppercase">
              Öffentliche Verwaltung · Bund · Land · Kommune
            </p>
            <h1 className="mt-4 max-w-4xl font-display text-4xl font-semibold leading-[1.05] tracking-tight text-titanium-50 sm:text-6xl">
              Das Betriebssystem der Behörde.
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-7 text-titanium-300">
              Vorgänge, Bürgerdienste, Compliance und Haushalt laufen in einem System.
              Automatisierung bereitet vor — Menschen zeichnen. Jede Entscheidung bleibt im Prüfpfad.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                to="/gov/os"
                className="inline-flex items-center gap-2 border border-security-500 bg-security-500 px-5 py-3 font-mono text-xs font-semibold tracking-wider text-white uppercase hover:bg-security-400"
              >
                Lagebild öffnen <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/gov/os/automatisierung"
                className="inline-flex items-center gap-2 border border-titanium-700 px-5 py-3 font-mono text-xs font-semibold tracking-wider text-titanium-100 uppercase hover:border-titanium-400"
              >
                Automatisierung
              </Link>
            </div>
            <dl className="mt-14 grid grid-cols-2 gap-px border border-titanium-800 bg-titanium-800 sm:grid-cols-3 lg:grid-cols-6">
              {FACTS.map(([k, v]) => (
                <div key={k} className="bg-obsidian-950 px-4 py-4">
                  <dt className="font-mono text-[10px] tracking-wider text-brass-400 uppercase">{k}</dt>
                  <dd className="mt-1 text-sm text-titanium-300">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 py-16">
          <p className="font-mono text-[10px] tracking-[0.2em] text-titanium-500 uppercase">Drei Ebenen</p>
          <h2 className="mt-2 font-display text-2xl font-semibold text-titanium-50">Nicht Dashboard. Betriebssystem.</h2>
          <div className="mt-8 grid gap-px border border-titanium-800 bg-titanium-800 md:grid-cols-3">
            {PILLARS.map((p) => (
              <article key={p.title} className="bg-obsidian-950 p-6">
                <p className="font-mono text-[10px] tracking-[0.18em] text-security-400 uppercase">{p.kicker}</p>
                <h3 className="mt-2 text-lg font-semibold text-titanium-50">{p.title}</h3>
                <p className="mt-3 text-sm leading-6 text-titanium-400">{p.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="border-y border-titanium-800 bg-obsidian-900/40">
          <div className="mx-auto max-w-6xl px-6 py-16">
            <p className="font-mono text-[10px] tracking-[0.2em] text-titanium-500 uppercase">Dienste</p>
            <h2 className="mt-2 font-display text-2xl font-semibold text-titanium-50">Fünfzehn Systemdienste</h2>
            <p className="mt-2 max-w-2xl text-sm text-titanium-400">
              Jeder Dienst ist eine App im OS. Die Automatisierung verbindet sie — vom OZG-Antrag bis zur NIS2-Meldung.
            </p>
            <ul className="mt-8 grid gap-px border border-titanium-800 bg-titanium-800 sm:grid-cols-2 lg:grid-cols-3">
              {GOV_APPS.map((app) => (
                <li key={app.id} className="bg-obsidian-950">
                  <Link to={app.path} className="flex h-full flex-col justify-between p-5 hover:bg-obsidian-900">
                    <div>
                      <p className="font-mono text-[10px] tracking-wider text-titanium-500 uppercase">{app.group}</p>
                      <p className="mt-1 font-medium text-titanium-50">{app.label}</p>
                      <p className="mt-2 text-sm text-titanium-400">{app.description}</p>
                    </div>
                    <span className="mt-4 font-mono text-[10px] tracking-wider text-security-400 uppercase">Öffnen</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 py-16">
          <div className="border border-titanium-800 p-8 sm:p-10">
            <p className="font-mono text-[10px] tracking-[0.2em] text-brass-400 uppercase">Beschaffung</p>
            <h2 className="mt-2 font-display text-2xl font-semibold text-titanium-50">
              Für Landesämter, Kommunen und IT-Dienstleister der öffentlichen Hand.
            </h2>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-titanium-400">
              EU-Hosting, Public-Sector-Baseline, EVB-IT-fähig. Demo-Mandant ohne echte Personenakten.
              Vertrieb über Enterprise — nicht Self-Service.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                to="/contact-sales?source=gov-os"
                className="border border-security-500 bg-security-500 px-5 py-3 font-mono text-xs font-semibold tracking-wider text-white uppercase hover:bg-security-400"
              >
                Beschaffung anfragen
              </Link>
              <Link
                to="/gov/os"
                className="border border-titanium-700 px-5 py-3 font-mono text-xs font-semibold tracking-wider text-titanium-100 uppercase hover:border-titanium-400"
              >
                Demo-Mandant
              </Link>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
