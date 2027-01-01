import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { SyncHeroStage } from '../components/landing/v3/SyncHeroStage';
import { ProductWheel } from '../components/landing/v3/ProductWheel';
import { AskAiPill } from '../components/AskAiPill';
import {
  BETA_OFFER, COMPANY_LINE, FEATURED_INDICES, LEGAL_LINKS, LOGIN_TO_DASHBOARD_HREF, PRODUCTS, SOURCE, TAX_NOTE,
  faqs, planCards, pricingIntro, productNote, productStatus,
} from '../components/landing/v3/landingV3Data';
import { BETA, betaSignupHref } from '../config/beta';
import { PUBLIC_PRICING_VISIBLE } from '../config/public-pricing';
import '../styles/landing-v3.css';

/**
 * Startseite v3 — öffentliche Startseite unter `/` (seit 17.11.2026).
 * Die frühere Vorschau-Route /design/startseite-v3 leitet auf `/`;
 * Landing v6 bleibt als Rückfall unter /design/landing-v6.
 *
 * Gestaltung und Texte aus dem Claude-Design-Export „RealSync Startseite v3“.
 * Nicht übernommen, weil nicht belegt oder nicht freigegeben:
 *   - Bot „Nora“ mit fest eingetragener Mandanten-/Bot-ID im Browser
 *   - WhatsApp-Link mit privater Nummer
 *   - Browser-Agent (nicht auf main, kein Registry-Eintrag)
 *   - Badges zur Backend-Anbindung (keine Registry-Quelle)
 *   - fest eingetragene Preise und Checkout-Links
 * Preispakete (Abschnitt #preise, Nav-Link, Preisfrage) hängen seit 03.12.2026
 * an `PUBLIC_PRICING_VISIBLE` und sind derzeit ausgeblendet.
 * Status, Preise, Beta, Steuerhinweis und Firma kommen aus den Quellen in
 * landingV3Data.ts.
 *
 * Hero-Bühne seit 19.11.2026: SYNC, das 3D-Maskottchen (SyncHeroStage, Weg 1).
 * Ein Klick im Produktrad (ProductWheel, seit 07.12.2026) lässt SYNC winken. `data-hero-cta` am Hauptbutton
 * blendet den schwebenden Assistent-Button aus, solange der Hero sichtbar ist.
 * Seit 22.11.2026 stellt der Hero SYNC namentlich als KI-Assistenten vor
 * (Kennzeichnung als KI). Kein Hilfe-Versprechen, solange kein Chat angebunden ist.
 */

const AUTO_ADVANCE_MS = 6000;

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  } catch {
    return false;
  }
}

function StatusPill({ label }: { label: string }) {
  return <span className="lv3-pill">{label}</span>;
}

export function LandingV3() {
  const navigate = useNavigate();
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [waveSignal, setWaveSignal] = useState(0);
  const [site, setSite] = useState('');
  const [siteError, setSiteError] = useState('');

  useEffect(() => {
    if (paused || prefersReducedMotion() || FEATURED_INDICES.length === 0) return;
    const id = window.setInterval(() => {
      setActive((i) => {
        const pos = FEATURED_INDICES.indexOf(i);
        const next = pos === -1 ? 0 : (pos + 1) % FEATURED_INDICES.length;
        return FEATURED_INDICES[next]!;
      });
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(id);
  }, [paused]);

  const submitCheck = (e: FormEvent) => {
    e.preventDefault();
    const value = site.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    if (!/^[^\s/@]+\.[^\s/@]+$/.test(value)) {
      setSiteError('Bitte eine Website-Adresse wie ihr-betrieb.de eingeben.');
      return;
    }
    setSiteError('');
    navigate(`/audit?domain=${encodeURIComponent(value)}&source=${SOURCE}`);
  };

  const plans = PUBLIC_PRICING_VISIBLE ? planCards() : [];
  const current = PRODUCTS[active]!;
  const pages = PRODUCTS.find((p) => p.key === 'pages')!;
  const voice = PRODUCTS.find((p) => p.key === 'bots')!;
  const pagesStatus = productStatus(pages);
  const voiceStatus = productStatus(voice);
  const voiceNote = productNote(voice);

  return (
    <div className="lv3">
      <a href="#katalog" className="lv3-skip">Zum Inhalt springen</a>

      {BETA_OFFER ? (
        <p className="lv3-ribbon">
          <span>{BETA.headline} – bis {BETA.endsLabel}, keine Kreditkarte.</span>{' '}
          <Link to={betaSignupHref(BETA.testPlan, `${SOURCE}-ribbon`)}>Jetzt kostenlos testen</Link>
        </p>
      ) : null}

      <header className="lv3-hero" id="top">
        <nav className="lv3-nav" aria-label="Hauptnavigation">
          <Link to="/" className="lv3-brand">Sync &amp; AI</Link>
          <a href="#katalog">Produkte</a>
          <Link to="/kanzleien">Kanzlei-KI</Link>
          <a href="#shops">Shops</a>
          {PUBLIC_PRICING_VISIBLE ? <a href="#preise">Preise</a> : null}
          <a href="#fragen">Fragen</a>
          <Link to="/contact-sales">Kontakt</Link>
          <Link to="/welcome">Anmelden</Link>
          <AskAiPill className="lv3-btn lv3-ask" />
          <a className="lv3-btn lv3-btn--solid" href="#start">Website prüfen</a>
        </nav>

        <div className="lv3-hero-grid">
          <div className="lv3-hero-copy">
            <p className="lv3-eyebrow lv3-sync-intro" data-testid="v3-sync-intro">
              KI-Werkzeuge für Selbstständige und kleine Unternehmen
            </p>
            <h1 className="lv3-h1" data-testid="v3-hero-heading">
              <span>Ihre Website.</span>{' '}
              <span className="lv3-h1-2">Ihr KI-Empfang.</span>
            </h1>
            <p className="lv3-lead">
              Entwerfen Sie Ihre Unternehmenswebsite, bereiten Sie einen Chat-Assistenten vor
              oder prüfen Sie Ihre bestehende Seite. Hier finden Sie den passenden Einstieg.
            </p>
            <div className="lv3-actions">
              <Link className="lv3-btn lv3-btn--solid lv3-btn--lg" to={pages.href} data-hero-cta="landing-v3">
                Website-Builder ansehen
              </Link>
              <a className="lv3-btn lv3-btn--lg" href="#start">Website kostenlos prüfen</a>
            </div>
            <p className="lv3-hero-note">Ein Konto für Ihre Projekte. Sie entscheiden, womit Sie starten.</p>
          </div>
          <div className="lv3-hero-visual">
            <SyncHeroStage caption={current.stageCaption} statusLabel="SYNC · KI-Assistent" waveSignal={waveSignal} />
            <p className="lv3-visual-note">SYNC ist der KI-Assistent von Sync &amp; AI. Sie wählen den nächsten Schritt.</p>
          </div>
        </div>

        <div className="lv3-hero-offers" role="group" aria-label="Das bekommen Sie bei Sync & AI">
          <Link to={pages.href} className="lv3-hero-offer" data-testid="v3-hero-pages">
            <span className="lv3-offer-top"><span className="lv3-meta">01 · SYNC Pages</span>{pagesStatus ? <StatusPill label={pagesStatus.label} /> : null}</span>
            <strong>Ihre Website als Entwurf.</strong>
            <span>Ihre Website erhält passende Schriften, fotografische Bildwelten und dezente Bewegung – abgestimmt auf Ihren Betrieb.</span>
            <span className="lv3-offer-link">Website-Builder ansehen <span aria-hidden="true">→</span></span>
          </Link>
          <Link to={voice.href} className="lv3-hero-offer" data-testid="v3-hero-voice">
            <span className="lv3-offer-top"><span className="lv3-meta">02 · SYNC Voice</span>{voiceStatus ? <StatusPill label={voiceStatus.label} /> : null}</span>
            <strong>Ihr digitaler Empfang.</strong>
            <span>Chat-Assistenten konfigurieren und Antworten für Kunden vorbereiten.</span>
            <span className="lv3-offer-link">Chat &amp; Telefonie ansehen <span aria-hidden="true">→</span></span>
            {voiceNote ? <span className="lv3-offer-note">{voiceNote}</span> : null}
          </Link>
          <a href="#start" className="lv3-hero-offer" data-testid="v3-hero-check">
            <span className="lv3-offer-top"><span className="lv3-meta">03 · Website-Check</span><StatusPill label="Kostenlos" /></span>
            <strong>Konkrete Befunde zu Ihrer Seite.</strong>
            <span>Öffentliche Website auf Sicherheit und Datenschutz prüfen lassen.</span>
            <span className="lv3-offer-link">Website-Adresse eingeben <span aria-hidden="true">→</span></span>
          </a>
        </div>
        <a href="#katalog" className="lv3-scroll-cue">Alle neun Produkte entdecken <span aria-hidden="true">↓</span></a>
      </header>

      <main>
        <section id="katalog" className="lv3-section lv3-wheel-section" aria-labelledby="lv3-katalog-h">
          <span className="lv3-eyebrow">Neun SYNC-Produkte · ein Dashboard</span>
          <h2 id="lv3-katalog-h" className="lv3-h2">Wählen Sie ein Produkt.</h2>
          <p className="lv3-text">
            Drehen Sie das Rad oder nutzen Sie die Pfeiltasten. Jedes Produkt ist einzeln nutzbar. Alle laufen über ein Konto und ein Dashboard.
          </p>
          <div className="lv3-cards" style={{ marginBlock: '24px' }}>
            <article className="lv3-card" data-testid="v3-governance-berufsgeheimnis" style={{ background: '#181915', color: '#f6f4ee', borderColor: '#383a32' }}>
              <span className="lv3-meta" style={{ color: '#e5b572' }}>Governance OS · Berufsgeheimnisträger</span>
              <strong className="lv3-card-name" style={{ color: '#f6f4ee' }}>KI für Kanzleien, Praxen und Notariate</strong>
              <span>Richtlinien, Freigaben und Nachweise organisieren. Branchenausbau in Vorbereitung.</span>
              <Link to="/kanzleien" className="lv3-btn lv3-btn--lg" style={{ background: '#e5b572', color: '#181915', borderColor: '#e5b572' }}>Produkt öffnen · § 203-Check</Link>
            </article>
          </div>
          <ProductWheel
            active={active}
            onSelect={(i) => { setActive(i); setPaused(true); setWaveSignal((n) => n + 1); }}
          />
          <p className="lv3-text" data-testid="v3-3d-vorlagen">
            Beispiele für den Landingpage-Builder:{' '}
            <a href="https://landingpages.realsyncdynamicsai.de" style={{ textDecoration: 'underline', textUnderlineOffset: '3px' }}>
              3D-Landingpage-Vorlagen ansehen
            </a>
            <span aria-hidden="true"> →</span>
          </p>
        </section>

        <section id="shops" className="lv3-section" aria-labelledby="lv3-shops-h" data-testid="v3-shops">
          <span className="lv3-eyebrow">Ausgewählte Marken</span>
          <h2 id="lv3-shops-h" className="lv3-h2">Unsere Shops.</h2>
          <p className="lv3-text">
            Eigenständige Marken und Sortimente unter dem Dach von Sync &amp; AI – jeweils mit eigener Identität und eigenem Shop.
          </p>
          <div className="lv3-cards">
            <article className="lv3-card" data-testid="v3-shop-gentleman-hound">
              <span className="lv3-meta">HERITAGE · HERRENMODE &amp; HUNDEACCESSOIRES</span>
              <strong className="lv3-card-name">Gentleman &amp; Hound</strong>
              <span>
                Zeitlose Herrenausstattung, Tweed, Seide und ausgewählte Lederaccessoires für Mensch und Hund.
              </span>
              <a
                className="lv3-card-cta"
                href="https://gentleman-hound.ai.studio/"
                target="_blank"
                rel="noopener noreferrer"
              >
                Shop besuchen <span aria-hidden="true">↗</span>
              </a>
            </article>
          </div>
          <p className="lv3-fine">Weitere Shops und Marken werden hier ergänzt.</p>
        </section>

        <section id="einstieg" className="lv3-section" aria-labelledby="lv3-entry-h">
          <span className="lv3-eyebrow">Zwei Wege ins Dashboard</span>
          <h2 id="lv3-entry-h" className="lv3-h2">So geht es los.</h2>
          <div className="lv3-cards lv3-entry-cards">
            <a href="#start" className="lv3-card lv3-entry" data-testid="v3-entry-scan">
              <span className="lv3-meta">01 · Mit Ihrer Website</span>
              <strong className="lv3-card-name">Domain prüfen, dann ins Dashboard.</strong>
              <span>Adresse eingeben, kostenlosen Check durchlaufen und mit den Befunden im Dashboard weiterarbeiten.</span>
              <span className="lv3-card-cta">Domain prüfen <span aria-hidden="true">→</span></span>
            </a>
            <Link to={LOGIN_TO_DASHBOARD_HREF} className="lv3-card lv3-entry" data-testid="v3-entry-login">
              <span className="lv3-meta">02 · Noch ohne Website</span>
              <strong className="lv3-card-name">Anmelden und im Dashboard starten.</strong>
              <span>Konto anlegen oder anmelden. Im Dashboard wählen Sie die Produkte, die Sie nutzen möchten.</span>
              <span className="lv3-card-cta">Anmelden <span aria-hidden="true">→</span></span>
            </Link>
          </div>
        </section>

        <section id="kundenweg" className="lv3-section lv3-split" aria-labelledby="lv3-kundenweg-h">
          <div>
            <span className="lv3-eyebrow">Vom Domain-Scan zur laufenden Übersicht</span>
            <h2 id="lv3-kundenweg-h" className="lv3-h2">Der Weg in sechs Schritten.</h2>
            <p className="lv3-text">
              Die Schritte vier bis sechs sind freiwillig. SYNC Voice lässt sich auch separat öffnen. Bei einer Website-Anpassung entsteht ein neuer Frontend-Entwurf; das bestehende Backend bleibt unverändert.
            </p>
          </div>
          <ol className="lv3-steps" data-testid="v3-customer-journey">
            {[
              'Domain eingeben',
              'Öffentliche Website prüfen',
              'Befunde, Fehlercodes und Vorschläge ansehen',
              'Optional einen Frontend-Entwurf anpassen',
              'Optional einen KI-Bot oder Voice-Agenten ergänzen',
              'Governance OS für Zuständigkeiten, Freigaben und Nachweise nutzen',
            ].map((step, i) => (
              <li key={step}>
                <span className="lv3-meta">{String(i + 1).padStart(2, '0')}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          <p className="lv3-fine">
            Nach Schritt 3 folgt die Frage: „Was sollen wir für Sie tun?“ Eine erneute Prüfung führt zurück zu Schritt 2. Automatische Dauerüberwachung ist in Vorbereitung.
          </p>
        </section>

        <section id="govern" className="lv3-section lv3-split" aria-labelledby="lv3-govern-h">
          <div>
            <span className="lv3-eyebrow">Im Hintergrund</span>
            <h2 id="lv3-govern-h" className="lv3-h2">Die Kontrollschicht läuft mit.</h2>
            <p className="lv3-text">
              Berechtigungen, Regeln und Nachweise begleiten die Abläufe. Wer sie selbst steuern möchte, öffnet das{' '}
              <Link to={`/governance-os?source=${SOURCE}`}>Governance OS</Link>.
            </p>
          </div>
          <ol className="lv3-steps">
            {['Scan', 'Report', 'Build', 'Automate', 'Govern'].map((s, i) => (
              <li key={s}><span className="lv3-meta">{String(i + 1).padStart(2, '0')}</span><span>{s}</span></li>
            ))}
          </ol>
        </section>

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
          <form className="lv3-form" onSubmit={submitCheck} noValidate>
            <label className="lv3-label">
              Ihre Website
              <input
                className="lv3-input"
                type="text"
                inputMode="url"
                autoComplete="url"
                placeholder="ihr-betrieb.de"
                value={site}
                maxLength={253}
                onChange={(e) => setSite(e.target.value)}
                aria-invalid={siteError ? true : undefined}
                aria-describedby={siteError ? 'lv3-site-error' : 'lv3-site-hint'}
              />
            </label>
            <button type="submit" className="lv3-btn lv3-btn--solid lv3-btn--lg">Weiter zum kostenlosen Scan</button>
          </form>
          {siteError ? <p id="lv3-site-error" role="alert" className="lv3-error">{siteError}</p> : null}
          <p id="lv3-site-hint" className="lv3-fine">
            Im nächsten Schritt geben Sie Ihre E-Mail-Adresse an, danach sehen Sie das Ergebnis direkt auf der Seite. Details in der <Link to="/legal/privacy">Datenschutzerklärung</Link>.
          </p>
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
          <span className="lv3-brand">Sync &amp; AI</span>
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
