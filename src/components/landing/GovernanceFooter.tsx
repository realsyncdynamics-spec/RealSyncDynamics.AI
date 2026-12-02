import { Link } from 'react-router-dom';
import { PUBLIC_FOOTER_LINKS } from '../../config/public-nav';
import { COMPANY } from '../../config/company';
import { CTA } from '../../content/runtimeVocab';
import { GA_LINE_SOFT, GA_MONO, GA_MUTED, GA_SILVER, GA_TEXT, GA_TITAN } from './governance-ai-theme';

/**
 * Enterprise-Footer: Unternehmen, Betrieb, Standards, Kontakt — darunter die
 * Rechtsleiste.
 *
 * Die Rechtslinks kommen aus `PUBLIC_FOOTER_LINKS`; Impressum und
 * Datenschutz sind nach § 5 DDG von jeder Seite erreichbar zu halten, und
 * eine handgepflegte Zweitliste hier wäre genau die Stelle, an der beim
 * nächsten Umbau eine Pflichtangabe verschwindet.
 *
 * Die Kontaktspalte nutzt `CTA.enterprise` — die einzige kontaktbasierte
 * Handlungsaufforderung des Produkts (`runtimeVocab.ts`).
 */
const COLUMNS: readonly { title: string; body: React.ReactNode }[] = [
  {
    title: 'UNTERNEHMEN',
    body: (
      <>
        <strong className="font-medium" style={{ color: GA_SILVER }}>
          {COMPANY.companyName}
        </strong>
        <br />
        Einzelunternehmen · Dominik Steiner
        <br />
        Neuhaus am Rennweg
      </>
    ),
  },
  {
    title: 'BETRIEB',
    body: (
      <>
        Datenhaltung in der EU (Supabase, eu-central-1 · Frankfurt).
        <br />
        Unterstützt Ihre DSGVO- und EU-AI-Act-Kontrollen — die rechtliche Bewertung bleibt bei Ihnen.
      </>
    ),
  },
  {
    title: 'STANDARDS',
    body: (
      <>
        Rahmenwerke: DSGVO · EU AI Act · ISO 27001 · NIS2
        <br />
        C2PA Content Credentials
      </>
    ),
  },
];

export function GovernanceFooter() {
  return (
    <footer
      className="relative z-[1] border-t  px-[4vw] pb-6 pt-5 backdrop-blur-[4px]"
      style={{ borderColor: GA_LINE_SOFT, backgroundColor: 'var(--ga-footer-bg, rgba(12,13,15,.82))' }}
    >
      <div
        className="mx-auto mb-4 grid w-full max-w-[1500px] gap-5 border-b pb-4 text-[12px] leading-[1.7] sm:grid-cols-2 lg:grid-cols-4"
        style={{ borderColor: GA_LINE_SOFT, color: GA_MUTED }}
      >
        {COLUMNS.map((column) => (
          <div key={column.title}>
            <b
              className="mb-1.5 block text-[11px] font-medium tracking-[.16em]"
              style={{ fontFamily: GA_MONO, color: GA_TITAN }}
            >
              {column.title}
            </b>
            {column.body}
          </div>
        ))}
        <div>
          <b
            className="mb-1.5 block text-[11px] font-medium tracking-[.16em]"
            style={{ fontFamily: GA_MONO, color: GA_TITAN }}
          >
            KONTAKT
          </b>
          Enterprise per Anfrage — Single Sign-On (Preview), Custom-DPA, Behördenvertrag.
          <br />
          <Link
            to="/contact-sales?intent=enterprise"
            className="underline-offset-4 transition hover:underline"
            style={{ color: 'var(--ga-accent-lite)' }}
          >
            {CTA.enterprise}
          </Link>
        </div>
      </div>

      <div
        className="mx-auto flex w-full max-w-[1500px] flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[11px]"
        style={{ color: GA_MUTED }}
      >
        <span>© 2026 RealSync Dynamics.AI</span>
        <nav className="flex flex-wrap items-center gap-x-3 gap-y-1" aria-label="Rechtliches">
          {PUBLIC_FOOTER_LINKS.map((link, index) => (
            <span key={link.to} className="flex items-center gap-3">
              {index > 0 && (
                <i className="not-italic" style={{ color: GA_TITAN }} aria-hidden="true">
                  |
                </i>
              )}
              <Link
                to={link.to}
                className="transition-colors"
                style={{ color: GA_MUTED }}
                onMouseEnter={(event) => {
                  event.currentTarget.style.color = GA_TEXT;
                }}
                onMouseLeave={(event) => {
                  event.currentTarget.style.color = GA_MUTED;
                }}
              >
                {link.label}
              </Link>
            </span>
          ))}
        </nav>
      </div>
    </footer>
  );
}
