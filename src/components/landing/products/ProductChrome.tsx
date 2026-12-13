import { Link } from 'react-router-dom';
import { PRODUCT_PAGES, navProductKey, type ProductPage } from './productLandingShared';
import { COMPANY_LINE, LEGAL_LINKS, LOGIN_TO_DASHBOARD_HREF, TAX_NOTE } from '../v3/landingV3Data';
import { PUBLIC_PRICING_VISIBLE } from '../../../config/public-pricing';

/**
 * Gemeinsamer Rahmen der vier Produkt-Landingpages: Navigation oben, Footer mit
 * allen Pflichtseiten unten. Die aktuelle Seite ist als `aria-current` markiert.
 * Die Navigation führt dieselben vier Produkte wie der Katalog der Startseite.
 * „Preise“ erscheint nur, solange Preispakete öffentlich sind (PUBLIC_PRICING_VISIBLE).
 */

export function ProductNav({ current }: { current: ProductPage['key'] }) {
  const active = navProductKey(current);
  return (
    <nav className="pl-nav" aria-label="Hauptnavigation">
      <Link to="/" className="pl-brand">RealSync Dynamics &amp; AI</Link>
      <div className="pl-nav-products">
        {PRODUCT_PAGES.map((p) =>
          p.key === active ? (
            p.key === current ? (
              <a key={p.key} href="#top" aria-current="page">{p.name}</a>
            ) : (
              <Link key={p.key} to={p.href} aria-current="page">{p.name}</Link>
            )
          ) : (
            <Link key={p.key} to={p.href}>{p.name}</Link>
          ),
        )}
      </div>
      {PUBLIC_PRICING_VISIBLE ? <a href="#preise">Preise</a> : null}
      <Link to={LOGIN_TO_DASHBOARD_HREF}>Anmelden</Link>
    </nav>
  );
}

export function ProductFooter() {
  return (
    <footer className="pl-footer">
      <div className="pl-footer-row">
        <Link to="/" className="pl-brand">RealSync Dynamics &amp; AI</Link>
        <nav aria-label="Rechtliches" className="pl-legal">
          {LEGAL_LINKS.map((l) => <Link key={l.to} to={l.to}>{l.label}</Link>)}
          <a href="#top">Nach oben ↑</a>
        </nav>
      </div>
      <p className="pl-fine">{COMPANY_LINE} · {TAX_NOTE}</p>
    </footer>
  );
}
