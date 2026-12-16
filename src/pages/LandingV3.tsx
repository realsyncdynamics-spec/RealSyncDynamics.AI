import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { SyncHeroStage } from '../components/landing/v3/SyncHeroStage';
import { ProductWheel } from '../components/landing/v3/ProductWheel';
import { LandingInlineScan } from '../components/landing/v3/LandingInlineScan';
import { AskAiPill } from '../components/AskAiPill';
import {
  COMPANY_LINE, LEGAL_LINKS, LOGIN_TO_DASHBOARD_HREF, PRODUCTS, TAX_NOTE,
  faqs, planCards, pricingIntro, productNote,
} from '../components/landing/v3/landingV3Data';
import { formatPriceEur, SERVICE_STARTING_PRICES as price } from '@/shared/pricing';
import { PUBLIC_PRICING_VISIBLE } from '../config/public-pricing';
import '../styles/landing-v3.css';

// Individuelle Angebote bleiben unabhängig von den buchbaren Plattformpaketen.
function StatusPill({ label }: { label: string }) {
  return <span className="lv3-pill">{label}</span>;
}

export function LandingV3() {
  const [active, setActive] = useState(0);
  const [catalogOpen, setCatalogOpen] = useState(() =>
    typeof window !== 'undefined' && window.location.hash === '#katalog');
  useEffect(() => {
    const reveal = () => {
      if (window.location.hash === '#katalog') setCatalogOpen(true);
    };
    window.addEventListener('hashchange', reveal);
    return () => window.removeEventListener('hashchange', reveal);
  }, []);

  const plans = PUBLIC_PRICING_VISIBLE ? planCards() : [];
  const pages = PRODUCTS.find((p) => p.key === 'pages')!;
  const voice = PRODUCTS.find((p) => p.key === 'bots')!;
  const voiceNote = productNote(voice);

  return (
    <div className="lv3">
      <a href="#angebote" className="lv3-skip">Zum Inhalt springen</a>
      <header className="lv3-hero" id="top">
        <nav className="lv3-nav" aria-label="Hauptnavigation">
          <Link to="/" className="lv3-brand">RealSync Dynamics &amp; AI</Link>
          <a href="#angebote">Angebote</a>
          {PUBLIC_PRICING_VISIBLE ? <a href="#preise">Preise</a> : null}
          <Link to="/governance-os">Governance OS</Link>
          <Link to="/kontakt?intent=webdesign">Kontakt</Link>
          <AskAiPill className="lv3-btn lv3-ask" />
          <Link className="lv3-btn lv3-btn--solid" to={LOGIN_TO_DASHBOARD_HREF} data-testid="v3-entry-login">Anmelden</Link>
        </nav>

        <div className="lv3-hero-grid">
          <div className="lv3-hero-copy">
            <h1 className="lv3-h1" data-testid="v3-hero-heading">
              <span>Ihre Website.</span>{' '}
              <span className="lv3-h1-2">Ihr KI-Empfang.</span>
            </h1>
            <p className="lv3-lead" data-testid="v3-sync-intro">
              Individuelles Webdesign und Voice-Bots für Ihren Betrieb.
              Mit Governance OS behalten Sie Datenschutz und KI-Risiken im Blick.
            </p>
            <div className="lv3-actions">
              <Link className="lv3-btn lv3-btn--solid lv3-btn--lg" to="/kontakt?intent=webdesign" data-hero-cta="landing-v3">Website anfragen</Link>
              <a className="lv3-btn lv3-btn--lg" data-testid="v3-entry-scan" href="#start">Website kostenlos prüfen</a>
            </div>
          </div>
          <div className="lv3-hero-visual">
            <SyncHeroStage caption="" statusLabel="SYNC · KI-Assistent" />
          </div>
        </div>

        <div id="angebote" className="lv3-hero-offers" role="group" aria-label="Angebote von RealSync Dynamics & AI">
          <Link to={pages.href} className="lv3-hero-offer" data-testid="v3-hero-pages">
            <strong>Webdesign</strong>
            <span className="lv3-rate">ab {formatPriceEur(price.websiteEur)}</span>
            <span>Inklusive Hosting und Bereitstellung.<br />Dauerhafte Betreuung ab {formatPriceEur(price.careEur)}.</span>
            <span className="lv3-offer-link">Website-Builder ansehen <span aria-hidden="true">→</span></span>
          </Link>
          <Link to={voice.href} className="lv3-hero-offer" data-testid="v3-hero-voice">
            <strong>Voice-Bots</strong>
            <span className="lv3-rate">ab {formatPriceEur(price.voiceMonthlyEur)} <small>/ Monat</small></span>
            <span>{price.voiceIncludedMinutes} Gesprächsminuten inklusive. Weitere Tarife je nach Minutenbedarf.</span>
            <span>Individuelle Einrichtung einmalig ab {formatPriceEur(price.voiceSetupEur)}.</span>
            {voiceNote && <span className="lv3-offer-note">{voiceNote}</span>}
            <span className="lv3-offer-link">Voice-Bots entdecken <span aria-hidden="true">→</span></span>
          </Link>
          <Link to="/governance-os" className="lv3-hero-offer" data-testid="v3-hero-check" id="govern">
            <strong>Governance OS</strong>
            <span className="lv3-rate">DSGVO &amp; EU AI Act</span>
            <span>Prüfen Sie Ihre Website, erfassen Sie KI-Systeme und dokumentieren Sie Risiken und Freigaben.</span>
            <span className="lv3-offer-link">Governance OS entdecken <span aria-hidden="true">→</span></span>
          </Link>
        </div>
        <p className="lv3-offer-terms">{TAX_NOTE}</p>
      </header>

      <main>
        {PUBLIC_PRICING_VISIBLE ? (
          <section id="preise" className="lv3-section" aria-labelledby="lv3-preise-h">
            <span className="lv3-eyebrow">Pakete</span>
            <h2 id="lv3-preise-h" className="lv3-h2">Klein anfangen. Mitwachsen.</h2>
            <p className="lv3-text">{pricingIntro()}</p>
            <div className="lv3-plans">
              {plans.map((p) => (
                <article key={p.id} className="lv3-plan" data-featured={p.featured} data-testid={`v3-plan-${p.id}`}>
                  {p.badge ? <StatusPill label={p.badge} /> : null}
                  <h3 className="lv3-h3">{p.name}</h3>
                  <p className="lv3-price">
                    <strong>{p.price}</strong>
                    {p.listPrice ? <s aria-label={`statt ${p.listPrice}`}>{p.listPrice}</s> : null}
                    <span>{p.unit}</span>
                  </p>
                  <p className="lv3-plan-note">{p.note}</p>
                  <p className="lv3-plan-desc">{p.desc}</p>
                  <ul className="lv3-plan-list">{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
                  <Link to={p.href} className={p.featured ? 'lv3-btn lv3-btn--solid' : 'lv3-btn'}>{p.cta}</Link>
                </article>
              ))}
            </div>
            <p className="lv3-fine" data-testid="v3-tax-note">
              {TAX_NOTE} Verbindlich sind Preise und Leistungen auf <Link to="/pricing">der Preisseite</Link>.
            </p>
          </section>
        ) : null}

        <section id="start" className="lv3-section lv3-start" aria-labelledby="lv3-start-h">
          <h2 id="lv3-start-h" className="lv3-h2 lv3-h2--xl">Wo steht Ihre Website?</h2>
          <p className="lv3-text">Der kostenlose Scan prüft Sicherheit, Einwilligung, Impressum und Datenschutzerklärung Ihrer Website.</p>
          <LandingInlineScan />
        </section>

        <section className="lv3-more">
          <div className="lv3-gallery-links" data-testid="v3-3d-vorlagen">
            <Link to="/landingpages">3D-Landingpage-Vorlagen ansehen</Link>
            <a href="https://landingpages.realsyncdynamicsai.de">Weitere externe Beispiele</a>
          </div>
          <a href="#katalog" aria-expanded={catalogOpen} aria-controls="katalog" onClick={() => setCatalogOpen(true)}>
            Alle neun Produkte entdecken <span aria-hidden="true">↓</span>
          </a>
        </section>
        <section hidden={!catalogOpen} id="katalog" className="lv3-section lv3-wheel-section" aria-labelledby="lv3-katalog-h">
          <h2 id="lv3-katalog-h" className="lv3-h2">Wählen Sie ein Produkt.</h2>
          {catalogOpen && <ProductWheel active={active} onSelect={setActive} />}
          <a href="#angebote" onClick={() => setCatalogOpen(false)}>Übersicht schließen</a>
        </section>
        <section id="fragen" className="lv3-section lv3-split" aria-labelledby="lv3-fragen-h">
          <div>
            <span className="lv3-eyebrow">Häufige Fragen</span>
            <h2 id="lv3-fragen-h" className="lv3-h2">Kurz beantwortet.</h2>
          </div>
          <div className="lv3-faq">
            {faqs().map((f) => (
              <details key={f.q}>
                <summary>{f.q}<span aria-hidden="true">+</span></summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="lv3-footer">
        <div className="lv3-footer-row">
          <span className="lv3-brand">RealSync Dynamics &amp; AI</span>
          <nav aria-label="Rechtliches" className="lv3-legal">
            {LEGAL_LINKS.map((l) => <Link key={l.to} to={l.to}>{l.label}</Link>)}
            <a href="#top">Nach oben ↑</a>
          </nav>
        </div>
        <p className="lv3-fine">{COMPANY_LINE} · {TAX_NOTE}</p>
      </footer>
    </div>
  );
}

export default LandingV3;
